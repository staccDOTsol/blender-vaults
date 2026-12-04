//! `blender_binary` v2 end-to-end suite (task items 1 to 4 and 6). Needs the SBF build of
//! the program (`target/deploy/blender_binary.so`), so every test is `#[ignore]` until
//! `scripts/build-all.sh` has run: `cargo test -p blender-tests --test e2e_v2_markets -- --ignored`.
//!
//! 1. seed fix: Gaussian pools open at the requested price (several p).
//! 2. reserves follow `L(t)` at constant price; released sets go to LPs.
//! 3. LP shares, in-kind deposit and withdrawal, post-settlement redemption, fee sweep.
//! 4. DECISION_SPLIT, void after `decide_end_slot`, guarded window extension.
//! 6. speed bump with quoter cancel / requote, per-slot taker cap; a taker who knows the next
//!    move cannot profit when the bump is at least the quoter's latency.

use blender_math::{gaussian_pm_amm_swap_exact_in, price_after_swap_wad};
use blender_tests::ix::{
    ix_binary_buy_outcome_amm, ix_binary_init_market, ix_binary_redeem_settled,
    ix_binary_seed_amm, ix_binary_split_mint,
};
use blender_tests::ix_v2::*;
use blender_tests::{
    advance_clock, assert_tx_fails, create_mint, create_token_account, funded_keypair,
    mint_tokens, new_svm_with_binary_only, pda_binary_amm_fail, pda_binary_amm_pass,
    pda_binary_escrow, pda_binary_fail_mint, pda_binary_market, pda_binary_pass_mint,
    read_anchor_pod, read_mint_supply, read_token_balance, send_tx, send_tx_ok, warp_clock,
    BinaryMarketPod, PREDICT_PM_AMM_ID, SYSTEM_PROGRAM_ID, TOKEN_2022_PROGRAM_ID,
};
use litesvm::LiteSVM;
use solana_keypair::Keypair;
use solana_pubkey::Pubkey;
use solana_signer::Signer;

const UNIT: u64 = 1_000_000;
const T0: i64 = 1_700_000_000;
const DAY: i64 = 86_400;

struct Env {
    svm: LiteSVM,
    admin: Keypair,
    coll: Pubkey,
}

#[derive(Clone, Copy)]
struct Mkt {
    market: Pubkey,
    pass_mint: Pubkey,
    fail_mint: Pubkey,
}

struct Acct {
    kp: Keypair,
    coll: Pubkey,
    pass: Pubkey,
    fail: Pubkey,
    lp: Option<Pubkey>,
}

fn env() -> Env {
    let mut svm = new_svm_with_binary_only();
    warp_clock(&mut svm, 100, T0);
    let admin = funded_keypair(&mut svm, 100_000_000_000);
    let coll = create_mint(&mut svm, &admin, &admin.pubkey(), 6, TOKEN_2022_PROGRAM_ID);
    Env { svm, admin, coll }
}

fn init_market(e: &mut Env, id: u64, mint_end: u64, decide_end: u64, expiry: i64, fee_bps: u16) -> Mkt {
    let admin = e.admin.pubkey();
    send_tx_ok(
        &mut e.svm,
        &[ix_binary_init_market(
            admin, admin, admin, e.coll, TOKEN_2022_PROGRAM_ID, id, 3, 2, UNIT, mint_end,
            decide_end, expiry, 0, 0, fee_bps, PREDICT_PM_AMM_ID,
        )],
        &e.admin,
        &[&e.admin],
        "init_binary_market",
    );
    let (market, _) = pda_binary_market(id);
    Mkt {
        market,
        pass_mint: pda_binary_pass_mint(&market).0,
        fail_mint: pda_binary_fail_mint(&market).0,
    }
}

fn add_ext(e: &mut Env, m: &Mkt, p: &ExtParams) {
    send_tx_ok(
        &mut e.svm,
        &[ix_init_market_ext(e.admin.pubkey(), m.market, TOKEN_2022_PROGRAM_ID, p)],
        &e.admin,
        &[&e.admin],
        "init_market_ext",
    );
}

