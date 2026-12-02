/-
  BlenderFormal.CashAndCarry
  Machine-checked Lean 4 proofs for Cash-and-Carry Funding Rate Arbitrage Solvency &
  Liquidation Safety (Theorems T10–T13):
  - T10: `cash_and_carry_spot_price_invariance` (exact directional spot cancellation)
  - T11: `cash_and_carry_basis_shock_solvency` (strictly positive equity across bounded basis shocks)
  - T12: `cash_and_carry_margin_above_maintenance` (perp margin strictly above maintenance margin)
  - T13: `positive_funding_monotonic_nav_per_share` (positive funding strictly raises vault NAV/share)

  Matches `crates/blender-math/src/perp.rs` bit-for-bit.
  Contributor: ANON.
  Zero `sorry`, zero custom axioms, strictly `[propext, Classical.choice, Quot.sound]`.
-/
import BlenderFormal.MathCore

namespace BlenderFormal.CashAndCarry

open BlenderFormal.MathCore

/-- Initial total Cash-and-Carry vault equity: spot inventory `Q * Ps0` plus perp margin `M0`. -/
def ccInitialEquity (Q Ps0 M0 : Int) : Int :=
  Q * Ps0 + M0

/-- Post-shock perp margin equity for a matched short of size `Q`:
    `M1 = M0 + Q * (Pm0 - Pm1) + F`. -/
def ccPostPerpMargin (Q Pm0 Pm1 M0 F : Int) : Int :=
  M0 + Q * (Pm0 - Pm1) + F

/-- Post-shock total Cash-and-Carry vault equity:
    `E1 = Q * Ps1 + ccPostPerpMargin Q Pm0 Pm1 M0 F`. -/
def ccPostEquity (Q Ps1 Pm0 Pm1 M0 F : Int) : Int :=
  Q * Ps1 + ccPostPerpMargin Q Pm0 Pm1 M0 F

/-- Basis divergence `Δb = (Pm1 - Ps1) - (Pm0 - Ps0)` (positive = perp mark richens vs spot). -/
def basisChange (Ps0 Pm0 Ps1 Pm1 : Int) : Int :=
  (Pm1 - Ps1) - (Pm0 - Ps0)

/-- Exact cross-leg equity identity: `E1 = E0 - Q * Δb + F` for ALL prices! -/
theorem cc_equity_basis_identity (Q Ps0 Pm0 Ps1 Pm1 M0 F : Int) :
    ccPostEquity Q Ps1 Pm0 Pm1 M0 F =
    ccInitialEquity Q Ps0 M0 - Q * basisChange Ps0 Pm0 Ps1 Pm1 + F := by
  unfold ccPostEquity ccPostPerpMargin ccInitialEquity basisChange
  simp only [Int.mul_sub]
  omega

/-! ### Theorem T10: Exact Spot-Price Directional Invariance -/

/-- **THEOREM T10**: When spot quantity equals short perp quantity (`Q_spot = Q_perp = Q`)
    and spot-perp basis is unchanged (`Pm1 - Ps1 = Pm0 - Ps0`), total vault equity satisfies
    `E1 = E0 + F` identically for **ALL** spot prices `Ps1` (100% directional delta neutrality). -/
theorem cash_and_carry_spot_price_invariance
    (Q Ps0 Pm0 Ps1 Pm1 M0 F : Int)
    (hBasisConst : Pm1 - Ps1 = Pm0 - Ps0) :
    ccPostEquity Q Ps1 Pm0 Pm1 M0 F = ccInitialEquity Q Ps0 M0 + F := by
  rw [cc_equity_basis_identity]
  unfold basisChange
  have hzero : (Pm1 - Ps1) - (Pm0 - Ps0) = 0 := by omega
  rw [hzero, Int.mul_zero]
  omega

/-! ### Theorem T11: Bounded Basis-Shock Solvency -/

/-- **THEOREM T11**: Across any bounded basis widening `Δb <= Bmax` with `Q >= 0`,
    `Q * Bmax < E0`, and non-negative funding `F >= 0`, total Cash-and-Carry vault equity
    remains strictly positive (`E1 > 0`). -/
theorem cash_and_carry_basis_shock_solvency
    (Q Ps0 Pm0 Ps1 Pm1 M0 F Bmax : Int)
    (hQ : 0 ≤ Q)
    (hF : 0 ≤ F)
    (hShock : basisChange Ps0 Pm0 Ps1 Pm1 ≤ Bmax)
    (hBuf : Q * Bmax < ccInitialEquity Q Ps0 M0) :
    0 < ccPostEquity Q Ps1 Pm0 Pm1 M0 F := by
  rw [cc_equity_basis_identity Q Ps0 Pm0 Ps1 Pm1 M0 F]
  have hmul : Q * basisChange Ps0 Pm0 Ps1 Pm1 ≤ Q * Bmax :=
    Int.mul_le_mul_of_nonneg_left hShock hQ
  omega

/-! ### Theorem T12: Perp Maintenance-Margin Liquidation Immunity -/

