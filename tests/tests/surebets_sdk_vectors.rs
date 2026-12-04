//! Fixtures for the TypeScript SDK in `packages/surebets-sdk`, generated from this crate's own
//! instruction builders (`ix.rs`, `ix_v2.rs`, `lock.rs`), the account mirrors (`BinaryMarketPod`,
//! `MarketExtPod`, `LockCursorPod`) and `blender-math`, so the SDK is checked byte for byte
//! against the Rust side instead of against itself.
//!
//! `SUREBETS_SDK_WRITE_FIXTURES=1 cargo test -p blender-tests --test surebets_sdk_vectors`
//! writes `packages/surebets-sdk/test/fixtures/rust_vectors.json`; without the variable the
//! test fails when the committed file no longer matches what the builders and the math produce.

use blender_math::{
    decayed_liquidity, exp_neg_wad, gaussian_pm_amm_invariant_wad, gaussian_pm_amm_prob_pass_wad,
    gaussian_pm_amm_swap_exact_in, gaussian_seed_reserves, gaussian_sell_for_pairs, grow_pro_rata,
    lp_deposit_in_kind, lp_withdraw_in_kind, normal_cdf_wad, normal_inv_cdf_wad, normal_pdf_wad,
    price_after_swap_wad, scale_reserves, shrink_pro_rata, MathError,
};
use blender_tests::ix::{
    ix_binary_init_market, ix_binary_merge_burn, ix_binary_redeem_settled, ix_binary_split_mint,
};
use blender_tests::ix_v2::{
    ix_cancel_swap, ix_commit_swap, ix_deposit_liquidity, ix_execute_swap, ix_init_market_ext,
    ix_redeem_settled_world, ix_seed_amm_v2, ix_swap_v2, ix_sweep_fees, ix_sync_liquidity,
    ix_withdraw_liquidity, pda_ext, pda_lp_mint, pda_order, ExtParams, LpAccounts, MarketExtPod,
};
use blender_tests::lock::{ix_begin_lock, ix_record_lock, pda_lock_cursor, LockCursorPod, USDC_MINT};
use blender_tests::world::{ata, CASH_MINT};
use blender_tests::{
    pda_binary_amm_fail, pda_binary_amm_pass, pda_binary_escrow, pda_binary_fail_mint,
    pda_binary_market, pda_binary_pass_mint, workspace_root, BinaryMarketPod, PREDICT_PM_AMM_ID,
    TOKEN_2022_PROGRAM_ID, TOKEN_PROGRAM_ID,
};
use serde_json::{json, Map, Value};
use solana_instruction::Instruction;
use solana_pubkey::Pubkey;

const FIXTURE: &str = "packages/surebets-sdk/test/fixtures/rust_vectors.json";

/// Deterministic test key: 32 copies of `tag` (any 32 bytes work for builders and PDAs).
fn key(tag: u8) -> Pubkey {
    Pubkey::new_from_array([tag; 32])
}

fn s<T: ToString>(v: T) -> Value {
    Value::String(v.to_string())
}

fn hex(b: &[u8]) -> String {
    b.iter().map(|x| format!("{x:02x}")).collect()
}

fn err_name(e: MathError) -> Value {
    json!({ "err": format!("{e:?}") })
}

fn ix_json(name: &str, args: Value, ix: &Instruction) -> Value {
    json!({
        "name": name,
        "args": args,
        "programId": ix.program_id.to_string(),
        "accounts": ix.accounts.iter().map(|m| json!([m.pubkey.to_string(), m.is_signer, m.is_writable])).collect::<Vec<_>>(),
        "data": hex(&ix.data),
    })
}

fn opportunity(tag: u8) -> [u8; 32] {
    core::array::from_fn(|i| tag ^ (i as u8).wrapping_mul(37))
}

// ------------------------------------------------------------------------- builders ----

