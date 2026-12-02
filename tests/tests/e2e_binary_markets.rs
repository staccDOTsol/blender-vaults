//! LiteSVM 0.18 Multi-Program E2E Suite — `blender_binary`
//!
//! Covers:
//! - Permissionless `init_binary_market` with Token-2022 collateral & strict slot windows
//! - World-style 1:1 complete-set `split_mint` & symmetric `merge_burn`
//! - Fixed 4-quadrant SPL `binary-option` `trade_binary` (all 4 quadrants, including
//!   SPL Case 2 underflow regression `n_b = 6, n_s = 6, n = 10`)
//! - Paradigm Gaussian `pm-AMM` (`seed_binary_amm`, `buy_outcome_amm`, `sell_outcome_amm`)
//!   verifying unconditional escrow solvency `escrow >= circulation * unit_collateral`
//! - Permissionless on-chain oracle settlement (`FundingRegime` & `PriceRangeBound`)
//! - Holder-signed secondary-transfer composability (`redeem_settled` after SPL transfer)

use blender_tests::ix::{
    ix_binary_buy_outcome_amm, ix_binary_init_market, ix_binary_merge_burn,
    ix_binary_redeem_settled, ix_binary_seed_amm, ix_binary_sell_outcome_amm,
    ix_binary_settle_from_oracle, ix_binary_split_mint, ix_binary_trade, ix_venue_accrue_funding,
    ix_venue_init_market, ix_venue_update_oracle_and_funding,
};
use blender_tests::{
    advance_clock, create_mint, create_token_account, funded_keypair, mint_tokens,
    new_svm_with_venue_and_binary, pda_binary_amm_fail, pda_binary_amm_pass, pda_binary_escrow,
    pda_binary_fail_mint, pda_binary_market, pda_binary_pass_mint, pda_venue_market,
    read_anchor_pod, read_mint_supply, read_token_balance, send_tx_ok, transfer_tokens_checked,
    warp_clock, BinaryMarketPod, PREDICT_PM_AMM_ID, TOKEN_2022_PROGRAM_ID,
};
use solana_signer::Signer;

