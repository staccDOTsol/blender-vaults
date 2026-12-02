//! LiteSVM 0.18 Multi-Program E2E Suite — Delta-Neutral Leveraged Short (`bSHORT-Lx`) x AMM LP
//!
//! Tests BOTH CPMM (`amm_mode = 0`, `w_b = 5000`) AND CLMM (`amm_mode = 1`, dynamic `w_b(P)`):
//!   1. Standalone composable Token-2022 `LeveragedShortPool` (`bSHORT-Lx`):
//!      `init_short_pool` -> `mint_short_receipt` -> price drift -> `crank_rebalance_short` -> `burn_short_receipt`
//!   2. Delta-Neutral CPMM LP Vault: deposit -> `crank_rebalance` (`f_LP = 2L/(2L+1)`) -> swap fees -> withdraw
//!   3. Delta-Neutral CLMM LP Vault: deposit -> `crank_rebalance` (`f_LP = L/(L+w_b(P))`) ->
//!      in-range price move -> dynamic `w_b(P)` rebalance -> breakout out of `[P_a, P_b]` ->
//!      `OUT_OF_RANGE` binary hedge settle/redeem -> CLMM recenter -> atomic pro-rata withdraw!

use blender_tests::ix::{
    ix_binary_init_market, ix_binary_seed_amm, ix_binary_settle_from_oracle,
    ix_vaults_burn_long_receipt, ix_vaults_burn_short_receipt, ix_vaults_buy_binary_hedge,
    ix_vaults_crank_rebalance, ix_vaults_crank_rebalance_long, ix_vaults_crank_rebalance_short,
    ix_vaults_deposit, ix_vaults_init_long_pool, ix_vaults_init_short_pool, ix_vaults_init_vault,
    ix_vaults_mint_long_receipt, ix_vaults_mint_short_receipt, ix_vaults_redeem_binary_hedge,
    ix_vaults_withdraw, ix_venue_bank_action, ix_venue_init_bank, ix_venue_init_bank_position,
    ix_venue_init_market, ix_venue_spot_swap, ix_venue_update_oracle_and_funding,
    InitVaultParamsWire,
};
use blender_tests::{
    advance_clock, compute_budget_limit_ix, create_mint, create_token_account, funded_keypair,
    mint_tokens, new_svm_with_all_programs, pda_binary_amm_fail, pda_binary_amm_pass,
    pda_binary_escrow, pda_binary_fail_mint, pda_binary_market, pda_binary_pass_mint,
    pda_long_mint, pda_long_pool, pda_long_qvault, pda_lp_position, pda_perp_position,
    pda_short_mint, pda_short_pool, pda_short_qvault, pda_vault, pda_vault_bvault,
    pda_vault_hedge, pda_vault_mint, pda_vault_qvault, pda_vault_short_rcpt, pda_venue_base_vault,
    pda_venue_market, pda_venue_perp_vault, pda_venue_quote_vault, read_anchor_pod,
    read_token_balance, send_tx_ok, warp_clock, BlenderVaultPod, LeveragedShortPoolPod,
    LpPositionPod, PerpPositionPod, PREDICT_PM_AMM_ID, TOKEN_2022_PROGRAM_ID,
};
use solana_signer::Signer;

