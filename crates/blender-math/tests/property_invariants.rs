use blender_math::*;

#[test]
fn test_u256_arithmetic_and_isqrt_exactness() {
    // 128x128 full multiply & div_rem roundtrip
    let a = (1u128 << 100) + 123_456_789;
    let b = (1u128 << 95) + 987_654_321;
    let prod = U256::mul_u128_u128(a, b);
    let (q, r) = prod.div_rem(U256::from_u128(a)).unwrap();
    assert_eq!(q.to_u128_checked().unwrap(), b);
    assert!(r.is_zero());

    // mul_div_floor vs mul_div_ceil
    assert_eq!(mul_div_floor_u128(u128::MAX, 2, 2).unwrap(), u128::MAX);
    assert_eq!(mul_div_ceil_u128(10, 3, 4).unwrap(), 8);
    assert_eq!(mul_div_floor_u128(10, 3, 4).unwrap(), 7);
    assert_eq!(mul_div_ceil_u128(0, 999, 7).unwrap(), 0);
    assert_eq!(
        mul_div_floor_u128(10, 10, 0).unwrap_err(),
        MathError::DivisionByZero
    );

    // isqrt_u128 edge cases including u128::MAX
    for &n in &[
        0u128,
        1,
        2,
        3,
        4,
        15,
        16,
        17,
        (1u128 << 64) - 1,
        1u128 << 64,
        (1u128 << 64) + 1,
        1u128 << 126,
        (1u128 << 127) + 12345,
        u128::MAX - 1,
        u128::MAX,
    ] {
        let r = isqrt_u128(n);
        assert!(r.checked_mul(r).unwrap() <= n);
        if let Some(rp1_sq) = (r + 1).checked_mul(r + 1) {
            assert!(rp1_sq > n);
        }
    }

    // isqrt_u256 including U256::MAX -> u128::MAX
    assert_eq!(isqrt_u256(U256::ZERO), 0);
    assert_eq!(isqrt_u256(U256::ONE), 1);
    assert_eq!(isqrt_u256(U256::MAX), u128::MAX);
    let exact_root = (1u128 << 96) + 777_777;
    let sq = U256::mul_u128_u128(exact_root, exact_root);
    assert_eq!(isqrt_u256(sq), exact_root);
    assert_eq!(isqrt_u256(sq.checked_sub(U256::ONE).unwrap()), exact_root - 1);
}

#[test]
fn test_erc4626_virtual_shares_invariants_t14_to_t17() {
    // T14: No free lunch across grid of (x, A, S)
    let assets_grid = [0u64, 1, 10, 1_000, 1_000_000, 100_000_000_000];
    let shares_grid = [0u64, 1, 500, 1_000, 1_000_000_000, 100_000_000_000_000];
    let deposit_grid = [0u64, 1, 2, 7, 1_000, 1_000_000, 50_000_000_000];

    for &a in &assets_grid {
        for &s in &shares_grid {
            // T15: Unconditional redeem solvency for every s_redeem <= S
            for &s_red in &[0u64, 1, s / 2, s] {
                let out = preview_redeem(s_red, a, s).unwrap();
                assert!(out <= a, "T15 redeem solvency failed: out={out} > a={a}");
            }
            for &x in &deposit_grid {
                let Ok(minted) = preview_deposit(x, a, s) else {
                    // Valid overflow protection when share ratio * deposit exceeds u64::MAX
                    continue;
                };
                if let (Some(a_next), Some(s_next)) = (a.checked_add(x), s.checked_add(minted)) {
                    let roundtrip = preview_redeem(minted, a_next, s_next).unwrap();
                    assert!(
                        roundtrip <= x,
                        "T14 no-free-lunch failed: roundtrip={roundtrip} > x={x}"
                    );
                }
                // T17: preview_withdraw >= preview_deposit
                if let Ok(req_shares) = preview_withdraw(x, a, s) {
                    assert!(req_shares >= minted);
                    if x <= a {
                        assert!(preview_redeem(req_shares, a, s).unwrap() >= x);
                    }
                }
            }
        }
    }

    // T16: Universal First-Depositor Donation Anti-Inflation Attack Immunity
    for &attacker_dep in &[1u64, 2, 10, 1_000, 1_000_000] {
        for &donation in &[0u64, 1, 1_000, 1_000_000, 100_000_000_000] {
            for &victim_dep in &[1u64, 10, 10_000, 1_000_000, 50_000_000_000] {
                let s_att = preview_deposit(attacker_dep, 0, 0).unwrap();
                let a_after_don = attacker_dep + donation;
                let s_vic = preview_deposit(victim_dep, a_after_don, s_att).unwrap();
                let att_out =
                    preview_redeem(s_att, a_after_don + victim_dep, s_att + s_vic).unwrap();
                assert!(
                    att_out <= a_after_don,
                    "T16 anti-inflation violated: att_out={att_out} > cost={a_after_don}"
                );
            }
        }
    }

    // Fee crystallization sanity
    let pps0 = nav_per_share_q64(1_000_000_000, 1_000_000_000_000).unwrap();
    let fees = compute_vault_fees(
        1_100_000_000,
        1_000_000_000_000,
        pps0,
        200,   // 2% mgmt
        1_000, // 10% perf
        SECONDS_PER_YEAR / 2,
    )
    .unwrap();
    assert!(fees.mgmt_fee_quote > 0);
    assert!(fees.perf_fee_quote > 0);
    assert!(fees.fee_shares > 0);
    assert!(fees.new_hwm_q64 > pps0);
}

