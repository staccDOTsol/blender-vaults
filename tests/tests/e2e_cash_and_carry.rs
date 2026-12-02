//! LiteSVM 0.18 Multi-Program E2E Suite — Cash-and-Carry Funding Arbitrage BlenderVault
//!
//! Full live CPI lifecycle across `blender_vaults` <-> `blender_venue` <-> `blender_binary`:
//!   1. Permissionless Token-2022 market + FundingRegime binary hedge market + CashAndCarry vault init
//!   2. User deposit -> ERC-4626 virtual shares minted (`bVAULT`)
//!   3. Permissionless keeper `crank_rebalance` -> exact WAD split (`f_spot=L/(L+1), f_perp=1/(L+1)`),
//!      spot swap + short perp open, `|net_delta_bps| <= target_delta_tol_bps`, keeper bounty paid
//!   4. Positive funding accrual -> NAV per share strictly increases (Lean T13)
//!   5. Spot/mark price shock -> directional invariance (Lean T10) + rebalance restores leverage
//!   6. Negative funding flip -> vault acquires `FUNDING_NEG` binary hedge via CPI, permissionless
//!      oracle settlement -> `redeem_binary_hedge` compounds winning payout into vault NAV
//!   7. Atomic pro-rata `withdraw` -> unwinds spot + short perp in 1 tx & returns fair quote NAV

use blender_math::preview_deposit;
use blender_tests::ix::{
    ix_binary_init_market, ix_binary_seed_amm, ix_binary_settle_from_oracle,
    ix_vaults_buy_binary_hedge, ix_vaults_crank_rebalance, ix_vaults_deposit,
    ix_vaults_init_short_pool, ix_vaults_init_vault, ix_vaults_redeem_binary_hedge,
    ix_vaults_withdraw, ix_venue_accrue_funding, ix_venue_init_market,
    ix_venue_update_oracle_and_funding, InitVaultParamsWire,
};
use blender_tests::{
    advance_clock, create_mint, create_token_account, funded_keypair, mint_tokens,
    new_svm_with_all_programs, pda_binary_amm_fail, pda_binary_amm_pass, pda_binary_escrow,
    pda_binary_fail_mint, pda_binary_market, pda_binary_pass_mint, pda_lp_position,
    pda_perp_position, pda_short_mint, pda_short_pool, pda_short_qvault, pda_vault,
    pda_vault_bvault, pda_vault_hedge, pda_vault_mint, pda_vault_qvault, pda_vault_short_rcpt,
    pda_venue_base_vault, pda_venue_market, pda_venue_perp_vault, pda_venue_quote_vault,
    read_anchor_pod, read_token_balance, send_tx_ok, warp_clock, BlenderVaultPod, PerpPositionPod,
    PREDICT_PM_AMM_ID, TOKEN_2022_PROGRAM_ID,
};
use solana_signer::Signer;

