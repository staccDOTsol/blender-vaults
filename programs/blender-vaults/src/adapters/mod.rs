//! Pluggable multi-venue CPI adapters for `blender_vaults` (Canonical Registry Section 7 of `docs/solana-dn-leverage-map.md`):
//! - `blender_venue`: Live Anchor v2 / Pinocchio CPI to `blender_venue` (perps, funding, spot swap, CPMM/CLMM LP, permissionless `VenueBank`)
//! - `blender_binary`: Live Anchor v2 / Pinocchio CPI to `blender_binary` (complete-set & Gaussian `pm-AMM` hedges)
//! - `phoenix`: Phoenix Perpetuals (`Etrn...`/`phDEV...`), Ember Margin (`EMBER...`), Flight builder codes & Hawkeye margin preview (`W3`)
//! - `external_venues`: Eco-wide verified live Dec 2026 Solana wire adapters (`venue_kind 0..=20`, `borrow_venue_kind 0..=11`, `flash_venue_kind 0..=4`).

pub mod blender_binary;
pub mod blender_venue;
pub mod external_venues;
pub mod phoenix;

use anchor_lang::prelude::*;
use crate::errors::VaultError;
use crate::state::{
    BLENDER_VENUE_PROGRAM_ID, VENUE_KIND_BLENDER_VENUE, VENUE_KIND_DEFITUNA_FUSION,
    VENUE_KIND_DERIVERSE_PERP, VENUE_KIND_DFLOW_KALSHI, VENUE_KIND_DRIFT_V2_VELOCITY,
    VENUE_KIND_GMTRADE_PERP, VENUE_KIND_JUPITER_PERPS, VENUE_KIND_METEORA_DLMM,
    VENUE_KIND_ORCA_WHIRLPOOL, VENUE_KIND_PACIFICA_PERP, VENUE_KIND_PARCL_V3,
    VENUE_KIND_PHOENIX_PERP, VENUE_KIND_PREDICT_PM_AMM, VENUE_KIND_RAYDIUM_CLMM,
    VENUE_KIND_RAYDIUM_CPMM, VENUE_KIND_WORLD_PREDICT,
};

/// Verifies `venue_kind` is a recognized eco-wide venue registry ID (`0..=20`).
#[inline]
pub fn validate_venue_kind(venue_kind: u8) -> Result<()> {
    require!(
        venue_kind <= VENUE_KIND_WORLD_PREDICT,
        VaultError::InvalidStrategyConfig
    );
    Ok(())
}

/// Returns the canonical verified mainnet program ID for on-chain Solana venues.
pub fn expected_venue_program(venue_kind: u8) -> Option<Address> {
    match venue_kind {
        VENUE_KIND_BLENDER_VENUE => Some(BLENDER_VENUE_PROGRAM_ID),
        VENUE_KIND_PHOENIX_PERP => Some(phoenix::PHOENIX_PERPS_MAINNET_ID),
        VENUE_KIND_DRIFT_V2_VELOCITY => Some(external_venues::DRIFT_V2_PROGRAM_ID),
        VENUE_KIND_RAYDIUM_CPMM => Some(external_venues::RAYDIUM_CPMM_PROGRAM_ID),
        VENUE_KIND_ORCA_WHIRLPOOL => Some(external_venues::ORCA_WHIRLPOOL_PROGRAM_ID),
        VENUE_KIND_RAYDIUM_CLMM => Some(external_venues::RAYDIUM_CLMM_PROGRAM_ID),
        VENUE_KIND_METEORA_DLMM => Some(external_venues::METEORA_DLMM_PROGRAM_ID),
        VENUE_KIND_PACIFICA_PERP => Some(external_venues::PACIFICA_PERP_PROGRAM_ID),
        VENUE_KIND_DERIVERSE_PERP => Some(external_venues::DERIVERSE_PERP_PROGRAM_ID),
        VENUE_KIND_GMTRADE_PERP => Some(external_venues::GMTRADE_PERP_PROGRAM_ID),
        VENUE_KIND_JUPITER_PERPS => Some(external_venues::JUPITER_PERPS_PROGRAM_ID),
        VENUE_KIND_PARCL_V3 => Some(external_venues::PARCL_V3_PROGRAM_ID),
        VENUE_KIND_DEFITUNA_FUSION => Some(external_venues::DEFITUNA_FUSION_AMM_ID),
        VENUE_KIND_PREDICT_PM_AMM => Some(external_venues::PREDICT_PM_AMM_PROGRAM_ID),
        VENUE_KIND_DFLOW_KALSHI => Some(external_venues::DFLOW_ROUTER_PROGRAM_ID),
        VENUE_KIND_WORLD_PREDICT => Some(external_venues::WORLD_PREDICT_PROGRAM_ID),
        _ => None, // Permissionless custom/sidecar/mainnet program verified executable at init
    }
}
