/-
  BlenderFormal.MathCore
  Shared fixed-point constants, immutable protocol ceilings, and helper arithmetic lemmas
  for BlenderVaults formal verification.

  Matches `crates/blender-math/src/lib.rs` and `u256.rs` bit-for-bit.
  Contributor: ANON.
  Zero `sorry`, zero custom axioms, strictly `[propext, Classical.choice, Quot.sound]`.
-/

namespace BlenderFormal.MathCore

-- Canonical fixed-point scales
abbrev BPS : Nat := 10000
abbrev SPLIT_SCALE : Nat := 1000000000 -- 10^9 (WAD)
abbrev VIRTUAL_ASSETS : Nat := 1
abbrev VIRTUAL_SHARES : Nat := 1000

-- Immutable protocol risk ceilings (Zero-Operator-Key hard caps)
abbrev MIN_LEVERAGE_BPS : Nat := 10000          -- 1.00x
abbrev MAX_LEVERAGE_BPS : Nat := 200000         -- 20.00x
abbrev MAX_REBALANCE_FEE_BPS : Nat := 50        -- 0.50%
abbrev MAX_KEEPER_BOUNTY_BPS : Nat := 25        -- 0.25%
abbrev MAX_HEDGE_BUDGET_BPS : Nat := 1000       -- 10.00%
abbrev MAX_WITHDRAW_FEE_BPS : Nat := 100        -- 1.00%
abbrev MAX_PERF_FEE_BPS : Nat := 2000           -- 20.00%
abbrev MAX_MGMT_FEE_BPS : Nat := 500            -- 5.00%
abbrev MIN_MAINT_MARGIN_BPS : Nat := 500        -- 5.00%

abbrev U64_MOD : Nat := 2 ^ 64
abbrev U64_MAX : Nat := 2 ^ 64 - 1

/-- Exact ceiling division `ceil(a / b)` returning `0` when `a = 0` or `b = 0`.
    Matches `crates/blender-math/src/u256.rs::ceil_div_u128` and `LeanSVM.Math.mulDiv64Ceil`. -/
def ceilDiv (a b : Nat) : Nat :=
  if a = 0 ∨ b = 0 then 0 else (a + b - 1) / b

/-- Exact floor `mulDiv(a, b, d) = floor(a * b / d)`. -/
def mulDivFloor (a b d : Nat) : Nat :=
  if d = 0 then 0 else (a * b) / d

/-- Exact ceiling `mulDivCeil(a, b, d) = ceil(a * b / d)`. -/
def mulDivCeil (a b d : Nat) : Nat :=
  ceilDiv (a * b) d

/-- `ceilDiv a b` equals `(a - 1) / b + 1` for all `a > 0, b > 0` (matching Rust `ceil_div_u128`). -/
theorem ceilDiv_eq_sub_div_add_one (a b : Nat) (ha : 0 < a) (hb : 0 < b) :
    ceilDiv a b = (a - 1) / b + 1 := by
  unfold ceilDiv
  have hne : ¬ (a = 0 ∨ b = 0) := by omega
  simp only [hne, ↓reduceIte]
  have heq : a + b - 1 = (a - 1) + b := by omega
  rw [heq, Nat.add_div_right _ hb]

/-- `ceilDiv` upper sandwich: for `b > 0`, `a ≤ ceilDiv a b * b`. -/
theorem le_ceilDiv_mul (a b : Nat) (hb : 0 < b) :
    a ≤ ceilDiv a b * b := by
  by_cases ha : a = 0
  · simp [ha]
  · have haPos : 0 < a := Nat.pos_of_ne_zero ha
    rw [ceilDiv_eq_sub_div_add_one a b haPos hb]
    have hdiv : (a - 1) / b * b + (a - 1) % b = a - 1 := by
      rw [Nat.mul_comm]; exact Nat.div_add_mod (a - 1) b
    have hmod : (a - 1) % b < b := Nat.mod_lt _ hb
    rw [Nat.add_mul, Nat.one_mul]
    omega

/-- `ceilDiv` lower sandwich: for `b > 0`, `ceilDiv a b * b < a + b`. -/
theorem ceilDiv_mul_lt (a b : Nat) (hb : 0 < b) :
    ceilDiv a b * b < a + b := by
  by_cases ha : a = 0
  · simp [ceilDiv, ha, hb]
  · have haPos : 0 < a := Nat.pos_of_ne_zero ha
    rw [ceilDiv_eq_sub_div_add_one a b haPos hb]
    have hdiv : (a - 1) / b * b + (a - 1) % b = a - 1 := by
      rw [Nat.mul_comm]; exact Nat.div_add_mod (a - 1) b
    rw [Nat.add_mul, Nat.one_mul]
    omega

/-- `ceilDiv` dominates floor division: `a / b ≤ ceilDiv a b`. -/
theorem div_le_ceilDiv (a b : Nat) (hb : 0 < b) :
    a / b ≤ ceilDiv a b := by
  by_cases ha : a = 0
  · simp [ha]
  · unfold ceilDiv
    have hne : ¬ (a = 0 ∨ b = 0) := by omega
    simp only [hne, ↓reduceIte]
    exact Nat.div_le_div_right (by omega)

/-- `ceilDiv` is monotone in the numerator. -/
theorem ceilDiv_mono_left {a1 a2 b : Nat} (hle : a1 ≤ a2) :
    ceilDiv a1 b ≤ ceilDiv a2 b := by
  unfold ceilDiv
  by_cases hb : b = 0
  · simp [hb]
  · by_cases ha1 : a1 = 0
    · simp [ha1]
    · have ha2 : a2 ≠ 0 := by omega
      have hne1 : ¬ (a1 = 0 ∨ b = 0) := by omega
      have hne2 : ¬ (a2 = 0 ∨ b = 0) := by omega
      simp only [hne1, hne2, ↓reduceIte]
      exact Nat.div_le_div_right (by omega)

/-- Useful tight floor division lemma: `(a / b) * b ≤ a`. -/
theorem div_mul_le (a b : Nat) : (a / b) * b ≤ a := by
  rw [Nat.mul_comm]
  exact Nat.mul_div_le a b

/-- Tight floor remainder sandwich: for `b > 0`, `a < (a / b) * b + b`. -/
theorem lt_div_mul_add (a b : Nat) (hb : 0 < b) : a < (a / b) * b + b := by
  have hdiv : (a / b) * b + a % b = a := by
    rw [Nat.mul_comm]; exact Nat.div_add_mod a b
  have hmod : a % b < b := Nat.mod_lt _ hb
  omega

/-- Monotonicity of `mulDivFloor` with respect to exact inequality `a ≤ b * d`. -/
theorem div_le_of_le_mul' {a b d : Nat} (h : a ≤ b * d) : a / d ≤ b := by
  exact Nat.div_le_of_le_mul (by rwa [Nat.mul_comm] at h)

end BlenderFormal.MathCore
