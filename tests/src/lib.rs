//! Shared LiteSVM 0.18 multi-program test harness for BlenderVaults.
//!
//! Provides:
//! - Canonical Program IDs and exact PDA derivations matching `docs/architecture.md` §5
//! - Zero-copy `bytemuck::Pod` state mirrors with compile-time byte-size assertions
//! - SPL Token + Token-2022 helpers (including `TransferFeeConfig` mints for security regressions)
//! - Transaction submission, CU logging, Clock warping, and Custom error assertions

pub mod ix;
pub mod ix_v2;
pub mod lock;
pub mod world;

use bytemuck::{Pod, Zeroable};
use litesvm::types::{FailedTransactionMetadata, TransactionMetadata};
use litesvm::LiteSVM;
use solana_clock::Clock;
use solana_instruction::{AccountMeta, Instruction};
use solana_keypair::Keypair;
use solana_message::Message;
use solana_pubkey::{pubkey, Pubkey};
use solana_signer::Signer;
use solana_transaction::Transaction;
use std::path::{Path, PathBuf};

// ============================================================================
// Canonical Program IDs (docs/architecture.md §2)
// ============================================================================

pub const BLENDER_VAULTS_ID: Pubkey = pubkey!("8gyrzcYivmXj4itFgTTbXbdnusVUQRQ6AyqhQvqo8XXQ");
pub const BLENDER_BINARY_ID: Pubkey = pubkey!("55U6wiXKCSjh8YzN1hmcaag2cEmRKW7NXGVpC15dKwen");
pub const BLENDER_VENUE_ID: Pubkey = pubkey!("9ENg28pf5XrzQb9syLZyb9VWmUT4widnNyR3aaCN43k7");
pub const BLENDER_KERNEL_ID: Pubkey = pubkey!("2sLAGcn8JnD3gvkQUbcAw3JrjGUgfhXuJkgR9BzALxvS");

pub const TOKEN_PROGRAM_ID: Pubkey = pubkey!("TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA");
pub const TOKEN_2022_PROGRAM_ID: Pubkey = pubkey!("TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb");
pub const SYSTEM_PROGRAM_ID: Pubkey = pubkey!("11111111111111111111111111111111");
pub const COMPUTE_BUDGET_PROGRAM_ID: Pubkey =
    pubkey!("ComputeBudget111111111111111111111111111111");

pub fn compute_budget_limit_ix(units: u32) -> Instruction {
    let mut data = Vec::with_capacity(5);
    data.push(2u8); // SetComputeUnitLimit
    data.extend_from_slice(&units.to_le_bytes());
    Instruction {
        program_id: COMPUTE_BUDGET_PROGRAM_ID,
        accounts: vec![],
        data,
    }
}
pub const ASSOCIATED_TOKEN_PROGRAM_ID: Pubkey =
    pubkey!("ATokenGPvbdGVxr1b2hvZbsiqW5xWH25efTNsLJA8knL");
pub const PREDICT_PM_AMM_ID: Pubkey = pubkey!("EvWE8LGzzyZRDASKLnLBy9qZRuL8iaJYiPf2mRZh75yV");

// ============================================================================
// Workspace Path Helpers
// ============================================================================

pub fn workspace_root() -> PathBuf {
    let manifest_dir = Path::new(env!("CARGO_MANIFEST_DIR"));
    manifest_dir
        .parent()
        .expect("tests crate must sit under workspace root")
        .to_path_buf()
}

pub fn load_program_so(svm: &mut LiteSVM, program_id: Pubkey, so_name: &str) -> usize {
    let path = workspace_root()
        .join("target")
        .join("deploy")
        .join(so_name);
    let bytes = std::fs::read(&path).unwrap_or_else(|e| {
        panic!(
            "Failed to read compiled SBF program at {}: {} (run ./scripts/build-all.sh first)",
            path.display(),
            e
        )
    });
    let len = bytes.len();
    svm.add_program(program_id, &bytes)
        .expect("add_program failed");
    len
}

pub fn load_certified_kernel_so(svm: &mut LiteSVM) -> usize {
    let path = workspace_root()
        .join("formal")
        .join("artifacts")
        .join("blender_kernel.cert.so");
    let bytes = std::fs::read(&path).unwrap_or_else(|e| {
        panic!(
            "Failed to read certified Lean-SVM kernel at {}: {}",
            path.display(),
            e
        )
    });
    let len = bytes.len();
    svm.add_program(BLENDER_KERNEL_ID, &bytes)
        .expect("add_program for certified blender_kernel.cert.so failed");
    len
}

pub fn new_svm_with_all_programs() -> LiteSVM {
    let mut svm = LiteSVM::new();
    load_program_so(&mut svm, BLENDER_VENUE_ID, "blender_venue.so");
    load_program_so(&mut svm, BLENDER_BINARY_ID, "blender_binary.so");
    load_program_so(&mut svm, BLENDER_VAULTS_ID, "blender_vaults.so");
    svm
}