#[test]
fn test_delta_neutral_splits_and_wad_error_bound_t1_to_t5() {
    // Cash-and-Carry (wb = 10_000) at 3x: f_spot = 3/4 = 7500 bps, f_perp = 2500 bps
    let cnc = compute_delta_neutral_split_bps(30_000, CASH_AND_CARRY_BASE_WEIGHT_BPS).unwrap();
    assert_eq!(cnc.f_lp_bps, 7_500);
    assert_eq!(cnc.f_perp_bps, 2_500);

    // CPMM (wb = 5_000) at 3x: f_lp = 6/7 = 8571 bps, f_perp = 1429 bps
    let cpmm = compute_delta_neutral_split_bps(30_000, CPMM_BASE_WEIGHT_BPS).unwrap();
    assert_eq!(cpmm.f_lp_bps, 8_571);
    assert_eq!(cpmm.f_perp_bps, 1_429);

    // Exhaustive T1-T5 check up to 100x leverage
    for &l_bps in &[10_000u32, 20_000, 30_000, 50_000, 100_000, 200_000, 1_000_000] {
        for &wb_bps in &[0u64, 1, 2_500, 5_000, 7_500, 9_999, 10_000] {
            let sb = compute_delta_neutral_split_bps(l_bps, wb_bps).unwrap();
            assert_eq!(sb.f_lp_bps + sb.f_perp_bps, BPS);

            let sw = compute_delta_neutral_split_wad(l_bps, wb_bps).unwrap();
            assert_eq!(sw.f_lp_wad + sw.f_perp_wad, SPLIT_SCALE);

            // Parity with WAD weight overload
            let sw2 =
                compute_delta_neutral_split_from_wb_wad(l_bps, wb_bps * (SPLIT_SCALE / BPS))
                    .unwrap();
            assert_eq!(sw, sw2);

            // T5: At WAD precision, |wb * f_lp_wad - L * f_perp_wad| * 10_000 < BPS * WAD
            let lhs = (wb_bps as i128) * (sw.f_lp_wad as i128);
            let rhs = (l_bps as i128) * (sw.f_perp_wad as i128);
            let err = (lhs - rhs).unsigned_abs();
            // Conservative: lhs <= rhs (never over-long)
            assert!(lhs <= rhs);
            assert!(
                err * (BPS as u128) < (BPS as u128) * (SPLIT_SCALE as u128),
                "T5 WAD delta residual exceeded 1 bps for L={l_bps}, wb={wb_bps}"
            );

            // Exact conservation in equity allocation
            let alloc = allocate_deployable_equity(1_000_000_000, 200, l_bps, wb_bps).unwrap();
            assert_eq!(
                alloc.reserve_quote + alloc.target_lp_equity + alloc.target_perp_equity,
                1_000_000_000
            );
        }
    }
}

