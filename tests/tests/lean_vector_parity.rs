//! Bit-Exact Cross-Language Parity Test: Rust `crates/blender-math` vs Lean 4.36.0 `formal/artifacts/math-vectors.json`.
//!
//! Reads the deterministic math vectors exported by `lake exe blender-audit` and asserts
//! bit-for-bit equality across:
//!   - Delta-Neutral BPS & WAD (`10^9`) splits + exact deployable equity allocation
//!   - Pure factored unsigned Q64.64 CLMM base weights `w_b(s; s_a, s_b)`
//!   - ERC-4626 virtual-shares (`VIRTUAL_ASSETS = 1, VIRTUAL_SHARES = 1000`) deposit/redeem/withdraw/mint
//!   - Fixed 4-quadrant SPL binary-option netting (including SPL Case 2b regression `n_b=6, n_s=6, n=10`)

use blender_math::{
    allocate_deployable_equity, binary_option_net_4quad, clmm_base_weight_bps,
    compute_delta_neutral_split_bps, compute_delta_neutral_split_wad, preview_deposit,
    preview_mint, preview_redeem, preview_withdraw,
};
use blender_tests::workspace_root;
use serde::Deserialize;

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct MathVectorsFile {
    schema_version: String,
    contributor: String,
    lean_toolchain: String,
    delta_neutral_splits: Vec<DeltaNeutralVector>,
    clmm_base_weights: Vec<ClmmWeightVector>,
    vault_shares: Vec<VaultShareVector>,
    binary_option_4_quad: Vec<Binary4QuadVector>,
}

#[derive(Debug, Deserialize)]
struct DeltaNeutralVector {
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

#[derive(Debug, Deserialize)]
struct ClmmWeightVector {
    sqrt_x64: String,
    sqrt_lower_x64: String,
    sqrt_upper_x64: String,
    wb_bps: u64,
}

#[derive(Debug, Deserialize)]
struct VaultShareVector {
    assets: u64,
    shares: u64,
    total_assets: u64,
    total_shares: u64,
    preview_deposit: u64,
    preview_redeem: u64,
    preview_withdraw: u64,
    preview_mint: u64,
}

#[derive(Debug, Deserialize)]
struct Binary4QuadVector {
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
fn test_rust_blender_math_bit_exact_parity_with_lean4_vectors() {
    let path = workspace_root()
        .join("formal")
        .join("artifacts")
        .join("math-vectors.json");
    let raw = std::fs::read_to_string(&path).unwrap_or_else(|e| {
        panic!(
            "Failed to read Lean math vectors at {}: {} (run ./scripts/verify-formal.sh first)",
            path.display(),
            e
        )
    });
    let file: MathVectorsFile =
        serde_json::from_str(&raw).expect("Invalid math-vectors.json schema");

    assert_eq!(file.schema_version, "1.0.0");
    assert_eq!(file.contributor, "ANON");
    assert_eq!(file.lean_toolchain, "leanprover/lean4:v4.36.0");

    assert!(
        !file.delta_neutral_splits.is_empty(),
        "deltaNeutralSplits must not be empty"
    );
    assert!(
        !file.clmm_base_weights.is_empty(),
        "clmmBaseWeights must not be empty"
    );
    assert!(
        !file.vault_shares.is_empty(),
        "vaultShares must not be empty"
    );
    assert!(
        !file.binary_option_4_quad.is_empty(),
        "binaryOption4Quad must not be empty"
    );

    // 1. Delta-Neutral BPS + WAD + Deployable Equity parity
    for (idx, v) in file.delta_neutral_splits.iter().enumerate() {
        let bps = compute_delta_neutral_split_bps(v.leverage_bps, v.wb_bps).unwrap();
        let wad = compute_delta_neutral_split_wad(v.leverage_bps, v.wb_bps).unwrap();
        let alloc = allocate_deployable_equity(v.deployable, 0, v.leverage_bps, v.wb_bps).unwrap();

        assert_eq!(bps.f_lp_bps, v.f_lp_bps, "DN[{}] f_lp_bps mismatch", idx);
        assert_eq!(
            bps.f_perp_bps, v.f_perp_bps,
            "DN[{}] f_perp_bps mismatch",
            idx
        );
        assert_eq!(wad.f_lp_wad, v.f_lp_wad, "DN[{}] f_lp_wad mismatch", idx);
        assert_eq!(
            wad.f_perp_wad, v.f_perp_wad,
            "DN[{}] f_perp_wad mismatch",
            idx
        );
        assert_eq!(
            alloc.target_lp_equity, v.target_lp_equity,
            "DN[{}] target_lp_equity mismatch",
            idx
        );
        assert_eq!(
            alloc.target_perp_equity, v.target_perp_equity,
            "DN[{}] target_perp_equity mismatch",
            idx
        );
    }

    // 2. CLMM Base Weight Q64.64 parity
    for (idx, v) in file.clmm_base_weights.iter().enumerate() {
        let s: u128 = v.sqrt_x64.parse().expect("u128 sqrt_x64");
        let sa: u128 = v.sqrt_lower_x64.parse().expect("u128 sqrt_lower_x64");
        let sb: u128 = v.sqrt_upper_x64.parse().expect("u128 sqrt_upper_x64");
        let wb = clmm_base_weight_bps(s, sa, sb).unwrap();
        assert_eq!(wb, v.wb_bps, "CLMM[{}] wb_bps mismatch", idx);
    }

    // 3. ERC-4626 Virtual-Shares parity
    for (idx, v) in file.vault_shares.iter().enumerate() {
        assert_eq!(
            preview_deposit(v.assets, v.total_assets, v.total_shares).unwrap(),
            v.preview_deposit,
            "Shares[{}] preview_deposit mismatch",
            idx
        );
        assert_eq!(
            preview_redeem(v.shares, v.total_assets, v.total_shares).unwrap(),
            v.preview_redeem,
            "Shares[{}] preview_redeem mismatch",
            idx
        );
        assert_eq!(
            preview_withdraw(v.assets, v.total_assets, v.total_shares).unwrap(),
            v.preview_withdraw,
            "Shares[{}] preview_withdraw mismatch",
            idx
        );
        assert_eq!(
            preview_mint(v.shares, v.total_assets, v.total_shares).unwrap(),
            v.preview_mint,
            "Shares[{}] preview_mint mismatch",
            idx
        );
    }

    // 4. Fixed 4-Quadrant SPL Binary-Option Netting parity (incl. SPL Case 2b n_b=6, n_s=6, n=10!)
    for (idx, v) in file.binary_option_4_quad.iter().enumerate() {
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
            "Binary4Quad[{}] new_circulation mismatch",
            idx
        );
        assert_eq!(
            (plan.new_circulation as u128) * (v.unit_collateral as u128),
            v.new_escrow as u128,
            "Binary4Quad[{}] new_escrow mismatch",
            idx
        );
    }

    let total = file.delta_neutral_splits.len()
        + file.clmm_base_weights.len()
        + file.vault_shares.len()
        + file.binary_option_4_quad.len();
    println!(
        "[PARITY] 100% BIT-EXACT MATCH across {}/{} Lean 4.36.0 <-> Rust blender-math vectors!",
        total, total
    );
}
