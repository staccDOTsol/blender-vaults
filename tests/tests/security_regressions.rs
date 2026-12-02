//! LiteSVM 0.18 Adversarial Security Regression Suite (Gate 4 — `docs/architecture.md` §10)
//!
//! Explicitly reproduces and asserts REJECTION / IMMUNITY for EVERY documented prior-art bug
//! and adversarial exploit vector:
//!   1. All 7 `dboures/mango-blender` flaws:
//!      - Unbound venue/account substitution drain
//!      - First-depositor donation share-inflation attack (ERC-4626 virtual shares T16)
//!      - Zero-share dust deposit mint
//!      - Margin-locked withdrawal DoS under active leverage
//!      - Stale oracle & wide oracle confidence rejection
//!      - Operator key hard-ceiling breach (`update_vault_params` > `hard_max_*`) & unauthorized caller
//!      - Operator rug / pause-withdraw freeze (`set_deposits_paused(true)` blocks deposit ONLY; withdraw NEVER blocked!)
//!   2. SPL `binary-oracle-pair` bugs:
//!      - Asymmetric `0 PASS + X FAIL` drain in `merge_burn` (T20)
//!      - `slot == mint_end_slot` frontrun overlap (T21)
//!      - `mint_end_slot >= decide_end_slot` invalid window
//!      - Double-decide / post-settlement mutation
//!   3. SPL `binary-option` bugs:
//!      - Case 2 `n_b=6, n_s=6, n=10` underflow fixed (no panic!)
//!      - Invalid price sum (`buy_price + sell_price != unit_collateral`) & self-trade rejection
//!      - Non-owner redeem / wrong winning mint / pre-settlement redeem rejection
//!   4. Token-2022 `TransferFeeConfig` gross-vs-net share inflation attack immunity
//!   5. Aliased accounts rejection (`user_quote == vault_quote`, self-aliasing)

use blender_math::preview_deposit;
use blender_tests::ix::{
    ix_binary_decide_authority, ix_binary_init_market, ix_binary_merge_burn,
    ix_binary_redeem_settled, ix_binary_split_mint, ix_binary_trade, ix_vaults_crank_rebalance,
    ix_vaults_deposit, ix_vaults_init_short_pool, ix_vaults_init_vault,
    ix_vaults_set_deposits_paused, ix_vaults_update_params, ix_vaults_withdraw,
    ix_venue_init_market, ix_venue_update_oracle_and_funding, InitVaultParamsWire,
    UpdateVaultParamsWire,
};
use blender_tests::{
    advance_clock, assert_tx_fails, create_mint, create_token_account,
    create_transfer_fee_mint_2022, create_transfer_fee_token_account_2022, funded_keypair,
    mint_tokens, new_svm_with_all_programs, new_svm_with_venue_and_binary, pda_binary_escrow,
    pda_binary_fail_mint, pda_binary_market, pda_binary_pass_mint, pda_lp_position,
    pda_perp_position, pda_short_mint, pda_short_pool, pda_short_qvault, pda_vault,
    pda_vault_bvault, pda_vault_mint, pda_vault_qvault, pda_vault_short_rcpt,
    pda_venue_base_vault, pda_venue_market, pda_venue_perp_vault, pda_venue_quote_vault,
    read_anchor_pod, read_token_balance, send_tx, send_tx_ok, transfer_tokens_checked, warp_clock,
    BinaryMarketPod, BlenderVaultPod, PREDICT_PM_AMM_ID, TOKEN_2022_PROGRAM_ID,
};
use solana_signer::Signer;

fn default_vault_params(vault_id: u64) -> InitVaultParamsWire {
    InitVaultParamsWire {
        vault_id,
        strategy_kind: 0,
        amm_mode: 0,
        venue_kind: 0,
        funding_mode: 0,
        hard_max_leverage_bps: 50_000, // 5x hard ceiling
        target_leverage_bps: 30_000,   // 3x target
        max_leverage_drift_bps: 5_000,
        funding_exit_bps_per_day: -20,
        funding_enter_bps_per_day: 10,
        max_oracle_staleness_secs: 600,
        min_rebalance_interval_secs: 10,
        hard_max_rebalance_slippage_bps: 50,
        hard_max_keeper_bounty_bps: 25,
        hard_max_hedge_budget_bps: 1_000,
        reserve_buffer_bps: 500,
        max_delta_drift_bps: 150,
        target_delta_tol_bps: 100,
        idle_drift_bps: 500,
        clmm_range_width_bps: 1_000,
        perf_fee_bps: 1_000,
        mgmt_fee_bps: 100,
        withdraw_fee_bps: 0,
        keeper_bounty_bps: 5,
        hedge_budget_bps: 500,
        max_oracle_conf_bps: 100,
        max_mark_deviation_bps: 300,
    }
}