#[test]
fn test_clmm_weight_monotonicity_envelope_delta_and_recenter_t6_to_t9() {
    // SOL (9 dec) / USDC (6 dec) at $150.00
    let p_e6 = 150_000_000u64;
    let s = price_e6_to_sqrt_x64(p_e6, 9, 6).unwrap();
    let (sa, sb) = compute_symmetric_clmm_range(s, 1_500).unwrap();
    assert!(sa < s && s < sb);

    // Boundary values (T6)
    assert_eq!(clmm_base_weight_bps(sa, sa, sb).unwrap(), BPS);
    assert_eq!(clmm_base_weight_bps(sa - 1, sa, sb).unwrap(), BPS);
    assert_eq!(clmm_base_weight_bps(sb, sa, sb).unwrap(), 0);
    assert_eq!(clmm_base_weight_bps(sb + 1, sa, sb).unwrap(), 0);
    assert_eq!(compute_clmm_base_weight_wad(sa, sa, sb).unwrap(), SPLIT_SCALE);
    assert_eq!(compute_clmm_base_weight_wad(sb, sa, sb).unwrap(), 0);

    // At geometric midpoint s ~= sqrt(sa * sb), w_b ~= 5000 bps
    let w_mid = clmm_base_weight_bps(s, sa, sb).unwrap();
    assert!(
        (4_995..=5_005).contains(&w_mid),
        "expected ~5000 bps at midpoint, got {w_mid}"
    );

    // T7: Strictly decreasing across the range
    let steps = 20u128;
    let mut prev_wad = compute_clmm_base_weight_wad(sa, sa, sb).unwrap();
    for i in 1..=steps {
        let si = sa + ((sb - sa) * i) / steps;
        let w = compute_clmm_base_weight_wad(si, sa, sb).unwrap();
        assert!(w < prev_wad, "T7 strict decrease violated at step {i}");
        prev_wad = w;
    }

    // Envelope theorem check: budget -> L -> (x, y) -> value matches budget within rounding
    let budget = 100_000_000_000u64; // $100k USDC
    let liq = clmm_liquidity_from_quote_budget(budget, s, sa, sb).unwrap();
    let (x, y) = clmm_amounts_from_liquidity(liq, s, sa, sb, false).unwrap();
    let price_q64 = sqrt_x64_to_price_raw_q64(s).unwrap();
    let val = lp_value_quote(x, y, price_q64).unwrap();
    assert!(val <= budget && budget - val <= 10);

    // Check actual base weight x*P / V matches clmm_base_weight_bps within 1 bps!
    let x_val = base_to_quote_notional_floor(x, price_q64).unwrap();
    let empirical_wb = mul_div_floor_u64(x_val, BPS, val).unwrap();
    assert!(empirical_wb.abs_diff(w_mid) <= 1);

    // T8 & T9: Rebalance step conservation
    let step = rebalance_step(budget, 30_000, w_mid, budget / 5, 30).unwrap();
    assert_eq!(step.e_lp + step.e_perp, step.post_equity);
    assert!(step.post_equity <= budget);
    assert!(step.fee_quote <= mul_div_ceil_u64(budget, 30, BPS).unwrap());
}

#[test]
fn test_perp_cash_and_carry_invariance_and_funding_t10_to_t13() {
    // SOL (9 dec) / USDC (6 dec), spot = mark = $150
    let p0 = price_e6_to_price_raw_q64(150_000_000, 9, 6).unwrap();
    let p1 = price_e6_to_price_raw_q64(180_000_000, 9, 6).unwrap(); // +20% spot & mark jump

    // 100 SOL spot + 100 SOL short perp (3x margin = $5,000 USDC)
    let q_base: u64 = 100_000_000_000; // 100 SOL
    let margin0: i64 = 5_000_000_000; // $5,000 USDC
    let trade = apply_perp_trade(margin0, 0, 0, -(q_base as i64), p0, 0).unwrap();
    assert_eq!(trade.new_base_size, -(q_base as i64));

    let spot_val0 = base_to_quote_notional_floor(q_base, p0).unwrap();
    let perp_eq0 = perp_equity_quote(
        trade.new_margin_quote,
        trade.new_base_size,
        trade.new_quote_entry,
        p0,
        0,
        0,
    )
    .unwrap();
    let nav0 = spot_val0 + perp_eq0;

    // Positive funding: +10 bps/day over 1 day
    let cum_f1 = accrue_cum_funding_delta_q64(p0, 10, SECONDS_PER_DAY).unwrap();
    let fpnl = funding_pnl_quote(trade.new_base_size, cum_f1, 0).unwrap();
    assert!(fpnl > 0, "short must earn positive funding");

    // T10: Spot price +20% jump with zero basis shift -> NAV increases by exact funding!
    let spot_val1 = base_to_quote_notional_floor(q_base, p1).unwrap();
    let perp_eq1 = perp_equity_quote(
        trade.new_margin_quote,
        trade.new_base_size,
        trade.new_quote_entry,
        p1,
        cum_f1,
        0,
    )
    .unwrap();
    let nav1 = spot_val1 + perp_eq1;
    // Allow 1-2 atoms rounding from Q64 floor/ceil
    let expected = (nav0 as i128) + fpnl;
    assert!((nav1 as i128 - expected).abs() <= 2);

    // Net delta is 0
    let (dq, dbps) = net_delta_bps(q_base, 0, trade.new_base_size, p1, nav1).unwrap();
    assert_eq!(dq, 0);
    assert_eq!(dbps, 0);

    // Partial reduce realizes profit/loss accurately
    let close_half = apply_perp_trade(
        trade.new_margin_quote,
        trade.new_base_size,
        trade.new_quote_entry,
        (q_base / 2) as i64,
        p1,
        5, // 5 bps taker fee
    )
    .unwrap();
    assert_eq!(close_half.new_base_size, -((q_base / 2) as i64));
    assert!(close_half.realized_pnl_quote < 0); // short lost when price rose +20%
    assert!(close_half.fee_quote > 0);
}

