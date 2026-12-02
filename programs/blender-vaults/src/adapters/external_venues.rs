//! Permissionless eco-wide Solana DeFi wire adapters synced 1:1 with `docs/solana-dn-leverage-map.md` §7:
//! - **Perpetuals**: Phoenix Perps/Ember (`phoenix.rs`), Drift v2 / Velocity (capped), Pacifica, Deriverse, GMTrade, Jupiter Perps (non-funding-arb only), Parcl v3
//! - **Permissionless Banks, Prime Margin & Leveraged CLMM**: **Marginfi v2 + Project 0 (`0.xyz`)** (`MFv2hWf31Z9kbCa1snEPYctwafyhdvnV7FZnsebVacA`, incl. `lending_pool_add_bank_permissionless` & 0 bps flashloans), **Kamino Lend v2** (`KLend2...` + `kTokens`), **Jupiter Lend v2 (Fluid Smart Collateral/Debt & 0 bps Flash)**, **DefiTuna + Fusion AMM**, **Loopscale Creditbook**, **Save/Solend**, **Exponent v2**
//! - **AMMs & Binary Shields**: Orca Whirlpools, Raydium CPMM & CLMM, Meteora DLMM, `$PREDICT` `pm-AMM`, DFlow/Kalshi, World `prediCt`

use anchor_lang::prelude::*;

// =============================================================================
// Verified Live December 2026 Solana Mainnet Program IDs (§7.2–§7.4)
// =============================================================================

// --- Perpetuals & Aggregators ---
pub const DRIFT_V2_PROGRAM_ID: Address =
    anchor_lang::address!("dRiftyHA39MWEi3m9aunc5MzRF1JYuBsbn6VPcn33UH");
pub const PACIFICA_PERP_PROGRAM_ID: Address =
    anchor_lang::address!("PCFA5iYgmqK6MqPhWNKg7Yv7auX7VZ4Cx7T1eJyrAMH");
pub const DERIVERSE_PERP_PROGRAM_ID: Address =
    anchor_lang::address!("DRVSpZ2YUYYKgZP8XtLhAGtT1zYSCKzeHfb4DgRnrgqD");
pub const GMTRADE_PERP_PROGRAM_ID: Address =
    anchor_lang::address!("Gmso1uvJnLbawvw7yezdfCDcPydwW2s2iqG3w6MDucLo");
pub const JUPITER_PERPS_PROGRAM_ID: Address =
    anchor_lang::address!("PERPHjGBqRHArX4DySjwM6UJHiR3sWAatqfdBS2qQJu");
pub const PARCL_V3_PROGRAM_ID: Address =
    anchor_lang::address!("3parcLrT7WnXAcyPfkCz49oofuuf2guUKkjuFkAhZW8Y");

// --- Permissionless Banks, Unified Prime Margin, Leveraged CLMM & Yield Stripping ---
pub const MARGINFI_V2_PROGRAM_ID: Address =
    anchor_lang::address!("MFv2hWf31Z9kbCa1snEPYctwafyhdvnV7FZnsebVacA");
pub const KAMINO_LEND_V2_PROGRAM_ID: Address =
    anchor_lang::address!("KLend2g3cP87fffoy8q1mQqGKjrxjC8boSyAYavgmjD");
pub const KAMINO_KTOKENS_PROGRAM_ID: Address =
    anchor_lang::address!("6LtLpnUFNByNXLyCoK9wA2MykKAmQNZKBdY8s47dehDc");
pub const JUPITER_LEND_BORROW_ID: Address =
    anchor_lang::address!("jupr81YtYssSyPt8jbnGuiWon5f6x9TcDEFxYe3Bdzi");
pub const JUPITER_LEND_EARN_ID: Address =
    anchor_lang::address!("jup3YeL8QhtSx1e253b2FDvsMNC87fDrgQZivbrndc9");
pub const JUPITER_LEND_LIQUIDITY_ID: Address =
    anchor_lang::address!("jupeiUmn818Jg1ekPURTpr4mFo29p46vygyykFJ3wZC");
pub const DEFITUNA_LEND_PROGRAM_ID: Address =
    anchor_lang::address!("tuna4uSQZncNeeiAMKbstuxA9CUkHH6HmC64wgmnogD");
pub const DEFITUNA_FUSION_AMM_ID: Address =
    anchor_lang::address!("fUSioN9YKKSa3CUC2YUc4tPkHJ5Y6XW1yz8y6F7qWz9");
pub const LOOPSCALE_CREDITBOOK_ID: Address =
    anchor_lang::address!("1oopBoJG58DgkUVKkEzKgyG9dvRmpgeEm1AVjoHkF78");