fn account(e: &mut Env, m: &Mkt, collateral_units: u64, with_lp: bool) -> Acct {
    let kp = funded_keypair(&mut e.svm, 10_000_000_000);
    let owner = kp.pubkey();
    let coll = create_token_account(&mut e.svm, &e.admin, &e.coll, &owner, TOKEN_2022_PROGRAM_ID);
    let pass = create_token_account(&mut e.svm, &e.admin, &m.pass_mint, &owner, TOKEN_2022_PROGRAM_ID);
    let fail = create_token_account(&mut e.svm, &e.admin, &m.fail_mint, &owner, TOKEN_2022_PROGRAM_ID);
    let lp = with_lp.then(|| create_token_account(&mut e.svm, &e.admin, &pda_lp_mint(&m.market), &owner, TOKEN_2022_PROGRAM_ID));
    if collateral_units > 0 {
        let admin = e.admin.insecure_clone();
        mint_tokens(&mut e.svm, &admin, &e.coll, &coll, &admin, collateral_units * UNIT, TOKEN_2022_PROGRAM_ID);
    }
    Acct { kp, coll, pass, fail, lp }
}

fn split(e: &mut Env, m: &Mkt, a: &Acct, pairs: u64) {
    send_tx_ok(
        &mut e.svm,
        &[ix_binary_split_mint(
            a.kp.pubkey(), m.market, e.coll, pda_binary_escrow(&m.market).0, m.pass_mint,
            m.fail_mint, a.coll, a.pass, a.fail, TOKEN_2022_PROGRAM_ID, pairs,
        )],
        &a.kp,
        &[&a.kp],
        "split_mint",
    );
}

fn lp_accts(m: &Mkt, a: &Acct) -> LpAccounts {
    LpAccounts {
        owner: a.kp.pubkey(),
        market: m.market,
        owner_pass: a.pass,
        owner_fail: a.fail,
        owner_lp: a.lp.unwrap(),
        token_program: TOKEN_2022_PROGRAM_ID,
    }
}

fn mkt_pod(e: &Env, m: &Mkt) -> BinaryMarketPod {
    read_anchor_pod(&e.svm, &m.market)
}

fn ext_pod(e: &Env, m: &Mkt) -> MarketExtPod {
    read_anchor_pod(&e.svm, &pda_ext(&m.market))
}

fn swap(e: &mut Env, m: &Mkt, a: &Acct, amount: u64, pass_in: bool) -> Result<u64, String> {
    let (tin, tout) = if pass_in { (a.pass, a.fail) } else { (a.fail, a.pass) };
    let before = read_token_balance(&e.svm, &tout);
    let r = send_tx(
        &mut e.svm,
        &[ix_swap_v2(a.kp.pubkey(), m.market, tin, tout, TOKEN_2022_PROGRAM_ID, SYSTEM_PROGRAM_ID, amount, pass_in, 0)],
        &a.kp,
        &[&a.kp],
    );
    e.svm.expire_blockhash();
    match r {
        Ok(_) => Ok(read_token_balance(&e.svm, &tout) - before),
        Err(f) => Err(format!("{:?} {}", f.err, f.meta.logs.join(" | "))),
    }
}

// ---------------------------------------------------------------- item 1: seed fix ----