/// Path of a compiled program under `target/deploy` (None if not built).
pub fn deployed_so(so_name: &str) -> Option<PathBuf> {
    let p = workspace_root().join("target").join("deploy").join(so_name);
    p.exists().then_some(p)
}

pub fn new_svm_with_binary_only() -> LiteSVM {
    let mut svm = LiteSVM::new();
    load_program_so(&mut svm, BLENDER_BINARY_ID, "blender_binary.so");
    svm
}

pub fn new_svm_with_venue_and_binary() -> LiteSVM {
    let mut svm = LiteSVM::new();
    load_program_so(&mut svm, BLENDER_VENUE_ID, "blender_venue.so");
    load_program_so(&mut svm, BLENDER_BINARY_ID, "blender_binary.so");
    svm
}

// ============================================================================
// Canonical PDA Derivations (docs/architecture.md §5)
// ============================================================================

pub fn pda_venue_market(base_mint: &Pubkey, quote_mint: &Pubkey) -> (Pubkey, u8) {
    Pubkey::find_program_address(
        &[b"venue_market", base_mint.as_ref(), quote_mint.as_ref()],
        &BLENDER_VENUE_ID,
    )
}

pub fn pda_venue_base_vault(venue_market: &Pubkey) -> (Pubkey, u8) {
    Pubkey::find_program_address(
        &[b"venue_base_vault", venue_market.as_ref()],
        &BLENDER_VENUE_ID,
    )
}

pub fn pda_venue_quote_vault(venue_market: &Pubkey) -> (Pubkey, u8) {
    Pubkey::find_program_address(
        &[b"venue_quote_vault", venue_market.as_ref()],
        &BLENDER_VENUE_ID,
    )
}

pub fn pda_venue_perp_vault(venue_market: &Pubkey) -> (Pubkey, u8) {
    Pubkey::find_program_address(
        &[b"venue_perp_vault", venue_market.as_ref()],
        &BLENDER_VENUE_ID,
    )
}

pub fn pda_perp_position(venue_market: &Pubkey, owner: &Pubkey) -> (Pubkey, u8) {
    Pubkey::find_program_address(
        &[b"perp_pos", venue_market.as_ref(), owner.as_ref()],
        &BLENDER_VENUE_ID,
    )
}

pub fn pda_lp_position(venue_market: &Pubkey, owner: &Pubkey) -> (Pubkey, u8) {
    Pubkey::find_program_address(
        &[b"lp_pos", venue_market.as_ref(), owner.as_ref()],
        &BLENDER_VENUE_ID,
    )
}

pub fn pda_binary_market(market_id: u64) -> (Pubkey, u8) {
    Pubkey::find_program_address(
        &[b"binary_market", &market_id.to_le_bytes()],
        &BLENDER_BINARY_ID,
    )
}

pub fn pda_binary_escrow(binary_market: &Pubkey) -> (Pubkey, u8) {
    Pubkey::find_program_address(
        &[b"binary_escrow", binary_market.as_ref()],
        &BLENDER_BINARY_ID,
    )
}

pub fn pda_binary_pass_mint(binary_market: &Pubkey) -> (Pubkey, u8) {
    Pubkey::find_program_address(
        &[b"binary_pass", binary_market.as_ref()],
        &BLENDER_BINARY_ID,
    )
}

pub fn pda_binary_fail_mint(binary_market: &Pubkey) -> (Pubkey, u8) {
    Pubkey::find_program_address(
        &[b"binary_fail", binary_market.as_ref()],
        &BLENDER_BINARY_ID,
    )
}

pub fn pda_binary_amm_pass(binary_market: &Pubkey) -> (Pubkey, u8) {
    Pubkey::find_program_address(
        &[b"binary_amm_pass", binary_market.as_ref()],
        &BLENDER_BINARY_ID,
    )
}

pub fn pda_binary_amm_fail(binary_market: &Pubkey) -> (Pubkey, u8) {
    Pubkey::find_program_address(
        &[b"binary_amm_fail", binary_market.as_ref()],
        &BLENDER_BINARY_ID,
    )
}

pub fn pda_short_pool(quote_mint: &Pubkey, base_mint: &Pubkey, pool_id: u64) -> (Pubkey, u8) {
    Pubkey::find_program_address(
        &[
            b"short_pool",
            quote_mint.as_ref(),
            base_mint.as_ref(),
            &pool_id.to_le_bytes(),
        ],
        &BLENDER_VAULTS_ID,
    )
}

pub fn pda_short_mint(short_pool: &Pubkey) -> (Pubkey, u8) {
    Pubkey::find_program_address(&[b"short_mint", short_pool.as_ref()], &BLENDER_VAULTS_ID)
}

pub fn pda_short_qvault(short_pool: &Pubkey) -> (Pubkey, u8) {
    Pubkey::find_program_address(&[b"short_qvault", short_pool.as_ref()], &BLENDER_VAULTS_ID)
}

pub fn pda_long_pool(quote_mint: &Pubkey, base_mint: &Pubkey, pool_id: u64) -> (Pubkey, u8) {
    Pubkey::find_program_address(
        &[
            b"long_pool",
            quote_mint.as_ref(),
            base_mint.as_ref(),
            &pool_id.to_le_bytes(),
        ],
        &BLENDER_VAULTS_ID,
    )
}

