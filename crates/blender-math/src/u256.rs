//! Zero-dependency exact 256-bit (and 320-bit intermediate) unsigned integer arithmetic.

use crate::{MathError, MathResult};

/// Little-endian 256-bit unsigned integer (`limbs[0]` is least significant).
#[derive(Debug, Clone, Copy, PartialEq, Eq, Default)]
pub struct U256(pub [u64; 4]);

impl Ord for U256 {
    #[inline]
    fn cmp(&self, other: &Self) -> core::cmp::Ordering {
        let mut i = 4usize;
        while i > 0 {
            i = i.wrapping_sub(1);
            if self.0[i] != other.0[i] {
                return self.0[i].cmp(&other.0[i]);
            }
        }
        core::cmp::Ordering::Equal
    }
}

impl PartialOrd for U256 {
    #[inline]
    fn partial_cmp(&self, other: &Self) -> Option<core::cmp::Ordering> {
        Some(self.cmp(other))
    }
}

impl U256 {
    pub const ZERO: Self = Self([0, 0, 0, 0]);
    pub const ONE: Self = Self([1, 0, 0, 0]);
    pub const MAX: Self = Self([u64::MAX, u64::MAX, u64::MAX, u64::MAX]);

    #[inline]
    pub const fn from_u64(v: u64) -> Self {
        Self([v, 0, 0, 0])
    }

    #[inline]
    pub const fn from_u128(v: u128) -> Self {
        Self([v as u64, (v >> 64) as u64, 0, 0])
    }

    #[inline]
    pub const fn is_zero(&self) -> bool {
        self.0[0] == 0 && self.0[1] == 0 && self.0[2] == 0 && self.0[3] == 0
    }

    #[inline]
    pub const fn to_u128_checked(&self) -> MathResult<u128> {
        if self.0[2] != 0 || self.0[3] != 0 {
            return Err(MathError::Overflow);
        }
        Ok((self.0[0] as u128) | ((self.0[1] as u128) << 64))
    }

    #[inline]
    pub const fn to_u64_checked(&self) -> MathResult<u64> {
        if self.0[1] != 0 || self.0[2] != 0 || self.0[3] != 0 {
            return Err(MathError::Overflow);
        }
        Ok(self.0[0])
    }

    #[inline]
    pub fn bit_len(&self) -> u32 {
        let mut i = 4usize;
        while i > 0 {
            i = i.wrapping_sub(1);
            if self.0[i] != 0 {
                let limb_bits = 64u32.wrapping_sub(self.0[i].leading_zeros());
                return ((i as u32).wrapping_mul(64)).wrapping_add(limb_bits);
            }
        }
        0
    }

    #[inline]
    pub fn get_bit(&self, bit: u32) -> bool {
        if bit >= 256 {
            return false;
        }
        let limb = (bit / 64) as usize;
        let offset = bit % 64;
        ((self.0[limb] >> offset) & 1) != 0
    }

    #[inline]
    pub fn set_bit(&mut self, bit: u32) {
        if bit < 256 {
            let limb = (bit / 64) as usize;
            let offset = bit % 64;
            self.0[limb] |= 1u64 << offset;
        }
    }

    #[inline]
    pub fn checked_add(self, rhs: Self) -> MathResult<Self> {
        let mut out = [0u64; 4];
        let mut carry = 0u128;
        let mut i = 0usize;
        while i < 4 {
            let sum = (self.0[i] as u128)
                .wrapping_add(rhs.0[i] as u128)
                .wrapping_add(carry);
            out[i] = sum as u64;
            carry = sum >> 64;
            i = i.wrapping_add(1);
        }
        if carry != 0 {
            return Err(MathError::Overflow);
        }
        Ok(Self(out))
    }

    #[inline]
    pub fn checked_sub(self, rhs: Self) -> MathResult<Self> {
        let mut out = [0u64; 4];
        let mut borrow = 0u128;
        let mut i = 0usize;
        while i < 4 {
            let a = self.0[i] as u128;
            let b = (rhs.0[i] as u128).wrapping_add(borrow);
            if a >= b {
                out[i] = a.wrapping_sub(b) as u64;
                borrow = 0;
            } else {
                out[i] = ((1u128 << 64).wrapping_add(a)).wrapping_sub(b) as u64;
                borrow = 1;
            }
            i = i.wrapping_add(1);
        }
        if borrow != 0 {
            return Err(MathError::Underflow);
        }
        Ok(Self(out))
    }