fn builders() -> Vec<Value> {
    let mut out = Vec::new();

    // 0 init_binary_market (two ids, one negative threshold to pin the i64 encoding)
    for (market_id, threshold, upper, kind) in [
        (0x1122_3344_5566_7788u64, -5i64, 7u64, 3u8),
        (1u64, 0i64, 0u64, 4u8),
    ] {
        let (creator, decider, oracle) = (key(1), key(2), key(3));
        let ix = ix_binary_init_market(
            creator, decider, oracle, USDC_MINT, TOKEN_PROGRAM_ID, market_id, kind, 2, 1_000_000,
            500_000_000, 500_432_000, 1_800_000_000, threshold, upper, 30, PREDICT_PM_AMM_ID,
        );
        out.push(ix_json(
            "initBinaryMarket",
            json!({
                "creator": creator.to_string(), "decider": decider.to_string(), "oracleAccount": oracle.to_string(),
                "collateralMint": USDC_MINT.to_string(), "tokenProgram": TOKEN_PROGRAM_ID.to_string(),
                "marketId": s(market_id), "predicateKind": kind, "ammCurve": 2, "unitCollateral": s(1_000_000u64),
                "mintEndSlot": s(500_000_000u64), "decideEndSlot": s(500_432_000u64), "expiryTs": s(1_800_000_000i64),
                "thresholdI64": s(threshold), "upperBoundU64": s(upper), "ammFeeBps": 30,
                "externalPmAmmPool": PREDICT_PM_AMM_ID.to_string(),
            }),
            &ix,
        ));
    }

    let (market, _) = pda_binary_market(1);
    let escrow = pda_binary_escrow(&market).0;
    let pass_mint = pda_binary_pass_mint(&market).0;
    let fail_mint = pda_binary_fail_mint(&market).0;

    // 1 split_mint / 2 merge_burn
    for (name, disc_fn) in [
        ("splitMint", ix_binary_split_mint as fn(_, _, _, _, _, _, _, _, _, _, _) -> Instruction),
        ("mergeBurn", ix_binary_merge_burn),
    ] {
        let ix = disc_fn(
            key(4), market, USDC_MINT, escrow, pass_mint, fail_mint, key(5), key(6), key(7),
            TOKEN_PROGRAM_ID, 123_456_789,
        );
        out.push(ix_json(
            name,
            json!({
                "user": key(4).to_string(), "market": market.to_string(), "collateralMint": USDC_MINT.to_string(),
                "userCollateral": key(5).to_string(), "userPass": key(6).to_string(), "userFail": key(7).to_string(),
                "tokenProgram": TOKEN_PROGRAM_ID.to_string(), "pairs": s(123_456_789u64),
            }),
            &ix,
        ));
    }

    // 9 redeem_settled (collateral market) and the World-backed variant (other mint appended)
    let ix = ix_binary_redeem_settled(
        key(8), market, USDC_MINT, escrow, pass_mint, key(9), key(10), TOKEN_PROGRAM_ID, 42,
    );
    out.push(ix_json(
        "redeemSettled",
        json!({
            "holder": key(8).to_string(), "market": market.to_string(), "collateralMint": USDC_MINT.to_string(),
            "redeemedMint": pass_mint.to_string(), "holderOutcome": key(9).to_string(),
            "holderCollateral": key(10).to_string(), "tokenProgram": TOKEN_PROGRAM_ID.to_string(), "amount": s(42u64),
        }),
        &ix,
    ));
    let ix = ix_redeem_settled_world(key(8), market, fail_mint, pass_mint, key(9), key(10), 43);
    out.push(ix_json(
        "redeemSettledWorld",
        json!({
            "holder": key(8).to_string(), "market": market.to_string(), "collateralMint": CASH_MINT.to_string(),
            "collateralEscrow": ata(&market, &CASH_MINT, &TOKEN_2022_PROGRAM_ID).to_string(),
            "redeemedMint": fail_mint.to_string(), "otherMint": pass_mint.to_string(),
            "holderOutcome": key(9).to_string(), "holderCollateral": key(10).to_string(),
            "tokenProgram": TOKEN_2022_PROGRAM_ID.to_string(), "amount": s(43u64),
        }),
        &ix,
    ));

    // 14 init_market_ext
    let p = ExtParams {
        quoter: key(11),
        fee_recipient: key(12),
        bump_slots: 3,
        order_ttl_slots: 150,
        taker_cap_per_slot: 9_000_000_000,
        protocol_fee_share_bps: 2_500,
    };
    let params = json!({
        "quoter": key(11).to_string(), "feeRecipient": key(12).to_string(), "bumpSlots": 3, "orderTtlSlots": 150,
        "takerCapPerSlot": s(9_000_000_000u64), "protocolFeeShareBps": 2_500,
    });
    let ix = ix_init_market_ext(key(1), market, TOKEN_2022_PROGRAM_ID, &p);
    out.push(ix_json(
        "initMarketExt",
        json!({ "creator": key(1).to_string(), "market": market.to_string(), "tokenProgram": TOKEN_2022_PROGRAM_ID.to_string(), "params": params }),
        &ix,
    ));

    // 16 seed_amm_v2 / 17 deposit_liquidity / 18 withdraw_liquidity
    let lp = LpAccounts {
        owner: key(13),
        market,
        owner_pass: key(14),
        owner_fail: key(15),
        owner_lp: key(16),
        token_program: TOKEN_PROGRAM_ID,
    };
    let lp_json = json!({
        "owner": key(13).to_string(), "market": market.to_string(), "ownerPass": key(14).to_string(),
        "ownerFail": key(15).to_string(), "ownerLp": key(16).to_string(), "tokenProgram": TOKEN_PROGRAM_ID.to_string(),
    });
    out.push(ix_json(
        "seedAmmV2",
        json!({ "accounts": lp_json, "pairs": s(10_000u64), "initialProbPassBps": 6_200 }),
        &ix_seed_amm_v2(&lp, 10_000, 6_200),
    ));
    out.push(ix_json(
        "depositLiquidity",
        json!({ "accounts": lp_json, "maxPass": s(701u64), "maxFail": s(10_000u64), "minShares": s(1_001u64) }),
        &ix_deposit_liquidity(&lp, 701, 10_000, 1_001),
    ));
    out.push(ix_json(
        "withdrawLiquidity",
        json!({ "accounts": lp_json, "shares": s(500u64), "minPass": s(1u64), "minFail": s(u64::MAX) }),
        &ix_withdraw_liquidity(&lp, 500, 1, u64::MAX),
    ));

    // 19 sync_liquidity / 20 sweep_fees
    out.push(ix_json("syncLiquidity", json!({ "market": market.to_string() }), &ix_sync_liquidity(market)));
    out.push(ix_json(
        "sweepFees",
        json!({ "market": market.to_string(), "recipientPass": key(17).to_string(), "recipientFail": key(18).to_string(), "tokenProgram": TOKEN_PROGRAM_ID.to_string() }),
        &ix_sweep_fees(market, key(17), key(18), TOKEN_PROGRAM_ID),
    ));

    // 21 swap_v2 (both directions)
    for pass_in in [true, false] {
        let ix = ix_swap_v2(key(19), market, key(20), key(21), TOKEN_PROGRAM_ID, key(3), 5_000, pass_in, 4_000);
        out.push(ix_json(
            "swapV2",
            json!({
                "trader": key(19).to_string(), "market": market.to_string(), "traderIn": key(20).to_string(),
                "traderOut": key(21).to_string(), "tokenProgram": TOKEN_PROGRAM_ID.to_string(), "worldMarket": key(3).to_string(),
                "amountIn": s(5_000u64), "passIn": pass_in, "minOut": s(4_000u64),
            }),
            &ix,
        ));
    }

    // 22 commit_swap (both directions: input mint and vault follow pass_in)
    for (pass_in, nonce) in [(true, 7u64), (false, u64::MAX)] {
        let ix = ix_commit_swap(key(22), market, nonce, key(23), key(24), TOKEN_2022_PROGRAM_ID, key(3), 77, pass_in, 70);
        out.push(ix_json(
            "commitSwap",
            json!({
                "taker": key(22).to_string(), "market": market.to_string(), "nonce": s(nonce), "takerIn": key(23).to_string(),
                "dest": key(24).to_string(), "tokenProgram": TOKEN_2022_PROGRAM_ID.to_string(), "worldMarket": key(3).to_string(),
                "amountIn": s(77u64), "passIn": pass_in, "minOut": s(70u64),
            }),
            &ix,
        ));
    }

    // 23 execute_swap / 24 cancel_swap
    let settle_args = json!({
        "actor": key(25).to_string(), "market": market.to_string(), "taker": key(22).to_string(), "nonce": s(7u64),
        "source": key(23).to_string(), "dest": key(24).to_string(), "tokenProgram": TOKEN_PROGRAM_ID.to_string(),
        "worldMarket": key(3).to_string(),
    });
    out.push(ix_json(
        "executeSwap",
        settle_args.clone(),
        &ix_execute_swap(key(25), market, key(22), 7, key(23), key(24), TOKEN_PROGRAM_ID, key(3)),
    ));
    out.push(ix_json(
        "cancelSwap",
        settle_args,
        &ix_cancel_swap(key(25), market, key(22), 7, key(23), key(24), TOKEN_PROGRAM_ID, key(3)),
    ));

    // 32 begin_lock (USDC under SPL Token, CASH under Token-2022) / 33 record_lock
    for (mint, tp, kind, notional, tag) in [
        (USDC_MINT, TOKEN_PROGRAM_ID, 0u8, 250_000_000u64, 0x5au8),
        (CASH_MINT, TOKEN_2022_PROGRAM_ID, 1u8, u64::MAX, 0xa5u8),
    ] {
        let opp = opportunity(tag);
        let ix = ix_begin_lock(key(26), mint, tp, opp, notional, kind);
        out.push(ix_json(
            "beginLock",
            json!({
                "user": key(26).to_string(), "baseMint": mint.to_string(), "tokenProgram": tp.to_string(),
                "opportunity": hex(&opp), "notional": s(notional), "kind": kind,
            }),
            &ix,
        ));
        let base = ata(&key(26), &mint, &tp);
        out.push(ix_json(
            "recordLock",
            json!({ "user": key(26).to_string(), "userBase": base.to_string(), "baseMint": mint.to_string(), "tokenProgram": tp.to_string() }),
            &ix_record_lock(key(26), base),
        ));
    }
    out
}