pub fn pda_long_mint(long_pool: &Pubkey) -> (Pubkey, u8) {
    Pubkey::find_program_address(&[b"long_mint", long_pool.as_ref()], &BLENDER_VAULTS_ID)
}

pub fn pda_long_qvault(long_pool: &Pubkey) -> (Pubkey, u8) {
    Pubkey::find_program_address(&[b"long_qvault", long_pool.as_ref()], &BLENDER_VAULTS_ID)
}

pub fn pda_venue_bank(mint: &Pubkey) -> (Pubkey, u8) {
    Pubkey::find_program_address(&[b"venue_bank", mint.as_ref()], &BLENDER_VENUE_ID)
}

pub fn pda_venue_bank_vault(venue_bank: &Pubkey) -> (Pubkey, u8) {
    Pubkey::find_program_address(
        &[b"venue_bank_vault", venue_bank.as_ref()],
        &BLENDER_VENUE_ID,
    )
}

pub fn pda_bank_position(venue_bank: &Pubkey, owner: &Pubkey) -> (Pubkey, u8) {
    Pubkey::find_program_address(
        &[b"bank_pos", venue_bank.as_ref(), owner.as_ref()],
        &BLENDER_VENUE_ID,
    )
}

pub fn pda_vault(quote_mint: &Pubkey, base_mint: &Pubkey, vault_id: u64) -> (Pubkey, u8) {
    Pubkey::find_program_address(
        &[
            b"vault",
            quote_mint.as_ref(),
            base_mint.as_ref(),
            &vault_id.to_le_bytes(),
        ],
        &BLENDER_VAULTS_ID,
    )
}

pub fn pda_vault_mint(vault: &Pubkey) -> (Pubkey, u8) {
    Pubkey::find_program_address(&[b"vault_mint", vault.as_ref()], &BLENDER_VAULTS_ID)
}

pub fn pda_vault_qvault(vault: &Pubkey) -> (Pubkey, u8) {
    Pubkey::find_program_address(&[b"vault_qvault", vault.as_ref()], &BLENDER_VAULTS_ID)
}

pub fn pda_vault_bvault(vault: &Pubkey) -> (Pubkey, u8) {
    Pubkey::find_program_address(&[b"vault_bvault", vault.as_ref()], &BLENDER_VAULTS_ID)
}

pub fn pda_vault_short_rcpt(vault: &Pubkey) -> (Pubkey, u8) {
    Pubkey::find_program_address(&[b"vault_short_rcpt", vault.as_ref()], &BLENDER_VAULTS_ID)
}

pub fn pda_vault_hedge(vault: &Pubkey, hedge_market: &Pubkey) -> (Pubkey, u8) {
    Pubkey::find_program_address(
        &[b"vault_hedge", vault.as_ref(), hedge_market.as_ref()],
        &BLENDER_VAULTS_ID,
    )
}

// ============================================================================
// Zero-Copy Pod State Mirrors (Exact Byte Layouts from docs/architecture.md §5)
// ============================================================================

#[repr(C)]
#[derive(Clone, Copy, Debug, Pod, Zeroable)]
pub struct VenueMarketPod {
    pub authority: [u8; 32],
    pub base_mint: [u8; 32],
    pub quote_mint: [u8; 32],
    pub base_vault: [u8; 32],
    pub quote_vault: [u8; 32],
    pub perp_vault: [u8; 32],
    pub base_token_program: [u8; 32],
    pub quote_token_program: [u8; 32],
    pub oracle_feed: [u8; 32],

    pub oracle_price_e6: u64,
    pub mark_price_e6: u64,
    pub last_oracle_ts: i64,
    pub last_funding_ts: i64,
    pub funding_rate_bps_per_day: i64,
    pub long_oi_base: u64,
    pub short_oi_base: u64,
    pub amm_base_reserve: u64,
    pub amm_quote_reserve: u64,

    pub sqrt_price_x64_le: [u8; 16],
    pub cum_funding_q64_le: [u8; 16],
    pub amm_liquidity_le: [u8; 16],
    pub fee_growth_base_q64_le: [u8; 16],
    pub fee_growth_quote_q64_le: [u8; 16],

    pub oracle_conf_bps: u16,
    pub maint_margin_bps: u16,
    pub init_margin_bps: u16,
    pub perp_taker_fee_bps: u16,
    pub amm_fee_bps: u16,

    pub amm_kind: u8,
    pub base_decimals: u8,
    pub quote_decimals: u8,
    pub bump: u8,
    pub _pad: [u8; 2],
}
const _: () = assert!(core::mem::size_of::<VenueMarketPod>() == 456);

impl VenueMarketPod {
    pub fn sqrt_price_x64(&self) -> u128 {
        u128::from_le_bytes(self.sqrt_price_x64_le)
    }
    pub fn cum_funding_q64(&self) -> i128 {
        i128::from_le_bytes(self.cum_funding_q64_le)
    }
    pub fn amm_liquidity(&self) -> u128 {
        u128::from_le_bytes(self.amm_liquidity_le)
    }
}