    #[inline]
    pub fn shl1_wrapping(self) -> Self {
        Self([
            self.0[0] << 1,
            (self.0[1] << 1) | (self.0[0] >> 63),
            (self.0[2] << 1) | (self.0[1] >> 63),
            (self.0[3] << 1) | (self.0[2] >> 63),
        ])
    }

    #[inline]
    pub fn checked_shl(self, shift: u32) -> MathResult<Self> {
        if shift == 0 {
            return Ok(self);
        }
        if shift >= 256 {
            return if self.is_zero() {
                Ok(Self::ZERO)
            } else {
                Err(MathError::Overflow)
            };
        }
        let bits = self.bit_len();
        if bits.wrapping_add(shift) > 256 {
            return Err(MathError::Overflow);
        }
        let limb_shift = (shift / 64) as usize;
        let bit_shift = shift % 64;
        let mut out = [0u64; 4];
        let mut i = 0usize;
        while i < 4 {
            let src = i.wrapping_sub(limb_shift);
            if i >= limb_shift {
                let mut val = self.0[src] << bit_shift;
                if bit_shift != 0 && src > 0 {
                    val |= self.0[src.wrapping_sub(1)] >> 64u32.wrapping_sub(bit_shift);
                }
                out[i] = val;
            }
            i = i.wrapping_add(1);
        }
        Ok(Self(out))
    }

    #[inline]
    #[allow(clippy::should_implement_trait)]
    pub fn shr(self, shift: u32) -> Self {
        if shift == 0 {
            return self;
        }
        if shift >= 256 {
            return Self::ZERO;
        }
        let limb_shift = (shift / 64) as usize;
        let bit_shift = shift % 64;
        let mut out = [0u64; 4];
        let mut i = 0usize;
        while i.wrapping_add(limb_shift) < 4 {
            let src = i.wrapping_add(limb_shift);
            let mut val = self.0[src] >> bit_shift;
            if bit_shift != 0 && src.wrapping_add(1) < 4 {
                val |= self.0[src.wrapping_add(1)] << 64u32.wrapping_sub(bit_shift);
            }
            out[i] = val;
            i = i.wrapping_add(1);
        }
        Self(out)
    }

    /// Exact full 256-bit product of two `u128` values (never overflows).
    #[inline]
    pub fn mul_u128_u128(a: u128, b: u128) -> Self {
        let a0 = a as u64 as u128;
        let a1 = (a >> 64) as u64 as u128;
        let b0 = b as u64 as u128;
        let b1 = (b >> 64) as u64 as u128;

        let p00 = a0.wrapping_mul(b0);
        let p01 = a0.wrapping_mul(b1);
        let p10 = a1.wrapping_mul(b0);
        let p11 = a1.wrapping_mul(b1);

        let l0 = p00 as u64;

        let mid = (p00 >> 64)
            .wrapping_add(p01 as u64 as u128)
            .wrapping_add(p10 as u64 as u128);
        let l1 = mid as u64;

        let hi = (mid >> 64)
            .wrapping_add(p01 >> 64)
            .wrapping_add(p10 >> 64)
            .wrapping_add(p11 as u64 as u128);
        let l2 = hi as u64;

        let l3 = (hi >> 64).wrapping_add(p11 >> 64) as u64;

        Self([l0, l1, l2, l3])
    }

    /// Checked multiplication by a `u64`.
    #[inline]
    pub fn checked_mul_u64(self, rhs: u64) -> MathResult<Self> {
        let mut out = [0u64; 4];
        let mut carry = 0u128;
        let r = rhs as u128;
        let mut i = 0usize;
        while i < 4 {
            let prod = (self.0[i] as u128).wrapping_mul(r).wrapping_add(carry);
            out[i] = prod as u64;
            carry = prod >> 64;
            i = i.wrapping_add(1);
        }
        if carry != 0 {
            return Err(MathError::Overflow);
        }
        Ok(Self(out))
    }

    /// Checked 256 x 256 -> 256 multiplication.
    #[inline]
    pub fn checked_mul(self, rhs: Self) -> MathResult<Self> {
        let mut out = [0u64; 4];
        let mut i = 0usize;
        while i < 4 {
            if self.0[i] != 0 {
                let mut carry = 0u128;
                let a = self.0[i] as u128;
                let mut j = 0usize;
                while j < 4 {
                    let b = rhs.0[j] as u128;
                    let idx = i.wrapping_add(j);
                    if idx < 4 {
                        let sum = a
                            .wrapping_mul(b)
                            .wrapping_add(out[idx] as u128)
                            .wrapping_add(carry);
                        out[idx] = sum as u64;
                        carry = sum >> 64;
                    } else if b != 0 {
                        return Err(MathError::Overflow);
                    }
                    j = j.wrapping_add(1);
                }
                if carry != 0 {
                    return Err(MathError::Overflow);
                }
            }
            i = i.wrapping_add(1);
        }
        Ok(Self(out))
    }