fn pdas() -> Value {
    let mut markets = Vec::new();
    for id in [0u64, 1, 2, 0x1122_3344_5566_7788, u64::MAX] {
        let (m, bump) = pda_binary_market(id);
        markets.push(json!({
            "marketId": s(id), "market": m.to_string(), "bump": bump,
            "escrow": pda_binary_escrow(&m).0.to_string(), "passMint": pda_binary_pass_mint(&m).0.to_string(),
            "failMint": pda_binary_fail_mint(&m).0.to_string(), "ammPassVault": pda_binary_amm_pass(&m).0.to_string(),
            "ammFailVault": pda_binary_amm_fail(&m).0.to_string(), "ext": pda_ext(&m).to_string(),
            "lpMint": pda_lp_mint(&m).to_string(),
        }));
    }
    let m = pda_binary_market(1).0;
    let (cursor, cursor_bump) = pda_lock_cursor(&key(26));
    json!({
        "markets": markets,
        "orders": [
            { "market": m.to_string(), "taker": key(22).to_string(), "nonce": "0", "order": pda_order(&m, &key(22), 0).to_string() },
            { "market": m.to_string(), "taker": key(22).to_string(), "nonce": s(u64::MAX), "order": pda_order(&m, &key(22), u64::MAX).to_string() },
        ],
        "lockCursors": [{ "user": key(26).to_string(), "cursor": cursor.to_string(), "bump": cursor_bump }],
        "atas": [
            { "owner": key(26).to_string(), "mint": USDC_MINT.to_string(), "tokenProgram": TOKEN_PROGRAM_ID.to_string(), "ata": ata(&key(26), &USDC_MINT, &TOKEN_PROGRAM_ID).to_string() },
            { "owner": m.to_string(), "mint": CASH_MINT.to_string(), "tokenProgram": TOKEN_2022_PROGRAM_ID.to_string(), "ata": ata(&m, &CASH_MINT, &TOKEN_2022_PROGRAM_ID).to_string() },
        ],
    })
}