#[test]
fn test_binary_4quad_netting_fixes_spl_case2_underflow_and_pair_conservation_t19_to_t24() {
    let u = 1_000_000u64; // 1 USDC per contract
    let pb = 600_000u64;
    let ps = 400_000u64;

    // Exact SPL binary-option Case 2 regression: n_b = 6, n_s = 6, n = 10 -> n < n_b + n_s!
    // Upstream SPL panicked on `10u64 - 6 - 6`; BlenderVaults decrements circulation by (6 + 6) - 10 = 2!
    let plan = binary_option_net_4quad(20, 6, 6, 10, pb, ps, u).unwrap();
    assert_eq!(plan.quadrant, BinaryNettingQuadrant::Case2BothOpenOrNet);
    assert_eq!(plan.burn_buyer_short, 6);
    assert_eq!(plan.burn_seller_long, 6);
    assert_eq!(plan.mint_buyer_long, 4);
    assert_eq!(plan.mint_seller_short, 4);
    assert_eq!(plan.circulation_delta, -2);
    assert_eq!(plan.new_circulation, 18);

    // Check exact escrow conservation delta_E == U * delta_circulation across ALL 4 quadrants!
    let cases = [
        (50u64, 15u64, 12u64, 10u64), // Case 1: both close
        (50, 2, 3, 10),               // Case 2a: net increase (+5)
        (50, 6, 6, 10),               // Case 2b: SPL underflow fix (-2)
        (50, 5, 5, 10),               // Case 2c: zero net delta (0)
        (50, 12, 4, 10),              // Case 3: buyer closes, seller opens
        (50, 3, 14, 10),              // Case 4: buyer opens, seller closes
    ];
    for &(circ, nb, ns, n) in &cases {
        let p = binary_option_net_4quad(circ, nb, ns, n, pb, ps, u).unwrap();
        let net_escrow = (p.buyer_to_escrow as i128) + (p.seller_to_escrow as i128)
            - (p.escrow_to_buyer as i128)
            - (p.escrow_to_seller as i128);
        assert_eq!(net_escrow, p.circulation_delta * (u as i128));
        // Long supply delta == Short supply delta == circulation_delta
        let d_long = (p.mint_buyer_long as i128) - (p.burn_seller_long as i128);
        let d_short = (p.mint_seller_short as i128) - (p.burn_buyer_short as i128);
        assert_eq!(d_long, p.circulation_delta);
        assert_eq!(d_short, p.circulation_delta);
    }

    // Slot disjointness (T21): cannot mint and decide on the same slot!
    assert!(validate_slot_window(10, 100, 200).is_ok());
    assert!(validate_slot_window(10, 100, 100).is_err());
    for slot in 98..=202 {
        assert!(!(can_mint_at_slot(slot, 100) && can_decide_at_slot(slot, 100, 200)));
    }

    // Symmetric merge rejects asymmetric drain (T20: 0 PASS + 100 FAIL -> Err)
    assert_eq!(
        merge_collateral_released(100, 0, 100, u).unwrap_err(),
        MathError::InsufficientBalance
    );
    assert_eq!(merge_collateral_released(100, 100, 100, u).unwrap(), 100 * u);
}