#[test]
#[ignore = "needs target/deploy/blender_binary.so (scripts/build-all.sh)"]
fn seed_fix_opens_gaussian_pools_at_the_requested_price() {
    let mut e = env();
    for (i, bps) in [1_000u16, 2_500, 5_000, 5_500, 6_200, 7_500, 9_000].into_iter().enumerate() {
        let m = init_market(&mut e, 900 + i as u64, 10_000, 20_000, T0 + DAY, 30);
        let lp = account(&mut e, &m, 10_000, false);
        send_tx_ok(
            &mut e.svm,
            &[ix_binary_seed_amm(
                lp.kp.pubkey(), m.market, e.coll, pda_binary_escrow(&m.market).0, m.pass_mint,
                m.fail_mint, pda_binary_amm_pass(&m.market).0, pda_binary_amm_fail(&m.market).0,
                lp.coll, TOKEN_2022_PROGRAM_ID, 10_000 * UNIT, bps,
            )],
            &lp.kp,
            &[&lp.kp],
            "seed_binary_amm",
        );
        let pod = mkt_pod(&e, &m);
        let got = pool_price_bps(&pod);
        assert!((got - bps as f64).abs() < 1.0, "requested {bps} bps, opened at {got}");
        assert!(pod.amm_pass_reserve <= 10_000 && pod.amm_fail_reserve <= 10_000);
        if bps == 6_200 {
            // v1 calibration opened this one at 6507 bps.
            assert_eq!((pod.amm_pass_reserve, pod.amm_fail_reserve, pod.amm_liquidity_l), (6_945, 10_000, 10_000));
        }
        // second seed tops up pro rata, ignoring the requested price
        let lp2 = account(&mut e, &m, 5_000, false);
        send_tx_ok(
            &mut e.svm,
            &[ix_binary_seed_amm(
                lp2.kp.pubkey(), m.market, e.coll, pda_binary_escrow(&m.market).0, m.pass_mint,
                m.fail_mint, pda_binary_amm_pass(&m.market).0, pda_binary_amm_fail(&m.market).0,
                lp2.coll, TOKEN_2022_PROGRAM_ID, 5_000 * UNIT, 9_500,
            )],
            &lp2.kp,
            &[&lp2.kp],
            "top-up seed",
        );
        let again = pool_price_bps(&mkt_pod(&e, &m));
        assert!((again - got).abs() < 1.0, "top-up moved price {got} -> {again}");
    }
}

// --------------------------------------------- item 2: L(t) scaling at constant price ----

#[test]
#[ignore = "needs target/deploy/blender_binary.so (scripts/build-all.sh)"]
fn reserves_follow_liquidity_decay_at_constant_price() {
    let mut e = env();
    let m = init_market(&mut e, 1, 1_000_000, 2_000_000, T0 + DAY, 100);
    let quoter = e.admin.pubkey();
    add_ext(&mut e, &m, &ExtParams::plain(quoter));
    let lp = account(&mut e, &m, 10_000, true);
    split(&mut e, &m, &lp, 10_000);
    send_tx_ok(&mut e.svm, &[ix_seed_amm_v2(&lp_accts(&m, &lp), 10_000, 6_200)], &lp.kp, &[&lp.kp], "seed_amm_v2");
    let p0 = pool_price_bps(&mkt_pod(&e, &m));
    assert!((p0 - 6_200.0).abs() < 1.0);
    let ext = ext_pod(&e, &m);
    assert_eq!((ext.l0, ext.decay_span_secs), (10_000, DAY as u64));

    let mut last_inactive = 0u64;
    // Each sync floors both reserves, so `y - x` can move by up to one base unit per sync, which
    // moves z by 1/L and the price by at most phi(z)/L <= 0.4/L. Bound the drift by that, per sync.
    for (k, hours_left) in [18i64, 12, 6, 1].into_iter().enumerate() {
        warp_clock(&mut e.svm, 100 + (24 - hours_left) as u64 * 9_000, T0 + DAY - hours_left * 3_600);
        send_tx_ok(&mut e.svm, &[ix_sync_liquidity(m.market)], &e.admin, &[&e.admin], "sync_liquidity");
        let pod = mkt_pod(&e, &m);
        let p = pool_price_bps(&pod);
        let tol_bps = 1e4 * 0.4 * (k as f64 + 1.0) / pod.amm_liquidity_l as f64;
        assert!((p - p0).abs() <= tol_bps.max(1.0), "{hours_left}h left: {p} vs {p0} (L {}, tol {tol_bps:.2})", pod.amm_liquidity_l);
        let expect_l = blender_math::decayed_liquidity(10_000, hours_left as u64 * 3_600, DAY as u64).unwrap();
        assert_eq!(pod.amm_liquidity_l, expect_l);
        let vp = read_token_balance(&e.svm, &pda_binary_amm_pass(&m.market).0);
        let vf = read_token_balance(&e.svm, &pda_binary_amm_fail(&m.market).0);
        let inactive = (vp - pod.amm_pass_reserve) + (vf - pod.amm_fail_reserve);
        assert!(inactive > last_inactive, "released inventory grows");
        last_inactive = inactive;
    }
    // the LP withdraws everything: active reserves and released sets
    let shares = read_token_balance(&e.svm, &lp.lp.unwrap());
    send_tx_ok(&mut e.svm, &[ix_withdraw_liquidity(&lp_accts(&m, &lp), shares, 0, 0)], &lp.kp, &[&lp.kp], "withdraw all");
    assert_eq!(read_token_balance(&e.svm, &lp.pass), 10_000);
    assert_eq!(read_token_balance(&e.svm, &lp.fail), 10_000);
}