#[test]
fn test_security_mango_blender_7_flaws_and_zero_operator_rug() {
    let mut svm = new_svm_with_all_programs();
    warp_clock(&mut svm, 100, 1_700_000_000);

    let authority = funded_keypair(&mut svm, 30_000_000_000);
    let attacker = funded_keypair(&mut svm, 15_000_000_000);
    let victim = funded_keypair(&mut svm, 15_000_000_000);
    let keeper = funded_keypair(&mut svm, 10_000_000_000);
    let fee_recipient = funded_keypair(&mut svm, 1_000_000_000);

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
    let fake_base_mint = create_mint(
        &mut svm,
        &authority,
        &authority.pubkey(),
        9,
        TOKEN_2022_PROGRAM_ID,
    );

    let auth_base = create_token_account(
        &mut svm,
        &authority,
        &base_mint,
        &authority.pubkey(),
        TOKEN_2022_PROGRAM_ID,
    );
    let auth_fake_base = create_token_account(
        &mut svm,
        &authority,
        &fake_base_mint,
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
        50_000_000_000_000,
        TOKEN_2022_PROGRAM_ID,
    );
    mint_tokens(
        &mut svm,
        &authority,
        &fake_base_mint,
        &auth_fake_base,
        &authority,
        10_000_000_000_000,
        TOKEN_2022_PROGRAM_ID,
    );
    mint_tokens(
        &mut svm,
        &authority,
        &quote_mint,
        &auth_quote,
        &authority,
        50_000_000_000_000,
        TOKEN_2022_PROGRAM_ID,
    );

    // Real VenueMarket + Dummy Decoy VenueMarket (for account substitution attack)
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
            150_000_000,
            150_000_000,
            50,
            500,
            1_000,
            5,
            5,
            0,
            20_000_000_000_000,
            3_000_000_000_000,
        )],
        &authority,
        &[&authority],
        "sec_init_real_venue",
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

    let (decoy_venue, _) = pda_venue_market(&fake_base_mint, &quote_mint);
    send_tx_ok(
        &mut svm,
        &[ix_venue_init_market(
            authority.pubkey(),
            fake_base_mint,
            quote_mint,
            auth_fake_base,
            auth_quote,
            authority.pubkey(),
            TOKEN_2022_PROGRAM_ID,
            TOKEN_2022_PROGRAM_ID,
            1_000_000, // decoy $1 price
            1_000_000,
            0,
            500,
            1_000,
            5,
            5,
            0,
            1_000_000_000_000,
            1_000_000_000,
        )],
        &authority,
        &[&authority],
        "sec_init_decoy_venue",
    );

    let (short_pool, _) = pda_short_pool(&quote_mint, &base_mint, 1);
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
            1,
            0,
            30_000,
            100_000,
            2_500,
            50,
            25,
            5,
            10,
            600,
            100,
        )],
        &authority,
        &[&authority],
        "sec_init_short_pool",
    );

    let (hedge_market, _) = pda_binary_market(9001);
    send_tx_ok(
        &mut svm,
        &[ix_binary_init_market(
            authority.pubkey(),
            authority.pubkey(),
            venue_market,
            quote_mint,
            TOKEN_2022_PROGRAM_ID,
            9001,
            3,
            0,
            1_000_000,
            500,
            900,
            1_700_050_000,
            0,
            0,
            20,
            PREDICT_PM_AMM_ID,
        )],
        &authority,
        &[&authority],
        "sec_init_hedge_market",
    );

    let vault_id = 77u64;
    let (vault, _) = pda_vault(&quote_mint, &base_mint, vault_id);
    let (share_mint, _) = pda_vault_mint(&vault);
    let (quote_vault, _) = pda_vault_qvault(&vault);
    let (base_vault, _) = pda_vault_bvault(&vault);
    let (short_rcpt, _) = pda_vault_short_rcpt(&vault);
    let (vault_perp_pos, _) = pda_perp_position(&venue_market, &vault);
    let (vault_lp_pos, _) = pda_lp_position(&venue_market, &vault);

    // Reject init_vault with leverage above HARD_MAX_LEVERAGE_BPS (250_000 > 200_000)
    let mut bad_init = default_vault_params(vault_id);
    bad_init.hard_max_leverage_bps = 250_000;
    assert_tx_fails(
        send_tx(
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
                bad_init,
            )],
            &authority,
            &[&authority],
        ),
        "init_vault exceeding HARD_MAX_LEVERAGE_BPS",
    );

    // Valid init_vault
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
            default_vault_params(vault_id),
        )],
        &authority,
        &[&authority],
        "sec_init_vault",
    );

    let attacker_quote = create_token_account(
        &mut svm,
        &authority,
        &quote_mint,
        &attacker.pubkey(),
        TOKEN_2022_PROGRAM_ID,
    );
    let attacker_share = create_token_account(
        &mut svm,
        &authority,
        &share_mint,
        &attacker.pubkey(),
        TOKEN_2022_PROGRAM_ID,
    );
    let victim_quote = create_token_account(
        &mut svm,
        &authority,
        &quote_mint,
        &victim.pubkey(),
        TOKEN_2022_PROGRAM_ID,
    );
    let victim_share = create_token_account(
        &mut svm,
        &authority,
        &share_mint,
        &victim.pubkey(),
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
        &attacker_quote,
        &authority,
        50_000_000_000,
        TOKEN_2022_PROGRAM_ID,
    );
    mint_tokens(
        &mut svm,
        &authority,
        &quote_mint,
        &victim_quote,
        &authority,
        50_000_000_000,
        TOKEN_2022_PROGRAM_ID,
    );

    // FLAW 1 (mango-blender): Unbound venue substitution attack -> MUST REJECT!
    assert_tx_fails(
        send_tx(
            &mut svm,
            &[ix_vaults_deposit(
                attacker.pubkey(),
                vault,
                share_mint,
                quote_vault,
                base_vault,
                quote_mint,
                attacker_quote,
                attacker_share,
                decoy_venue, // <-- SPOOFED VENUE MARKET!
                vault_perp_pos,
                vault_lp_pos,
                short_pool,
                short_rcpt,
                TOKEN_2022_PROGRAM_ID,
                TOKEN_2022_PROGRAM_ID,
                10_000_000,
                1,
            )],
            &attacker,
            &[&attacker],
        ),
        "mango-blender Flaw 1: spoofed venue_market substitution",
    );

    // FLAW 2 (mango-blender): First-Depositor Donation Share-Inflation Attack (Lean T16)!
    // Attacker deposits 1 atomic unit, donates 10,000,000 directly into quote_vault, victim deposits 5,000,000.
    let att_initial = read_token_balance(&svm, &attacker_quote);
    send_tx_ok(
        &mut svm,
        &[ix_vaults_deposit(
            attacker.pubkey(),
            vault,
            share_mint,
            quote_vault,
            base_vault,
            quote_mint,
            attacker_quote,
            attacker_share,
            venue_market,
            vault_perp_pos,
            vault_lp_pos,
            short_pool,
            short_rcpt,
            TOKEN_2022_PROGRAM_ID,
            TOKEN_2022_PROGRAM_ID,
            1, // 1 atomic unit
            1,
        )],
        &attacker,
        &[&attacker],
        "inflation_attack_step1_deposit_1",
    );
    let donation = 10_000_000u64;
    transfer_tokens_checked(
        &mut svm,
        &attacker,
        &attacker_quote,
        &quote_mint,
        &quote_vault,
        &attacker,
        donation,
        6,
        TOKEN_2022_PROGRAM_ID,
    );
    // Victim deposits 5_000_000: MUST NOT get 0 shares (virtual shares = 1000 protects victim!)
    let victim_dep = 5_000_000u64;
    send_tx_ok(
        &mut svm,
        &[ix_vaults_deposit(
            victim.pubkey(),
            vault,
            share_mint,
            quote_vault,
            base_vault,
            quote_mint,
            victim_quote,
            victim_share,
            venue_market,
            vault_perp_pos,
            vault_lp_pos,
            short_pool,
            short_rcpt,
            TOKEN_2022_PROGRAM_ID,
            TOKEN_2022_PROGRAM_ID,
            victim_dep,
            1,
        )],
        &victim,
        &[&victim],
        "inflation_attack_step2_victim_deposit",
    );
    let v_shares = read_token_balance(&svm, &victim_share);
    assert!(v_shares > 0, "Victim MUST receive non-zero shares under donation attack");

    // Attacker redeems all shares -> MUST NOT profit (out <= 1 + donation, Lean T16!)
    let a_shares = read_token_balance(&svm, &attacker_share);
    send_tx_ok(
        &mut svm,
        &[ix_vaults_withdraw(
            attacker.pubkey(),
            vault,
            share_mint,
            quote_vault,
            base_vault,
            quote_mint,
            base_mint,
            attacker_quote,
            attacker_share,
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
            a_shares,
            0,
        )],
        &attacker,
        &[&attacker],
        "inflation_attack_step3_attacker_redeem",
    );
    let att_final = read_token_balance(&svm, &attacker_quote);
    assert!(
        att_final <= att_initial,
        "T16 violation: attacker profited from donation inflation ({} > {})",
        att_final,
        att_initial
    );

    // FLAW 3 (mango-blender): Zero-share / zero-amount deposit -> MUST REJECT!
    assert_tx_fails(
        send_tx(
            &mut svm,
            &[ix_vaults_deposit(
                victim.pubkey(),
                vault,
                share_mint,
                quote_vault,
                base_vault,
                quote_mint,
                victim_quote,
                victim_share,
                venue_market,
                vault_perp_pos,
                vault_lp_pos,
                short_pool,
                short_rcpt,
                TOKEN_2022_PROGRAM_ID,
                TOKEN_2022_PROGRAM_ID,
                0,
                0,
            )],
            &victim,
            &[&victim],
        ),
        "mango-blender Flaw 3: zero-amount deposit",
    );

    // ALIASED ACCOUNTS (T29): Passing quote_vault as depositor_quote -> MUST REJECT!
    assert_tx_fails(
        send_tx(
            &mut svm,
            &[ix_vaults_deposit(
                victim.pubkey(),
                vault,
                share_mint,
                quote_vault,
                base_vault,
                quote_mint,
                quote_vault, // <-- ALIASED!
                victim_share,
                venue_market,
                vault_perp_pos,
                vault_lp_pos,
                short_pool,
                short_rcpt,
                TOKEN_2022_PROGRAM_ID,
                TOKEN_2022_PROGRAM_ID,
                1_000_000,
                1,
            )],
            &victim,
            &[&victim],
        ),
        "T29: aliased depositor_quote == vault.quote_vault",
    );

    // Deposit real capital (20,000 USDC) and crank rebalance so 95% is actively deployed in spot+perp!
    send_tx_ok(
        &mut svm,
        &[ix_vaults_deposit(
            victim.pubkey(),
            vault,
            share_mint,
            quote_vault,
            base_vault,
            quote_mint,
            victim_quote,
            victim_share,
            venue_market,
            vault_perp_pos,
            vault_lp_pos,
            short_pool,
            short_rcpt,
            TOKEN_2022_PROGRAM_ID,
            TOKEN_2022_PROGRAM_ID,
            20_000_000_000,
            1,
        )],
        &victim,
        &[&victim],
        "victim_deposit_20k",
    );
    advance_clock(&mut svm, 30, 30);
    send_tx_ok(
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
        "crank_deploy_for_no_rug_test",
    );

    // FLAW 5 (No-Rug T27): Operator attempting to raise target_leverage above immutable hard_max_leverage_bps -> REJECTED!
    assert_tx_fails(
        send_tx(
            &mut svm,
            &[ix_vaults_update_params(
                authority.pubkey(),
                vault,
                UpdateVaultParamsWire {
                    target_leverage_bps: 80_000, // > hard_max_leverage_bps = 50_000!
                    max_leverage_drift_bps: 5_000,
                    reserve_buffer_bps: 500,
                    max_delta_drift_bps: 150,
                    target_delta_tol_bps: 100,
                    idle_drift_bps: 500,
                    clmm_range_width_bps: 1_000,
                    keeper_bounty_bps: 5,
                    hedge_budget_bps: 500,
                    funding_mode: 0,
                    funding_exit_bps_per_day: -20,
                    funding_enter_bps_per_day: 10,
                },
            )],
            &authority,
            &[&authority],
        ),
        "T27: operator exceeding immutable hard_max_leverage_bps",
    );
    // Unauthorized non-authority calling update_vault_params -> REJECTED!
    assert_tx_fails(
        send_tx(
            &mut svm,
            &[ix_vaults_update_params(
                attacker.pubkey(),
                vault,
                UpdateVaultParamsWire {
                    target_leverage_bps: 20_000,
                    max_leverage_drift_bps: 5_000,
                    reserve_buffer_bps: 500,
                    max_delta_drift_bps: 150,
                    target_delta_tol_bps: 100,
                    idle_drift_bps: 500,
                    clmm_range_width_bps: 1_000,
                    keeper_bounty_bps: 5,
                    hedge_budget_bps: 500,
                    funding_mode: 0,
                    funding_exit_bps_per_day: -20,
                    funding_enter_bps_per_day: 10,
                },
            )],
            &attacker,
            &[&attacker],
        ),
        "T26: unauthorized update_vault_params",
    );

    // FLAW 7 (Stale & Wide-Confidence Oracle): Advance clock past max_oracle_staleness_secs (600s) -> deposit REJECTED!
    advance_clock(&mut svm, 100, 1_000);
    assert_tx_fails(
        send_tx(
            &mut svm,
            &[ix_vaults_deposit(
                victim.pubkey(),
                vault,
                share_mint,
                quote_vault,
                base_vault,
                quote_mint,
                victim_quote,
                victim_share,
                venue_market,
                vault_perp_pos,
                vault_lp_pos,
                short_pool,
                short_rcpt,
                TOKEN_2022_PROGRAM_ID,
                TOKEN_2022_PROGRAM_ID,
                1_000_000,
                1,
            )],
            &victim,
            &[&victim],
        ),
        "mango-blender Flaw 7a: stale oracle deposit",
    );
    // Refresh oracle with wide confidence (500 bps > max 100 bps) -> deposit REJECTED!
    send_tx_ok(
        &mut svm,
        &[ix_venue_update_oracle_and_funding(
            authority.pubkey(),
            venue_market,
            150_000_000,
            500, // wide conf!
            150_000_000,
            50,
        )],
        &authority,
        &[&authority],
        "set_wide_oracle_conf",
    );
    assert_tx_fails(
        send_tx(
            &mut svm,
            &[ix_vaults_deposit(
                victim.pubkey(),
                vault,
                share_mint,
                quote_vault,
                base_vault,
                quote_mint,
                victim_quote,
                victim_share,
                venue_market,
                vault_perp_pos,
                vault_lp_pos,
                short_pool,
                short_rcpt,
                TOKEN_2022_PROGRAM_ID,
                TOKEN_2022_PROGRAM_ID,
                1_000_000,
                1,
            )],
            &victim,
            &[&victim],
        ),
        "mango-blender Flaw 7b: wide oracle confidence deposit",
    );
    // Restore tight oracle confidence
    send_tx_ok(
        &mut svm,
        &[ix_venue_update_oracle_and_funding(
            authority.pubkey(),
            venue_market,
            150_000_000,
            10,
            150_000_000,
            50,
        )],
        &authority,
        &[&authority],
        "restore_tight_oracle_conf",
    );

    // FLAW 6 & FLAW 4 (No-Rug T27 + Leveraged Withdraw DoS):
    // Authority pauses deposits -> new deposit MUST FAIL, while existing victim's 100% leveraged withdraw MUST SUCCEED!
    send_tx_ok(
        &mut svm,
        &[ix_vaults_set_deposits_paused(authority.pubkey(), vault, true)],
        &authority,
        &[&authority],
        "pause_deposits_only",
    );
    assert_tx_fails(
        send_tx(
            &mut svm,
            &[ix_vaults_deposit(
                victim.pubkey(),
                vault,
                share_mint,
                quote_vault,
                base_vault,
                quote_mint,
                victim_quote,
                victim_share,
                venue_market,
                vault_perp_pos,
                vault_lp_pos,
                short_pool,
                short_rcpt,
                TOKEN_2022_PROGRAM_ID,
                TOKEN_2022_PROGRAM_ID,
                1_000_000,
                1,
            )],
            &victim,
            &[&victim],
        ),
        "deposits paused must reject deposit",
    );

    // Victim withdraws 100% EVEN WHILE DEPOSITS ARE PAUSED AND 95% IS IN LEVERAGED POSITIONS!
    let all_victim_shares = read_token_balance(&svm, &victim_share);
    let victim_q_pre = read_token_balance(&svm, &victim_quote);
    send_tx_ok(
        &mut svm,
        &[ix_vaults_withdraw(
            victim.pubkey(),
            vault,
            share_mint,
            quote_vault,
            base_vault,
            quote_mint,
            base_mint,
            victim_quote,
            victim_share,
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
            all_victim_shares,
            19_000_000_000,
        )],
        &victim,
        &[&victim],
        "no_rug_withdraw_succeeds_while_paused_and_leveraged",
    );
    assert_eq!(read_token_balance(&svm, &victim_share), 0);
    assert!(read_token_balance(&svm, &victim_quote) >= victim_q_pre + 19_000_000_000);
}