#[repr(C)]
#[derive(Clone, Copy, Debug, Pod, Zeroable)]
pub struct PerpPositionPod {
    pub venue_market: [u8; 32],
    pub owner: [u8; 32],
    pub margin_quote: i64,
    pub base_size: i64,
    pub realized_pnl_quote: i64,
    pub quote_entry_le: [u8; 16],
    pub last_cum_funding_q64_le: [u8; 16],
    pub bump: u8,
    pub _pad: [u8; 7],
}
const _: () = assert!(core::mem::size_of::<PerpPositionPod>() == 128);

impl PerpPositionPod {
    pub fn quote_entry(&self) -> i128 {
        i128::from_le_bytes(self.quote_entry_le)
    }
    pub fn last_cum_funding_q64(&self) -> i128 {
        i128::from_le_bytes(self.last_cum_funding_q64_le)
    }
}

#[repr(C)]
#[derive(Clone, Copy, Debug, Pod, Zeroable)]
pub struct LpPositionPod {
    pub venue_market: [u8; 32],
    pub owner: [u8; 32],
    pub fee_owed_base: u64,
    pub fee_owed_quote: u64,
    pub liquidity_le: [u8; 16],
    pub sqrt_price_lower_x64_le: [u8; 16],
    pub sqrt_price_upper_x64_le: [u8; 16],
    pub last_fee_growth_base_le: [u8; 16],
    pub last_fee_growth_quote_le: [u8; 16],
    pub bump: u8,
    pub _pad: [u8; 7],
}
const _: () = assert!(core::mem::size_of::<LpPositionPod>() == 168);

impl LpPositionPod {
    pub fn liquidity(&self) -> u128 {
        u128::from_le_bytes(self.liquidity_le)
    }
    pub fn sqrt_lower(&self) -> u128 {
        u128::from_le_bytes(self.sqrt_price_lower_x64_le)
    }
    pub fn sqrt_upper(&self) -> u128 {
        u128::from_le_bytes(self.sqrt_price_upper_x64_le)
    }
}

#[repr(C)]
#[derive(Clone, Copy, Debug, Pod, Zeroable)]
pub struct BinaryMarketPod {
    pub creator: [u8; 32],
    pub decider: [u8; 32],
    pub oracle_account: [u8; 32],
    pub collateral_mint: [u8; 32],
    pub collateral_escrow: [u8; 32],
    pub pass_mint: [u8; 32],
    pub fail_mint: [u8; 32],
    pub amm_pass_vault: [u8; 32],
    pub amm_fail_vault: [u8; 32],
    pub token_program: [u8; 32],
    pub external_pm_amm_pool: [u8; 32],

    pub market_id: u64,
    pub unit_collateral: u64,
    pub circulation: u64,
    pub mint_end_slot: u64,
    pub decide_end_slot: u64,
    pub expiry_ts: i64,
    pub initial_expiry_span_secs: u64,
    pub threshold_i64: i64,
    pub upper_bound_u64: u64,
    pub amm_pass_reserve: u64,
    pub amm_fail_reserve: u64,
    pub amm_liquidity_l: u64,
    pub total_volume_quote: u64,
    pub total_fees_quote: u64,

    pub snapshot_cum_funding_le: [u8; 16],
    pub amm_fee_bps: u16,

    pub predicate_kind: u8,
    pub decision: u8,
    pub amm_curve: u8,
    pub collateral_decimals: u8,
    pub settled: u8,
    pub reentrancy_lock: u8,
    pub bump: u8,
    pub pass_mint_bump: u8,
    pub fail_mint_bump: u8,
    pub _pad: [u8; 5],
}
const _: () = assert!(core::mem::size_of::<BinaryMarketPod>() == 496);

#[repr(C)]
#[derive(Clone, Copy, Debug, Pod, Zeroable)]
pub struct LeveragedShortPoolPod {
    pub authority: [u8; 32],
    pub venue_program: [u8; 32],
    pub venue_market: [u8; 32],
    pub perp_position: [u8; 32],
    pub quote_mint: [u8; 32],
    pub base_mint: [u8; 32],
    pub short_share_mint: [u8; 32],
    pub quote_vault: [u8; 32],
    pub quote_token_program: [u8; 32],
    pub share_token_program: [u8; 32],

    pub pool_id: u64,
    pub total_shares: u64,
    pub last_nav_quote: u64,
    pub last_rebalance_ts: i64,
    pub cumulative_rebalances: u64,

    pub target_leverage_bps: u32,
    pub hard_max_leverage_bps: u32,
    pub rebalance_drift_bps: u32,
    pub min_rebalance_interval_secs: u32,
    pub max_oracle_staleness_secs: u32,
    pub last_margin_ratio_bps: u32,

    pub hard_max_slippage_bps: u16,
    pub hard_max_keeper_bounty_bps: u16,
    pub keeper_bounty_bps: u16,
    pub max_oracle_conf_bps: u16,