// ------------------------------------- item 3: LP shares, fees, post-settlement exit ----

#[test]
#[ignore = "needs target/deploy/blender_binary.so (scripts/build-all.sh)"]
fn lp_shares_fee_sweep_and_post_settlement_redemption() {
    let mut e = env();
    let m = init_market(&mut e, 2, 1_000_000, 2_000_000, T0 + 30 * DAY, 200);
    let treasury = funded_keypair(&mut e.svm, 1_000_000_000);
    let mut p = ExtParams::plain(e.admin.pubkey());
    p.fee_recipient = treasury.pubkey();
    p.protocol_fee_share_bps = 2_500;
    add_ext(&mut e, &m, &p);
    // legacy AMM instructions refuse v2 markets
    let a = account(&mut e, &m, 10, false);
    assert_tx_fails(
        send_tx(&mut e.svm, &[ix_binary_buy_outcome_amm(a.kp.pubkey(), m.market, e.coll, pda_binary_escrow(&m.market).0, m.pass_mint, m.fail_mint, pda_binary_amm_pass(&m.market).0, pda_binary_amm_fail(&m.market).0, a.coll, a.pass, TOKEN_2022_PROGRAM_ID, UNIT, true, 0)], &a.kp, &[&a.kp]),
        "legacy buy on v2 market",
    );

    let lp1 = account(&mut e, &m, 20_000, true);
    split(&mut e, &m, &lp1, 20_000);
    send_tx_ok(&mut e.svm, &[ix_seed_amm_v2(&lp_accts(&m, &lp1), 20_000, 5_500)], &lp1.kp, &[&lp1.kp], "seed");
    let lp2 = account(&mut e, &m, 5_000, true);
    split(&mut e, &m, &lp2, 5_000);
    send_tx_ok(&mut e.svm, &[ix_deposit_liquidity(&lp_accts(&m, &lp2), 5_000, 5_000, 1)], &lp2.kp, &[&lp2.kp], "deposit");
    let s1 = read_token_balance(&e.svm, &lp1.lp.unwrap());
    let s2 = read_token_balance(&e.svm, &lp2.lp.unwrap());
    assert_eq!(s1, 20_000);
    assert!(s2 > 4_900 && s2 <= 5_000, "{s2}");
    let p_mid = pool_price_bps(&mkt_pod(&e, &m));
    assert!((p_mid - 5_500.0).abs() < 1.5, "deposit kept the price: {p_mid}");

    // trading generates fees (2%), a quarter to the protocol bucket
    let trader = account(&mut e, &m, 2_000, false);
    split(&mut e, &m, &trader, 2_000);
    for _ in 0..5 {
        swap(&mut e, &m, &trader, 300, false).unwrap();
        swap(&mut e, &m, &trader, 300, true).unwrap();
    }
    let ext = ext_pod(&e, &m);
    assert!(ext.protocol_fee_pass > 0 && ext.protocol_fee_fail > 0);
    assert!(ext.lp_fees_pass > 2 * ext.protocol_fee_pass);
    let tp = create_token_account(&mut e.svm, &e.admin, &m.pass_mint, &treasury.pubkey(), TOKEN_2022_PROGRAM_ID);
    let tf = create_token_account(&mut e.svm, &e.admin, &m.fail_mint, &treasury.pubkey(), TOKEN_2022_PROGRAM_ID);
    send_tx_ok(&mut e.svm, &[ix_sweep_fees(m.market, tp, tf, TOKEN_2022_PROGRAM_ID)], &e.admin, &[&e.admin], "sweep_fees");
    assert_eq!(read_token_balance(&e.svm, &tp), ext.protocol_fee_pass);
    assert_eq!(read_token_balance(&e.svm, &tf), ext.protocol_fee_fail);
    assert_eq!(ext_pod(&e, &m).protocol_fee_pass, 0);

    // settle PASS through the decider, then LPs exit and redeem the AMM inventory
    warp_clock(&mut e.svm, 1_000_001, T0 + 31 * DAY);
    send_tx_ok(&mut e.svm, &[blender_tests::ix::ix_binary_decide_authority(e.admin.pubkey(), m.market, true)], &e.admin, &[&e.admin], "decide PASS");
    let escrow = pda_binary_escrow(&m.market).0;
    for lp in [&lp1, &lp2] {
        let shares = read_token_balance(&e.svm, &lp.lp.unwrap());
        send_tx_ok(&mut e.svm, &[ix_withdraw_liquidity(&lp_accts(&m, lp), shares, 0, 0)], &lp.kp, &[&lp.kp], "withdraw after settlement");
        let pass = read_token_balance(&e.svm, &lp.pass);
        let c0 = read_token_balance(&e.svm, &lp.coll);
        send_tx_ok(&mut e.svm, &[ix_binary_redeem_settled(lp.kp.pubkey(), m.market, e.coll, escrow, m.pass_mint, lp.pass, lp.coll, TOKEN_2022_PROGRAM_ID, pass)], &lp.kp, &[&lp.kp], "redeem inventory");
        assert_eq!(read_token_balance(&e.svm, &lp.coll), c0 + pass * UNIT);
    }
    assert_eq!(read_mint_supply(&e.svm, &pda_lp_mint(&m.market)), 0);
    // escrow still covers every outstanding PASS
    assert!(read_token_balance(&e.svm, &escrow) >= read_mint_supply(&e.svm, &m.pass_mint) * UNIT);
}

