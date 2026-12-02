//! Modernized SPL `binary-oracle-pair` complete-set conservation & slot windows
//! plus fixed 4-quadrant SPL `binary-option` netting (closing Case 2 `n < n_b + n_s` underflow!)
//! matching `formal/BlenderFormal/BinaryMarkets.lean` (T19–T24) bit-for-bit.

use crate::{MathError, MathResult};

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum BinaryNettingQuadrant {
    Case1BothClose,
    Case2BothOpenOrNet,
    Case3BuyerCloseSellerOpen,
    Case4BuyerOpenSellerClose,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct BinaryTradePlan {
    pub quadrant: BinaryNettingQuadrant,
    pub burn_buyer_short: u64,
    pub burn_seller_long: u64,
    pub mint_buyer_long: u64,
    pub mint_seller_short: u64,
    pub buyer_to_escrow: u64,
    pub seller_to_escrow: u64,
    pub escrow_to_buyer: u64,
    pub escrow_to_seller: u64,
    pub circulation_delta: i128,
    pub new_circulation: u64,
}

#[inline]
fn checked_mul_u64_via_u128(a: u64, b: u64) -> MathResult<u64> {
    let prod = (a as u128)
        .checked_mul(b as u128)
        .ok_or(MathError::Overflow)?;
    u64::try_from(prod).map_err(|_| MathError::Overflow)
}

/// Validates strict non-overlapping binary market slot windows:
/// `current_slot < mint_end_slot < decide_end_slot`.
#[inline]
pub const fn validate_slot_window(
    current_slot: u64,
    mint_end_slot: u64,
    decide_end_slot: u64,
) -> MathResult<()> {
    if current_slot < mint_end_slot && mint_end_slot < decide_end_slot {
        Ok(())
    } else {
        Err(MathError::InvalidRange)
    }
}

/// Strict `<` mint window (closes SPL `binary-oracle-pair` `slot == mint_end_slot` frontrun bug).
#[inline]
pub const fn can_mint_at_slot(slot: u64, mint_end_slot: u64) -> bool {
    slot < mint_end_slot
}

/// Strict `[mint_end_slot, decide_end_slot]` settlement window, disjoint from mint window.
#[inline]
pub const fn can_decide_at_slot(slot: u64, mint_end_slot: u64, decide_end_slot: u64) -> bool {
    slot >= mint_end_slot && slot <= decide_end_slot
}

/// Undecided complete-set merge allowed before `mint_end_slot` or after `decide_end_slot`.
#[inline]
pub const fn can_merge_undecided_at_slot(
    slot: u64,
    mint_end_slot: u64,
    decide_end_slot: u64,
) -> bool {
    slot < mint_end_slot || slot > decide_end_slot
}

/// Exact collateral locked by `split_mint(pairs)`: `pairs * unit_collateral`.
#[inline]
pub fn split_collateral_required(pairs: u64, unit_collateral: u64) -> MathResult<u64> {
    if pairs == 0 || unit_collateral == 0 {
        return Err(MathError::InvalidInput);
    }
    checked_mul_u64_via_u128(pairs, unit_collateral)
}

/// Exact symmetric pair merge check & collateral release (closes SPL `binary-oracle-pair` drain bug!).
#[inline]
pub fn merge_collateral_released(
    pairs: u64,
    user_pass_balance: u64,
    user_fail_balance: u64,
    unit_collateral: u64,
) -> MathResult<u64> {
    if pairs == 0 || unit_collateral == 0 {
        return Err(MathError::InvalidInput);
    }
    if user_pass_balance < pairs || user_fail_balance < pairs {
        return Err(MathError::InsufficientBalance);
    }
    checked_mul_u64_via_u128(pairs, unit_collateral)
}

/// Fixed 4-quadrant SPL `binary-option` matched trade netting with checked `u128` products.
///
/// Explicitly fixes the upstream SPL `binary-option/processor.rs:420-424` Case 2 unsigned underflow
/// panic when `n_b < n`, `n_s < n`, and `n < n_b + n_s` (e.g., `n_b = 6, n_s = 6, n = 10`),
/// decrementing circulation by `(n_b + n_s) - n`.
pub fn binary_option_net_4quad(
    circulation: u64,
    n_b: u64,
    n_s: u64,
    size: u64,
    buy_price: u64,
    sell_price: u64,
    unit_collateral: u64,
) -> MathResult<BinaryTradePlan> {
    if size == 0 || unit_collateral == 0 || buy_price == 0 || sell_price == 0 {
        return Err(MathError::InvalidInput);
    }
    if buy_price.checked_add(sell_price) != Some(unit_collateral) {
        return Err(MathError::InvalidPriceSum);
    }

    let n = size;
    if n_b >= n && n_s >= n {
        // Case 1: Both buyer (closing short) and seller (closing long) fully close `n`.
        let escrow_to_buyer = checked_mul_u64_via_u128(n, sell_price)?;
        let escrow_to_seller = checked_mul_u64_via_u128(n, buy_price)?;
        let new_circulation = circulation.checked_sub(n).ok_or(MathError::Underflow)?;
        Ok(BinaryTradePlan {
            quadrant: BinaryNettingQuadrant::Case1BothClose,
            burn_buyer_short: n,
            burn_seller_long: n,
            mint_buyer_long: 0,
            mint_seller_short: 0,
            buyer_to_escrow: 0,
            seller_to_escrow: 0,
            escrow_to_buyer,
            escrow_to_seller,
            circulation_delta: -(n as i128),
            new_circulation,
        })
    } else if n_b < n && n_s < n {
        // Case 2: Both net existing inventory and open residual new positions.
        let buyer_mint = n.checked_sub(n_b).ok_or(MathError::Underflow)?;
        let seller_mint = n.checked_sub(n_s).ok_or(MathError::Underflow)?;
        let buyer_to_escrow = checked_mul_u64_via_u128(buyer_mint, buy_price)?;
        let seller_to_escrow = checked_mul_u64_via_u128(seller_mint, sell_price)?;
        let escrow_to_buyer = checked_mul_u64_via_u128(n_b, sell_price)?;
        let escrow_to_seller = checked_mul_u64_via_u128(n_s, buy_price)?;

        let burned_sum = (n_b as u128)
            .checked_add(n_s as u128)
            .ok_or(MathError::Overflow)?;
        let n_u128 = n as u128;
        let (circulation_delta, new_circulation) = if n_u128 >= burned_sum {
            let inc = (n_u128.wrapping_sub(burned_sum)) as u64;
            let next = circulation.checked_add(inc).ok_or(MathError::Overflow)?;
            (inc as i128, next)
        } else {
            // FIXED SPL Case 2: subtract `(n_b + n_s) - n`, NEVER `n - n_b - n_s`!
            let dec = (burned_sum.wrapping_sub(n_u128)) as u64;
            let next = circulation.checked_sub(dec).ok_or(MathError::Underflow)?;
            (-(dec as i128), next)
        };

        Ok(BinaryTradePlan {
            quadrant: BinaryNettingQuadrant::Case2BothOpenOrNet,
            burn_buyer_short: n_b,
            burn_seller_long: n_s,
            mint_buyer_long: buyer_mint,
            mint_seller_short: seller_mint,
            buyer_to_escrow,
            seller_to_escrow,
            escrow_to_buyer,
            escrow_to_seller,
            circulation_delta,
            new_circulation,
        })
    } else if n_b >= n && n_s < n {
        // Case 3: Buyer closes `n` short; seller closes `n_s` long and mints `n - n_s` short.
        let seller_mint = n.checked_sub(n_s).ok_or(MathError::Underflow)?;
        let seller_to_escrow = checked_mul_u64_via_u128(seller_mint, sell_price)?;
        let escrow_to_seller = checked_mul_u64_via_u128(n_s, buy_price)?;
        let escrow_to_buyer = checked_mul_u64_via_u128(n, sell_price)?;
        let new_circulation = circulation.checked_sub(n_s).ok_or(MathError::Underflow)?;
        Ok(BinaryTradePlan {
            quadrant: BinaryNettingQuadrant::Case3BuyerCloseSellerOpen,
            burn_buyer_short: n,
            burn_seller_long: n_s,
            mint_buyer_long: 0,
            mint_seller_short: seller_mint,
            buyer_to_escrow: 0,
            seller_to_escrow,
            escrow_to_buyer,
            escrow_to_seller,
            circulation_delta: -(n_s as i128),
            new_circulation,
        })
    } else {
        // Case 4 (`n_b < n && n_s >= n`): Buyer closes `n_b` short & mints `n - n_b` long; seller closes `n` long.
        let buyer_mint = n.checked_sub(n_b).ok_or(MathError::Underflow)?;
        let buyer_to_escrow = checked_mul_u64_via_u128(buyer_mint, buy_price)?;
        let escrow_to_buyer = checked_mul_u64_via_u128(n_b, sell_price)?;
        let escrow_to_seller = checked_mul_u64_via_u128(n, buy_price)?;
        let new_circulation = circulation.checked_sub(n_b).ok_or(MathError::Underflow)?;
        Ok(BinaryTradePlan {
            quadrant: BinaryNettingQuadrant::Case4BuyerOpenSellerClose,
            burn_buyer_short: n_b,
            burn_seller_long: n,
            mint_buyer_long: buyer_mint,
            mint_seller_short: 0,
            buyer_to_escrow,
            seller_to_escrow: 0,
            escrow_to_buyer,
            escrow_to_seller,
            circulation_delta: -(n_b as i128),
            new_circulation,
        })
    }
}