    pub venue_kind: u8,
    pub quote_decimals: u8,
    pub base_decimals: u8,
    pub share_decimals: u8,
    pub reentrancy_lock: u8,
    pub deposits_paused: u8,
    pub bump: u8,
    pub mint_bump: u8,
}
const _: () = assert!(core::mem::size_of::<LeveragedShortPoolPod>() == 400);

#[repr(C)]
#[derive(Clone, Copy, Debug, Pod, Zeroable)]
pub struct BlenderVaultPod {
    pub authority: [u8; 32],
    pub fee_recipient: [u8; 32],
    pub venue_program: [u8; 32],
    pub venue_market: [u8; 32],
    pub spot_amm_program: [u8; 32],
    pub quote_mint: [u8; 32],
    pub base_mint: [u8; 32],
    pub share_mint: [u8; 32],
    pub quote_vault: [u8; 32],
    pub base_vault: [u8; 32],
    pub short_pool: [u8; 32],
    pub short_receipt_vault: [u8; 32],
    pub perp_position: [u8; 32],
    pub lp_position: [u8; 32],
    pub binary_program: [u8; 32],
    pub active_hedge_market: [u8; 32],
    pub hedge_token_vault: [u8; 32],
    pub quote_token_program: [u8; 32],
    pub base_token_program: [u8; 32],
    pub share_token_program: [u8; 32],

    pub vault_id: u64,
    pub total_shares: u64,
    pub last_nav_quote: u64,
    pub last_fee_ts: i64,
    pub last_rebalance_ts: i64,
    pub cumulative_yield_quote: i64,
    pub cumulative_rebalances: u64,

    pub hwm_nav_per_share_q64_le: [u8; 16],

    pub hard_max_leverage_bps: u32,
    pub target_leverage_bps: u32,
    pub max_leverage_drift_bps: u32,
    pub funding_exit_bps_per_day: i32,
    pub funding_enter_bps_per_day: i32,
    pub max_oracle_staleness_secs: u32,
    pub min_rebalance_interval_secs: u32,
    pub last_margin_ratio_bps: u32,

    pub hard_max_rebalance_slippage_bps: u16,
    pub hard_max_keeper_bounty_bps: u16,
    pub hard_max_hedge_budget_bps: u16,
    pub reserve_buffer_bps: u16,
    pub max_delta_drift_bps: u16,
    pub target_delta_tol_bps: u16,
    pub idle_drift_bps: u16,
    pub clmm_range_width_bps: u16,
    pub perf_fee_bps: u16,
    pub mgmt_fee_bps: u16,
    pub withdraw_fee_bps: u16,
    pub keeper_bounty_bps: u16,
    pub hedge_budget_bps: u16,
    pub max_oracle_conf_bps: u16,
    pub max_mark_deviation_bps: u16,
    pub last_wb_bps: u16,
    pub last_f_lp_bps: u16,
    pub last_f_perp_bps: u16,
    pub last_net_delta_bps: u16,

    pub strategy_kind: u8,
    pub amm_mode: u8,
    pub venue_kind: u8,
    pub funding_mode: u8,
    pub quote_decimals: u8,
    pub base_decimals: u8,
    pub share_decimals: u8,
    pub reentrancy_lock: u8,
    pub deposits_paused: u8,
    pub is_derisked: u8,
    pub bump: u8,
    pub share_mint_bump: u8,
    pub _pad: [u8; 6],
}
const _: () = assert!(core::mem::size_of::<BlenderVaultPod>() == 800);

/// 96-byte account layout for certified `LeanSvmKernel` (`formal/artifacts/blender_kernel.cert.so`).
#[repr(C)]
#[derive(Clone, Copy, Debug, Pod, Zeroable)]
pub struct BlenderGuardStatePod {
    pub magic: u32,
    pub flags: u32,
    pub f_lp_bps: u64,
    pub f_perp_bps: u64,
    pub total_assets: u64,
    pub total_shares: u64,
    pub binary_escrow: u64,
    pub pass_supply: u64,
    pub fail_supply: u64,
    pub max_lev_bps: u64,
    pub max_delta_bps: u64,
    pub reserved: [u8; 16],
}
const _: () = assert!(core::mem::size_of::<BlenderGuardStatePod>() == 96);

pub const MAGIC_BLENDER: u32 = 0x424C_4E44;

// ============================================================================
// Account Reading, Clock Warping & Transaction Helpers
// ============================================================================

pub fn read_anchor_pod<T: Pod>(svm: &LiteSVM, address: &Pubkey) -> T {
    let acc = svm
        .get_account(address)
        .unwrap_or_else(|| panic!("Account {} not found in LiteSVM", address));
    let expected = 8 + core::mem::size_of::<T>();
    assert!(
        acc.data.len() >= expected,
        "Account {} data len {} < expected {}",
        address,
        acc.data.len(),
        expected
    );
    *bytemuck::from_bytes::<T>(&acc.data[8..expected])
}