// ----------------------------------------- item 4: split decision, void, extension ----

#[test]
#[ignore = "needs target/deploy/blender_binary.so (scripts/build-all.sh)"]
fn split_decision_void_and_guarded_window_extension() {
    let mut e = env();
    let escrow_of = |m: &Mkt| pda_binary_escrow(&m.market).0;

    // scalar decision 6200: PASS pays 62%, FAIL 38%
    let m = init_market(&mut e, 3, 500, 900, T0 + DAY, 0);
    let h = account(&mut e, &m, 100, false);
    split(&mut e, &m, &h, 100);
    warp_clock(&mut e.svm, 600, T0 + DAY);
    let outsider = funded_keypair(&mut e.svm, 1_000_000_000);
    assert_tx_fails(send_tx(&mut e.svm, &[ix_decide_authority_split(outsider.pubkey(), m.market, 6_200, &[])], &outsider, &[&outsider]), "non-decider");
    assert_tx_fails(send_tx(&mut e.svm, &[ix_decide_authority_split(e.admin.pubkey(), m.market, 10_001, &[])], &e.admin, &[&e.admin]), "bps > 10000");
    send_tx_ok(&mut e.svm, &[ix_decide_authority_split(e.admin.pubkey(), m.market, 6_200, &[])], &e.admin, &[&e.admin], "split 6200");
    let pod = mkt_pod(&e, &m);
    assert_eq!((pod.decision, payout_pass_bps(&pod), pod.settled), (3, 6_200, 1));
    let c0 = read_token_balance(&e.svm, &h.coll);
    send_tx_ok(&mut e.svm, &[ix_binary_redeem_settled(h.kp.pubkey(), m.market, e.coll, escrow_of(&m), m.pass_mint, h.pass, h.coll, TOKEN_2022_PROGRAM_ID, 100)], &h.kp, &[&h.kp], "redeem PASS");
    send_tx_ok(&mut e.svm, &[ix_binary_redeem_settled(h.kp.pubkey(), m.market, e.coll, escrow_of(&m), m.fail_mint, h.fail, h.coll, TOKEN_2022_PROGRAM_ID, 100)], &h.kp, &[&h.kp], "redeem FAIL");
    assert_eq!(read_token_balance(&e.svm, &h.coll) - c0, 100 * UNIT, "62 + 38");
    assert_eq!(read_token_balance(&e.svm, &escrow_of(&m)), 0);

    // void: undecided past decide_end_slot, anyone; one-sided holders get 50%
    let v = init_market(&mut e, 4, 1_500, 1_900, T0 + DAY, 0);
    let a = account(&mut e, &v, 10, false);
    split(&mut e, &v, &a, 10);
    assert_tx_fails(send_tx(&mut e.svm, &[ix_void_market(v.market, &[])], &e.admin, &[&e.admin]), "void before decide_end");
    warp_clock(&mut e.svm, 1_901, T0 + 2 * DAY);
    send_tx_ok(&mut e.svm, &[ix_void_market(v.market, &[])], &outsider, &[&outsider], "void");
    let pod = mkt_pod(&e, &v);
    assert_eq!((pod.decision, payout_pass_bps(&pod)), (3, 5_000));
    let c0 = read_token_balance(&e.svm, &a.coll);
    send_tx_ok(&mut e.svm, &[ix_binary_redeem_settled(a.kp.pubkey(), v.market, e.coll, escrow_of(&v), v.fail_mint, a.fail, a.coll, TOKEN_2022_PROGRAM_ID, 10)], &a.kp, &[&a.kp], "redeem FAIL at 50%");
    assert_eq!(read_token_balance(&e.svm, &a.coll) - c0, 5 * UNIT);

    // guarded extension: decider only, before expiry, forward, bounded, at most 3 times
    let x = init_market(&mut e, 5, 2_500, 3_000, T0 + 3 * DAY, 0);
    warp_clock(&mut e.svm, 2_600, T0 + 3 * DAY);
    let d = e.admin.pubkey();
    assert_tx_fails(send_tx(&mut e.svm, &[ix_extend_decide_window(outsider.pubkey(), x.market, 4_000)], &outsider, &[&outsider]), "non-decider");
    assert_tx_fails(send_tx(&mut e.svm, &[ix_extend_decide_window(d, x.market, 2_900)], &e.admin, &[&e.admin]), "backwards");
    assert_tx_fails(send_tx(&mut e.svm, &[ix_extend_decide_window(d, x.market, 3_000 + 432_001)], &e.admin, &[&e.admin]), "too long");
    let mut end = 3_000u64;
    for k in 1..=3u8 {
        end += 1_000;
        send_tx_ok(&mut e.svm, &[ix_extend_decide_window(d, x.market, end)], &e.admin, &[&e.admin], "extend");
        e.svm.expire_blockhash();
        assert_eq!(extensions_used(&mkt_pod(&e, &x)), k);
    }
    assert_tx_fails(send_tx(&mut e.svm, &[ix_extend_decide_window(d, x.market, end + 1_000)], &e.admin, &[&e.admin]), "4th extension");
    warp_clock(&mut e.svm, end + 1, T0 + 4 * DAY);
    assert_tx_fails(send_tx(&mut e.svm, &[ix_extend_decide_window(d, x.market, end + 500)], &e.admin, &[&e.admin]), "after expiry");
}