    /// Exact Euclidean division `(quotient, remainder)` for any 256-bit operands.
    pub fn div_rem(self, denom: Self) -> MathResult<(Self, Self)> {
        if denom.is_zero() {
            return Err(MathError::DivisionByZero);
        }
        if self < denom {
            return Ok((Self::ZERO, self));
        }
        if self == denom {
            return Ok((Self::ONE, Self::ZERO));
        }
        // Fast path when dividend fits in u128 (so divisor also fits in u128 since self > denom).
        if self.0[2] == 0 && self.0[3] == 0 {
            let a = (self.0[0] as u128) | ((self.0[1] as u128) << 64);
            let b = (denom.0[0] as u128) | ((denom.0[1] as u128) << 64);
            return Ok((
                Self::from_u128(a.wrapping_div(b)),
                Self::from_u128(a.wrapping_rem(b)),
            ));
        }
        // Fast 4-limb schoolbook division when divisor fits in u64 (50x cheaper in sBPF CUs!).
        if denom.0[1] == 0 && denom.0[2] == 0 && denom.0[3] == 0 {
            let d = denom.0[0] as u128;
            let mut q = [0u64; 4];
            let mut rem = 0u128;
            let mut i = 4usize;
            while i > 0 {
                i = i.wrapping_sub(1);
                let cur = (rem << 64) | (self.0[i] as u128);
                q[i] = cur.wrapping_div(d) as u64;
                rem = cur.wrapping_rem(d);
            }
            return Ok((Self(q), Self::from_u64(rem as u64)));
        }

        let mut q = Self::ZERO;
        let mut r = Self::ZERO;
        let mut bit = self.bit_len();
        while bit > 0 {
            bit = bit.wrapping_sub(1);
            r = r.shl1_wrapping();
            if self.get_bit(bit) {
                r.0[0] |= 1;
            }
            if r >= denom {
                r = r.checked_sub(denom)?;
                q.set_bit(bit);
            }
        }
        Ok((q, r))
    }
}

/// 5-limb (320-bit) unsigned intermediate helper for zero-spurious-overflow `(U256 * u64) / U256`
/// and `(u128 * u128 << 64) / U256` operations.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Default)]
struct U320([u64; 5]);

impl U320 {
    const ZERO: Self = Self([0; 5]);

    #[inline]
    fn from_u256(v: U256) -> Self {
        Self([v.0[0], v.0[1], v.0[2], v.0[3], 0])
    }

    #[inline]
    fn mul_u256_u64(a: U256, b: u64) -> Self {
        let mut out = [0u64; 5];
        let mut carry = 0u128;
        let r = b as u128;
        let mut i = 0usize;
        while i < 4 {
            let prod = (a.0[i] as u128).wrapping_mul(r).wrapping_add(carry);
            out[i] = prod as u64;
            carry = prod >> 64;
            i = i.wrapping_add(1);
        }
        out[4] = carry as u64;
        Self(out)
    }

    #[inline]
    fn shl64_u256(a: U256) -> Self {
        Self([0, a.0[0], a.0[1], a.0[2], a.0[3]])
    }

    #[inline]
    fn bit_len(&self) -> u32 {
        let mut i = 5usize;
        while i > 0 {
            i = i.wrapping_sub(1);
            if self.0[i] != 0 {
                let limb_bits = 64u32.wrapping_sub(self.0[i].leading_zeros());
                return ((i as u32).wrapping_mul(64)).wrapping_add(limb_bits);
            }
        }
        0
    }

    #[inline]
    fn get_bit(&self, bit: u32) -> bool {
        if bit >= 320 {
            return false;
        }
        let limb = (bit / 64) as usize;
        let offset = bit % 64;
        ((self.0[limb] >> offset) & 1) != 0
    }

    #[inline]
    fn set_bit(&mut self, bit: u32) {
        if bit < 320 {
            let limb = (bit / 64) as usize;
            let offset = bit % 64;
            self.0[limb] |= 1u64 << offset;
        }
    }

    #[inline]
    fn cmp_val(&self, other: &Self) -> core::cmp::Ordering {
        let mut i = 5usize;
        while i > 0 {
            i = i.wrapping_sub(1);
            if self.0[i] != other.0[i] {
                return self.0[i].cmp(&other.0[i]);
            }
        }
        core::cmp::Ordering::Equal
    }