pub fn read_token_balance(svm: &LiteSVM, token_account: &Pubkey) -> u64 {
    let acc = svm
        .get_account(token_account)
        .unwrap_or_else(|| panic!("Token account {} not found", token_account));
    assert!(
        acc.data.len() >= 72,
        "Token account {} too short ({}B)",
        token_account,
        acc.data.len()
    );
    u64::from_le_bytes(acc.data[64..72].try_into().unwrap())
}

pub fn read_mint_supply(svm: &LiteSVM, mint: &Pubkey) -> u64 {
    let acc = svm
        .get_account(mint)
        .unwrap_or_else(|| panic!("Mint {} not found", mint));
    assert!(
        acc.data.len() >= 44,
        "Mint {} too short ({}B)",
        mint,
        acc.data.len()
    );
    u64::from_le_bytes(acc.data[36..44].try_into().unwrap())
}

pub fn warp_clock(svm: &mut LiteSVM, slot: u64, unix_timestamp: i64) {
    let mut clock: Clock = svm.get_sysvar();
    clock.slot = slot;
    clock.unix_timestamp = unix_timestamp;
    svm.set_sysvar(&clock);
    svm.expire_blockhash();
}

pub fn advance_clock(svm: &mut LiteSVM, delta_slots: u64, delta_secs: i64) {
    let mut clock: Clock = svm.get_sysvar();
    clock.slot = clock.slot.saturating_add(delta_slots);
    clock.unix_timestamp = clock.unix_timestamp.saturating_add(delta_secs);
    svm.set_sysvar(&clock);
    svm.expire_blockhash();
}

pub fn funded_keypair(svm: &mut LiteSVM, lamports: u64) -> Keypair {
    let kp = Keypair::new();
    svm.airdrop(&kp.pubkey(), lamports)
        .expect("airdrop failed");
    kp
}

pub fn send_tx(
    svm: &mut LiteSVM,
    ixs: &[Instruction],
    payer: &Keypair,
    signers: &[&Keypair],
) -> Result<TransactionMetadata, FailedTransactionMetadata> {
    let bh = svm.latest_blockhash();
    let msg = Message::new(ixs, Some(&payer.pubkey()));
    let mut all_signers: Vec<&Keypair> = Vec::with_capacity(signers.len() + 1);
    all_signers.push(payer);
    for s in signers {
        if s.pubkey() != payer.pubkey() {
            all_signers.push(*s);
        }
    }
    let tx = Transaction::new(&all_signers, msg, bh);
    svm.send_transaction(tx)
}

pub fn send_tx_ok(
    svm: &mut LiteSVM,
    ixs: &[Instruction],
    payer: &Keypair,
    signers: &[&Keypair],
    label: &str,
) -> TransactionMetadata {
    match send_tx(svm, ixs, payer, signers) {
        Ok(meta) => meta,
        Err(failed) => {
            panic!(
                "Transaction '{}' failed: {:?}\nLogs:\n{}",
                label,
                failed.err,
                failed.meta.logs.join("\n")
            );
        }
    }
}

pub fn assert_tx_fails_with_custom_code(
    res: Result<TransactionMetadata, FailedTransactionMetadata>,
    expected_code: u32,
    context: &str,
) {
    match res {
        Ok(meta) => panic!(
            "Expected custom error {} for '{}', but tx SUCCEEDED!\nLogs:\n{}",
            expected_code,
            context,
            meta.logs.join("\n")
        ),
        Err(failed) => {
            let err_str = format!("{:?}", failed.err);
            let needle = format!("Custom({})", expected_code);
            assert!(
                err_str.contains(&needle),
                "Expected {} for '{}', got {:?}\nLogs:\n{}",
                needle,
                context,
                failed.err,
                failed.meta.logs.join("\n")
            );
        }
    }
}

pub fn assert_tx_fails(
    res: Result<TransactionMetadata, FailedTransactionMetadata>,
    context: &str,
) -> FailedTransactionMetadata {
    match res {
        Ok(meta) => panic!(
            "Expected failure for '{}', but tx SUCCEEDED!\nLogs:\n{}",
            context,
            meta.logs.join("\n")
        ),
        Err(failed) => failed,
    }
}

// ============================================================================
// Raw System + SPL Token / Token-2022 Instruction Builders (Zero Extra Crates)
// ============================================================================

pub fn system_create_account_ix(
    from: &Pubkey,
    to: &Pubkey,
    lamports: u64,
    space: u64,
    owner: &Pubkey,
) -> Instruction {
    let mut data = Vec::with_capacity(52);
    data.extend_from_slice(&0u32.to_le_bytes()); // CreateAccount = 0
    data.extend_from_slice(&lamports.to_le_bytes());
    data.extend_from_slice(&space.to_le_bytes());
    data.extend_from_slice(owner.as_ref());
    Instruction {
        program_id: SYSTEM_PROGRAM_ID,
        accounts: vec![
            AccountMeta::new(*from, true),
            AccountMeta::new(*to, true),
        ],
        data,
    }
}