#[test]
fn test_e2e_standalone_short_pool_and_delta_neutral_cpmm_and_clmm_lp_with_out_of_range_hedge() {
    let mut svm = new_svm_with_all_programs();
    warp_clock(&mut svm, 100, 1_700_000_000);

    let authority = funded_keypair(&mut svm, 40_000_000_000);
    let user = funded_keypair(&mut svm, 15_000_000_000);
    let trader = funded_keypair(&mut svm, 15_000_000_000);
    let keeper = funded_keypair(&mut svm, 15_000_000_000);
    let fee_recipient = funded_keypair(&mut svm, 1_000_000_000);

    // Token-2022 base (9 dec), cpmm_base (9 dec), and quote (6 dec)
    let base_mint = create_mint(
        &mut svm,
        &authority,
        &authority.pubkey(),
        9,
        TOKEN_2022_PROGRAM_ID,
    );
    let cpmm_base_mint = create_mint(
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
    let auth_cpmm_base = create_token_account(
        &mut svm,
        &authority,
        &cpmm_base_mint,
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
        1_000_000_000_000_000,
        TOKEN_2022_PROGRAM_ID,
    );
    mint_tokens(
        &mut svm,
        &authority,
        &cpmm_base_mint,
        &auth_cpmm_base,
        &authority,
        1_000_000_000_000_000,
        TOKEN_2022_PROGRAM_ID,
    );
    mint_tokens(
        &mut svm,
        &authority,
        &quote_mint,
        &auth_quote,
        &authority,
        300_000_000_000_000,
        TOKEN_2022_PROGRAM_ID,
    );

    // 1. Init CLMM VenueMarket ($150) + CPMM VenueMarket ($150), both with deep spot liquidity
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
            40, // +40 bps/day funding
            500,
            1_000,
            5,
            15, // 15 bps AMM LP swap fee
            1,  // CLMM
            500_000_000_000_000,
            75_000_000_000_000,
        )],
        &authority,
        &[&authority],
        "dnl_init_clmm_venue_market",
    );
    mint_tokens(
        &mut svm,
        &authority,
        &quote_mint,
        &venue_perp_vault,
        &authority,
        5_000_000_000_000,
        TOKEN_2022_PROGRAM_ID,
    );

    let (cpmm_venue_market, _) = pda_venue_market(&cpmm_base_mint, &quote_mint);
    let (cpmm_venue_base_vault, _) = pda_venue_base_vault(&cpmm_venue_market);
    let (cpmm_venue_quote_vault, _) = pda_venue_quote_vault(&cpmm_venue_market);
    let (cpmm_venue_perp_vault, _) = pda_venue_perp_vault(&cpmm_venue_market);

    send_tx_ok(
        &mut svm,
        &[ix_venue_init_market(
            authority.pubkey(),
            cpmm_base_mint,
            quote_mint,
            auth_cpmm_base,
            auth_quote,
            authority.pubkey(),
            TOKEN_2022_PROGRAM_ID,
            TOKEN_2022_PROGRAM_ID,
            150_000_000,
            150_000_000,
            40,
            500,
            1_000,
            5,
            15,
            0, // CPMM
            500_000_000_000_000,
            75_000_000_000_000,
        )],
        &authority,
        &[&authority],
        "dnl_init_cpmm_venue_market",
    );
    mint_tokens(
        &mut svm,
        &authority,
        &quote_mint,
        &cpmm_venue_perp_vault,
        &authority,
        5_000_000_000_000,
        TOKEN_2022_PROGRAM_ID,
    );

    // 2. Standalone Composable Tokenized Leveraged Short (`bSHORT-Lx`, 3x leverage)
    let pool_id = 10u64;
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
            30_000,  // 3x target
            100_000, // 10x hard max
            2_500,   // 0.25x drift trigger
            50,
            25,
            5,
            10,
            86_400 * 10,
            200,
        )],
        &authority,
        &[&authority],
        "dnl_init_short_pool",
    );

    let user_quote = create_token_account(
        &mut svm,
        &authority,
        &quote_mint,
        &user.pubkey(),
        TOKEN_2022_PROGRAM_ID,
    );
    let user_short_share = create_token_account(
        &mut svm,
        &authority,
        &short_mint,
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
    mint_tokens(
        &mut svm,
        &authority,
        &quote_mint,
        &user_quote,
        &authority,
        500_000_000_000, // 500k USDC
        TOKEN_2022_PROGRAM_ID,
    );

    // Mint 20k USDC of standalone bSHORT-3x receipt tokens
    let m_mint_short = send_tx_ok(
        &mut svm,
        &[ix_vaults_mint_short_receipt(
            user.pubkey(),
            short_pool,
            short_mint,
            short_qvault,
            quote_mint,
            user_quote,
            user_short_share,
            venue_market,
            short_perp_pos,
            venue_perp_vault,
            TOKEN_2022_PROGRAM_ID,
            TOKEN_2022_PROGRAM_ID,
            20_000_000_000,
            1,
        )],
        &user,
        &[&user],
        "standalone_mint_bshort_3x",
    );
    let short_shares = read_token_balance(&svm, &user_short_share);
    assert!(short_shares > 0);
    let sp = read_anchor_pod::<LeveragedShortPoolPod>(&svm, &short_pool);
    let spp = read_anchor_pod::<PerpPositionPod>(&svm, &short_perp_pos);
    assert!(spp.base_size < 0, "bSHORT-3x pool must hold live short perp");
    assert_eq!(sp.total_shares, short_shares);

    // Price drops -10% ($150 -> $135): short earns PnL, actual leverage drops below 2.75x -> keeper cranks!
    advance_clock(&mut svm, 30, 30);
    send_tx_ok(
        &mut svm,
        &[ix_venue_update_oracle_and_funding(
            authority.pubkey(),
            venue_market,
            135_000_000,
            10,
            135_000_000,
            40,
        )],
        &authority,
        &[&authority],
        "short_pool_price_drop_135",
    );
    send_tx_ok(
        &mut svm,
        &[ix_vaults_crank_rebalance_short(
            keeper.pubkey(),
            keeper_quote,
            short_pool,
            short_qvault,
            quote_mint,
            venue_market,
            short_perp_pos,
            venue_perp_vault,
            TOKEN_2022_PROGRAM_ID,
        )],
        &keeper,
        &[&keeper],
        "standalone_crank_rebalance_short",
    );

    // User burns standalone bSHORT-3x receipt at profit!
    let user_q_pre = read_token_balance(&svm, &user_quote);
    send_tx_ok(
        &mut svm,
        &[ix_vaults_burn_short_receipt(
            user.pubkey(),
            short_pool,
            short_mint,
            short_qvault,
            quote_mint,
            user_quote,
            user_short_share,
            venue_market,
            short_perp_pos,
            venue_perp_vault,
            TOKEN_2022_PROGRAM_ID,
            TOKEN_2022_PROGRAM_ID,
            short_shares,
            20_000_000_000, // profitable short exit!
        )],
        &user,
        &[&user],
        "standalone_burn_bshort_3x",
    );
    assert!(
        read_token_balance(&svm, &user_quote) > user_q_pre + 20_000_000_000,
        "Short receipt burn after -10% drop must yield positive PnL"
    );

    // Restore spot price to $150.00 for Delta-Neutral LP vaults
    send_tx_ok(
        &mut svm,
        &[ix_venue_update_oracle_and_funding(
            authority.pubkey(),
            venue_market,
            150_000_000,
            10,
            150_000_000,
            40,
        )],
        &authority,
        &[&authority],
        "restore_oracle_150",
    );

    // 3. Init PriceRangeBound binary hedge market (IN_RANGE [$135, $165] vs OUT_OF_RANGE)
    let hedge_id = 2002u64;
    let (hedge_market, _) = pda_binary_market(hedge_id);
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
            hedge_id,
            1, // PredicateKind::PriceRangeBound
            2, // GaussianPmAmm
            1_000_000,
            2_000,
            4_000,
            1_700_100_000,
            135_000_000, // $135
            165_000_000, // $165
            20,
            PREDICT_PM_AMM_ID,
        )],
        &authority,
        &[&authority],
        "dnl_init_range_hedge_market",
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
            500_000_000_000,
            6_000, // 60% in-range, 40% out-of-range
        )],
        &authority,
        &[&authority],
        "dnl_seed_range_hedge_amm",
    );

    // 4. Test CPMM Delta-Neutral LP Vault (`amm_mode = 0`, `w_b = 5000`, `f_LP = 6/7 = 85.71%`)
    let cpmm_pool_id = 11u64;
    let (cpmm_short_pool, _) = pda_short_pool(&quote_mint, &cpmm_base_mint, cpmm_pool_id);
    let (cpmm_short_mint, _) = pda_short_mint(&cpmm_short_pool);
    let (cpmm_short_qvault, _) = pda_short_qvault(&cpmm_short_pool);
    let (cpmm_short_perp_pos, _) = pda_perp_position(&cpmm_venue_market, &cpmm_short_pool);
    send_tx_ok(
        &mut svm,
        &[ix_vaults_init_short_pool(
            authority.pubkey(),
            cpmm_venue_market,
            quote_mint,
            cpmm_base_mint,
            TOKEN_2022_PROGRAM_ID,
            TOKEN_2022_PROGRAM_ID,
            cpmm_pool_id,
            0,
            30_000,
            100_000,
            2_500,
            50,
            25,
            5,
            10,
            86_400 * 10,
            200,
        )],
        &authority,
        &[&authority],
        "dnl_init_cpmm_short_pool",
    );

    let cpmm_vault_id = 20u64;
    let (cpmm_vault, _) = pda_vault(&quote_mint, &cpmm_base_mint, cpmm_vault_id);
    let (cpmm_share_mint, _) = pda_vault_mint(&cpmm_vault);
    let (cpmm_qvault, _) = pda_vault_qvault(&cpmm_vault);
    let (cpmm_bvault, _) = pda_vault_bvault(&cpmm_vault);
    let (cpmm_short_rcpt, _) = pda_vault_short_rcpt(&cpmm_vault);
    let (cpmm_perp_pos, _) = pda_perp_position(&cpmm_venue_market, &cpmm_vault);
    let (cpmm_lp_pos, _) = pda_lp_position(&cpmm_venue_market, &cpmm_vault);

    let base_params = InitVaultParamsWire {
        vault_id: cpmm_vault_id,
        strategy_kind: 1, // DeltaNeutralLp
        amm_mode: 0,      // CPMM
        venue_kind: 0,
        funding_mode: 0,
        hard_max_leverage_bps: 100_000,
        target_leverage_bps: 30_000, // 3x
        max_leverage_drift_bps: 5_000,
        funding_exit_bps_per_day: -50,
        funding_enter_bps_per_day: 10,
        max_oracle_staleness_secs: 86_400 * 10,
        min_rebalance_interval_secs: 10,
        hard_max_rebalance_slippage_bps: 50,
        hard_max_keeper_bounty_bps: 25,
        hard_max_hedge_budget_bps: 1_000,
        reserve_buffer_bps: 500,
        max_delta_drift_bps: 150,
        target_delta_tol_bps: 100,
        idle_drift_bps: 500,
        clmm_range_width_bps: 1_000, // +/- 10%
        perf_fee_bps: 1_000,
        mgmt_fee_bps: 100,
        withdraw_fee_bps: 0,
        keeper_bounty_bps: 5,
        hedge_budget_bps: 500,
        max_oracle_conf_bps: 200,
        max_mark_deviation_bps: 300,
    };

    send_tx_ok(
        &mut svm,
        &[ix_vaults_init_vault(
            authority.pubkey(),
            fee_recipient.pubkey(),
            cpmm_venue_market,
            quote_mint,
            cpmm_base_mint,
            cpmm_short_pool,
            hedge_market,
            TOKEN_2022_PROGRAM_ID,
            TOKEN_2022_PROGRAM_ID,
            TOKEN_2022_PROGRAM_ID,
            base_params,
        )],
        &authority,
        &[&authority],
        "dnl_init_cpmm_vault",
    );

    let user_cpmm_share = create_token_account(
        &mut svm,
        &authority,
        &cpmm_share_mint,
        &user.pubkey(),
        TOKEN_2022_PROGRAM_ID,
    );
    send_tx_ok(
        &mut svm,
        &[ix_vaults_deposit(
            user.pubkey(),
            cpmm_vault,
            cpmm_share_mint,
            cpmm_qvault,
            cpmm_bvault,
            quote_mint,
            user_quote,
            user_cpmm_share,
            cpmm_venue_market,
            cpmm_perp_pos,
            cpmm_lp_pos,
            cpmm_short_pool,
            cpmm_short_rcpt,
            TOKEN_2022_PROGRAM_ID,
            TOKEN_2022_PROGRAM_ID,
            50_000_000_000, // 50k USDC
            1,
        )],
        &user,
        &[&user],
        "dnl_cpmm_deposit",
    );

    advance_clock(&mut svm, 30, 30);
    let m_cpmm_crank = send_tx_ok(
        &mut svm,
        &[ix_vaults_crank_rebalance(
            keeper.pubkey(),
            keeper_quote,
            cpmm_vault,
            cpmm_qvault,
            cpmm_bvault,
            quote_mint,
            cpmm_base_mint,
            cpmm_venue_market,
            cpmm_venue_base_vault,
            cpmm_venue_quote_vault,
            cpmm_venue_perp_vault,
            cpmm_perp_pos,
            cpmm_lp_pos,
            cpmm_short_pool,
            cpmm_short_mint,
            cpmm_short_qvault,
            cpmm_short_perp_pos,
            cpmm_short_rcpt,
            TOKEN_2022_PROGRAM_ID,
            TOKEN_2022_PROGRAM_ID,
            TOKEN_2022_PROGRAM_ID,
        )],
        &keeper,
        &[&keeper],
        "dnl_cpmm_crank",
    );

    let cv = read_anchor_pod::<BlenderVaultPod>(&svm, &cpmm_vault);
    let clp = read_anchor_pod::<LpPositionPod>(&svm, &cpmm_lp_pos);
    assert_eq!(cv.last_wb_bps, 5_000, "CPMM w_b must be exact 5000 bps");
    assert_eq!(cv.last_f_lp_bps, 8_571, "3x CPMM f_LP must be 8571 bps");
    assert_eq!(cv.last_f_perp_bps, 1_429, "3x CPMM f_perp must be 1429 bps");
    assert!(clp.liquidity() > 0, "CPMM vault must deploy live LP liquidity");
    assert!(
        read_token_balance(&svm, &cpmm_short_rcpt) > 0,
        "CPMM vault must hold composable bSHORT-3x receipt tokens"
    );
    assert!(cv.last_net_delta_bps <= base_params.target_delta_tol_bps);

    // 5. Test CLMM Delta-Neutral LP Vault (`amm_mode = 1`, dynamic `w_b(P)` + `OUT_OF_RANGE` hedge + recenter!)
    let clmm_vault_id = 21u64;
    let (clmm_vault, _) = pda_vault(&quote_mint, &base_mint, clmm_vault_id);
    let (clmm_share_mint, _) = pda_vault_mint(&clmm_vault);
    let (clmm_qvault, _) = pda_vault_qvault(&clmm_vault);
    let (clmm_bvault, _) = pda_vault_bvault(&clmm_vault);
    let (clmm_short_rcpt, _) = pda_vault_short_rcpt(&clmm_vault);
    let (clmm_hedge_vault, _) = pda_vault_hedge(&clmm_vault, &hedge_market);
    let (clmm_perp_pos, _) = pda_perp_position(&venue_market, &clmm_vault);
    let (clmm_lp_pos, _) = pda_lp_position(&venue_market, &clmm_vault);

    let mut clmm_params = base_params;
    clmm_params.vault_id = clmm_vault_id;
    clmm_params.amm_mode = 1; // CLMM
    clmm_params.funding_mode = 2; // BinaryHedged

    send_tx_ok(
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
            clmm_params,
        )],
        &authority,
        &[&authority],
        "dnl_init_clmm_vault",
    );

    let user_clmm_share = create_token_account(
        &mut svm,
        &authority,
        &clmm_share_mint,
        &user.pubkey(),
        TOKEN_2022_PROGRAM_ID,
    );
    send_tx_ok(
        &mut svm,
        &[ix_vaults_deposit(
            user.pubkey(),
            clmm_vault,
            clmm_share_mint,
            clmm_qvault,
            clmm_bvault,
            quote_mint,
            user_quote,
            user_clmm_share,
            venue_market,
            clmm_perp_pos,
            clmm_lp_pos,
            short_pool,
            clmm_short_rcpt,
            TOKEN_2022_PROGRAM_ID,
            TOKEN_2022_PROGRAM_ID,
            100_000_000_000, // 100k USDC
            1,
        )],
        &user,
        &[&user],
        "dnl_clmm_deposit_100k",
    );

    advance_clock(&mut svm, 30, 30);
    let m_clmm_crank1 = send_tx_ok(
        &mut svm,
        &[
            compute_budget_limit_ix(600_000),
            ix_vaults_crank_rebalance(
                keeper.pubkey(),
                keeper_quote,
                clmm_vault,
                clmm_qvault,
                clmm_bvault,
                quote_mint,
                base_mint,
                venue_market,
                venue_base_vault,
                venue_quote_vault,
                venue_perp_vault,
                clmm_perp_pos,
                clmm_lp_pos,
                short_pool,
                short_mint,
                short_qvault,
                short_perp_pos,
                clmm_short_rcpt,
                TOKEN_2022_PROGRAM_ID,
                TOKEN_2022_PROGRAM_ID,
                TOKEN_2022_PROGRAM_ID,
            ),
        ],
        &keeper,
        &[&keeper],
        "dnl_clmm_crank_deploy",
    );

    let clmm_v1 = read_anchor_pod::<BlenderVaultPod>(&svm, &clmm_vault);
    let clmm_lp1 = read_anchor_pod::<LpPositionPod>(&svm, &clmm_lp_pos);
    assert!(clmm_lp1.liquidity() > 0);
    assert!(read_token_balance(&svm, &clmm_short_rcpt) > 0);
    assert!(clmm_v1.last_net_delta_bps <= clmm_params.target_delta_tol_bps);

    // External trader executes spot swap generating LP fee growth
    let trader_base = create_token_account(
        &mut svm,
        &authority,
        &base_mint,
        &trader.pubkey(),
        TOKEN_2022_PROGRAM_ID,
    );
    let trader_quote = create_token_account(
        &mut svm,
        &authority,
        &quote_mint,
        &trader.pubkey(),
        TOKEN_2022_PROGRAM_ID,
    );
    mint_tokens(
        &mut svm,
        &authority,
        &quote_mint,
        &trader_quote,
        &authority,
        20_000_000_000,
        TOKEN_2022_PROGRAM_ID,
    );
    send_tx_ok(
        &mut svm,
        &[ix_venue_spot_swap(
            trader.pubkey(),
            venue_market,
            venue_base_vault,
            venue_quote_vault,
            trader_base,
            trader_quote,
            base_mint,
            quote_mint,
            TOKEN_2022_PROGRAM_ID,
            TOKEN_2022_PROGRAM_ID,
            10_000_000_000, // 10k USDC swap
            false,
            1,
        )],
        &trader,
        &[&trader],
        "dnl_external_trader_swap_fees",
    );

    // Vault purchases OUT_OF_RANGE IL tail hedge before price breakout!
    send_tx_ok(
        &mut svm,
        &[ix_vaults_buy_binary_hedge(
            keeper.pubkey(),
            clmm_vault,
            clmm_qvault,
            quote_mint,
            clmm_hedge_vault,
            hedge_market,
            hedge_escrow,
            hedge_pass_mint,
            hedge_fail_mint,
            hedge_amm_pass,
            hedge_amm_fail,
            TOKEN_2022_PROGRAM_ID,
            2_500_000_000, // 2,500 USDC OUT_OF_RANGE hedge
            1,
        )],
        &keeper,
        &[&keeper],
        "dnl_clmm_buy_out_of_range_hedge",
    );
    assert!(read_token_balance(&svm, &clmm_hedge_vault) > 2_500);

    // Price moves up inside range ($150 -> $158) -> dynamic w_b(P) shifts lower -> keeper rebalances!
    advance_clock(&mut svm, 40, 40);
    send_tx_ok(
        &mut svm,
        &[ix_venue_update_oracle_and_funding(
            authority.pubkey(),
            venue_market,
            158_000_000,
            10,
            158_000_000,
            40,
        )],
        &authority,
        &[&authority],
        "dnl_in_range_move_158",
    );
    send_tx_ok(
        &mut svm,
        &[
            compute_budget_limit_ix(600_000),
            ix_vaults_crank_rebalance(
                keeper.pubkey(),
                keeper_quote,
                clmm_vault,
                clmm_qvault,
                clmm_bvault,
                quote_mint,
                base_mint,
                venue_market,
                venue_base_vault,
                venue_quote_vault,
                venue_perp_vault,
                clmm_perp_pos,
                clmm_lp_pos,
                short_pool,
                short_mint,
                short_qvault,
                short_perp_pos,
                clmm_short_rcpt,
                TOKEN_2022_PROGRAM_ID,
                TOKEN_2022_PROGRAM_ID,
                TOKEN_2022_PROGRAM_ID,
            ),
        ],
        &keeper,
        &[&keeper],
        "dnl_clmm_dynamic_wb_rebalance",
    );
    let clmm_v2 = read_anchor_pod::<BlenderVaultPod>(&svm, &clmm_vault);
    assert!(
        clmm_v2.last_wb_bps < clmm_v1.last_wb_bps,
        "As price rises in CLMM range, w_b(P) must strictly decrease ({} < {})",
        clmm_v2.last_wb_bps,
        clmm_v1.last_wb_bps
    );

    // Price breaks OUT OF RANGE ($180 > $165) -> hedge pays off + keeper recenters CLMM bounds!
    warp_clock(&mut svm, 2_200, 1_700_100_100);
    send_tx_ok(
        &mut svm,
        &[ix_venue_update_oracle_and_funding(
            authority.pubkey(),
            venue_market,
            180_000_000,
            10,
            180_000_000,
            40,
        )],
        &authority,
        &[&authority],
        "dnl_breakout_180",
    );
    send_tx_ok(
        &mut svm,
        &[ix_binary_settle_from_oracle(hedge_market, venue_market)],
        &keeper,
        &[&keeper],
        "dnl_settle_out_of_range",
    );
    let q_before_hedge = read_token_balance(&svm, &clmm_qvault);
    send_tx_ok(
        &mut svm,
        &[ix_vaults_redeem_binary_hedge(
            keeper.pubkey(),
            clmm_vault,
            clmm_qvault,
            quote_mint,
            clmm_hedge_vault,
            hedge_market,
            hedge_escrow,
            hedge_fail_mint,
            TOKEN_2022_PROGRAM_ID,
        )],
        &keeper,
        &[&keeper],
        "dnl_redeem_out_of_range_hedge",
    );
    assert!(
        read_token_balance(&svm, &clmm_qvault) > q_before_hedge + 2_500_000_000,
        "OUT_OF_RANGE hedge payout must exceed premium paid"
    );

    // Keeper cranks CLMM recenter around $180
    advance_clock(&mut svm, 30, 30);
    let old_upper = clmm_lp1.sqrt_upper();
    send_tx_ok(
        &mut svm,
        &[
            compute_budget_limit_ix(600_000),
            ix_vaults_crank_rebalance(
                keeper.pubkey(),
                keeper_quote,
                clmm_vault,
                clmm_qvault,
                clmm_bvault,
                quote_mint,
                base_mint,
                venue_market,
                venue_base_vault,
                venue_quote_vault,
                venue_perp_vault,
                clmm_perp_pos,
                clmm_lp_pos,
                short_pool,
                short_mint,
                short_qvault,
                short_perp_pos,
                clmm_short_rcpt,
                TOKEN_2022_PROGRAM_ID,
                TOKEN_2022_PROGRAM_ID,
                TOKEN_2022_PROGRAM_ID,
            ),
        ],
        &keeper,
        &[&keeper],
        "dnl_clmm_recenter_around_180",
    );
    let clmm_lp_recentered = read_anchor_pod::<LpPositionPod>(&svm, &clmm_lp_pos);
    assert!(
        clmm_lp_recentered.sqrt_upper() > old_upper,
        "CLMM range must recenter upward after $180 breakout"
    );

    // 6. Atomic pro-rata withdrawal of 100% shares from CLMM vault (unwinds LP + bSHORT-3x in 1 tx)
    let total_clmm_shares = read_token_balance(&svm, &user_clmm_share);
    let user_q_before_exit = read_token_balance(&svm, &user_quote);
    let m_clmm_withdraw = send_tx_ok(
        &mut svm,
        &[
            compute_budget_limit_ix(600_000),
            ix_vaults_withdraw(
                user.pubkey(),
                clmm_vault,
                clmm_share_mint,
                clmm_qvault,
                clmm_bvault,
                quote_mint,
                base_mint,
                user_quote,
                user_clmm_share,
                venue_market,
                venue_base_vault,
                venue_quote_vault,
                venue_perp_vault,
                clmm_perp_pos,
                clmm_lp_pos,
                short_pool,
                short_mint,
                short_qvault,
                short_perp_pos,
                clmm_short_rcpt,
                TOKEN_2022_PROGRAM_ID,
                TOKEN_2022_PROGRAM_ID,
                TOKEN_2022_PROGRAM_ID,
                total_clmm_shares,
                90_000_000_000,
            ),
        ],
        &user,
        &[&user],
        "dnl_clmm_atomic_withdraw",
    );
    assert_eq!(read_token_balance(&svm, &user_clmm_share), 0);
    assert!(read_token_balance(&svm, &user_quote) >= user_q_before_exit + 90_000_000_000);

    println!(
        "[CU][delta_neutral_lp] mint_bshort={} | crank_cpmm={} | crank_clmm={} | withdraw_clmm={}",
        m_mint_short.compute_units_consumed,
        m_cpmm_crank.compute_units_consumed,
        m_clmm_crank1.compute_units_consumed,
        m_clmm_withdraw.compute_units_consumed,
    );
}