    #[inline]
    fn shl1_wrapping(self) -> Self {
        Self([
            self.0[0] << 1,
            (self.0[1] << 1) | (self.0[0] >> 63),
            (self.0[2] << 1) | (self.0[1] >> 63),
            (self.0[3] << 1) | (self.0[2] >> 63),
            (self.0[4] << 1) | (self.0[3] >> 63),
        ])
    }

    #[inline]
    fn sub_unchecked(self, rhs: Self) -> Self {
        let mut out = [0u64; 5];
        let mut borrow = 0u128;
        let mut i = 0usize;
        while i < 5 {
            let a = self.0[i] as u128;
            let b = (rhs.0[i] as u128).wrapping_add(borrow);
            if a >= b {
                out[i] = a.wrapping_sub(b) as u64;
                borrow = 0;
            } else {
                out[i] = ((1u128 << 64).wrapping_add(a)).wrapping_sub(b) as u64;
                borrow = 1;
            }
            i = i.wrapping_add(1);
        }
        Self(out)
    }

    fn div_rem_u256(self, denom: U256) -> MathResult<(U256, bool)> {
        if denom.is_zero() {
            return Err(MathError::DivisionByZero);
        }
        let d = Self::from_u256(denom);
        if self.cmp_val(&d) == core::cmp::Ordering::Less {
            let has_rem = self.bit_len() != 0;
            return Ok((U256::ZERO, has_rem));
        }

        let mut q = Self::ZERO;
        let mut r = Self::ZERO;
        let mut bit = self.bit_len();
        while bit > 0 {
            bit = bit.wrapping_sub(1);
            r = r.shl1_wrapping();
            if self.get_bit(bit) {
                r.0[0] |= 1;
            }
            if r.cmp_val(&d) != core::cmp::Ordering::Less {
                r = r.sub_unchecked(d);
                q.set_bit(bit);
            }
        }
        if q.0[4] != 0 {
            return Err(MathError::Overflow);
        }
        Ok((U256([q.0[0], q.0[1], q.0[2], q.0[3]]), r.bit_len() != 0))
    }
}

/// Exact `floor((a * b) / denom)` where `a: U256, b: u64, denom: U256` without intermediate 256-bit overflow.
pub fn mul_div_u256_u64_floor(a: U256, b: u64, denom: U256) -> MathResult<u64> {
    let prod = U320::mul_u256_u64(a, b);
    let (q, _) = prod.div_rem_u256(denom)?;
    q.to_u64_checked()
}

/// Exact `((a * b) << 64) / denom` (floor or ceil) as `u128` without premature 256-bit overflow.
pub fn mul_shl64_div_u256(a: u128, b: u128, denom: U256, round_up: bool) -> MathResult<u128> {
    let prod256 = U256::mul_u128_u128(a, b);
    let num320 = U320::shl64_u256(prod256);
    let (q, has_rem) = num320.div_rem_u256(denom)?;
    let q_u128 = q.to_u128_checked()?;
    if round_up && has_rem {
        q_u128.checked_add(1).ok_or(MathError::Overflow)
    } else {
        Ok(q_u128)
    }
}

/// Exact ceiling division `ceil(a / denom)` for `u64` (`0` if `a == 0`).
#[inline]
pub const fn ceil_div_u64(a: u64, denom: u64) -> MathResult<u64> {
    if denom == 0 {
        return Err(MathError::DivisionByZero);
    }
    if a == 0 {
        return Ok(0);
    }
    Ok(a.wrapping_sub(1).wrapping_div(denom).wrapping_add(1))
}

/// Exact ceiling division `ceil(a / denom)` for `u128` (`0` if `a == 0`).
#[inline]
pub const fn ceil_div_u128(a: u128, denom: u128) -> MathResult<u128> {
    if denom == 0 {
        return Err(MathError::DivisionByZero);
    }
    if a == 0 {
        return Ok(0);
    }
    Ok(a.wrapping_sub(1).wrapping_div(denom).wrapping_add(1))
}

/// Exact `floor((a * b) / denom)` for `u128` using full 256-bit intermediate product.
#[inline]
pub fn mul_div_floor_u128(a: u128, b: u128, denom: u128) -> MathResult<u128> {
    if denom == 0 {
        return Err(MathError::DivisionByZero);
    }
    if a == 0 || b == 0 {
        return Ok(0);
    }
    if let Some(prod) = a.checked_mul(b) {
        return Ok(prod.wrapping_div(denom));
    }
    let prod = U256::mul_u128_u128(a, b);
    let (q, _) = prod.div_rem(U256::from_u128(denom))?;
    q.to_u128_checked()
}