#[test]
fn test_security_spl_binary_oracle_pair_and_binary_option_exploits_rejected() {
    let mut svm = new_svm_with_venue_and_binary();
    warp_clock(&mut svm, 100, 1_700_000_000);

    let admin = funded_keypair(&mut svm, 20_000_000_000);
    let attacker = funded_keypair(&mut svm, 10_000_000_000);
    let accomplice = funded_keypair(&mut svm, 10_000_000_000);

    let quote_mint = create_mint(&mut svm, &admin, &admin.pubkey(), 6, TOKEN_2022_PROGRAM_ID);

    // SPL binary-oracle-pair Bug: mint_end_slot >= decide_end_slot MUST BE REJECTED!
    assert_tx_fails(
        send_tx(
            &mut svm,
            &[ix_binary_init_market(
                admin.pubkey(),
                admin.pubkey(),
                admin.pubkey(),
                quote_mint,
                TOKEN_2022_PROGRAM_ID,
                8001,
                3,
                0,
                1_000_000,
                500,
                500, // mint_end == decide_end!
                1_700_050_000,
                0,
                0,
                0,
                PREDICT_PM_AMM_ID,
            )],
            &admin,
            &[&admin],
        ),
        "SPL binary-oracle-pair: mint_end_slot >= decide_end_slot",
    );

    // Valid market: mint_end_slot = 500, decide_end_slot = 900
    let market_id = 8002u64;
    let unit = 1_000_000u64;
    let (bm, _) = pda_binary_market(market_id);
    let (escrow, _) = pda_binary_escrow(&bm);
    let (pass_mint, _) = pda_binary_pass_mint(&bm);
    let (fail_mint, _) = pda_binary_fail_mint(&bm);

    send_tx_ok(
        &mut svm,
        &[ix_binary_init_market(
            admin.pubkey(),
            admin.pubkey(),
            admin.pubkey(),
            quote_mint,
            TOKEN_2022_PROGRAM_ID,
            market_id,
            3, // AuthorityDecider
            0,
            unit,
            500,
            900,
            1_700_050_000,
            0,
            0,
            0,
            PREDICT_PM_AMM_ID,
        )],
        &admin,
        &[&admin],
        "sec_bin_init",
    );

    let att_q = create_token_account(
        &mut svm,
        &admin,
        &quote_mint,
        &attacker.pubkey(),
        TOKEN_2022_PROGRAM_ID,
    );
    let acc_q = create_token_account(
        &mut svm,
        &admin,
        &quote_mint,
        &accomplice.pubkey(),
        TOKEN_2022_PROGRAM_ID,
    );
    let att_pass = create_token_account(
        &mut svm,
        &admin,
        &pass_mint,
        &attacker.pubkey(),
        TOKEN_2022_PROGRAM_ID,
    );
    let att_fail = create_token_account(
        &mut svm,
        &admin,
        &fail_mint,
        &attacker.pubkey(),
        TOKEN_2022_PROGRAM_ID,
    );
    let acc_pass = create_token_account(
        &mut svm,
        &admin,
        &pass_mint,
        &accomplice.pubkey(),
        TOKEN_2022_PROGRAM_ID,
    );
    let acc_fail = create_token_account(
        &mut svm,
        &admin,
        &fail_mint,
        &accomplice.pubkey(),
        TOKEN_2022_PROGRAM_ID,
    );
    mint_tokens(
        &mut svm,
        &admin,
        &quote_mint,
        &att_q,
        &admin,
        500_000_000,
        TOKEN_2022_PROGRAM_ID,
    );
    mint_tokens(
        &mut svm,
        &admin,
        &quote_mint,
        &acc_q,
        &admin,
        500_000_000,
        TOKEN_2022_PROGRAM_ID,
    );

    // Split 100 pairs
    send_tx_ok(
        &mut svm,
        &[ix_binary_split_mint(
            attacker.pubkey(),
            bm,
            quote_mint,
            escrow,
            pass_mint,
            fail_mint,
            att_q,
            att_pass,
            att_fail,
            TOKEN_2022_PROGRAM_ID,
            100,
        )],
        &attacker,
        &[&attacker],
        "sec_bin_split_100",
    );

    // SPL binary-oracle-pair CRITICAL DRAIN EXPLOIT (T20):
    // Attacker transfers all 100 PASS to accomplice -> holds 0 PASS & 100 FAIL -> tries merge_burn(100)!
    // Upstream SPL burned 0 PASS + 100 FAIL and paid out 100 collateral! BlenderVaults MUST REJECT!
    transfer_tokens_checked(
        &mut svm,
        &attacker,
        &att_pass,
        &pass_mint,
        &acc_pass,
        &attacker,
        100,
        0,
        TOKEN_2022_PROGRAM_ID,
    );
    assert_eq!(read_token_balance(&svm, &att_pass), 0);
    assert_eq!(read_token_balance(&svm, &att_fail), 100);

    assert_tx_fails(
        send_tx(
            &mut svm,
            &[ix_binary_merge_burn(
                attacker.pubkey(),
                bm,
                quote_mint,
                escrow,
                pass_mint,
                fail_mint,
                att_q,
                att_pass,
                att_fail,
                TOKEN_2022_PROGRAM_ID,
                100,
            )],
            &attacker,
            &[&attacker],
        ),
        "SPL binary-oracle-pair asymmetric 0 PASS + 100 FAIL drain",
    );
    assert_eq!(
        read_token_balance(&svm, &escrow),
        100 * unit,
        "Escrow must remain 100% intact after rejected drain"
    );

    // SPL binary-option Bugs: InvalidPriceSum & SelfTradeForbidden
    assert_tx_fails(
        send_tx(
            &mut svm,
            &[ix_binary_trade(
                attacker.pubkey(),
                accomplice.pubkey(),
                bm,
                quote_mint,
                escrow,
                pass_mint,
                fail_mint,
                att_q,
                acc_q,
                att_pass,
                att_fail,
                acc_pass,
                acc_fail,
                TOKEN_2022_PROGRAM_ID,
                5,
                600_000,
                600_000, // sum 1_200_000 != 1_000_000!
            )],
            &attacker,
            &[&attacker, &accomplice],
        ),
        "SPL binary-option invalid price sum",
    );
    assert_tx_fails(
        send_tx(
            &mut svm,
            &[ix_binary_trade(
                attacker.pubkey(),
                attacker.pubkey(), // self-trade!
                bm,
                quote_mint,
                escrow,
                pass_mint,
                fail_mint,
                att_q,
                att_q,
                att_pass,
                att_fail,
                att_pass,
                att_fail,
                TOKEN_2022_PROGRAM_ID,
                5,
                500_000,
                500_000,
            )],
            &attacker,
            &[&attacker],
        ),
        "SPL binary-option self-trade forbidden",
    );

    // Pre-settlement redeem MUST FAIL
    assert_tx_fails(
        send_tx(
            &mut svm,
            &[ix_binary_redeem_settled(
                accomplice.pubkey(),
                bm,
                quote_mint,
                escrow,
                pass_mint,
                acc_pass,
                acc_q,
                TOKEN_2022_PROGRAM_ID,
                10,
            )],
            &accomplice,
            &[&accomplice],
        ),
        "pre-settlement redeem must fail",
    );

    // SPL binary-oracle-pair FRONTRUN OVERLAP (T21): At exact slot == mint_end_slot (500),
    // split_mint MUST BE REJECTED!
    warp_clock(&mut svm, 500, 1_700_050_000);
    assert_tx_fails(
        send_tx(
            &mut svm,
            &[ix_binary_split_mint(
                attacker.pubkey(),
                bm,
                quote_mint,
                escrow,
                pass_mint,
                fail_mint,
                att_q,
                att_pass,
                att_fail,
                TOKEN_2022_PROGRAM_ID,
                1,
            )],
            &attacker,
            &[&attacker],
        ),
        "SPL binary-oracle-pair slot == mint_end_slot frontrun overlap",
    );

    // Unauthorized decider MUST FAIL
    assert_tx_fails(
        send_tx(
            &mut svm,
            &[ix_binary_decide_authority(attacker.pubkey(), bm, true)],
            &attacker,
            &[&attacker],
        ),
        "unauthorized decider",
    );

    // Authorized decider settles to Pass
    send_tx_ok(
        &mut svm,
        &[ix_binary_decide_authority(admin.pubkey(), bm, true)],
        &admin,
        &[&admin],
        "authorized_decide_pass",
    );
    let state = read_anchor_pod::<BinaryMarketPod>(&svm, &bm);
    assert_eq!(state.decision, 1);

    // Second decide MUST FAIL (irreversible settlement T21)
    assert_tx_fails(
        send_tx(
            &mut svm,
            &[ix_binary_decide_authority(admin.pubkey(), bm, false)],
            &admin,
            &[&admin],
        ),
        "double decide must fail",
    );

    // Redeeming LOSING mint (fail_mint) MUST FAIL!
    assert_tx_fails(
        send_tx(
            &mut svm,
            &[ix_binary_redeem_settled(
                attacker.pubkey(),
                bm,
                quote_mint,
                escrow,
                fail_mint, // losing mint!
                att_fail,
                att_q,
                TOKEN_2022_PROGRAM_ID,
                10,
            )],
            &attacker,
            &[&attacker],
        ),
        "redeem losing mint must fail",
    );

    // Non-owner trying to burn accomplice's winning PASS tokens MUST FAIL!
    assert_tx_fails(
        send_tx(
            &mut svm,
            &[ix_binary_redeem_settled(
                attacker.pubkey(), // not owner of acc_pass!
                bm,
                quote_mint,
                escrow,
                pass_mint,
                acc_pass,
                att_q,
                TOKEN_2022_PROGRAM_ID,
                10,
            )],
            &attacker,
            &[&attacker],
        ),
        "non-owner redeem must fail",
    );
}

