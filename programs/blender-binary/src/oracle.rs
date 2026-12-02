use anchor_lang::prelude::*;

use crate::errors::BinaryError;
use crate::state::{
    BinaryMarket, PREDICATE_FUNDING_REGIME, PREDICATE_PRICE_ABOVE, PREDICATE_PRICE_RANGE_BOUND,
};

/// Canonical `blender_venue` program ID for deterministic funding & price oracle settlement.
pub const BLENDER_VENUE_PROGRAM_ID: Address =
    anchor_lang::address!("B4XVbbeyZD1x6WS7ZBLH68uFySYDsa94TRtJFr3UnDQw");

/// Canonical Pyth Solana Receiver (`PriceUpdateV2`) program ID.
pub const PYTH_RECEIVER_PROGRAM_ID: Address =
    anchor_lang::address!("rec5EKMGg6MxZYaMdyBfgwp4d5rB9T1VQH5pJv5LtFJ");

// Frozen `VenueMarket` byte offsets including 8-byte Anchor discriminator:
// payload offset 288 -> oracle_price_e6 (u64) => raw offset 296..304
// payload offset 376 -> cum_funding_q64_le ([u8; 16]) => raw offset 384..400
const VENUE_MARKET_MIN_LEN: usize = 8 + 456;
const VENUE_ORACLE_PRICE_E6_OFFSET: usize = 8 + 288;
const VENUE_CUM_FUNDING_OFFSET: usize = 8 + 376;

// Pyth `PriceUpdateV2` layout offsets (Borsh):
// [0..8] discr, [8..40] write_authority, [40] verification_level (1 or 2 bytes; Full=1 -> 1B),
// In standard Pyth `PriceUpdateV2` Full verification:
//   [41..73] feed_id (32B), [73..81] price (i64), [81..89] conf (u64), [89..93] exponent (i32)
const PYTH_PRICE_UPDATE_MIN_LEN: usize = 101;
const PYTH_PRICE_OFFSET: usize = 73;
const PYTH_EXPONENT_OFFSET: usize = 89;

/// Reads `VenueMarket.cum_funding_q64` deterministically from a `blender_venue`-owned account.
pub fn read_venue_cum_funding(oracle_view: &AccountView) -> Result<i128> {
    require!(
        oracle_view.owned_by(&BLENDER_VENUE_PROGRAM_ID),
        BinaryError::OracleNotReady
    );
    let data = oracle_view.try_borrow()?;
    require!(
        data.len() >= VENUE_MARKET_MIN_LEN,
        BinaryError::OracleNotReady
    );
    let mut buf = [0u8; 16];
    buf.copy_from_slice(&data[VENUE_CUM_FUNDING_OFFSET..VENUE_CUM_FUNDING_OFFSET + 16]);
    Ok(i128::from_le_bytes(buf))
}

/// Reads human-scale `price_e6` (`1e6`) from either `blender_venue::VenueMarket`
/// or a Pyth Pull `PriceUpdateV2` account.
pub fn read_oracle_price_e6(oracle_view: &AccountView) -> Result<u64> {
    if oracle_view.owned_by(&BLENDER_VENUE_PROGRAM_ID) {
        let data = oracle_view.try_borrow()?;
        require!(
            data.len() >= VENUE_MARKET_MIN_LEN,
            BinaryError::OracleNotReady
        );
        let mut buf = [0u8; 8];
        buf.copy_from_slice(&data[VENUE_ORACLE_PRICE_E6_OFFSET..VENUE_ORACLE_PRICE_E6_OFFSET + 8]);
        let price = u64::from_le_bytes(buf);
        require!(price > 0, BinaryError::OracleNotReady);
        return Ok(price);
    }

    if oracle_view.owned_by(&PYTH_RECEIVER_PROGRAM_ID) {
        let data = oracle_view.try_borrow()?;
        require!(
            data.len() >= PYTH_PRICE_UPDATE_MIN_LEN,
            BinaryError::OracleNotReady
        );
        // VerificationLevel::Full is tag 1 (1 byte); Partial is tag 0 (2 bytes: tag + num_sigs).
        let shift: usize = match data[40] {
            1 => 0,
            0 => 1,
            _ => return Err(BinaryError::OracleNotReady.into()),
        };
        let p_off = PYTH_PRICE_OFFSET + shift;
        let e_off = PYTH_EXPONENT_OFFSET + shift;
        require!(data.len() >= e_off + 4, BinaryError::OracleNotReady);

        let mut p_bytes = [0u8; 8];
        p_bytes.copy_from_slice(&data[p_off..p_off + 8]);
        let raw_price = i64::from_le_bytes(p_bytes);
        require!(raw_price > 0, BinaryError::OracleNotReady);

        let mut e_bytes = [0u8; 4];
        e_bytes.copy_from_slice(&data[e_off..e_off + 4]);
        let exponent = i32::from_le_bytes(e_bytes);

        // Convert `raw_price * 10^exponent` to `price_e6 = raw_price * 10^(exponent + 6)`.
        let target_exp = exponent.checked_add(6).ok_or(BinaryError::MathOverflow)?;
        let price_u128 = raw_price as u128;
        let scaled = if target_exp >= 0 {
            let pow = blender_math::pow10_u128(target_exp as u8)
                .map_err(|_| BinaryError::MathOverflow)?;
            price_u128
                .checked_mul(pow)
                .ok_or(BinaryError::MathOverflow)?
        } else {
            let neg_exp = (-target_exp) as u8;
            let pow =
                blender_math::pow10_u128(neg_exp).map_err(|_| BinaryError::MathOverflow)?;
            price_u128 / pow
        };
        let price_e6 = u64::try_from(scaled).map_err(|_| BinaryError::MathOverflow)?;
        require!(price_e6 > 0, BinaryError::OracleNotReady);
        return Ok(price_e6);
    }

    Err(BinaryError::OracleNotReady.into())
}

/// Evaluates the deterministic on-chain settlement predicate for `BinaryMarket`.
pub fn evaluate_oracle_predicate(market: &BinaryMarket, oracle_view: &AccountView) -> Result<bool> {
    match market.predicate_kind {
        PREDICATE_FUNDING_REGIME => {
            let current_cum = read_venue_cum_funding(oracle_view)?;
            let delta = current_cum
                .checked_sub(market.snapshot_cum_funding())
                .ok_or(BinaryError::MathOverflow)?;
            Ok(delta >= market.threshold_i64 as i128)
        }
        PREDICATE_PRICE_RANGE_BOUND => {
            let price_e6 = read_oracle_price_e6(oracle_view)?;
            require!(market.threshold_i64 >= 0, BinaryError::InvalidPredicate);
            let lower = market.threshold_i64 as u64;
            Ok(price_e6 >= lower && price_e6 <= market.upper_bound_u64)
        }
        PREDICATE_PRICE_ABOVE => {
            let price_e6 = read_oracle_price_e6(oracle_view)?;
            require!(market.threshold_i64 >= 0, BinaryError::InvalidPredicate);
            Ok(price_e6 >= market.threshold_i64 as u64)
        }
        _ => Err(BinaryError::InvalidPredicate.into()),
    }
}
