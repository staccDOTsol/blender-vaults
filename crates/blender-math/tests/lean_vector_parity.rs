//! Bit-exact differential parity test verifying `crates/blender-math` against all
//! Lean `4.36.0` kernel-evaluated vectors in `formal/artifacts/math-vectors.json`.

use std::path::PathBuf;

use blender_math::{
    allocate_deployable_equity, binary_option_net_4quad, clmm_base_weight_bps,
    compute_delta_neutral_split_bps, compute_delta_neutral_split_wad, preview_deposit,
    preview_mint, preview_redeem, preview_withdraw,
};
use serde::Deserialize;

#[derive(Deserialize)]
struct MathVectors {
    #[serde(rename = "deltaNeutralSplits")]
    delta_neutral_splits: Vec<DeltaSplitVec>,
    #[serde(rename = "clmmBaseWeights")]
    clmm_base_weights: Vec<ClmmWeightVec>,
    #[serde(rename = "vaultShares")]
    vault_shares: Vec<VaultShareVec>,
    #[serde(rename = "binaryOption4Quad")]
    binary_option_4quad: Vec<Binary4QuadVec>,
}

#[derive(Deserialize)]
struct DeltaSplitVec {
    leverage_bps: u32,
    wb_bps: u64,
    deployable: u64,
    f_lp_bps: u64,
    f_perp_bps: u64,
    f_lp_wad: u64,
    f_perp_wad: u64,
    target_lp_equity: u64,
    target_perp_equity: u64,
}

#[derive(Deserialize)]
struct ClmmWeightVec {
    sqrt_x64: String,
    sqrt_lower_x64: String,
    sqrt_upper_x64: String,
    wb_bps: u64,
}

#[derive(Deserialize)]
struct VaultShareVec {
    assets: u64,
    shares: u64,
    total_assets: u64,
    total_shares: u64,
    preview_deposit: u64,
    preview_redeem: u64,
    preview_withdraw: u64,
    preview_mint: u64,
}

#[derive(Deserialize)]
struct Binary4QuadVec {
    circulation: u64,
    unit_collateral: u64,
    buy_price: u64,
    sell_price: u64,
    size: u64,
    n_b: u64,
    n_s: u64,
    new_circulation: u64,
    new_escrow: u64,
}

#[test]
fn test_lean_4_math_vector_bit_exact_parity() {
    let manifest_dir = PathBuf::from(env!("CARGO_MANIFEST_DIR"));
    let vectors_path = manifest_dir
        .join("..")
        .join("..")
        .join("formal")
        .join("artifacts")
        .join("math-vectors.json");

    let raw = std::fs::read_to_string(&vectors_path)
        .expect("formal/artifacts/math-vectors.json must exist");
    let vecs: MathVectors =
        serde_json::from_str(&raw).expect("valid math-vectors.json schema");

    assert!(!vecs.delta_neutral_splits.is_empty());
    assert!(!vecs.clmm_base_weights.is_empty());
    assert!(!vecs.vault_shares.is_empty());
    assert!(!vecs.binary_option_4quad.is_empty());

    // 1. Delta-neutral BPS + WAD splits & exact deployable equity allocation
    for (idx, v) in vecs.delta_neutral_splits.iter().enumerate() {
        let sb = compute_delta_neutral_split_bps(v.leverage_bps, v.wb_bps).unwrap();
        assert_eq!(sb.f_lp_bps, v.f_lp_bps, "delta split bps[{idx}] f_lp_bps mismatch");
        assert_eq!(sb.f_perp_bps, v.f_perp_bps, "delta split bps[{idx}] f_perp_bps mismatch");

        let sw = compute_delta_neutral_split_wad(v.leverage_bps, v.wb_bps).unwrap();
        assert_eq!(sw.f_lp_wad, v.f_lp_wad, "delta split wad[{idx}] f_lp_wad mismatch");
        assert_eq!(sw.f_perp_wad, v.f_perp_wad, "delta split wad[{idx}] f_perp_wad mismatch");

        let alloc = allocate_deployable_equity(v.deployable, 0, v.leverage_bps, v.wb_bps).unwrap();
        assert_eq!(
            alloc.target_lp_equity, v.target_lp_equity,
            "delta alloc[{idx}] target_lp_equity mismatch"
        );
        assert_eq!(
            alloc.target_perp_equity, v.target_perp_equity,
            "delta alloc[{idx}] target_perp_equity mismatch"
        );
    }

    // 2. Q64.64 CLMM base weight pure factored polynomial
    for (idx, v) in vecs.clmm_base_weights.iter().enumerate() {
        let s: u128 = v.sqrt_x64.parse().unwrap();
        let sa: u128 = v.sqrt_lower_x64.parse().unwrap();
        let sb: u128 = v.sqrt_upper_x64.parse().unwrap();
        let wb = clmm_base_weight_bps(s, sa, sb).unwrap();
        assert_eq!(wb, v.wb_bps, "clmm weight[{idx}] mismatch");
    }

    // 3. ERC-4626 virtual-shares accounting
    for (idx, v) in vecs.vault_shares.iter().enumerate() {
        assert_eq!(
            preview_deposit(v.assets, v.total_assets, v.total_shares).unwrap(),
            v.preview_deposit,
            "vault_shares[{idx}] preview_deposit mismatch"
        );
        assert_eq!(
            preview_redeem(v.shares, v.total_assets, v.total_shares).unwrap(),
            v.preview_redeem,
            "vault_shares[{idx}] preview_redeem mismatch"
        );
        assert_eq!(
            preview_withdraw(v.assets, v.total_assets, v.total_shares).unwrap(),
            v.preview_withdraw,
            "vault_shares[{idx}] preview_withdraw mismatch"
        );
        assert_eq!(
            preview_mint(v.shares, v.total_assets, v.total_shares).unwrap(),
            v.preview_mint,
            "vault_shares[{idx}] preview_mint mismatch"
        );
    }

    // 4. Fixed 4-quadrant SPL binary-option netting (incl. Case 2b n_b=6, n_s=6, n=10 -> 98)
    for (idx, v) in vecs.binary_option_4quad.iter().enumerate() {
        let plan = binary_option_net_4quad(
            v.circulation,
            v.n_b,
            v.n_s,
            v.size,
            v.buy_price,
            v.sell_price,
            v.unit_collateral,
        )
        .unwrap();
        assert_eq!(
            plan.new_circulation, v.new_circulation,
            "binary_option_4quad[{idx}] new_circulation mismatch"
        );
        let new_escrow = plan.new_circulation.checked_mul(v.unit_collateral).unwrap();
        assert_eq!(
            new_escrow, v.new_escrow,
            "binary_option_4quad[{idx}] new_escrow mismatch"
        );
    }
}