pub const SAVE_LEND_PROGRAM_ID: Address =
    anchor_lang::address!("So1endDq2YkqhipRh3WViPa8hdiSpxWy6z3Z6tMCpAo");
pub const EXPONENT_V2_PROGRAM_ID: Address =
    anchor_lang::address!("ExponentnaRg3CQbW6dqQNZKXp7gtZ9DGMp1cwC4HAS7");

// --- AMMs & Binary Prediction Markets ---
pub const RAYDIUM_CPMM_PROGRAM_ID: Address =
    anchor_lang::address!("CPMMoo8L3F4NbTegBCKVNunggL7H1ZpdTHKxQB5qKP1C");
pub const RAYDIUM_CLMM_PROGRAM_ID: Address =
    anchor_lang::address!("CAMMCzo5YL8w4VFF8KVHrK22GGUsp5VTaW7grrKgrWqK");
pub const ORCA_WHIRLPOOL_PROGRAM_ID: Address =
    anchor_lang::address!("whirLbMiicVdio4qvUfM5KAg6Ct8VwpYzGff3uctyCc");
pub const METEORA_DLMM_PROGRAM_ID: Address =
    anchor_lang::address!("LBUZKhRxPF3XUpBCjp4YzTKgLccjZhTSDM9YuVaPwxo");
pub const PREDICT_PM_AMM_PROGRAM_ID: Address =
    anchor_lang::address!("EvWE8LGzzyZRDASKLnLBy9qZRuL8iaJYiPf2mRZh75yV");
pub const DFLOW_ROUTER_PROGRAM_ID: Address =
    anchor_lang::address!("DF1ow4tspfHX9JwWJsAb9epbkA8hmpSEAtxXy1V27QBH");
pub const WORLD_PREDICT_PROGRAM_ID: Address =
    anchor_lang::address!("prediCtPZCttYMvm2W3PtxmMxLmT1dtN7riU6Cxh6tM");

// =============================================================================
// Marginfi v2 Permissionless Banks & Project 0 (`0.xyz`) Prime Margin Encoders
// =============================================================================

/// `sha256("global:lending_pool_add_bank_permissionless")[..8]` (`7fbb7922bba7ee66`).
pub const MARGINFI_ADD_BANK_PERMISSIONLESS_DISC: [u8; 8] =
    [0x7f, 0xbb, 0x79, 0x22, 0xbb, 0xa7, 0xee, 0x66];
/// `sha256("global:lending_account_start_flashloan")[..8]` (`0e8321dc51bab46b`, 0 bps flash!).
pub const MARGINFI_START_FLASHLOAN_DISC: [u8; 8] =
    [0x0e, 0x83, 0x21, 0xdc, 0x51, 0xba, 0xb4, 0x6b];
/// `sha256("global:lending_account_end_flashloan")[..8]` (`697cc96a9902089c`).
pub const MARGINFI_END_FLASHLOAN_DISC: [u8; 8] =
    [0x69, 0x7c, 0xc9, 0x6a, 0x99, 0x02, 0x08, 0x9c];

pub const MARGINFI_DEPOSIT_DISC: [u8; 8] = [171, 94, 235, 103, 82, 64, 212, 140];
pub const MARGINFI_BORROW_DISC: [u8; 8] = [4, 126, 116, 53, 48, 5, 212, 31];
pub const MARGINFI_REPAY_DISC: [u8; 8] = [79, 209, 172, 177, 222, 51, 173, 151];
pub const MARGINFI_WITHDRAW_DISC: [u8; 8] = [36, 72, 74, 19, 210, 210, 192, 192];

/// Encodes Marginfi v2 `lending_account_deposit(amount, None)`.
pub fn encode_marginfi_bank_deposit(amount: u64) -> [u8; 17] {
    let mut buf = [0u8; 17];
    buf[0..8].copy_from_slice(&MARGINFI_DEPOSIT_DISC);
    buf[8..16].copy_from_slice(&amount.to_le_bytes());
    buf[16] = 0;
    buf
}

/// Encodes Marginfi v2 `lending_account_borrow(amount)` for permissionless borrow-base DN LP / Reverse C&C.
pub fn encode_marginfi_bank_borrow(amount: u64) -> [u8; 16] {
    let mut buf = [0u8; 16];
    buf[0..8].copy_from_slice(&MARGINFI_BORROW_DISC);
    buf[8..16].copy_from_slice(&amount.to_le_bytes());
    buf
}