// ------------------------------------------- item 6: speed bump and taker cap ----

/// FAIL amount the quoter must sell to move the pool PASS price to `target_bps`.
fn requote_amount(pod: &BinaryMarketPod, target_bps: u64) -> u64 {
    let (mut lo, mut hi) = (1u64, pod.amm_fail_reserve * 4);
    while lo < hi {
        let mid = lo + (hi - lo) / 2;
        let q = gaussian_pm_amm_swap_exact_in(mid, pod.amm_fail_reserve, pod.amm_pass_reserve, pod.amm_liquidity_l, pod.amm_fee_bps).unwrap();
        if price_after_swap_wad(false, &q, pod.amm_liquidity_l).unwrap() < target_bps * 100_000 {
            lo = mid + 1;
        } else {
            hi = mid;
        }
    }
    lo
}

/// Taker value at fair `p`: PASS received at `p` minus FAIL paid at `1 - p` (units).
fn taker_pnl(pass_out: u64, fail_in: u64, p: f64) -> f64 {
    pass_out as f64 * p - fail_in as f64 * (1.0 - p)
}

fn inplay_market(e: &mut Env, id: u64, bump_slots: u16, cap: u64, quoter: &Keypair) -> (Mkt, Acct, Acct) {
    let m = init_market(e, id, 1_000_000, 2_000_000, T0 + 30 * DAY, 100);
    let p = ExtParams {
        quoter: quoter.pubkey(),
        fee_recipient: quoter.pubkey(),
        bump_slots,
        order_ttl_slots: 4,
        taker_cap_per_slot: cap,
        protocol_fee_share_bps: 0,
    };
    add_ext(e, &m, &p);
    let lp = account(e, &m, 100_000, true);
    split(e, &m, &lp, 100_000);
    send_tx_ok(&mut e.svm, &[ix_seed_amm_v2(&lp_accts(&m, &lp), 100_000, 6_200)], &lp.kp, &[&lp.kp], "seed");
    let taker = account(e, &m, 5_000, false);
    split(e, &m, &taker, 5_000);
    (m, lp, taker)
}