#[test]
fn test_e2e_binary_markets_split_merge_4quad_gaussian_pm_amm_oracle_settle_secondary_redeem() {
    let mut svm = new_svm_with_venue_and_binary();
    warp_clock(&mut svm, 100, 1_700_000_000);

    let admin = funded_keypair(&mut svm, 20_000_000_000);
    let alice = funded_keypair(&mut svm, 10_000_000_000);
    let bob = funded_keypair(&mut svm, 10_000_000_000);
    let secondary_holder = funded_keypair(&mut svm, 10_000_000_000);

    // 1. Create Token-2022 arbitrary mints (e.g. 9-dec base, 6-dec quote) & VenueMarket oracle
    let base_mint = create_mint(&mut svm, &admin, &admin.pubkey(), 9, TOKEN_2022_PROGRAM_ID);
    let quote_mint = create_mint(&mut svm, &admin, &admin.pubkey(), 6, TOKEN_2022_PROGRAM_ID);

    let admin_base = create_token_account(
        &mut svm,
        &admin,
        &base_mint,
        &admin.pubkey(),
        TOKEN_2022_PROGRAM_ID,
    );
    let admin_quote = create_token_account(
        &mut svm,
        &admin,
        &quote_mint,
        &admin.pubkey(),
        TOKEN_2022_PROGRAM_ID,
    );
    mint_tokens(
        &mut svm,
        &admin,
        &base_mint,
        &admin_base,
        &admin,
        1_000_000_000_000, // 1000 base
        TOKEN_2022_PROGRAM_ID,
    );
    mint_tokens(
        &mut svm,
        &admin,
        &quote_mint,
        &admin_quote,
        &admin,
        500_000_000_000, // 500k quote
        TOKEN_2022_PROGRAM_ID,
    );

    let (venue_market, _) = pda_venue_market(&base_mint, &quote_mint);
    send_tx_ok(
        &mut svm,
        &[ix_venue_init_market(
            admin.pubkey(),
            base_mint,
            quote_mint,
            admin_base,
            admin_quote,
            admin.pubkey(),
            TOKEN_2022_PROGRAM_ID,
            TOKEN_2022_PROGRAM_ID,
            150_000_000, // $150
            150_000_000,
            -120, // negative funding rate (-1.2%/day) -> FUNDING_NEG should win!
            500,
            1_000,
            10,
            30,
            0, // CPMM
            100_000_000_000,
            15_000_000_000,
        )],
        &admin,
        &[&admin],
        "init_venue_market_for_binary",
    );

    // 2. Init FundingRegime BinaryMarket with Gaussian pm-AMM curve (amm_curve = 2)
    let market_id = 42u64;
    let unit_collateral = 1_000_000u64; // 1.000000 quote per pair
    let mint_end_slot = 500u64;
    let decide_end_slot = 900u64;
    let expiry_ts = 1_700_086_400i64; // +1 day

    let (binary_market, _) = pda_binary_market(market_id);
    let (escrow, _) = pda_binary_escrow(&binary_market);
    let (pass_mint, _) = pda_binary_pass_mint(&binary_market);
    let (fail_mint, _) = pda_binary_fail_mint(&binary_market);
    let (amm_pass, _) = pda_binary_amm_pass(&binary_market);
    let (amm_fail, _) = pda_binary_amm_fail(&binary_market);

    let m_init = send_tx_ok(
        &mut svm,
        &[ix_binary_init_market(
            admin.pubkey(),
            admin.pubkey(),
            venue_market,
            quote_mint,
            TOKEN_2022_PROGRAM_ID,
            market_id,
            0, // PredicateKind::FundingRegime (PASS if delta_cum_funding >= threshold)
            2, // BinaryAmmCurve::GaussianPmAmm
            unit_collateral,
            mint_end_slot,
            decide_end_slot,
            expiry_ts,
            0, // threshold = 0
            0,
            30, // 30 bps AMM fee
            PREDICT_PM_AMM_ID,
        )],
        &admin,
        &[&admin],
        "init_binary_market",
    );

    let bm = read_anchor_pod::<BinaryMarketPod>(&svm, &binary_market);
    assert_eq!(bm.market_id, market_id);
    assert_eq!(bm.unit_collateral, unit_collateral);
    assert_eq!(bm.circulation, 0);
    assert_eq!(bm.decision, 0);
    assert_eq!(bm.amm_curve, 2);

    // Fund Alice & Bob quote accounts + outcome token accounts
    let alice_quote = create_token_account(
        &mut svm,
        &admin,
        &quote_mint,
        &alice.pubkey(),
        TOKEN_2022_PROGRAM_ID,
    );
    let bob_quote = create_token_account(
        &mut svm,
        &admin,
        &quote_mint,
        &bob.pubkey(),
        TOKEN_2022_PROGRAM_ID,
    );
    let sec_quote = create_token_account(
        &mut svm,
        &admin,
        &quote_mint,
        &secondary_holder.pubkey(),
        TOKEN_2022_PROGRAM_ID,
    );
    mint_tokens(
        &mut svm,
        &admin,
        &quote_mint,
        &alice_quote,
        &admin,
        100_000_000_000,
        TOKEN_2022_PROGRAM_ID,
    );
    mint_tokens(
        &mut svm,
        &admin,
        &quote_mint,
        &bob_quote,
        &admin,
        100_000_000_000,
        TOKEN_2022_PROGRAM_ID,
    );

    let alice_pass = create_token_account(
        &mut svm,
        &admin,
        &pass_mint,
        &alice.pubkey(),
        TOKEN_2022_PROGRAM_ID,
    );
    let alice_fail = create_token_account(
        &mut svm,
        &admin,
        &fail_mint,
        &alice.pubkey(),
        TOKEN_2022_PROGRAM_ID,
    );
    let bob_pass = create_token_account(
        &mut svm,
        &admin,
        &pass_mint,
        &bob.pubkey(),
        TOKEN_2022_PROGRAM_ID,
    );
    let bob_fail = create_token_account(
        &mut svm,
        &admin,
        &fail_mint,
        &bob.pubkey(),
        TOKEN_2022_PROGRAM_ID,
    );
    let sec_fail = create_token_account(
        &mut svm,
        &admin,
        &fail_mint,
        &secondary_holder.pubkey(),
        TOKEN_2022_PROGRAM_ID,
    );

    // 3. Complete-set split_mint (100 pairs) & symmetric merge_burn (25 pairs)
    let m_split = send_tx_ok(
        &mut svm,
        &[ix_binary_split_mint(
            alice.pubkey(),
            binary_market,
            quote_mint,
            escrow,
            pass_mint,
            fail_mint,
            alice_quote,
            alice_pass,
            alice_fail,
            TOKEN_2022_PROGRAM_ID,
            100,
        )],
        &alice,
        &[&alice],
        "split_mint_100",
    );
    assert_eq!(read_token_balance(&svm, &alice_pass), 100);
    assert_eq!(read_token_balance(&svm, &alice_fail), 100);
    assert_eq!(read_token_balance(&svm, &escrow), 100 * unit_collateral);

    let m_merge = send_tx_ok(
        &mut svm,
        &[ix_binary_merge_burn(
            alice.pubkey(),
            binary_market,
            quote_mint,
            escrow,
            pass_mint,
            fail_mint,
            alice_quote,
            alice_pass,
            alice_fail,
            TOKEN_2022_PROGRAM_ID,
            25,
        )],
        &alice,
        &[&alice],
        "merge_burn_25",
    );
    assert_eq!(read_token_balance(&svm, &alice_pass), 75);
    assert_eq!(read_token_balance(&svm, &alice_fail), 75);
    assert_eq!(read_token_balance(&svm, &escrow), 75 * unit_collateral);

    // Merge remaining 75 so Alice & Bob start cleanly at 0 for exact 4-quadrant netting test
    send_tx_ok(
        &mut svm,
        &[ix_binary_merge_burn(
            alice.pubkey(),
            binary_market,
            quote_mint,
            escrow,
            pass_mint,
            fail_mint,
            alice_quote,
            alice_pass,
            alice_fail,
            TOKEN_2022_PROGRAM_ID,
            75,
        )],
        &alice,
        &[&alice],
        "merge_burn_remaining_75",
    );
    assert_eq!(read_token_balance(&svm, &escrow), 0);

    // 4. Test ALL 4 netting quadrants (especially SPL Case 2 underflow n_b=6, n_s=6, n=10!)
    // Step 4a (Case 2a: n_b=0, n_s=0, n=6 -> Alice buys 6 PASS, Bob sells 6 FAIL)
    send_tx_ok(
        &mut svm,
        &[ix_binary_trade(
            alice.pubkey(),
            bob.pubkey(),
            binary_market,
            quote_mint,
            escrow,
            pass_mint,
            fail_mint,
            alice_quote,
            bob_quote,
            alice_pass,
            alice_fail,
            bob_pass,
            bob_fail,
            TOKEN_2022_PROGRAM_ID,
            6,
            600_000,
            400_000,
        )],
        &alice,
        &[&alice, &bob],
        "trade_quad2a_open_6",
    );
    // Now Alice has 6 PASS, Bob has 6 FAIL, circulation = 6.
    // Step 4b (EXPLICIT SPL CASE 2 UNDERFLOW TEST: Bob is buyer with n_b=6 FAIL,
    // Alice is seller with n_s=6 PASS, size n=10 => n_b < n && n_s < n && n < n_b + n_s!)
    // Circulation must cleanly change by -(6+6-10) = -2 => 4!
    let m_trade_c2 = send_tx_ok(
        &mut svm,
        &[ix_binary_trade(
            bob.pubkey(),
            alice.pubkey(),
            binary_market,
            quote_mint,
            escrow,
            pass_mint,
            fail_mint,
            bob_quote,
            alice_quote,
            bob_pass,
            bob_fail,
            alice_pass,
            alice_fail,
            TOKEN_2022_PROGRAM_ID,
            10,
            550_000,
            450_000,
        )],
        &bob,
        &[&bob, &alice],
        "trade_quad2b_spl_underflow_fix_nb6_ns6_n10",
    );
    let bm = read_anchor_pod::<BinaryMarketPod>(&svm, &binary_market);
    assert_eq!(bm.circulation, 4, "SPL Case 2 netting must yield circulation=4");
    assert_eq!(read_token_balance(&svm, &bob_pass), 4);
    assert_eq!(read_token_balance(&svm, &bob_fail), 0);
    assert_eq!(read_token_balance(&svm, &alice_pass), 0);
    assert_eq!(read_token_balance(&svm, &alice_fail), 4);
    assert_eq!(read_token_balance(&svm, &escrow), 4 * unit_collateral);
    assert_eq!(read_mint_supply(&svm, &pass_mint), 4);
    assert_eq!(read_mint_supply(&svm, &fail_mint), 4);

    // Step 4c (Quadrant 3: buyer Alice has n_b=4 FAIL, seller Bob has n_s=4 PASS -> trade n=3 => Case 1 both close!)
    send_tx_ok(
        &mut svm,
        &[ix_binary_trade(
            alice.pubkey(),
            bob.pubkey(),
            binary_market,
            quote_mint,
            escrow,
            pass_mint,
            fail_mint,
            alice_quote,
            bob_quote,
            alice_pass,
            alice_fail,
            bob_pass,
            bob_fail,
            TOKEN_2022_PROGRAM_ID,
            3,
            500_000,
            500_000,
        )],
        &alice,
        &[&alice, &bob],
        "trade_quad1_both_close_3",
    );
    let bm = read_anchor_pod::<BinaryMarketPod>(&svm, &binary_market);
    assert_eq!(bm.circulation, 1);
    assert_eq!(read_token_balance(&svm, &escrow), unit_collateral);

    // Step 4d (Quadrant 3: Alice buys with n_b=1 FAIL, Bob sells with n_s=1 PASS -> first give Alice 3 FAIL via split)
    send_tx_ok(
        &mut svm,
        &[ix_binary_split_mint(
            alice.pubkey(),
            binary_market,
            quote_mint,
            escrow,
            pass_mint,
            fail_mint,
            alice_quote,
            alice_pass,
            alice_fail,
            TOKEN_2022_PROGRAM_ID,
            3,
        )],
        &alice,
        &[&alice],
        "split_for_quad3_quad4",
    );
    // Now Alice has 3 PASS, 4 FAIL; Bob has 1 PASS, 0 FAIL; circulation = 4.
    // Case 3: Alice buys n=2 (n_b=4 >= 2), Bob sells (n_s=1 < 2) -> circulation -= 1 => 3.
    send_tx_ok(
        &mut svm,
        &[ix_binary_trade(
            alice.pubkey(),
            bob.pubkey(),
            binary_market,
            quote_mint,
            escrow,
            pass_mint,
            fail_mint,
            alice_quote,
            bob_quote,
            alice_pass,
            alice_fail,
            bob_pass,
            bob_fail,
            TOKEN_2022_PROGRAM_ID,
            2,
            600_000,
            400_000,
        )],
        &alice,
        &[&alice, &bob],
        "trade_quad3_buyer_close_seller_open",
    );
    let bm = read_anchor_pod::<BinaryMarketPod>(&svm, &binary_market);
    assert_eq!(bm.circulation, 3);
    assert_eq!(read_token_balance(&svm, &escrow), 3 * unit_collateral);

    // Case 4: Bob buys n=2 (n_b=1 FAIL < 2), Alice sells (n_s=3 PASS >= 2) -> circulation -= 1 => 2.
    send_tx_ok(
        &mut svm,
        &[ix_binary_trade(
            bob.pubkey(),
            alice.pubkey(),
            binary_market,
            quote_mint,
            escrow,
            pass_mint,
            fail_mint,
            bob_quote,
            alice_quote,
            bob_pass,
            bob_fail,
            alice_pass,
            alice_fail,
            TOKEN_2022_PROGRAM_ID,
            2,
            500_000,
            500_000,
        )],
        &bob,
        &[&bob, &alice],
        "trade_quad4_buyer_open_seller_close",
    );
    let bm = read_anchor_pod::<BinaryMarketPod>(&svm, &binary_market);
    assert_eq!(bm.circulation, 2);
    assert_eq!(read_token_balance(&svm, &escrow), 2 * unit_collateral);

    // 5. Paradigm Gaussian pm-AMM seed + buy_outcome_amm + sell_outcome_amm
    send_tx_ok(
        &mut svm,
        &[ix_binary_seed_amm(
            admin.pubkey(),
            binary_market,
            quote_mint,
            escrow,
            pass_mint,
            fail_mint,
            amm_pass,
            amm_fail,
            admin_quote,
            TOKEN_2022_PROGRAM_ID,
            10_000 * unit_collateral, // 10,000 pairs seeded
            5_000,                    // 50/50 initial probability
        )],
        &admin,
        &[&admin],
        "seed_gaussian_pm_amm",
    );

    let alice_fail_before = read_token_balance(&svm, &alice_fail);
    let m_amm_buy = send_tx_ok(
        &mut svm,
        &[ix_binary_buy_outcome_amm(
            alice.pubkey(),
            binary_market,
            quote_mint,
            escrow,
            pass_mint,
            fail_mint,
            amm_pass,
            amm_fail,
            alice_quote,
            alice_fail,
            TOKEN_2022_PROGRAM_ID,
            500 * unit_collateral, // buy 500 USDC of FAIL (FUNDING_NEG)
            false,                 // buy_pass = false => FAIL
            501,                   // at 50% prob, 500 USDC gets strictly > 500 FAIL tokens!
        )],
        &alice,
        &[&alice],
        "buy_outcome_gaussian_pm_amm",
    );
    let alice_fail_bought = read_token_balance(&svm, &alice_fail) - alice_fail_before;
    assert!(
        alice_fail_bought > 500,
        "Gaussian pm-AMM split+swap must deliver > 500 FAIL for 500 USDC, got {}",
        alice_fail_bought
    );

    // Verify unconditional pm-AMM escrow solvency (T25)
    let bm = read_anchor_pod::<BinaryMarketPod>(&svm, &binary_market);
    let escrow_bal = read_token_balance(&svm, &escrow);
    let pass_sup = read_mint_supply(&svm, &pass_mint);
    let fail_sup = read_mint_supply(&svm, &fail_mint);
    assert_eq!(pass_sup, fail_sup);
    assert!(
        escrow_bal >= pass_sup * unit_collateral,
        "pm-AMM solvency invariant violated: escrow={} < supply*U={}",
        escrow_bal,
        pass_sup * unit_collateral
    );
    assert!(bm.total_volume_quote >= 500 * unit_collateral);

    // Partial sell_outcome_amm (100 FAIL back to collateral)
    let alice_quote_before_sell = read_token_balance(&svm, &alice_quote);
    send_tx_ok(
        &mut svm,
        &[ix_binary_sell_outcome_amm(
            alice.pubkey(),
            binary_market,
            quote_mint,
            escrow,
            pass_mint,
            fail_mint,
            amm_pass,
            amm_fail,
            alice_quote,
            alice_fail,
            TOKEN_2022_PROGRAM_ID,
            100,
            false,
            1,
        )],
        &alice,
        &[&alice],
        "sell_outcome_gaussian_pm_amm",
    );
    assert!(read_token_balance(&svm, &alice_quote) > alice_quote_before_sell);

    // 6. Accrue negative funding on VenueMarket, advance past mint_end_slot & expiry_ts, settle permissionlessly!
    advance_clock(&mut svm, 450, 86_400); // slot = 550 in [500, 900], ts = expiry_ts
    send_tx_ok(
        &mut svm,
        &[ix_venue_accrue_funding(venue_market)],
        &bob,
        &[&bob],
        "accrue_negative_funding",
    );

    let m_settle = send_tx_ok(
        &mut svm,
        &[ix_binary_settle_from_oracle(binary_market, venue_market)],
        &bob, // permissionless caller!
        &[&bob],
        "settle_from_oracle_funding_neg",
    );
    let bm = read_anchor_pod::<BinaryMarketPod>(&svm, &binary_market);
    assert_eq!(bm.settled, 1);
    assert_eq!(bm.decision, 2, "Negative funding delta must settle to Fail (FUNDING_NEG)");

    // 7. Secondary-transfer composability: Alice transfers 200 winning FAIL tokens to secondary_holder
    //    who NEVER signed split/trade and has ZERO spl_approve delegation!
    transfer_tokens_checked(
        &mut svm,
        &alice,
        &alice_fail,
        &fail_mint,
        &sec_fail,
        &alice,
        200,
        0,
        TOKEN_2022_PROGRAM_ID,
    );
    assert_eq!(read_token_balance(&svm, &sec_fail), 200);

    let m_redeem = send_tx_ok(
        &mut svm,
        &[ix_binary_redeem_settled(
            secondary_holder.pubkey(),
            binary_market,
            quote_mint,
            escrow,
            fail_mint,
            sec_fail,
            sec_quote,
            TOKEN_2022_PROGRAM_ID,
            200,
        )],
        &secondary_holder,
        &[&secondary_holder],
        "secondary_holder_redeem_settled",
    );
    assert_eq!(read_token_balance(&svm, &sec_fail), 0);
    assert_eq!(
        read_token_balance(&svm, &sec_quote),
        200 * unit_collateral,
        "Secondary holder must collect exact 1:1 collateral payout"
    );

    // 8. Also test PriceRangeBound (IN_RANGE / OUT_OF_RANGE) oracle settlement!
    let range_market_id = 43u64;
    let (range_bm, _) = pda_binary_market(range_market_id);
    send_tx_ok(
        &mut svm,
        &[ix_binary_init_market(
            admin.pubkey(),
            admin.pubkey(),
            venue_market,
            quote_mint,
            TOKEN_2022_PROGRAM_ID,
            range_market_id,
            1, // PredicateKind::PriceRangeBound (PASS if threshold <= price <= upper_bound)
            2,
            unit_collateral,
            700,
            1_000,
            1_700_100_000,
            135_000_000, // $135 lower bound
            165_000_000, // $165 upper bound
            30,
            PREDICT_PM_AMM_ID,
        )],
        &admin,
        &[&admin],
        "init_range_binary_market",
    );
    // Push oracle price out of range ($185 > $165)
    warp_clock(&mut svm, 750, 1_700_100_001);
    send_tx_ok(
        &mut svm,
        &[ix_venue_update_oracle_and_funding(
            admin.pubkey(),
            venue_market,
            185_000_000,
            10,
            185_000_000,
            50,
        )],
        &admin,
        &[&admin],
        "push_oracle_out_of_range",
    );
    send_tx_ok(
        &mut svm,
        &[ix_binary_settle_from_oracle(range_bm, venue_market)],
        &alice,
        &[&alice],
        "settle_range_market_out_of_range",
    );
    let rbm = read_anchor_pod::<BinaryMarketPod>(&svm, &range_bm);
    assert_eq!(rbm.settled, 1);
    assert_eq!(rbm.decision, 2, "Price $185 outside [$135, $165] must settle Fail (OUT_OF_RANGE)");

    println!(
        "[CU][blender_binary] init={} | split={} | merge={} | trade_case2={} | buy_pm_amm={} | settle_oracle={} | redeem={}",
        m_init.compute_units_consumed,
        m_split.compute_units_consumed,
        m_merge.compute_units_consumed,
        m_trade_c2.compute_units_consumed,
        m_amm_buy.compute_units_consumed,
        m_settle.compute_units_consumed,
        m_redeem.compute_units_consumed,
    );
}