// ---------------------------------------------------------------------------- accounts ----

/// `PendingOrder` (state.rs) mirror; the tests crate has none, the layout is the program's.
#[repr(C)]
#[derive(Clone, Copy, bytemuck::Pod, bytemuck::Zeroable)]
struct PendingOrderPod {
    market: [u8; 32],
    taker: [u8; 32],
    source: [u8; 32],
    dest: [u8; 32],
    nonce: u64,
    amount_in: u64,
    min_out: u64,
    commit_slot: u64,
    exec_slot: u64,
    expire_slot: u64,
    pass_in: u8,
    bump: u8,
    _pad: [u8; 6],
}
const _: () = assert!(core::mem::size_of::<PendingOrderPod>() == 184);

fn disc(name: &str) -> Vec<u8> {
    blender_tests::lock::anchor_disc("account", name).to_vec()
}

fn with_disc(name: &str, body: &[u8]) -> String {
    let mut v = disc(name);
    v.extend_from_slice(body);
    hex(&v)
}

fn accounts() -> Value {
    // BinaryMarket: every field distinct, including a negative expiry/threshold and the _pad flags
    let mut m: BinaryMarketPod = bytemuck::Zeroable::zeroed();
    let keys: [&mut [u8; 32]; 11] = [
        &mut m.creator, &mut m.decider, &mut m.oracle_account, &mut m.collateral_mint, &mut m.collateral_escrow,
        &mut m.pass_mint, &mut m.fail_mint, &mut m.amm_pass_vault, &mut m.amm_fail_vault, &mut m.token_program,
        &mut m.external_pm_amm_pool,
    ];
    for (i, k) in keys.into_iter().enumerate() {
        *k = [40 + i as u8; 32];
    }
    m.market_id = 0x0102_0304_0506_0708;
    m.unit_collateral = 1_000_000;
    m.circulation = 123_456;
    m.mint_end_slot = 477_388_331;
    m.decide_end_slot = 477_588_331;
    m.expiry_ts = -1_796_866_483;
    m.initial_expiry_span_secs = 604_797;
    m.threshold_i64 = -42;
    m.upper_bound_u64 = u64::MAX;
    m.amm_pass_reserve = 6_945;
    m.amm_fail_reserve = 10_000;
    m.amm_liquidity_l = 10_000;
    m.total_volume_quote = 77_777;
    m.total_fees_quote = 333;
    m.snapshot_cum_funding_le = (-170_141_183_460_469_231_731_687_303_715_884_105_727i128).to_le_bytes();
    m.amm_fee_bps = 30;
    m.predicate_kind = 4;
    m.decision = 3;
    m.amm_curve = 2;
    m.collateral_decimals = 6;
    m.settled = 1;
    m.reentrancy_lock = 0;
    m.bump = 253;
    m.pass_mint_bump = 254;
    m.fail_mint_bump = 255;
    m._pad = [0x10, 0x27, 1, 2, 9]; // payout_pass_bps 10000, flags has_ext, 2 extensions, spare 9

    let mut e: MarketExtPod = bytemuck::Zeroable::zeroed();
    let ekeys: [&mut [u8; 32]; 11] = [
        &mut e.market, &mut e.lp_mint, &mut e.quoter, &mut e.fee_recipient, &mut e.world_market,
        &mut e.world_group, &mut e.world_vault, &mut e.world_yes_mint, &mut e.world_no_mint, &mut e.yes_escrow,
        &mut e.no_escrow,
    ];
    for (i, k) in ekeys.into_iter().enumerate() {
        *k = [60 + i as u8; 32];
    }
    e.l0 = 10_000;
    e.decay_span_secs = 86_400;
    e.protocol_fee_pass = 11;
    e.protocol_fee_fail = 12;
    e.pending_pass = 13;
    e.pending_fail = 14;
    e.taker_cap_per_slot = 15;
    e.cap_slot = 16;
    e.cap_used = 17;
    e.lp_fees_pass = 18;
    e.lp_fees_fail = 19;
    e.world_fallback_slot = u64::MAX - 1;
    e.bump_slots = 2;
    e.order_ttl_slots = 300;
    e.protocol_fee_share_bps = 5_000;
    e.world_kind = 2;
    e.bump = 251;
    e.lp_mint_bump = 252;
    e._pad = [1, 2, 3, 4, 5, 6, 7];

    let mut c: LockCursorPod = bytemuck::Zeroable::zeroed();
    c.user = [80; 32];
    c.base_ata = [81; 32];
    c.base_mint = USDC_MINT.to_bytes();
    c.opportunity = opportunity(0x33);
    c.pre_balance = 250_000_000;
    c.notional = 1_000_000_000;
    c.kind = 1;
    c.active = 1;
    c.bump = 254;

    let mut o: PendingOrderPod = bytemuck::Zeroable::zeroed();
    o.market = [90; 32];
    o.taker = [91; 32];
    o.source = [92; 32];
    o.dest = [93; 32];
    o.nonce = u64::MAX;
    o.amount_in = 77;
    o.min_out = 70;
    o.commit_slot = 1_000;
    o.exec_slot = 1_002;
    o.expire_slot = 1_012;
    o.pass_in = 1;
    o.bump = 250;

    json!({
        "BinaryMarket": with_disc("BinaryMarket", bytemuck::bytes_of(&m)),
        "MarketExt": with_disc("MarketExt", bytemuck::bytes_of(&e)),
        "LockCursor": with_disc("LockCursor", bytemuck::bytes_of(&c)),
        "PendingOrder": with_disc("PendingOrder", bytemuck::bytes_of(&o)),
    })
}