pub fn spl_initialize_mint2_ix(
    token_program: &Pubkey,
    mint: &Pubkey,
    decimals: u8,
    mint_authority: &Pubkey,
    freeze_authority: Option<&Pubkey>,
) -> Instruction {
    let mut data = Vec::with_capacity(67);
    data.push(20u8); // InitializeMint2
    data.push(decimals);
    data.extend_from_slice(mint_authority.as_ref());
    match freeze_authority {
        Some(f) => {
            data.push(1u8);
            data.extend_from_slice(f.as_ref());
        }
        None => {
            data.push(0u8);
            data.extend_from_slice(&[0u8; 32]);
        }
    }
    Instruction {
        program_id: *token_program,
        accounts: vec![AccountMeta::new(*mint, false)],
        data,
    }
}

pub fn spl_initialize_account3_ix(
    token_program: &Pubkey,
    account: &Pubkey,
    mint: &Pubkey,
    owner: &Pubkey,
) -> Instruction {
    let mut data = Vec::with_capacity(33);
    data.push(18u8); // InitializeAccount3
    data.extend_from_slice(owner.as_ref());
    Instruction {
        program_id: *token_program,
        accounts: vec![
            AccountMeta::new(*account, false),
            AccountMeta::new_readonly(*mint, false),
        ],
        data,
    }
}

pub fn spl_mint_to_ix(
    token_program: &Pubkey,
    mint: &Pubkey,
    dest: &Pubkey,
    authority: &Pubkey,
    amount: u64,
) -> Instruction {
    let mut data = Vec::with_capacity(9);
    data.push(7u8); // MintTo
    data.extend_from_slice(&amount.to_le_bytes());
    Instruction {
        program_id: *token_program,
        accounts: vec![
            AccountMeta::new(*mint, false),
            AccountMeta::new(*dest, false),
            AccountMeta::new_readonly(*authority, true),
        ],
        data,
    }
}

pub fn spl_transfer_checked_ix(
    token_program: &Pubkey,
    src: &Pubkey,
    mint: &Pubkey,
    dst: &Pubkey,
    owner: &Pubkey,
    amount: u64,
    decimals: u8,
) -> Instruction {
    let mut data = Vec::with_capacity(10);
    data.push(12u8); // TransferChecked
    data.extend_from_slice(&amount.to_le_bytes());
    data.push(decimals);
    Instruction {
        program_id: *token_program,
        accounts: vec![
            AccountMeta::new(*src, false),
            AccountMeta::new_readonly(*mint, false),
            AccountMeta::new(*dst, false),
            AccountMeta::new_readonly(*owner, true),
        ],
        data,
    }
}

/// Token-2022 `InitializeTransferFeeConfig` (disc 26, sub-disc 0).
pub fn token_2022_init_transfer_fee_config_ix(
    mint: &Pubkey,
    fee_config_authority: Option<&Pubkey>,
    withdraw_withheld_authority: Option<&Pubkey>,
    fee_bps: u16,
    max_fee: u64,
) -> Instruction {
    let mut data = Vec::with_capacity(80);
    data.push(26u8); // TransferFeeExtension
    data.push(0u8); // InitializeTransferFeeConfig
    match fee_config_authority {
        Some(pk) => {
            data.push(1u8);
            data.extend_from_slice(pk.as_ref());
        }
        None => data.push(0u8),
    }
    match withdraw_withheld_authority {
        Some(pk) => {
            data.push(1u8);
            data.extend_from_slice(pk.as_ref());
        }
        None => data.push(0u8),
    }
    data.extend_from_slice(&fee_bps.to_le_bytes());
    data.extend_from_slice(&max_fee.to_le_bytes());
    Instruction {
        program_id: TOKEN_2022_PROGRAM_ID,
        accounts: vec![AccountMeta::new(*mint, false)],
        data,
    }
}

pub fn create_mint(
    svm: &mut LiteSVM,
    payer: &Keypair,
    mint_authority: &Pubkey,
    decimals: u8,
    token_program: Pubkey,
) -> Pubkey {
    let mint = Keypair::new();
    let space = 82u64;
    let rent = svm.minimum_balance_for_rent_exemption(space as usize);
    let create_ix = system_create_account_ix(
        &payer.pubkey(),
        &mint.pubkey(),
        rent,
        space,
        &token_program,
    );
    let init_ix = spl_initialize_mint2_ix(
        &token_program,
        &mint.pubkey(),
        decimals,
        mint_authority,
        None,
    );
    send_tx_ok(
        svm,
        &[create_ix, init_ix],
        payer,
        &[payer, &mint],
        "create_mint",
    );
    mint.pubkey()
}