/// Exact `ceil((a * b) / denom)` for `u128` using full 256-bit intermediate product.
#[inline]
pub fn mul_div_ceil_u128(a: u128, b: u128, denom: u128) -> MathResult<u128> {
    if denom == 0 {
        return Err(MathError::DivisionByZero);
    }
    if a == 0 || b == 0 {
        return Ok(0);
    }
    if let Some(prod) = a.checked_mul(b) {
        return ceil_div_u128(prod, denom);
    }
    let prod = U256::mul_u128_u128(a, b);
    let (q, r) = prod.div_rem(U256::from_u128(denom))?;
    let q_u128 = q.to_u128_checked()?;
    if !r.is_zero() {
        q_u128.checked_add(1).ok_or(MathError::Overflow)
    } else {
        Ok(q_u128)
    }
}

/// Exact `floor((a * b) / denom)` for `u64` using `u128` intermediate.
#[inline]
pub fn mul_div_floor_u64(a: u64, b: u64, denom: u64) -> MathResult<u64> {
    if denom == 0 {
        return Err(MathError::DivisionByZero);
    }
    let res = (a as u128)
        .wrapping_mul(b as u128)
        .wrapping_div(denom as u128);
    u64::try_from(res).map_err(|_| MathError::Overflow)
}

/// Exact `ceil((a * b) / denom)` for `u64` using `u128` intermediate.
#[inline]
pub fn mul_div_ceil_u64(a: u64, b: u64, denom: u64) -> MathResult<u64> {
    if denom == 0 {
        return Err(MathError::DivisionByZero);
    }
    if a == 0 || b == 0 {
        return Ok(0);
    }
    let prod = (a as u128).wrapping_mul(b as u128);
    let res = ceil_div_u128(prod, denom as u128)?;
    u64::try_from(res).map_err(|_| MathError::Overflow)
}

/// Exact integer floor square root `floor(sqrt(n))` for any `u128`.
pub fn isqrt_u128(n: u128) -> u128 {
    if n < 2 {
        return n;
    }
    // Initial overestimate: 2^ceil(bit_len / 2), capped cleanly when bit_len == 128.
    let bits = 128u32.wrapping_sub(n.leading_zeros());
    let shift = bits.wrapping_add(1) / 2;
    let mut x: u128 = if shift >= 64 {
        u64::MAX as u128
    } else {
        1u128 << shift
    };
    if shift == 64 {
        // For bits in 127..=128, start at u64::MAX (2^64 - 1), which is exact upper bound for sqrt(u128::MAX).
        let mut lo = 1u128 << 63;
        let mut hi = u64::MAX as u128;
        while lo < hi {
            let mid = lo.wrapping_add(hi.wrapping_sub(lo).wrapping_add(1) / 2);
            if mid.wrapping_mul(mid) <= n {
                lo = mid;
            } else {
                hi = mid.wrapping_sub(1);
            }
        }
        return lo;
    }
    loop {
        let next = x.wrapping_add(n.wrapping_div(x)) >> 1;
        if next >= x {
            return x;
        }
        x = next;
    }
}

/// Exact integer floor square root `floor(sqrt(n))` for any `U256` (always fits in `u128`).
pub fn isqrt_u256(n: U256) -> u128 {
    if n.is_zero() {
        return 0;
    }
    if n.0[2] == 0 && n.0[3] == 0 {
        let v = (n.0[0] as u128) | ((n.0[1] as u128) << 64);
        return isqrt_u128(v);
    }
    // Exact binary search over [1 << ((bits - 1) / 2), min(u128::MAX, (1 << ceil(bits/2)) - 1)].
    let bits = n.bit_len();
    let half_lo = bits.wrapping_sub(1) / 2;
    let half_hi = bits.wrapping_add(1) / 2;
    let mut lo: u128 = 1u128 << half_lo;
    let mut hi: u128 = if half_hi >= 128 {
        u128::MAX
    } else {
        (1u128 << half_hi).wrapping_sub(1)
    };
    while lo < hi {
        let diff = hi.wrapping_sub(lo);
        let mid = lo.wrapping_add(diff / 2).wrapping_add(diff & 1);
        let sq = U256::mul_u128_u128(mid, mid);
        if sq <= n {
            lo = mid;
        } else {
            hi = mid.wrapping_sub(1);
        }
    }
    lo
}