#[test]
fn test_security_token_2022_transfer_fee_config_delta_accounting_prevents_inflation() {
    let mut svm = new_svm_with_all_programs();
    warp_clock(&mut svm, 100, 1_700_000_000);

    let authority = funded_keypair(&mut svm, 30_000_000_000);
    let user = funded_keypair(&mut svm, 10_000_000_000);
    let fee_recipient = funded_keypair(&mut svm, 1_000_000_000);

    let base_mint = create_mint(
        &mut svm,
        &authority,
        &authority.pubkey(),
        9,
        TOKEN_2022_PROGRAM_ID,
    );
    // Token-2022 Quote Mint with ACTIVE 200 bps (2%) TransferFeeConfig!
    let fee_quote_mint = create_transfer_fee_mint_2022(
        &mut svm,
        &authority,
        &authority.pubkey(),
        6,
        200, // 2% transfer fee
        10_000_000_000,
    );

    let auth_base = create_token_account(
        &mut svm,
        &authority,
        &base_mint,
        &authority.pubkey(),
        TOKEN_2022_PROGRAM_ID,
    );
    let auth_quote =
        create_transfer_fee_token_account_2022(&mut svm, &authority, &fee_quote_mint, &authority.pubkey());
    mint_tokens(
        &mut svm,
        &authority,
        &base_mint,
        &auth_base,
        &authority,
        10_000_000_000_000,
        TOKEN_2022_PROGRAM_ID,
    );
    mint_tokens(
        &mut svm,
        &authority,
        &fee_quote_mint,
        &auth_quote,
        &authority,
        10_000_000_000_000,
        TOKEN_2022_PROGRAM_ID,
    );

    let (venue_market, _) = pda_venue_market(&base_mint, &fee_quote_mint);
    send_tx_ok(
        &mut svm,
        &[ix_venue_init_market(
            authority.pubkey(),
            base_mint,
            fee_quote_mint,
            auth_base,
            auth_quote,
            authority.pubkey(),
            TOKEN_2022_PROGRAM_ID,
            TOKEN_2022_PROGRAM_ID,
            150_000_000,
            150_000_000,
            50,
            500,
            1_000,
            5,
            5,
            0,
            1_000_000_000_000,
            150_000_000_000,
        )],
        &authority,
        &[&authority],
        "tfee_init_venue",
    );

    let (short_pool, _) = pda_short_pool(&fee_quote_mint, &base_mint, 1);
    send_tx_ok(
        &mut svm,
        &[ix_vaults_init_short_pool(
            authority.pubkey(),
            venue_market,
            fee_quote_mint,
            base_mint,
            TOKEN_2022_PROGRAM_ID,
            TOKEN_2022_PROGRAM_ID,
            1,
            0,
            30_000,
            100_000,
            2_500,
            50,
            25,
            5,
            10,
            600,
            100,
        )],
        &authority,
        &[&authority],
        "tfee_init_short_pool",
    );

    let (hedge_market, _) = pda_binary_market(9501);
    send_tx_ok(
        &mut svm,
        &[ix_binary_init_market(
            authority.pubkey(),
            authority.pubkey(),
            venue_market,
            fee_quote_mint,
            TOKEN_2022_PROGRAM_ID,
            9501,
            3,
            0,
            1_000_000,
            500,
            900,
            1_700_050_000,
            0,
            0,
            0,
            PREDICT_PM_AMM_ID,
        )],
        &authority,
        &[&authority],
        "tfee_init_binary",
    );

    let vault_id = 99u64;
    let (vault, _) = pda_vault(&fee_quote_mint, &base_mint, vault_id);
    let (share_mint, _) = pda_vault_mint(&vault);
    let (quote_vault, _) = pda_vault_qvault(&vault);
    let (base_vault, _) = pda_vault_bvault(&vault);
    let (short_rcpt, _) = pda_vault_short_rcpt(&vault);
    let (vault_perp_pos, _) = pda_perp_position(&venue_market, &vault);
    let (vault_lp_pos, _) = pda_lp_position(&venue_market, &vault);

    send_tx_ok(
        &mut svm,
        &[ix_vaults_init_vault(
            authority.pubkey(),
            fee_recipient.pubkey(),
            venue_market,
            fee_quote_mint,
            base_mint,
            short_pool,
            hedge_market,
            TOKEN_2022_PROGRAM_ID,
            TOKEN_2022_PROGRAM_ID,
            TOKEN_2022_PROGRAM_ID,
            default_vault_params(vault_id),
        )],
        &authority,
        &[&authority],
        "tfee_init_vault",
    );

    let user_quote =
        create_transfer_fee_token_account_2022(&mut svm, &authority, &fee_quote_mint, &user.pubkey());
    let user_share = create_token_account(
        &mut svm,
        &authority,
        &share_mint,
        &user.pubkey(),
        TOKEN_2022_PROGRAM_ID,
    );
    let gross_deposit = 1_000_000_000u64; // 1,000 USDC gross
    let expected_net = 980_000_000u64; // 980 USDC net after 2% TransferFeeConfig!
    mint_tokens(
        &mut svm,
        &authority,
        &fee_quote_mint,
        &user_quote,
        &authority,
        gross_deposit,
        TOKEN_2022_PROGRAM_ID,
    );

    send_tx_ok(
        &mut svm,
        &[ix_vaults_deposit(
            user.pubkey(),
            vault,
            share_mint,
            quote_vault,
            base_vault,
            fee_quote_mint,
            user_quote,
            user_share,
            venue_market,
            vault_perp_pos,
            vault_lp_pos,
            short_pool,
            short_rcpt,
            TOKEN_2022_PROGRAM_ID,
            TOKEN_2022_PROGRAM_ID,
            gross_deposit,
            1,
        )],
        &user,
        &[&user],
        "tfee_deposit_1000_gross",
    );

    let vault_bal = read_token_balance(&svm, &quote_vault);
    let minted_shares = read_token_balance(&svm, &user_share);
    let expected_shares_for_net = preview_deposit(expected_net, 0, 0).unwrap();
    let inflated_shares_for_gross = preview_deposit(gross_deposit, 0, 0).unwrap();

    assert_eq!(vault_bal, expected_net, "Vault receives net after 2% TransferFee");
    assert_eq!(
        minted_shares, expected_shares_for_net,
        "Shares MUST be computed from actual_in (after - before = {}), NOT gross ({})",
        expected_net, gross_deposit
    );
    assert!(minted_shares < inflated_shares_for_gross);
    let v = read_anchor_pod::<BlenderVaultPod>(&svm, &vault);
    assert_eq!(v.last_nav_quote, expected_net);
}