#[test]
fn test_e2e_permissionless_blong_lx_and_venue_bank_lifecycle() {
    let mut svm = new_svm_with_all_programs();
    warp_clock(&mut svm, 100, 1_700_000_000);

    let anyone = funded_keypair(&mut svm, 30_000_000_000);
    let user = funded_keypair(&mut svm, 15_000_000_000);
    let keeper = funded_keypair(&mut svm, 10_000_000_000);

    // Arbitrary permissionless Token-2022 pair (8-dec base, 6-dec quote)
    let base_mint = create_mint(&mut svm, &anyone, &anyone.pubkey(), 8, TOKEN_2022_PROGRAM_ID);
    let quote_mint = create_mint(&mut svm, &anyone, &anyone.pubkey(), 6, TOKEN_2022_PROGRAM_ID);

    let any_base = create_token_account(
        &mut svm,
        &anyone,
        &base_mint,
        &anyone.pubkey(),
        TOKEN_2022_PROGRAM_ID,
    );
    let any_quote = create_token_account(
        &mut svm,
        &anyone,
        &quote_mint,
        &anyone.pubkey(),
        TOKEN_2022_PROGRAM_ID,
    );
    mint_tokens(
        &mut svm,
        &anyone,
        &base_mint,
        &any_base,
        &anyone,
        10_000_000_000_000,
        TOKEN_2022_PROGRAM_ID,
    );
    mint_tokens(
        &mut svm,
        &anyone,
        &quote_mint,
        &any_quote,
        &anyone,
        50_000_000_000_000,
        TOKEN_2022_PROGRAM_ID,
    );

    let (venue_market, _) = pda_venue_market(&base_mint, &quote_mint);
    let (venue_perp_vault, _) = pda_venue_perp_vault(&venue_market);
    send_tx_ok(
        &mut svm,
        &[ix_venue_init_market(
            anyone.pubkey(),
            base_mint,
            quote_mint,
            any_base,
            any_quote,
            anyone.pubkey(),
            TOKEN_2022_PROGRAM_ID,
            TOKEN_2022_PROGRAM_ID,
            150_000_000,
            150_000_000,
            -40, // negative funding: longs earn!
            500,
            1_000,
            5,
            10,
            0,
            5_000_000_000_000,
            7_500_000_000_000,
        )],
        &anyone,
        &[&anyone],
        "blong_init_venue",
    );
    mint_tokens(
        &mut svm,
        &anyone,
        &quote_mint,
        &venue_perp_vault,
        &anyone,
        5_000_000_000_000,
        TOKEN_2022_PROGRAM_ID,
    );

    // 1. Permissionless Any-Mint Lending Bank (`VenueBank` ix 13..18): init -> deposit -> borrow -> repay -> withdraw
    let m_init_bank = send_tx_ok(
        &mut svm,
        &[ix_venue_init_bank(
            anyone.pubkey(),
            base_mint,
            TOKEN_2022_PROGRAM_ID,
            200,   // 2% base APR
            1_000, // 10% slope
            9_000, // 90% max util
            8_000, // 80% LTV collateral weight
        )],
        &anyone,
        &[&anyone],
        "bank_init_permissionless",
    );
    send_tx_ok(
        &mut svm,
        &[ix_venue_init_bank_position(
            anyone.pubkey(),
            anyone.pubkey(),
            base_mint,
        )],
        &anyone,
        &[&anyone],
        "bank_init_pos_anyone",
    );
    let m_bank_dep = send_tx_ok(
        &mut svm,
        &[ix_venue_bank_action(
            14, // deposit_bank
            anyone.pubkey(),
            base_mint,
            any_base,
            TOKEN_2022_PROGRAM_ID,
            1_000_000_000, // 10 base
        )],
        &anyone,
        &[&anyone],
        "bank_deposit",
    );
    let m_bank_bor = send_tx_ok(
        &mut svm,
        &[ix_venue_bank_action(
            15, // borrow_bank (self-collateralized within 80% LTV!)
            anyone.pubkey(),
            base_mint,
            any_base,
            TOKEN_2022_PROGRAM_ID,
            500_000_000, // 5 base
        )],
        &anyone,
        &[&anyone],
        "bank_borrow",
    );
    send_tx_ok(
        &mut svm,
        &[ix_venue_bank_action(
            16, // repay_bank
            anyone.pubkey(),
            base_mint,
            any_base,
            TOKEN_2022_PROGRAM_ID,
            500_000_000,
        )],
        &anyone,
        &[&anyone],
        "bank_repay",
    );
    send_tx_ok(
        &mut svm,
        &[ix_venue_bank_action(
            17, // withdraw_bank
            anyone.pubkey(),
            base_mint,
            any_base,
            TOKEN_2022_PROGRAM_ID,
            1_000_000_000,
        )],
        &anyone,
        &[&anyone],
        "bank_withdraw",
    );

    // 2. Permissionless Tokenized Levered LONG (`bLONG-Lx`, ix 13..16)
    let pool_id = 77u64;
    let (long_pool, _) = pda_long_pool(&quote_mint, &base_mint, pool_id);
    let (long_mint, _) = pda_long_mint(&long_pool);
    let (long_qvault, _) = pda_long_qvault(&long_pool);
    let (long_perp_pos, _) = pda_perp_position(&venue_market, &long_pool);

    send_tx_ok(
        &mut svm,
        &[ix_vaults_init_long_pool(
            anyone.pubkey(),
            venue_market,
            quote_mint,
            base_mint,
            TOKEN_2022_PROGRAM_ID,
            TOKEN_2022_PROGRAM_ID,
            pool_id,
            0,
            30_000, // 3x long
            100_000,
            2_500,
            50,
            25,
            5,
            10,
            86_400 * 10,
            200,
        )],
        &anyone,
        &[&anyone],
        "blong_init_pool",
    );

    let user_quote = create_token_account(
        &mut svm,
        &anyone,
        &quote_mint,
        &user.pubkey(),
        TOKEN_2022_PROGRAM_ID,
    );
    let user_long_share = create_token_account(
        &mut svm,
        &anyone,
        &long_mint,
        &user.pubkey(),
        TOKEN_2022_PROGRAM_ID,
    );
    let keeper_quote = create_token_account(
        &mut svm,
        &anyone,
        &quote_mint,
        &keeper.pubkey(),
        TOKEN_2022_PROGRAM_ID,
    );
    mint_tokens(
        &mut svm,
        &anyone,
        &quote_mint,
        &user_quote,
        &anyone,
        50_000_000_000,
        TOKEN_2022_PROGRAM_ID,
    );

    let m_mint_long = send_tx_ok(
        &mut svm,
        &[ix_vaults_mint_long_receipt(
            user.pubkey(),
            long_pool,
            long_mint,
            long_qvault,
            quote_mint,
            user_quote,
            user_long_share,
            venue_market,
            long_perp_pos,
            venue_perp_vault,
            TOKEN_2022_PROGRAM_ID,
            TOKEN_2022_PROGRAM_ID,
            20_000_000_000,
            1,
        )],
        &user,
        &[&user],
        "blong_mint_3x",
    );
    let lpp = read_anchor_pod::<PerpPositionPod>(&svm, &long_perp_pos);
    assert!(lpp.base_size > 0, "bLONG-3x pool MUST open positive LONG perp");
    let long_shares = read_token_balance(&svm, &user_long_share);

    // Price rallies +10% ($150 -> $165): long earns ~30% PnL, leverage drops -> keeper rebalances!
    advance_clock(&mut svm, 30, 30);
    send_tx_ok(
        &mut svm,
        &[ix_venue_update_oracle_and_funding(
            anyone.pubkey(),
            venue_market,
            165_000_000,
            10,
            165_000_000,
            -40,
        )],
        &anyone,
        &[&anyone],
        "blong_rally_165",
    );
    let m_crank_long = send_tx_ok(
        &mut svm,
        &[ix_vaults_crank_rebalance_long(
            keeper.pubkey(),
            keeper_quote,
            long_pool,
            long_qvault,
            quote_mint,
            venue_market,
            long_perp_pos,
            venue_perp_vault,
            TOKEN_2022_PROGRAM_ID,
        )],
        &keeper,
        &[&keeper],
        "blong_crank_rebalance",
    );

    let user_q_pre = read_token_balance(&svm, &user_quote);
    let m_burn_long = send_tx_ok(
        &mut svm,
        &[ix_vaults_burn_long_receipt(
            user.pubkey(),
            long_pool,
            long_mint,
            long_qvault,
            quote_mint,
            user_quote,
            user_long_share,
            venue_market,
            long_perp_pos,
            venue_perp_vault,
            TOKEN_2022_PROGRAM_ID,
            TOKEN_2022_PROGRAM_ID,
            long_shares,
            20_000_000_000,
        )],
        &user,
        &[&user],
        "blong_burn_3x",
    );
    assert!(
        read_token_balance(&svm, &user_quote) > user_q_pre + 20_000_000_000,
        "bLONG-3x burn after +10% rally must yield positive PnL"
    );

    println!(
        "[CU][blong_and_bank] init_bank={} | deposit_bank={} | borrow_bank={} | mint_blong={} | crank_blong={} | burn_blong={}",
        m_init_bank.compute_units_consumed,
        m_bank_dep.compute_units_consumed,
        m_bank_bor.compute_units_consumed,
        m_mint_long.compute_units_consumed,
        m_crank_long.compute_units_consumed,
        m_burn_long.compute_units_consumed,
    );
}