/// Creates a Token-2022 Mint with active `TransferFeeConfig` extension (`fee_bps`, `max_fee`).
pub fn create_transfer_fee_mint_2022(
    svm: &mut LiteSVM,
    payer: &Keypair,
    mint_authority: &Pubkey,
    decimals: u8,
    fee_bps: u16,
    max_fee: u64,
) -> Pubkey {
    let mint = Keypair::new();
    // 165 (padded base mint) + 1 (AccountType) + 4 (TLV header) + 108 (TransferFeeConfig) = 278 bytes
    let space = 278u64;
    let rent = svm.minimum_balance_for_rent_exemption(space as usize);
    let create_ix = system_create_account_ix(
        &payer.pubkey(),
        &mint.pubkey(),
        rent,
        space,
        &TOKEN_2022_PROGRAM_ID,
    );
    let fee_ix = token_2022_init_transfer_fee_config_ix(
        &mint.pubkey(),
        Some(mint_authority),
        Some(mint_authority),
        fee_bps,
        max_fee,
    );
    let init_ix = spl_initialize_mint2_ix(
        &TOKEN_2022_PROGRAM_ID,
        &mint.pubkey(),
        decimals,
        mint_authority,
        None,
    );
    send_tx_ok(
        svm,
        &[create_ix, fee_ix, init_ix],
        payer,
        &[payer, &mint],
        "create_transfer_fee_mint_2022",
    );
    mint.pubkey()
}

pub fn create_token_account(
    svm: &mut LiteSVM,
    payer: &Keypair,
    mint: &Pubkey,
    owner: &Pubkey,
    token_program: Pubkey,
) -> Pubkey {
    create_token_account_with_space(svm, payer, mint, owner, token_program, 165)
}

/// Creates a Token-2022 Token Account sized for TransferFeeAmount extension (178 bytes).
pub fn create_transfer_fee_token_account_2022(
    svm: &mut LiteSVM,
    payer: &Keypair,
    mint: &Pubkey,
    owner: &Pubkey,
) -> Pubkey {
    // 165 (base) + 1 (AccountType::Account) + 4 (TLV hdr) + 8 (TransferFeeAmount) = 178 bytes
    create_token_account_with_space(svm, payer, mint, owner, TOKEN_2022_PROGRAM_ID, 178)
}

pub fn create_token_account_with_space(
    svm: &mut LiteSVM,
    payer: &Keypair,
    mint: &Pubkey,
    owner: &Pubkey,
    token_program: Pubkey,
    space: u64,
) -> Pubkey {
    let acc = Keypair::new();
    let rent = svm.minimum_balance_for_rent_exemption(space as usize);
    let create_ix = system_create_account_ix(
        &payer.pubkey(),
        &acc.pubkey(),
        rent,
        space,
        &token_program,
    );
    let init_ix = spl_initialize_account3_ix(&token_program, &acc.pubkey(), mint, owner);
    send_tx_ok(
        svm,
        &[create_ix, init_ix],
        payer,
        &[payer, &acc],
        "create_token_account",
    );
    acc.pubkey()
}

pub fn mint_tokens(
    svm: &mut LiteSVM,
    payer: &Keypair,
    mint: &Pubkey,
    dest: &Pubkey,
    authority: &Keypair,
    amount: u64,
    token_program: Pubkey,
) {
    let ix = spl_mint_to_ix(&token_program, mint, dest, &authority.pubkey(), amount);
    send_tx_ok(svm, &[ix], payer, &[payer, authority], "mint_tokens");
}

pub fn transfer_tokens_checked(
    svm: &mut LiteSVM,
    payer: &Keypair,
    src: &Pubkey,
    mint: &Pubkey,
    dst: &Pubkey,
    owner: &Keypair,
    amount: u64,
    decimals: u8,
    token_program: Pubkey,
) {
    let ix = spl_transfer_checked_ix(
        &token_program,
        src,
        mint,
        dst,
        &owner.pubkey(),
        amount,
        decimals,
    );
    send_tx_ok(svm, &[ix], payer, &[payer, owner], "transfer_checked");
}

#[cfg(test)]
mod harness_self_tests {
    use super::*;

    #[test]
    fn test_token_2022_transfer_fee_mint_deducts_fee_in_litesvm() {
        let mut svm = LiteSVM::new();
        let payer = funded_keypair(&mut svm, 10_000_000_000);
        // 200 bps = 2% transfer fee, max fee 100_000_000
        let mint = create_transfer_fee_mint_2022(
            &mut svm,
            &payer,
            &payer.pubkey(),
            6,
            200,
            100_000_000,
        );
        let src = create_transfer_fee_token_account_2022(&mut svm, &payer, &mint, &payer.pubkey());
        let dst = create_transfer_fee_token_account_2022(&mut svm, &payer, &mint, &payer.pubkey());
        mint_tokens(
            &mut svm,
            &payer,
            &mint,
            &src,
            &payer,
            1_000_000,
            TOKEN_2022_PROGRAM_ID,
        );
        assert_eq!(read_token_balance(&svm, &src), 1_000_000);

        transfer_tokens_checked(
            &mut svm,
            &payer,
            &src,
            &mint,
            &dst,
            &payer,
            1_000_000,
            6,
            TOKEN_2022_PROGRAM_ID,
        );
        // Recipient receives 980_000 (2% withheld by Token-2022 TransferFeeConfig)
        assert_eq!(read_token_balance(&svm, &src), 0);
        assert_eq!(read_token_balance(&svm, &dst), 980_000);
    }
}
