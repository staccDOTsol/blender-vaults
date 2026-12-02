//! Phoenix Perpetuals (`phoenix-rise`) zero-copy CPI adapter, `PerpAssetMap` reader,
//! Ember Margin integration, Flight builder-code attribution tag, and Hawkeye pre-trade
//! margin preview (`W3` — Judge: Phoenix).

use anchor_lang::prelude::*;
use pinocchio::AccountView;

use crate::errors::{map_math_err, VaultError};

/// Phoenix Perpetuals Mainnet program ID (`docs/architecture.md` §2).
pub const PHOENIX_PERPS_MAINNET_ID: Address =
    anchor_lang::address!("EtrnLzgbS7nMMy5fbD42kXiUzGg8XQzJ972Xtk1cjWih");
/// Phoenix Perpetuals Devnet / Beta program ID.
pub const PHOENIX_PERPS_BETA_ID: Address =
    anchor_lang::address!("phDEVv4w6BcfkLrLNeXr8HhhgQxnxziVGXpGPcaadMf");
/// Phoenix Global Config.
pub const PHOENIX_PERPS_GLOBAL_CONFIG: Address =
    anchor_lang::address!("2zskx2iyCvb6Stg7RBZkt1f6MrF4dpYtMG3yMvKwqtUZ");
/// Phoenix Ember Token-2022 margin engine.
pub const PHOENIX_EMBER_MARGIN_ID: Address =
    anchor_lang::address!("EMBERpYNE6ehWmXymZZS2skiFmCa9V5dp14e1iduM5qy");
/// Phoenix Spot v1 crankless CLOB.
pub const PHOENIX_SPOT_V1_ID: Address =
    anchor_lang::address!("PhoeNiXZ8ByJGLkxNfZRnkUfjvmuYqLR89jjFHGqdXY");

/// BlenderVaults Flight builder attribution tag (ASCII `"BLND"`).
pub const FLIGHT_BUILDER_CODE_BLND: u32 = 0x444E_4C42;

/// Zero-copy slice of a Phoenix Perpetuals `PerpAssetMap` market slot.
#[derive(Clone, Copy, Debug, Default)]
pub struct PhoenixPerpAssetSnapshot {
    pub market_index: u16,
    pub mark_price_e6: u64,
    pub index_price_e6: u64,
    pub funding_rate_bps_per_day: i64,
    pub init_margin_bps: u16,
    pub maint_margin_bps: u16,
}

/// Reads a Phoenix Perpetuals `PerpAssetMap` entry at `slot_offset` when account is owned
/// by Phoenix Perps (mainnet or beta).
pub fn read_phoenix_perp_asset(
    asset_map_account: &AccountView,
    slot_offset: usize,
) -> Result<PhoenixPerpAssetSnapshot> {
    require!(
        asset_map_account.owned_by(&PHOENIX_PERPS_MAINNET_ID)
            || asset_map_account.owned_by(&PHOENIX_PERPS_BETA_ID),
        VaultError::InvalidVenueProgram
    );
    let data = asset_map_account.try_borrow()?;
    require!(
        data.len() >= slot_offset.saturating_add(36),
        VaultError::InvalidVenueProgram
    );
    let s = &data[slot_offset..slot_offset + 36];
    Ok(PhoenixPerpAssetSnapshot {
        market_index: u16::from_le_bytes([s[0], s[1]]),
        mark_price_e6: u64::from_le_bytes(s[4..12].try_into().unwrap()),
        index_price_e6: u64::from_le_bytes(s[12..20].try_into().unwrap()),
        funding_rate_bps_per_day: i64::from_le_bytes(s[20..28].try_into().unwrap()),
        init_margin_bps: u16::from_le_bytes([s[28], s[29]]),
        maint_margin_bps: u16::from_le_bytes([s[30], s[31]]),
    })
}

/// Encodes a Phoenix Perpetuals IOC / post-only perp order wire buffer with Flight builder code.
/// Tag layout: `[ix_tag(1), market_idx(2), side(1: 0=Bid/Long, 1=Ask/Short), base_lots(8), limit_price_e6(8), reduce_only(1), flight_builder_code(4)]` (25 B).
pub fn encode_phoenix_perp_order_with_flight(
    market_index: u16,
    is_short: bool,
    base_lots: u64,
    limit_price_e6: u64,
    reduce_only: bool,
    builder_code: u32,
) -> [u8; 25] {
    let mut buf = [0u8; 25];
    buf[0] = 0x04; // PlacePerpOrder wire tag
    buf[1..3].copy_from_slice(&market_index.to_le_bytes());
    buf[3] = u8::from(is_short);
    buf[4..12].copy_from_slice(&base_lots.to_le_bytes());
    buf[12..20].copy_from_slice(&limit_price_e6.to_le_bytes());
    buf[20] = u8::from(reduce_only);
    buf[21..25].copy_from_slice(&builder_code.to_le_bytes());
    buf
}

/// Encodes a Phoenix Ember Token-2022 margin deposit/withdraw wire buffer (`10 B`).
pub fn encode_ember_margin_transfer(is_deposit: bool, amount: u64) -> [u8; 10] {
    let mut buf = [0u8; 10];
    buf[0] = if is_deposit { 0x01 } else { 0x02 };
    buf[1..9].copy_from_slice(&amount.to_le_bytes());
    buf[9] = 1; // Token-2022 TransferChecked flag
    buf
}

/// Hawkeye pre-trade margin preview: computes post-trade margin ratio (bps) and liquidation buffer
/// before routing an order onto Phoenix Perpetuals / Ember.
#[derive(Clone, Copy, Debug)]
pub struct HawkeyeMarginPreview {
    pub post_notional_quote: u64,
    pub post_margin_ratio_bps: u32,
    pub is_healthy: bool,
}

pub fn hawkeye_preview_margin(
    equity_quote: u64,
    new_base_size: i64,
    mark_price_raw_q64: u128,
    min_init_margin_bps: u16,
) -> Result<HawkeyeMarginPreview> {
    let notional = blender_math::base_to_quote_notional_ceil(
        new_base_size.unsigned_abs(),
        mark_price_raw_q64,
    )
    .map_err(map_math_err)?;
    let ratio = blender_math::perp_margin_ratio_bps(equity_quote, new_base_size, mark_price_raw_q64)
        .map_err(map_math_err)?;
    Ok(HawkeyeMarginPreview {
        post_notional_quote: notional,
        post_margin_ratio_bps: ratio,
        is_healthy: ratio >= u32::from(min_init_margin_bps),
    })
}