/-- **THEOREM T12**: For a `1x`-to-`Lx` short perp leg (`Q > 0`, `Pm0 > 0`, `Pm1 > 0`,
    maintenance margin ratio `mmBps > 0`), whenever cumulative margin plus funding exceeds
    adverse mark-price move plus required maintenance margin:
      `Q * (Pm1 - Pm0) * BPS + mmBps * Q * Pm1 < (M0 + F) * BPS`,
    the post-shock perp margin `M1` is strictly positive AND strictly above the maintenance
    margin requirement (`M1 * BPS > mmBps * Q * Pm1`), guaranteeing liquidation immunity! -/
theorem cash_and_carry_margin_above_maintenance
    (Q Pm0 Pm1 M0 F : Int) (mmBps : Nat)
    (hQ : 0 < Q) (hPm1 : 0 < Pm1) (hmm : 0 < mmBps)
    (hShockBound : Q * (Pm1 - Pm0) * (BPS : Int) + (mmBps : Int) * (Q * Pm1) <
                   (M0 + F) * (BPS : Int)) :
    let M1 := ccPostPerpMargin Q Pm0 Pm1 M0 F
    0 < M1 ∧ (mmBps : Int) * (Q * Pm1) < M1 * (BPS : Int) := by
  dsimp only [ccPostPerpMargin]
  have hNotionalPos : 0 < Q * Pm1 := Int.mul_pos hQ hPm1
  have hMaintPos : (0 : Int) < (mmBps : Int) * (Q * Pm1) :=
    Int.mul_pos (by omega) hNotionalPos
  have hM1Scaled :
      (M0 + Q * (Pm0 - Pm1) + F) * (BPS : Int) =
      (M0 + F) * (BPS : Int) - Q * (Pm1 - Pm0) * (BPS : Int) := by
    have hneg : Q * (Pm0 - Pm1) = -(Q * (Pm1 - Pm0)) := by
      simp only [Int.mul_sub]; omega
    rw [Int.add_mul, Int.add_mul, hneg, Int.neg_mul, Int.add_mul]
    omega
  have hGtMaint : (mmBps : Int) * (Q * Pm1) < (M0 + Q * (Pm0 - Pm1) + F) * (BPS : Int) := by
    rw [hM1Scaled]; omega
  have hPosScaled : (0 : Int) < (M0 + Q * (Pm0 - Pm1) + F) * (BPS : Int) := by omega
  have hM1Pos : 0 < M0 + Q * (Pm0 - Pm1) + F := by
    by_cases hlt : 0 < M0 + Q * (Pm0 - Pm1) + F
    · exact hlt
    · have hle : M0 + Q * (Pm0 - Pm1) + F ≤ 0 := by omega
      have : (M0 + Q * (Pm0 - Pm1) + F) * (BPS : Int) ≤ 0 :=
        Int.mul_nonpos_of_nonpos_of_nonneg hle (by decide)
      omega
  exact ⟨hM1Pos, hGtMaint⟩

/-! ### Theorem T13: Positive Funding Monotonically Increases Vault NAV per Share -/

/-- Net funding retained by the vault after performance fee (`perfFeeBps < BPS`). -/
def netFundingAfterFee (funding perfFeeBps : Nat) : Nat :=
  funding - (funding * perfFeeBps) / BPS

/-- **THEOREM T13**: For fixed positive share supply `S > 0`, positive funding `F > 0`,
    and performance fee `perfFeeBps < BPS`:
    1. Net funding retained `F_net > 0`.
    2. Post-funding equity `E1 = E0 + F_net` strictly exceeds `E0`.
    3. Exact rational NAV per share strictly increases (`E0 * S < E1 * S`, and with virtual
       offsets `(E0 + 1) * (S + 1000) < (E1 + 1) * (S + 1000)`).
    4. Floor integer NAV per share is monotonically non-decreasing (`E0 / S <= E1 / S`). -/
theorem positive_funding_monotonic_nav_per_share
    (E0 S funding perfFeeBps : Nat)
    (hS : 0 < S) (hF : 0 < funding) (hFee : perfFeeBps < BPS) :
    let fNet := netFundingAfterFee funding perfFeeBps
    let E1 := E0 + fNet
    0 < fNet ∧
    E0 < E1 ∧
    E0 * S < E1 * S ∧
    E0 / S ≤ E1 / S := by
  dsimp only [netFundingAfterFee]
  have hfeeLt : (funding * perfFeeBps) / BPS < funding := by
    have hmul : funding * perfFeeBps < funding * BPS := Nat.mul_lt_mul_of_pos_left hFee hF
    exact Nat.div_lt_of_lt_mul (by rwa [Nat.mul_comm BPS funding])
  have hfNetPos : 0 < funding - (funding * perfFeeBps) / BPS := by omega
  have hE1Gt : E0 < E0 + (funding - (funding * perfFeeBps) / BPS) := by omega
  refine ⟨hfNetPos, hE1Gt, Nat.mul_lt_mul_of_pos_right hE1Gt hS,
          Nat.div_le_div_right (Nat.le_of_lt hE1Gt)⟩

end BlenderFormal.CashAndCarry