#[test]
#[ignore = "needs target/deploy/blender_binary.so (scripts/build-all.sh)"]
fn informed_taker_cannot_profit_when_bump_covers_quoter_latency() {
    let fair_after = 0.70; // the move the taker sees first
    let fail_in = 2_000u64;

    // control: no bump, the taker hits the stale 0.62 quote and profits at 0.70
    let mut e = env();
    let quoter = funded_keypair(&mut e.svm, 10_000_000_000);
    let (m0, _lp0, t0) = inplay_market(&mut e, 10, 0, 0, &quoter);
    let pass_out = swap(&mut e, &m0, &t0, fail_in, false).unwrap();
    let edge_no_bump = taker_pnl(pass_out, fail_in, fair_after);
    assert!(edge_no_bump > 100.0, "stale-quote edge without bump: {edge_no_bump}");

    // bump d = 2 slots >= quoter latency D = 2 slots
    let mut e = env();
    let quoter = funded_keypair(&mut e.svm, 10_000_000_000);
    let (m, lp, t) = inplay_market(&mut e, 11, 2, 0, &quoter);
    let q_acct = Acct {
        coll: Pubkey::default(),
        pass: create_token_account(&mut e.svm, &e.admin, &m.pass_mint, &quoter.pubkey(), TOKEN_2022_PROGRAM_ID),
        fail: create_token_account(&mut e.svm, &e.admin, &m.fail_mint, &quoter.pubkey(), TOKEN_2022_PROGRAM_ID),
        lp: None,
        kp: quoter.insecure_clone(),
    };
    // quoter inventory for re-centering
    send_tx_ok(&mut e.svm, &[ix_withdraw_liquidity(&lp_accts(&m, &lp), 25_000, 0, 0)], &lp.kp, &[&lp.kp], "lp frees inventory");
    let moved = read_token_balance(&e.svm, &lp.fail);
    blender_tests::transfer_tokens_checked(&mut e.svm, &e.admin.insecure_clone(), &lp.fail, &m.fail_mint, &q_acct.fail, &lp.kp, moved, 0, TOKEN_2022_PROGRAM_ID);

    // the taker cannot trade immediately
    assert!(swap(&mut e, &m, &t, fail_in, false).is_err(), "swap_v2 refused under the bump");
    // slot s: the taker commits
    let s = 5_000u64;
    warp_clock(&mut e.svm, s, T0 + 100);
    send_tx_ok(&mut e.svm, &[ix_commit_swap(t.kp.pubkey(), m.market, 1, t.fail, t.pass, TOKEN_2022_PROGRAM_ID, SYSTEM_PROGRAM_ID, fail_in, false, 0)], &t.kp, &[&t.kp], "commit");
    assert_eq!(ext_pod(&e, &m).pending_fail, fail_in);
    // execution before s + d is refused
    warp_clock(&mut e.svm, s + 1, T0 + 101);
    assert_tx_fails(send_tx(&mut e.svm, &[ix_execute_swap(e.admin.pubkey(), m.market, t.kp.pubkey(), 1, t.fail, t.pass, TOKEN_2022_PROGRAM_ID, SYSTEM_PROGRAM_ID)], &e.admin, &[&e.admin]), "early execute");
    // the taker cannot pull the order inside the window
    assert_tx_fails(send_tx(&mut e.svm, &[ix_cancel_swap(t.kp.pubkey(), m.market, t.kp.pubkey(), 1, t.fail, t.pass, TOKEN_2022_PROGRAM_ID, SYSTEM_PROGRAM_ID)], &t.kp, &[&t.kp]), "taker cancel");
    // slot s + D: the quoter re-centers to 0.70, then the order executes
    warp_clock(&mut e.svm, s + 2, T0 + 102);
    let need = requote_amount(&mkt_pod(&e, &m), 7_000);
    swap(&mut e, &m, &q_acct, need, false).expect("quoter requote is exempt from the bump");
    let p_now = pool_price_bps(&mkt_pod(&e, &m));
    assert!((p_now - 7_000.0).abs() < 5.0, "requoted to {p_now}");
    let before = read_token_balance(&e.svm, &t.pass);
    send_tx_ok(&mut e.svm, &[ix_execute_swap(e.admin.pubkey(), m.market, t.kp.pubkey(), 1, t.fail, t.pass, TOKEN_2022_PROGRAM_ID, SYSTEM_PROGRAM_ID)], &e.admin, &[&e.admin], "execute");
    let got = read_token_balance(&e.svm, &t.pass) - before;
    let edge_bump = taker_pnl(got, fail_in, fair_after);
    assert!(edge_bump <= 0.0, "taker edge with d >= D must be <= 0, got {edge_bump}");
    assert_eq!(ext_pod(&e, &m).pending_fail, 0);
    assert!(e.svm.get_account(&pda_order(&m.market, &t.kp.pubkey(), 1)).map(|a| a.lamports).unwrap_or(0) == 0);

    // quoter cancel before execution refunds the taker
    warp_clock(&mut e.svm, s + 10, T0 + 110);
    let f0 = read_token_balance(&e.svm, &t.fail);
    send_tx_ok(&mut e.svm, &[ix_commit_swap(t.kp.pubkey(), m.market, 2, t.fail, t.pass, TOKEN_2022_PROGRAM_ID, SYSTEM_PROGRAM_ID, 500, false, 0)], &t.kp, &[&t.kp], "commit 2");
    send_tx_ok(&mut e.svm, &[ix_cancel_swap(quoter.pubkey(), m.market, t.kp.pubkey(), 2, t.fail, t.pass, TOKEN_2022_PROGRAM_ID, SYSTEM_PROGRAM_ID)], &quoter, &[&quoter], "quoter cancel");
    assert_eq!(read_token_balance(&e.svm, &t.fail), f0);

    // after expiry anyone refunds
    send_tx_ok(&mut e.svm, &[ix_commit_swap(t.kp.pubkey(), m.market, 3, t.fail, t.pass, TOKEN_2022_PROGRAM_ID, SYSTEM_PROGRAM_ID, 500, false, 0)], &t.kp, &[&t.kp], "commit 3");
    warp_clock(&mut e.svm, s + 10 + 2 + 4 + 1, T0 + 130);
    send_tx_ok(&mut e.svm, &[ix_cancel_swap(e.admin.pubkey(), m.market, t.kp.pubkey(), 3, t.fail, t.pass, TOKEN_2022_PROGRAM_ID, SYSTEM_PROGRAM_ID)], &e.admin, &[&e.admin], "expired refund");
    assert_eq!(read_token_balance(&e.svm, &t.fail), f0);
}

#[test]
#[ignore = "needs target/deploy/blender_binary.so (scripts/build-all.sh)"]
fn per_slot_taker_cap() {
    let mut e = env();
    let quoter = funded_keypair(&mut e.svm, 10_000_000_000);
    let (m, _lp, t) = inplay_market(&mut e, 12, 0, 1_000, &quoter);
    swap(&mut e, &m, &t, 800, false).unwrap();
    assert!(swap(&mut e, &m, &t, 300, false).is_err(), "cap 1000 per slot");
    advance_clock(&mut e.svm, 1, 1);
    swap(&mut e, &m, &t, 300, false).unwrap();
}