// -------------------------------------------------------------------------------- math ----

fn rq<T: ToString>(r: Result<T, MathError>) -> Value {
    match r {
        Ok(v) => s(v),
        Err(e) => err_name(e),
    }
}

fn math() -> Value {
    let mut m = Map::new();

    let us: Vec<u128> = vec![
        0, 1, 2, 999, 1_000, 123_456, 50_000_000, 693_147_180, 693_147_181, 693_147_182, 999_999_999,
        1_000_000_000, 1_386_294_362, 2_500_000_000, 5_000_000_000, 10_000_000_000, 20_000_000_000,
        20_999_999_999, 21_000_000_000, 21_000_000_001, 30_000_000_000,
    ];
    m.insert(
        "expNegWad".into(),
        Value::Array(us.iter().map(|u| json!([s(u), s(exp_neg_wad(*u))])).collect()),
    );

    let mut zs: Vec<i128> = vec![
        0, 1, -1, 2, -2, 999, -999, 1_000, 123_456_789, -123_456_789, 305_480_000, 999_999_999, -1_000_000_000,
        6_499_999_999, -6_499_999_999, 6_500_000_000, -6_500_000_000, 7_000_000_000, -7_000_000_000,
        170_000_000_000_000_000_000_000_000_000, -170_000_000_000_000_000_000_000_000_000,
    ];
    let mut z = -7_000_000_000i128;
    while z <= 7_000_000_000 {
        zs.push(z);
        zs.push(z + 123_457);
        z += 250_000_000;
    }
    m.insert(
        "normalPdfWad".into(),
        Value::Array(zs.iter().map(|z| json!([s(z), s(normal_pdf_wad(*z))])).collect()),
    );
    m.insert(
        "normalCdfWad".into(),
        Value::Array(zs.iter().map(|z| json!([s(z), s(normal_cdf_wad(*z))])).collect()),
    );

    let ps: Vec<u64> = vec![
        0, 1, 2, 1_000, 1_000_000, 5_000_000, 50_000_000, 100_000_000, 158_700_000, 250_000_000, 300_000_000,
        499_999_999, 500_000_000, 500_000_001, 620_000_000, 750_000_000, 950_000_000, 995_000_000, 999_999_999,
        1_000_000_000, 1_000_000_001,
    ];
    m.insert(
        "normalInvCdfWad".into(),
        Value::Array(ps.iter().map(|p| json!([s(p), rq(normal_inv_cdf_wad(*p))])).collect()),
    );

    let triples: Vec<(u64, u64, u64)> = vec![
        (0, 0, 1), (1, 1, 1), (6_945, 10_000, 10_000), (10_000, 6_945, 10_000), (2, 2, 2), (0, 10_000, 10_000),
        (10_000, 0, 10_000), (1, u64::MAX, 1), (u64::MAX, 1, 1), (u64::MAX, u64::MAX, u64::MAX), (123, 456, 0),
        (5_000_000_000, 4_000_000_000, 3_000_000_000), (100_000, 69_450, 100_000), (7, 1_000_000, 50),
    ];
    m.insert(
        "invariantWad".into(),
        Value::Array(
            triples
                .iter()
                .map(|(x, y, l)| json!([s(x), s(y), s(l), rq(gaussian_pm_amm_invariant_wad(*x, *y, *l))]))
                .collect(),
        ),
    );
    m.insert(
        "probPassWad".into(),
        Value::Array(
            triples
                .iter()
                .map(|(x, y, l)| json!([s(x), s(y), s(l), rq(gaussian_pm_amm_prob_pass_wad(*x, *y, *l))]))
                .collect(),
        ),
    );

    let mut seeds = Vec::new();
    for pairs in [0u64, 1, 2, 3, 10, 1_000, 10_000, 250_000, 10_000_000_000, u64::MAX] {
        for bps in [0u16, 1, 50, 500, 1_000, 1_587, 1_840, 2_500, 3_800, 5_000, 5_500, 6_200, 7_500, 8_160, 9_000, 9_500, 9_999, 10_000] {
            let v = match gaussian_seed_reserves(pairs, bps) {
                Ok(g) => json!({ "rPass": s(g.r_pass), "rFail": s(g.r_fail), "liquidity": s(g.liquidity_l) }),
                Err(e) => err_name(e),
            };
            seeds.push(json!([s(pairs), bps, v]));
        }
    }
    m.insert("seedReserves".into(), Value::Array(seeds));

    let mut decays = Vec::new();
    for l0 in [0u64, 1, 9, 10, 11, 10_000, 1_000_000_007, u64::MAX] {
        for (rem, span) in [(0u64, 0u64), (1, 1), (0, 86_400), (1, 86_400), (3_600, 86_400), (43_200, 86_400), (86_399, 86_400), (86_400, 86_400), (200_000, 86_400), (7, 604_797), (604_797, 604_797), (u64::MAX, u64::MAX)] {
            decays.push(json!([s(l0), s(rem), s(span), rq(decayed_liquidity(l0, rem, span))]));
        }
    }
    m.insert("decayedLiquidity".into(), Value::Array(decays));

    let mut scales = Vec::new();
    for (x, y, lc, ln) in [
        (6_945u64, 10_000u64, 10_000u64, 5_000u64), (6_945, 10_000, 10_000, 10_000), (6_945, 10_000, 10_000, 20_000),
        (1, 1, 3, 1), (u64::MAX, u64::MAX, u64::MAX, u64::MAX - 1), (5, 7, 0, 1), (999_999, 1, 1_000_000, 999_999),
    ] {
        let v = match scale_reserves(x, y, lc, ln) {
            Ok((a, b)) => json!([s(a), s(b)]),
            Err(e) => err_name(e),
        };
        scales.push(json!([s(x), s(y), s(lc), s(ln), v]));
    }
    m.insert("scaleReserves".into(), Value::Array(scales));

    // swaps on seeded pools at several prices, both directions, several fees and sizes,
    // plus drains past the reserve and the error paths
    let mut swaps = Vec::new();
    let mut pools: Vec<(u64, u64, u64)> = Vec::new();
    for (pairs, bps) in [(10_000u64, 5_000u16), (10_000, 6_200), (100_000, 500), (100_000, 9_500), (1_000_000_000, 3_000), (2, 5_000)] {
        let g = gaussian_seed_reserves(pairs, bps).unwrap();
        pools.push((g.r_pass, g.r_fail, g.liquidity_l));
    }
    pools.push((123_456_789, 987_654_321, 500_000_000));
    for &(rp, rf, l) in &pools {
        for fee in [0u16, 30, 100, 500, 9_999] {
            for amount in [1u64, 2, 7, 100, 1_000, 12_345, 1_000_000, 50_000_000_000] {
                for pass_in in [true, false] {
                    let (r_in, r_out) = if pass_in { (rp, rf) } else { (rf, rp) };
                    let v = match gaussian_pm_amm_swap_exact_in(amount, r_in, r_out, l, fee) {
                        Ok(q) => json!({
                            "amountOut": s(q.amount_out), "feeTokens": s(q.fee_tokens), "newRIn": s(q.new_r_in),
                            "newROut": s(q.new_r_out), "priceAfter": rq(price_after_swap_wad(pass_in, &q, l)),
                        }),
                        Err(e) => err_name(e),
                    };
                    swaps.push(json!([s(amount), s(r_in), s(r_out), s(l), fee, pass_in, v]));
                }
            }
        }
    }
    for (amount, r_in, r_out, l, fee) in [
        (0u64, 10u64, 10u64, 10u64, 0u16), (5, 10, 10, 0, 0), (5, 10, 10, 10, 10_000), (5, 0, 10, 10, 0),
        (5, 10, 0, 10, 0), (u64::MAX, u64::MAX, 10, 10, 0),
    ] {
        let v = match gaussian_pm_amm_swap_exact_in(amount, r_in, r_out, l, fee) {
            Ok(q) => json!({ "amountOut": s(q.amount_out), "feeTokens": s(q.fee_tokens), "newRIn": s(q.new_r_in), "newROut": s(q.new_r_out), "priceAfter": rq(price_after_swap_wad(true, &q, l)) }),
            Err(e) => err_name(e),
        };
        swaps.push(json!([s(amount), s(r_in), s(r_out), s(l), fee, true, v]));
    }
    m.insert("swapExactIn".into(), Value::Array(swaps));

    let mut sells = Vec::new();
    for &(rp, rf, l) in pools.iter().take(5) {
        for (amount, fee) in [(0u64, 100u16), (1, 0), (1_000, 100), (25_000, 30), (999_999, 500)] {
            let v = match gaussian_sell_for_pairs(amount, rp, rf, l, fee) {
                Ok((a, b)) => json!([s(a), s(b)]),
                Err(e) => err_name(e),
            };
            sells.push(json!([s(amount), s(rp), s(rf), s(l), fee, v]));
        }
    }
    m.insert("sellForPairs".into(), Value::Array(sells));

    let mut deps = Vec::new();
    for (vp, vf, supply, mp, mf) in [
        (7_000u64, 10_000u64, 10_000u64, 701u64, 10_000u64), (7_000, 10_000, 10_000, 0, 5), (0, 10, 10, 1, 1),
        (10, 10, 0, 1, 1), (6_945, 10_000, 10_000, 1_000, 1_000), (1, 1, 1, u64::MAX, u64::MAX),
        (3, 5, 7, 11, 13), (u64::MAX, u64::MAX, u64::MAX, u64::MAX, u64::MAX), (1, 1, u64::MAX, u64::MAX, u64::MAX),
    ] {
        let v = match lp_deposit_in_kind(vp, vf, supply, mp, mf) {
            Ok((sh, dp, df)) => json!([s(sh), s(dp), s(df)]),
            Err(e) => err_name(e),
        };
        deps.push(json!([s(vp), s(vf), s(supply), s(mp), s(mf), v]));
    }
    m.insert("lpDepositInKind".into(), Value::Array(deps));

    let mut wds = Vec::new();
    for (vp, vf, supply, sh) in [
        (7_701u64, 20_001u64, 11_001u64, 1_001u64), (7_000, 10_000, 10_000, 10_000), (7_000, 10_000, 10_000, 10_001),
        (7_000, 10_000, 0, 1), (7_000, 10_000, 10_000, 0), (u64::MAX, u64::MAX, u64::MAX, u64::MAX - 1), (3, 5, 7, 6),
    ] {
        let v = match lp_withdraw_in_kind(vp, vf, supply, sh) {
            Ok((a, b)) => json!([s(a), s(b)]),
            Err(e) => err_name(e),
        };
        wds.push(json!([s(vp), s(vf), s(supply), s(sh), v]));
    }
    m.insert("lpWithdrawInKind".into(), Value::Array(wds));

    let mut grows = Vec::new();
    let mut shrinks = Vec::new();
    for (v, num, den) in [
        (1_000u64, 1u64, 3u64), (1_000, 250, 1_000), (0, 5, 7), (u64::MAX, 1, 1), (u64::MAX, 0, 1), (5, 1, 0),
        (10_000, 1_001, 10_000), (7, 8, 7),
    ] {
        grows.push(json!([s(v), s(num), s(den), rq(grow_pro_rata(v, num, den))]));
        shrinks.push(json!([s(v), s(num), s(den), rq(shrink_pro_rata(v, num, den))]));
    }
    m.insert("growProRata".into(), Value::Array(grows));
    m.insert("shrinkProRata".into(), Value::Array(shrinks));

    Value::Object(m)
}