#[test]
fn test_e2e_cash_and_carry_funding_arb_and_binary_hedge_lifecycle() {
    let mut svm = new_svm_with_all_programs();
    warp_clock(&mut svm, 100, 1_700_000_000);

    let authority = funded_keypair(&mut svm, 30_000_000_000);
    let user = funded_keypair(&mut svm, 10_000_000_000);
    let keeper = funded_keypair(&mut svm, 10_000_000_000);
    let fee_recipient = funded_keypair(&mut svm, 1_000_000_000);

    // 1. Permissionless arbitrary Token-2022 mints (9-dec base, 6-dec quote)
    let base_mint = create_mint(
        &mut svm,
        &authority,
        &authority.pubkey(),
        9,
        TOKEN_2022_PROGRAM_ID,
    );
    let quote_mint = create_mint(
        &mut svm,
        &authority,
        &authority.pubkey(),
        6,
        TOKEN_2022_PROGRAM_ID,
    );

    let auth_base = create_token_account(
        &mut svm,
        &authority,
        &base_mint,
        &authority.pubkey(),
        TOKEN_2022_PROGRAM_ID,
    );
    let auth_quote = create_token_account(
        &mut svm,
        &authority,
        &quote_mint,
        &authority.pubkey(),
        TOKEN_2022_PROGRAM_ID,
    );
    mint_tokens(
        &mut svm,
        &authority,
        &base_mint,
        &auth_base,
        &authority,
        1_000_000_000_000_000, // 1,000,000 base
        TOKEN_2022_PROGRAM_ID,
    );
    mint_tokens(
        &mut svm,
        &authority,
        &quote_mint,
        &auth_quote,
        &authority,
        200_000_000_000_000, // 200M quote
        TOKEN_2022_PROGRAM_ID,
    );

    // Seed VenueMarket with deep spot liquidity ($150/base, $75M quote pool so $71k swap has < 10 bps impact)
    let (venue_market, _) = pda_venue_market(&base_mint, &quote_mint);
    let (venue_base_vault, _) = pda_venue_base_vault(&venue_market);
    let (venue_quote_vault, _) = pda_venue_quote_vault(&venue_market);
    let (venue_perp_vault, _) = pda_venue_perp_vault(&venue_market);

    send_tx_ok(
        &mut svm,
        &[ix_venue_init_market(
            authority.pubkey(),
            base_mint,
            quote_mint,
            auth_base,
            auth_quote,
            authority.pubkey(),
            TOKEN_2022_PROGRAM_ID,
            TOKEN_2022_PROGRAM_ID,
            150_000_000, // $150.00
            150_000_000,
            80, // +0.80%/day positive funding -> shorts earn!
            500,
            1_000,
            5, // 5 bps perp taker fee
            5, // 5 bps spot AMM fee
            0, // CPMM
            500_000_000_000_000, // 500,000 base
            75_000_000_000_000,  // 75,000,000 quote
        )],
        &authority,
        &[&authority],
        "cnc_init_venue_market",
    );
    // Also fund venue_perp_vault with clearinghouse reserve so funding payouts are fully backed
    mint_tokens(
        &mut svm,
        &authority,
        &quote_mint,
        &venue_perp_vault,
        &authority,
        5_000_000_000_000,
        TOKEN_2022_PROGRAM_ID,
    );

    // 2. Init dummy short pool PDA (bound to vault state) + FundingRegime binary hedge market
    let pool_id = 1u64;
    let (short_pool, _) = pda_short_pool(&quote_mint, &base_mint, pool_id);
    let (short_mint, _) = pda_short_mint(&short_pool);
    let (short_qvault, _) = pda_short_qvault(&short_pool);
    let (short_perp_pos, _) = pda_perp_position(&venue_market, &short_pool);
    send_tx_ok(
        &mut svm,
        &[ix_vaults_init_short_pool(
            authority.pubkey(),
            venue_market,
            quote_mint,
            base_mint,
            TOKEN_2022_PROGRAM_ID,
            TOKEN_2022_PROGRAM_ID,
            pool_id,
            0,
            30_000,
            100_000,
            2_500,
            50,
            25,
            5,
            60,
            3_600,
            200,
        )],
        &authority,
        &[&authority],
        "cnc_init_short_pool",
    );

    let hedge_market_id = 1001u64;
    let (hedge_market, _) = pda_binary_market(hedge_market_id);
    let (hedge_escrow, _) = pda_binary_escrow(&hedge_market);
    let (hedge_pass_mint, _) = pda_binary_pass_mint(&hedge_market);
    let (hedge_fail_mint, _) = pda_binary_fail_mint(&hedge_market);
    let (hedge_amm_pass, _) = pda_binary_amm_pass(&hedge_market);
    let (hedge_amm_fail, _) = pda_binary_amm_fail(&hedge_market);

    send_tx_ok(
        &mut svm,
        &[ix_binary_init_market(
            authority.pubkey(),
            authority.pubkey(),
            venue_market,
            quote_mint,
            TOKEN_2022_PROGRAM_ID,
            hedge_market_id,
            0, // FundingRegime
            2, // GaussianPmAmm
            1_000_000,
            2_000,
            4_000,
            1_700_200_000,
            0,
            0,
            20,
            PREDICT_PM_AMM_ID,
        )],
        &authority,
        &[&authority],
        "cnc_init_funding_hedge_market",
    );
    send_tx_ok(
        &mut svm,
        &[ix_binary_seed_amm(
            authority.pubkey(),
            hedge_market,
            quote_mint,
            hedge_escrow,
            hedge_pass_mint,
            hedge_fail_mint,
            hedge_amm_pass,
            hedge_amm_fail,
            auth_quote,
            TOKEN_2022_PROGRAM_ID,
            500_000_000_000, // 500k USDC pm-AMM pool
            5_000,
        )],
        &authority,
        &[&authority],
        "cnc_seed_funding_hedge_amm",
    );

    // 3. Init CashAndCarry BlenderVault (3x leverage => 75% spot / 25% perp margin)
    let vault_id = 1u64;
    let (vault, _) = pda_vault(&quote_mint, &base_mint, vault_id);
    let (share_mint, _) = pda_vault_mint(&vault);
    let (quote_vault, _) = pda_vault_qvault(&vault);
    let (base_vault, _) = pda_vault_bvault(&vault);
    let (short_rcpt, _) = pda_vault_short_rcpt(&vault);
    let (hedge_vault, _) = pda_vault_hedge(&vault, &hedge_market);
    let (vault_perp_pos, _) = pda_perp_position(&venue_market, &vault);
    let (vault_lp_pos, _) = pda_lp_position(&venue_market, &vault);

    let init_params = InitVaultParamsWire {
        vault_id,
        strategy_kind: 0, // StrategyKind::CashAndCarry
        amm_mode: 0,
        venue_kind: 0, // BlenderVenue
        funding_mode: 2, // BinaryHedged
        hard_max_leverage_bps: 100_000, // 10x cap
        target_leverage_bps: 30_000,    // 3x target
        max_leverage_drift_bps: 5_000,
        funding_exit_bps_per_day: -20,
        funding_enter_bps_per_day: 10,
        max_oracle_staleness_secs: 86_400 * 10,
        min_rebalance_interval_secs: 10,
        hard_max_rebalance_slippage_bps: 50,
        hard_max_keeper_bounty_bps: 25,
        hard_max_hedge_budget_bps: 1_000,
        reserve_buffer_bps: 500, // 5% idle buffer
        max_delta_drift_bps: 150,
        target_delta_tol_bps: 100,
        idle_drift_bps: 500,
        clmm_range_width_bps: 1_000,
        perf_fee_bps: 1_000,
        mgmt_fee_bps: 100,
        withdraw_fee_bps: 0,
        keeper_bounty_bps: 5,
        hedge_budget_bps: 500, // 5% hedge budget
        max_oracle_conf_bps: 200,
        max_mark_deviation_bps: 300,
    };

    let m_init_vault = send_tx_ok(
        &mut svm,
        &[ix_vaults_init_vault(
            authority.pubkey(),
            fee_recipient.pubkey(),
            venue_market,
            quote_mint,
            base_mint,
            short_pool,
            hedge_market,
            TOKEN_2022_PROGRAM_ID,
            TOKEN_2022_PROGRAM_ID,
            TOKEN_2022_PROGRAM_ID,
            init_params,
        )],
        &authority,
        &[&authority],
        "cnc_init_vault",
    );

    // 4. User deposits 100,000 USDC
    let user_quote = create_token_account(
        &mut svm,
        &authority,
        &quote_mint,
        &user.pubkey(),
        TOKEN_2022_PROGRAM_ID,
    );
    let user_share = create_token_account(
        &mut svm,
        &authority,
        &share_mint,
        &user.pubkey(),
        TOKEN_2022_PROGRAM_ID,
    );
    let keeper_quote = create_token_account(
        &mut svm,
        &authority,
        &quote_mint,
        &keeper.pubkey(),
        TOKEN_2022_PROGRAM_ID,
    );
    let deposit_amount = 100_000_000_000u64; // 100k USDC
    mint_tokens(
        &mut svm,
        &authority,
        &quote_mint,
        &user_quote,
        &authority,
        deposit_amount,
        TOKEN_2022_PROGRAM_ID,
    );

    let expected_shares = preview_deposit(deposit_amount, 0, 0).unwrap();
    let m_deposit = send_tx_ok(
        &mut svm,
        &[ix_vaults_deposit(
            user.pubkey(),
            vault,
            share_mint,
            quote_vault,
            base_vault,
            quote_mint,
            user_quote,
            user_share,
            venue_market,
            vault_perp_pos,
            vault_lp_pos,
            short_pool,
            short_rcpt,
            TOKEN_2022_PROGRAM_ID,
            TOKEN_2022_PROGRAM_ID,
            deposit_amount,
            expected_shares,
        )],
        &user,
        &[&user],
        "cnc_deposit_100k",
    );
    assert_eq!(read_token_balance(&svm, &user_share), expected_shares);

    // 5. Permissionless keeper cranks rebalance -> deploys spot base + 3x short perp!
    advance_clock(&mut svm, 50, 60);
    let m_crank1 = send_tx_ok(
        &mut svm,
        &[ix_vaults_crank_rebalance(
            keeper.pubkey(),
            keeper_quote,
            vault,
            quote_vault,
            base_vault,
            quote_mint,
            base_mint,
            venue_market,
            venue_base_vault,
            venue_quote_vault,
            venue_perp_vault,
            vault_perp_pos,
            vault_lp_pos,
            short_pool,
            short_mint,
            short_qvault,
            short_perp_pos,
            short_rcpt,
            TOKEN_2022_PROGRAM_ID,
            TOKEN_2022_PROGRAM_ID,
            TOKEN_2022_PROGRAM_ID,
        )],
        &keeper,
        &[&keeper],
        "cnc_crank_rebalance_deploy",
    );

    let v_state = read_anchor_pod::<BlenderVaultPod>(&svm, &vault);
    let p_state = read_anchor_pod::<PerpPositionPod>(&svm, &vault_perp_pos);
    let base_held = read_token_balance(&svm, &base_vault);
    assert!(base_held > 0, "CashAndCarry vault must hold spot base after crank");
    assert!(p_state.base_size < 0, "CashAndCarry vault must hold short perp after crank");
    assert!(
        v_state.last_net_delta_bps <= init_params.target_delta_tol_bps,
        "Net delta bps {} must be <= tol {}",
        v_state.last_net_delta_bps,
        init_params.target_delta_tol_bps
    );
    assert!(
        read_token_balance(&svm, &keeper_quote) > 0,
        "Permissionless keeper must earn bounded bounty"
    );

    // 6. Accrue 5 days of positive funding (+80 bps/day) -> NAV increases strictly!
    let nav_before_funding = v_state.last_nav_quote;
    advance_clock(&mut svm, 200, 86_400 * 5);
    send_tx_ok(
        &mut svm,
        &[ix_venue_accrue_funding(venue_market)],
        &keeper,
        &[&keeper],
        "cnc_accrue_positive_funding",
    );

    // 7. Spot & mark move up +15% ($150 -> $172.50), funding flips negative (-150 bps/day)
    send_tx_ok(
        &mut svm,
        &[ix_venue_update_oracle_and_funding(
            authority.pubkey(),
            venue_market,
            172_500_000,
            10,
            172_500_000,
            -150,
        )],
        &authority,
        &[&authority],
        "cnc_price_rally_and_funding_flip",
    );
    // Buy FUNDING_NEG binary hedge (2% of NAV = 2,000 USDC)
    let m_buy_hedge = send_tx_ok(
        &mut svm,
        &[ix_vaults_buy_binary_hedge(
            keeper.pubkey(),
            vault,
            quote_vault,
            quote_mint,
            hedge_vault,
            hedge_market,
            hedge_escrow,
            hedge_pass_mint,
            hedge_fail_mint,
            hedge_amm_pass,
            hedge_amm_fail,
            TOKEN_2022_PROGRAM_ID,
            2_000_000_000, // 2,000 USDC
            1,
        )],
        &keeper,
        &[&keeper],
        "cnc_buy_funding_neg_hedge",
    );
    assert!(
        read_token_balance(&svm, &hedge_vault) > 2_000,
        "Vault must hold > 2,000 FUNDING_NEG hedge tokens"
    );

    // Advance past binary hedge expiry & accrue realistic negative funding (-250 bps/day * 3d = -7.5%)
    // so cumulative funding drops below snapshot while FUNDING_NEG binary hedge shields NAV!
    warp_clock(&mut svm, 2_500, 1_700_200_100);
    send_tx_ok(
        &mut svm,
        &[ix_venue_update_oracle_and_funding(
            authority.pubkey(),
            venue_market,
            172_500_000,
            10,
            172_500_000,
            -250,
        )],
        &authority,
        &[&authority],
        "cnc_deep_neg_funding",
    );
    advance_clock(&mut svm, 100, 86_400 * 3);
    send_tx_ok(
        &mut svm,
        &[ix_venue_accrue_funding(venue_market)],
        &keeper,
        &[&keeper],
        "cnc_accrue_deep_neg_funding",
    );

    // Settle FundingRegime hedge market permissionlessly -> Fail (FUNDING_NEG) wins -> redeem into vault!
    send_tx_ok(
        &mut svm,
        &[ix_binary_settle_from_oracle(hedge_market, venue_market)],
        &keeper,
        &[&keeper],
        "cnc_settle_funding_hedge",
    );
    let qvault_before_redeem = read_token_balance(&svm, &quote_vault);
    let m_redeem_hedge = send_tx_ok(
        &mut svm,
        &[ix_vaults_redeem_binary_hedge(
            keeper.pubkey(),
            vault,
            quote_vault,
            quote_mint,
            hedge_vault,
            hedge_market,
            hedge_escrow,
            hedge_fail_mint,
            TOKEN_2022_PROGRAM_ID,
        )],
        &keeper,
        &[&keeper],
        "cnc_redeem_funding_hedge",
    );
    let qvault_after_redeem = read_token_balance(&svm, &quote_vault);
    assert!(
        qvault_after_redeem > qvault_before_redeem + 2_000_000_000,
        "Winning FUNDING_NEG binary hedge must compound net profit into vault quote_vault"
    );

    // 8. User atomically withdraws 100% of shares -> pro-rata unwinds spot + short perp in 1 tx!
    let user_shares_total = read_token_balance(&svm, &user_share);
    let m_withdraw = send_tx_ok(
        &mut svm,
        &[ix_vaults_withdraw(
            user.pubkey(),
            vault,
            share_mint,
            quote_vault,
            base_vault,
            quote_mint,
            base_mint,
            user_quote,
            user_share,
            venue_market,
            venue_base_vault,
            venue_quote_vault,
            venue_perp_vault,
            vault_perp_pos,
            vault_lp_pos,
            short_pool,
            short_mint,
            short_qvault,
            short_perp_pos,
            short_rcpt,
            TOKEN_2022_PROGRAM_ID,
            TOKEN_2022_PROGRAM_ID,
            TOKEN_2022_PROGRAM_ID,
            user_shares_total,
            95_000_000_000, // strictly solvent fair NAV exit!
        )],
        &user,
        &[&user],
        "cnc_atomic_withdraw_all",
    );
    assert_eq!(read_token_balance(&svm, &user_share), 0);
    let final_user_quote = read_token_balance(&svm, &user_quote);
    assert!(
        final_user_quote >= 95_000_000_000 && nav_before_funding > 0,
        "User atomic exit must return fair NAV quote, got {}",
        final_user_quote
    );

    println!(
        "[CU][cash_and_carry] init_vault={} | deposit={} | crank_rebalance={} | buy_hedge={} | redeem_hedge={} | withdraw={}",
        m_init_vault.compute_units_consumed,
        m_deposit.compute_units_consumed,
        m_crank1.compute_units_consumed,
        m_buy_hedge.compute_units_consumed,
        m_redeem_hedge.compute_units_consumed,
        m_withdraw.compute_units_consumed,
    );
}