/// Encodes Marginfi v2 `lending_account_repay(amount, Some(repay_all))`.
pub fn encode_marginfi_bank_repay(amount: u64, repay_all: bool) -> [u8; 18] {
    let mut buf = [0u8; 18];
    buf[0..8].copy_from_slice(&MARGINFI_REPAY_DISC);
    buf[8..16].copy_from_slice(&amount.to_le_bytes());
    buf[16] = 1;
    buf[17] = u8::from(repay_all);
    buf
}

/// Encodes Marginfi v2 / Project 0 (`0.xyz`) 0 bps `start_flashloan(end_index: u64)`.
pub fn encode_marginfi_start_flashloan(end_index: u64) -> [u8; 16] {
    let mut buf = [0u8; 16];
    buf[0..8].copy_from_slice(&MARGINFI_START_FLASHLOAN_DISC);
    buf[8..16].copy_from_slice(&end_index.to_le_bytes());
    buf
}

/// Encodes Marginfi v2 / Project 0 (`0.xyz`) `end_flashloan()`.
pub fn encode_marginfi_end_flashloan() -> [u8; 8] {
    MARGINFI_END_FLASHLOAN_DISC
}

// =============================================================================
// Drift v2, Kamino Lend v2, DefiTuna, Loopscale, Raydium & Orca Wire Encoders
// =============================================================================

pub const DRIFT_PLACE_PERP_ORDER_DISC: [u8; 8] = [69, 161, 93, 202, 120, 126, 76, 185];
pub const RAYDIUM_CPMM_SWAP_BASE_IN_DISC: [u8; 8] = [143, 190, 90, 218, 196, 30, 51, 222];
pub const ORCA_INCREASE_LIQUIDITY_V2_DISC: [u8; 8] = [133, 29, 89, 223, 69, 238, 176, 10];
pub const ORCA_DECREASE_LIQUIDITY_V2_DISC: [u8; 8] = [58, 127, 188, 62, 79, 82, 196, 96];
pub const KAMINO_BORROW_DISC: [u8; 8] = [121, 127, 18, 204, 73, 245, 225, 65];

/// Encodes a compact Drift v2 / Velocity perp market-order payload (bidirectional long/short).
pub fn encode_drift_v2_perp_order(
    market_index: u16,
    is_short: bool,
    base_asset_amount: u64,
    price_e6: u64,
) -> [u8; 28] {
    let mut buf = [0u8; 28];
    buf[0..8].copy_from_slice(&DRIFT_PLACE_PERP_ORDER_DISC);
    buf[8] = 0; // OrderType::Market
    buf[9] = u8::from(is_short);
    buf[10..12].copy_from_slice(&market_index.to_le_bytes());
    buf[12..20].copy_from_slice(&base_asset_amount.to_le_bytes());
    buf[20..28].copy_from_slice(&price_e6.to_le_bytes());
    buf
}

/// Encodes a Raydium CPMM `swap_base_input(amount_in, minimum_amount_out)` CPI buffer.
pub fn encode_raydium_cpmm_swap_base_in(amount_in: u64, min_amount_out: u64) -> [u8; 24] {
    let mut buf = [0u8; 24];
    buf[0..8].copy_from_slice(&RAYDIUM_CPMM_SWAP_BASE_IN_DISC);
    buf[8..16].copy_from_slice(&amount_in.to_le_bytes());
    buf[16..24].copy_from_slice(&min_amount_out.to_le_bytes());
    buf
}

/// Encodes an Orca Whirlpools `increase_liquidity_v2` / `decrease_liquidity_v2` Token-2022 CPI buffer.
pub fn encode_orca_whirlpool_liquidity_v2(
    increase: bool,
    liquidity_amount: u128,
    token_limit_a: u64,
    token_limit_b: u64,
) -> [u8; 41] {
    let mut buf = [0u8; 41];
    buf[0..8].copy_from_slice(if increase {
        &ORCA_INCREASE_LIQUIDITY_V2_DISC
    } else {
        &ORCA_DECREASE_LIQUIDITY_V2_DISC
    });
    buf[8..24].copy_from_slice(&liquidity_amount.to_le_bytes());
    buf[24..32].copy_from_slice(&token_limit_a.to_le_bytes());
    buf[32..40].copy_from_slice(&token_limit_b.to_le_bytes());
    buf[40] = 0; // remaining_accounts_info = None
    buf
}

/// Encodes a Kamino Lend v2 `borrow_obligation_liquidity(amount)` buffer.
pub fn encode_kamino_borrow_base(liquidity_amount: u64) -> [u8; 16] {
    let mut buf = [0u8; 16];
    buf[0..8].copy_from_slice(&KAMINO_BORROW_DISC);
    buf[8..16].copy_from_slice(&liquidity_amount.to_le_bytes());
    buf
}