#[test]
fn surebets_sdk_fixtures_match_the_rust_builders_and_math() {
    let generated = json!({
        "about": "Generated by tests/tests/surebets_sdk_vectors.rs from the blender-tests builders, account mirrors and blender-math. Do not edit by hand.",
        "programId": blender_tests::BLENDER_BINARY_ID.to_string(),
        "builders": builders(),
        "pdas": pdas(),
        "accounts": accounts(),
        "math": math(),
    });
    let path = workspace_root().join(FIXTURE);
    if std::env::var("SUREBETS_SDK_WRITE_FIXTURES").as_deref() == Ok("1") {
        std::fs::create_dir_all(path.parent().unwrap()).unwrap();
        let mut text = serde_json::to_string_pretty(&generated).unwrap();
        text.push('\n');
        std::fs::write(&path, text).unwrap();
        return;
    }
    let committed: Value = serde_json::from_str(
        &std::fs::read_to_string(&path).unwrap_or_else(|e| panic!("{}: {e} (write it with SUREBETS_SDK_WRITE_FIXTURES=1)", path.display())),
    )
    .unwrap();
    assert!(
        committed == generated,
        "{} is stale: regenerate with SUREBETS_SDK_WRITE_FIXTURES=1 and rerun the SDK tests",
        path.display()
    );
}