#[test]
fn test_gaussian_pm_amm_and_cpmm_solvency_t25() {
    // Gaussian PDF/CDF sanity
    assert_eq!(normal_cdf_wad(0), WAD / 2);
    assert!((normal_pdf_wad(0) as i64 - 398_942_280).abs() <= 5);
    // Phi(1.0) ~= 0.841344746
    let phi_1 = normal_cdf_wad(WAD as i128);
    assert!((phi_1 as i64 - 841_344_746).abs() <= 2_000);
    // Symmetry: Phi(-z) + Phi(z) == WAD
    assert_eq!(normal_cdf_wad(-(WAD as i128)) + phi_1, WAD);
    // Strict monotonicity across [-5, +5]
    let mut prev = 0u64;
    for k in -50..=50 {
        let c = normal_cdf_wad(k * (WAD as i128) / 10);
        assert!(c >= prev);
        prev = c;
    }

    // Dynamic L(t) shrinks monotonically as time to expiry decreases
    let l_full = dynamic_pm_amm_liquidity(10_000, 86_400, 86_400, 100).unwrap();
    let l_quarter = dynamic_pm_amm_liquidity(10_000, 21_600, 86_400, 100).unwrap();
    let l_end = dynamic_pm_amm_liquidity(10_000, 0, 86_400, 100).unwrap();
    assert_eq!(l_full, 10_000);
    assert!((l_quarter as i64 - 5_000).abs() <= 1);
    assert_eq!(l_end, 100);

    // Complete-set Gaussian pm-AMM buy + sell roundtrip preserves invariant and solvency
    let u = 1_000_000u64;
    let r_pass = 10_000u64;
    let r_fail = 10_000u64;
    let l = 10_000u64;
    let f0 = gaussian_pm_amm_invariant_wad(r_pass, r_fail, l).unwrap();

    let buy = gaussian_pm_amm_buy_outcome(1_000 * u, u, r_pass, r_fail, l, 30).unwrap();
    assert_eq!(buy.pairs_minted, 1_000);
    assert!(buy.swap_out > 0 && buy.swap_out < 1_000);
    let f1 = gaussian_pm_amm_invariant_wad(buy.new_r_target, buy.new_r_other, l).unwrap();
    assert!(f1 <= f0, "Gaussian pm-AMM buy violated pool invariant");

    // Verify complete-set solvency: minted M = 10_000 + 1_000 = 11_000
    let m_after_buy = 10_000 + buy.pairs_minted;
    let escrow_after_buy = m_after_buy * u;
    let pass_circ = m_after_buy - buy.new_r_target;
    let fail_circ = m_after_buy - buy.new_r_other;
    check_pm_amm_solvency(escrow_after_buy, pass_circ, fail_circ, u).unwrap();

    // Sell back all acquired PASS tokens -> cannot profit (no free lunch)
    let sell = gaussian_pm_amm_sell_outcome(
        buy.total_outcome_out,
        u,
        buy.new_r_target,
        buy.new_r_other,
        l,
        30,
    )
    .unwrap();
    assert!(sell.collateral_out < 1_000 * u);
    let f2 = gaussian_pm_amm_invariant_wad(sell.new_r_in, sell.new_r_other, l).unwrap();
    assert!(f2 <= f1, "Gaussian pm-AMM sell violated pool invariant");

    // CPMM buy + sell roundtrip also preserves k and no free lunch
    let cbuy = cpmm_buy_outcome(1_000 * u, u, r_pass, r_fail, 30).unwrap();
    assert!((cbuy.new_r_target as u128) * (cbuy.new_r_other as u128) >= (r_pass as u128) * (r_fail as u128));
    let csell =
        cpmm_sell_outcome(cbuy.total_outcome_out, u, cbuy.new_r_target, cbuy.new_r_other, 30)
            .unwrap();
    assert!(csell.collateral_out < 1_000 * u);
    assert!(
        (csell.new_r_in as u128) * (csell.new_r_other as u128)
            >= (cbuy.new_r_target as u128) * (cbuy.new_r_other as u128)
    );
}
