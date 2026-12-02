/-
  BlenderFormal.ClmmRebalance
  Machine-checked Lean 4 proofs for CLMM Dynamic Base Weight & Rebalancing Convergence
  (Theorems T6–T9):
  - T6: `clmm_base_weight_bounds` (0 <= w_b(s) <= 10000, exact boundaries at s_a and s_b, strict interior)
  - T7: `clmm_base_weight_strictly_decreasing` (pure-polynomial Q64.64 sqrt-price strict decrease)
  - T8: `rebalance_converges_within_tolerance` (post-rebalance |netDelta| <= epsBps * E' / BPS)
  - T9: `rebalance_equity_conservation_bounded_fees` (E - ceil(E * feeBps / BPS) <= E' <= E, exact sum)

  Matches `crates/blender-math/src/clmm.rs` bit-for-bit.
  Contributor: ANON.
  Zero `sorry`, zero custom axioms, strictly `[propext, Classical.choice, Quot.sound]`.
-/
import BlenderFormal.MathCore
import BlenderFormal.DeltaNeutral

namespace BlenderFormal.ClmmRebalance

open BlenderFormal.MathCore
open BlenderFormal.DeltaNeutral

/-- CLMM base-token quote value numerator `s * (sb - s)` for Q64.64 sqrt prices `sa <= s <= sb`. -/
def clmmBaseNum (s sb : Nat) : Nat := s * (sb - s)

/-- CLMM quote-token value numerator `sb * (s - sa)` for Q64.64 sqrt prices `sa <= s <= sb`. -/
def clmmQuoteNum (s sa sb : Nat) : Nat := sb * (s - sa)

/-- Total CLMM value numerator `s * (sb - s) + sb * (s - sa)`. -/
def clmmTotalNum (s sa sb : Nat) : Nat := clmmBaseNum s sb + clmmQuoteNum s sa sb

/-- Factored unsigned CLMM base weight in BPS matching `crates/blender-math/src/clmm.rs::clmm_base_weight_bps`. -/
def clmmBaseWeightBps (s sa sb : Nat) : Nat :=
  if s ≤ sa then BPS
  else if sb ≤ s then 0
  else
    let num := clmmBaseNum s sb
    let den := clmmTotalNum s sa sb
    if den = 0 then 0 else (num * BPS) / den

/-- Single deterministic vault rebalance transition over post-fee equity `E' = E - fee`.
    Returns `(eLp', ePerp', equityAfterFee)`. -/
def rebalanceStep (totalEquity turnover Lbps wbBps feeBps : Nat) : Nat × Nat × Nat :=
  let effTurn := min turnover totalEquity
  let fee := ceilDiv (effTurn * feeBps) BPS
  let equityAfterFee := totalEquity - fee
  let (eLp', ePerp') := allocateDeployableEquity equityAfterFee Lbps wbBps
  (eLp', ePerp', equityAfterFee)

/-! ### Theorem T6: CLMM Base Weight Bounds & Exact Endpoints -/

/-- **THEOREM T6**: For any valid CLMM range `0 < sa < sb` and price `sa <= s <= sb`:
    1. `0 < clmmTotalNum s sa sb` (denominator strictly positive everywhere on `[sa, sb]`).
    2. `clmmBaseWeightBps s sa sb <= 10000`.
    3. Exact lower endpoint `clmmBaseWeightBps sa sa sb = 10000` (100% base).
    4. Exact upper endpoint `clmmBaseWeightBps sb sa sb = 0` (0% base / 100% quote).
    5. Strict interior `sa < s < sb -> 0 < clmmBaseNum s sb < clmmTotalNum s sa sb`. -/
theorem clmm_base_weight_bounds (s sa sb : Nat) (hsa : 0 < sa) (hrng : sa < sb)
    (hlo : sa ≤ s) (hhi : s ≤ sb) :
    0 < clmmTotalNum s sa sb ∧
    clmmBaseWeightBps s sa sb ≤ BPS ∧
    clmmBaseWeightBps sa sa sb = BPS ∧
    clmmBaseWeightBps sb sa sb = 0 ∧
    (sa < s → s < sb → 0 < clmmBaseNum s sb ∧ clmmBaseNum s sb < clmmTotalNum s sa sb) := by
  have htotPos : 0 < clmmTotalNum s sa sb := by
    unfold clmmTotalNum clmmBaseNum clmmQuoteNum
    by_cases h1 : s = sa
    · subst h1
      have : 0 < s * (sb - s) := Nat.mul_pos hsa (by omega)
      omega
    · have : 0 < sb * (s - sa) := Nat.mul_pos (by omega) (by omega)
      omega
  have hle : clmmBaseWeightBps s sa sb ≤ BPS := by
    unfold clmmBaseWeightBps
    by_cases h1 : s ≤ sa
    · simp only [h1, ↓reduceIte]; exact Nat.le_refl _
    · simp only [h1, ↓reduceIte]
      by_cases h2 : sb ≤ s
      · simp only [h2, ↓reduceIte]; exact Nat.zero_le _
      · simp only [h2, ↓reduceIte]
        have hne : clmmTotalNum s sa sb ≠ 0 := by omega
        simp only [hne, ↓reduceIte]
        exact Nat.div_le_of_le_mul (Nat.mul_le_mul_right BPS (by unfold clmmTotalNum; omega))
  have hAtSa : clmmBaseWeightBps sa sa sb = BPS := by
    unfold clmmBaseWeightBps; simp only [Nat.le_refl, ↓reduceIte]
  have hAtSb : clmmBaseWeightBps sb sa sb = 0 := by
    unfold clmmBaseWeightBps
    have hnot : ¬ (sb ≤ sa) := by omega
    simp only [hnot, Nat.le_refl, ↓reduceIte]
  refine ⟨htotPos, hle, hAtSa, hAtSb, ?_⟩
  intro hs1 hs2
  unfold clmmTotalNum clmmBaseNum clmmQuoteNum
  have hbasePos : 0 < s * (sb - s) := Nat.mul_pos (by omega) (by omega)
  have hquotePos : 0 < sb * (s - sa) := Nat.mul_pos (by omega) (by omega)
  exact ⟨hbasePos, by omega⟩

/-! ### Theorem T7: Strict Decreasing Monotonicity of CLMM Base Weight `w_b(s)` -/

/-- Exact polynomial factorization helper in `Int`:
    `s1*(sb - s1)*(s2 - sa) - s2*(sb - s2)*(s1 - sa) = (s2 - s1) * (sa * (sb - s2) + s1 * (s2 - sa))`. -/
private theorem clmm_mono_poly_identity (sa s1 s2 sb : Int) :
    s1 * (sb - s1) * (s2 - sa) - s2 * (sb - s2) * (s1 - sa) =
    (s2 - s1) * (sa * (sb - s2) + s1 * (s2 - sa)) := by
  have lhs_exp :
      s1 * (sb - s1) * (s2 - sa) - s2 * (sb - s2) * (s1 - sa) =
      s1 * sb * s2 - s1 * sb * sa - s1 * s1 * s2 + s1 * s1 * sa -
      (s2 * sb * s1 - s2 * sb * sa - s2 * s2 * s1 + s2 * s2 * sa) := by
    simp only [Int.mul_sub, Int.sub_mul]
    omega
  have rhs_exp :
      (s2 - s1) * (sa * (sb - s2) + s1 * (s2 - sa)) =
      s2 * (sa * sb) - s2 * (sa * s2) + s2 * (s1 * s2) - s2 * (s1 * sa) -
      (s1 * (sa * sb) - s1 * (sa * s2) + s1 * (s1 * s2) - s1 * (s1 * sa)) := by
    simp only [Int.mul_add, Int.mul_sub, Int.sub_mul]
    omega
  rw [lhs_exp, rhs_exp]
  have e1 : s1 * sb * s2 = s2 * sb * s1 := by
    rw [Int.mul_comm s1 sb, Int.mul_assoc, Int.mul_comm s1 s2, ← Int.mul_assoc, Int.mul_comm sb s2]
  have e2 : s1 * sb * sa = s1 * (sa * sb) := by
    rw [Int.mul_assoc, Int.mul_comm sb sa]
  have e3 : s2 * sb * sa = s2 * (sa * sb) := by
    rw [Int.mul_assoc, Int.mul_comm sb sa]
  have e4 : s1 * s1 * s2 = s1 * (s1 * s2) := Int.mul_assoc _ _ _
  have e5 : s1 * s1 * sa = s1 * (s1 * sa) := Int.mul_assoc _ _ _
  have e6 : s2 * s2 * s1 = s2 * (s1 * s2) := by
    rw [Int.mul_assoc, Int.mul_comm s2 s1]
  have e7 : s2 * s2 * sa = s2 * (sa * s2) := by
    rw [Int.mul_assoc, Int.mul_comm s2 sa]
  have e8 : s2 * (s1 * sa) = s1 * (sa * s2) := by
    rw [← Int.mul_assoc, Int.mul_comm s2 s1, Int.mul_assoc, Int.mul_comm s2 sa]
  omega

/-- **THEOREM T7**: As spot price rises inside `[P_a, P_b]` (`0 < sa <= s1 < s2 <= sb`),
    1. The exact rational base weight `w_b(s) = clmmBaseNum / clmmTotalNum` is **strictly decreasing**:
       `clmmBaseNum s2 sb * clmmTotalNum s1 sa sb < clmmBaseNum s1 sb * clmmTotalNum s2 sa sb`.
    2. The integer BPS weight is monotonically non-increasing:
       `clmmBaseWeightBps s2 sa sb <= clmmBaseWeightBps s1 sa sb`. -/
theorem clmm_base_weight_strictly_decreasing (sa s1 s2 sb : Nat)
    (hsa : 0 < sa) (hlo : sa ≤ s1) (hlt : s1 < s2) (hhi : s2 ≤ sb) :
    clmmBaseNum s2 sb * clmmTotalNum s1 sa sb < clmmBaseNum s1 sb * clmmTotalNum s2 sa sb ∧
    clmmBaseWeightBps s2 sa sb ≤ clmmBaseWeightBps s1 sa sb := by
  have hstrict :
      clmmBaseNum s2 sb * clmmTotalNum s1 sa sb < clmmBaseNum s1 sb * clmmTotalNum s2 sa sb := by
    unfold clmmTotalNum clmmBaseNum clmmQuoteNum
    rw [Nat.mul_add, Nat.mul_add, Nat.mul_comm (s2 * (sb - s2)) (s1 * (sb - s1))]
    apply Nat.add_lt_add_left
    have hsbPos : 0 < sb := by omega
    have hcore : s2 * (sb - s2) * (s1 - sa) < s1 * (sb - s1) * (s2 - sa) := by
      have hid := clmm_mono_poly_identity (sa : Int) (s1 : Int) (s2 : Int) (sb : Int)
      have hterm1 : (0 : Int) < (s2 : Int) - (s1 : Int) := by omega
      have hterm2a : (0 : Int) ≤ (sa : Int) * ((sb : Int) - (s2 : Int)) :=
        Int.mul_nonneg (by omega) (by omega)
      have hterm2b : (0 : Int) < (s1 : Int) * ((s2 : Int) - (sa : Int)) :=
        Int.mul_pos (by omega) (by omega)
      have hprodPos :
          (0 : Int) < ((s2 : Int) - (s1 : Int)) *
            ((sa : Int) * ((sb : Int) - (s2 : Int)) + (s1 : Int) * ((s2 : Int) - (sa : Int))) :=
        Int.mul_pos hterm1 (by omega)
      have hintLt :
          (s2 : Int) * ((sb : Int) - (s2 : Int)) * ((s1 : Int) - (sa : Int)) <
          (s1 : Int) * ((sb : Int) - (s1 : Int)) * ((s2 : Int) - (sa : Int)) := by omega
      have hcastL :
          ((s2 * (sb - s2) * (s1 - sa) : Nat) : Int) =
          (s2 : Int) * ((sb : Int) - (s2 : Int)) * ((s1 : Int) - (sa : Int)) := by
        simp only [Int.natCast_mul, Int.ofNat_sub hhi, Int.ofNat_sub hlo]
      have hcastR :
          ((s1 * (sb - s1) * (s2 - sa) : Nat) : Int) =
          (s1 : Int) * ((sb : Int) - (s1 : Int)) * ((s2 : Int) - (sa : Int)) := by
        simp only [Int.natCast_mul, Int.ofNat_sub (by omega : s1 ≤ sb),
            Int.ofNat_sub (by omega : sa ≤ s2)]
      omega
    have hrewL : s2 * (sb - s2) * (sb * (s1 - sa)) = sb * (s2 * (sb - s2) * (s1 - sa)) := by
      rw [Nat.mul_comm sb (s1 - sa), ← Nat.mul_assoc, Nat.mul_comm _ sb]
    have hrewR : s1 * (sb - s1) * (sb * (s2 - sa)) = sb * (s1 * (sb - s1) * (s2 - sa)) := by
      rw [Nat.mul_comm sb (s2 - sa), ← Nat.mul_assoc, Nat.mul_comm _ sb]
    rw [hrewL, hrewR]
    exact Nat.mul_lt_mul_of_pos_left hcore hsbPos
  refine ⟨hstrict, ?_⟩
  have ⟨_, hle2, _, _, _⟩ := clmm_base_weight_bounds s2 sa sb hsa (by omega) (by omega) hhi
  by_cases hs1a : s1 ≤ sa
  · have hEq1 : clmmBaseWeightBps s1 sa sb = BPS := by
      unfold clmmBaseWeightBps; simp only [hs1a, ↓reduceIte]
    rw [hEq1]; exact hle2
  · by_cases hs2b : sb ≤ s2
    · have hEq2 : clmmBaseWeightBps s2 sa sb = 0 := by
        unfold clmmBaseWeightBps
        have hnot2a : ¬ (s2 ≤ sa) := by omega
        simp only [hnot2a, hs2b, ↓reduceIte]
      rw [hEq2]; omega
    · have hs1b : ¬ (sb ≤ s1) := by omega
      have hs2a : ¬ (s2 ≤ sa) := by omega
      have ⟨htot1Pos, _, _, _, _⟩ := clmm_base_weight_bounds s1 sa sb hsa (by omega) hlo (by omega)
      have ⟨htot2Pos, _, _, _, _⟩ := clmm_base_weight_bounds s2 sa sb hsa (by omega) (by omega) hhi
      have hne1 : clmmTotalNum s1 sa sb ≠ 0 := by omega
      have hne2 : clmmTotalNum s2 sa sb ≠ 0 := by omega
      unfold clmmBaseWeightBps
      simp only [hs2a, hs2b, hs1a, hs1b, hne2, hne1, ↓reduceIte]
      let n1 := clmmBaseNum s1 sb
      let d1 := clmmTotalNum s1 sa sb
      let n2 := clmmBaseNum s2 sb
      let d2 := clmmTotalNum s2 sa sb
      show (n2 * BPS) / d2 ≤ (n1 * BPS) / d1
      have hq2 : ((n2 * BPS) / d2) * d2 ≤ n2 * BPS := div_mul_le (n2 * BPS) d2
      have h1 : ((n2 * BPS) / d2) * d2 * d1 ≤ n2 * BPS * d1 := Nat.mul_le_mul_right d1 hq2
      have h2 : n2 * BPS * d1 < n1 * BPS * d2 := by
        have ha : n2 * BPS * d1 = BPS * (n2 * d1) := by
          rw [Nat.mul_comm n2 BPS, Nat.mul_assoc]
        have hb : n1 * BPS * d2 = BPS * (n1 * d2) := by
          rw [Nat.mul_comm n1 BPS, Nat.mul_assoc]
        rw [ha, hb]
        exact Nat.mul_lt_mul_of_pos_left hstrict (by decide)
      have h3 : ((n2 * BPS) / d2) * d1 < n1 * BPS := by
        have hltMul : d2 * (((n2 * BPS) / d2) * d1) < d2 * (n1 * BPS) := by
          have hl : d2 * (((n2 * BPS) / d2) * d1) = ((n2 * BPS) / d2) * d2 * d1 := by
            rw [Nat.mul_comm d2 _, Nat.mul_assoc, Nat.mul_comm d1 d2, ← Nat.mul_assoc]
          have hr : d2 * (n1 * BPS) = n1 * BPS * d2 := Nat.mul_comm _ _
          rw [hl, hr]
          exact Nat.lt_of_le_of_lt h1 h2
        exact Nat.lt_of_mul_lt_mul_left hltMul
      exact (Nat.le_div_iff_mul_le htot1Pos).mpr (Nat.le_of_lt h3)

/-! ### Theorem T8: Rebalancing Convergence Within Tolerance `eps` -/

/-- **THEOREM T8**: Given any drifted vault state with total equity `E` after spot moves to
    `s' ∈ [sa, sb]`, executing `rebalanceStep` yields post-rebalance equity `E'` and split
    `(eLp', ePerp')` whose signed net delta satisfies:
    1. Strictly conservative (non-positive): `wb' * eLp' <= Lbps * ePerp'`.
    2. Exact quantization upper bound:
       `(Lbps * ePerp' - wb' * eLp') * SPLIT_SCALE < (Lbps + wb') * (E' + SPLIT_SCALE)`.
    3. For any realistic vault equity `E' >= 250_000` (e.g., >= $0.25 in 6-dec USDC) and any
       tolerance `epsBps >= 1`, `Lbps * ePerp' - wb' * eLp' <= epsBps * E'` (net delta magnitude
       is strictly brought back below tolerance `eps`!). -/
theorem rebalance_converges_within_tolerance
    (totalEquity turnover Lbps s' sa sb feeBps epsBps : Nat)
    (hL : 0 < Lbps) (hLMax : Lbps ≤ MAX_LEVERAGE_BPS)
    (hsa : 0 < sa) (hrng : sa < sb) (hlo : sa ≤ s') (hhi : s' ≤ sb)
    (heps : 1 ≤ epsBps) :
    let wb' := clmmBaseWeightBps s' sa sb
    let (eLp', ePerp', E') := rebalanceStep totalEquity turnover Lbps wb' feeBps
    wb' * eLp' ≤ Lbps * ePerp' ∧
    (Lbps * ePerp' - wb' * eLp') * SPLIT_SCALE < (Lbps + wb') * (E' + SPLIT_SCALE) ∧
    (250000 ≤ E' → Lbps * ePerp' - wb' * eLp' ≤ epsBps * E') := by
  dsimp only [rebalanceStep, allocateDeployableEquity]
  let wb' := clmmBaseWeightBps s' sa sb
  have ⟨_, hwbLe, _, _, _⟩ := clmm_base_weight_bounds s' sa sb hsa hrng hlo hhi
  let effTurn := min turnover totalEquity
  let fee := ceilDiv (effTurn * feeBps) BPS
  let E' := totalEquity - fee
  let den := Lbps + wb'
  have hdenPos : 0 < den := by omega
  have hdenNe : den ≠ 0 := by omega
  let flpW := fLpWad Lbps wb'
  have hflpW_eq : flpW = (Lbps * SPLIT_SCALE) / den := by
    show fLpWad Lbps wb' = _; unfold fLpWad
    have hne : Lbps + wb' ≠ 0 := by omega
    simp only [hne, ↓reduceIte]; rfl
  have hflpW_le : flpW ≤ SPLIT_SCALE := by
    rw [hflpW_eq]
    exact Nat.div_le_of_le_mul (Nat.mul_le_mul_right SPLIT_SCALE (by omega))
  let eLp' := (E' * flpW) / SPLIT_SCALE
  have heLp_le : eLp' ≤ E' :=
    Nat.div_le_of_le_mul (by
      rw [Nat.mul_comm SPLIT_SCALE E']
      exact Nat.mul_le_mul_left E' hflpW_le)
  let ePerp' := E' - eLp'
  show wb' * eLp' ≤ Lbps * ePerp' ∧
    (Lbps * ePerp' - wb' * eLp') * SPLIT_SCALE < den * (E' + SPLIT_SCALE) ∧
    (250000 ≤ E' → Lbps * ePerp' - wb' * eLp' ≤ epsBps * E')
  have hdivW : flpW * den + (Lbps * SPLIT_SCALE) % den = Lbps * SPLIT_SCALE := by
    rw [hflpW_eq, Nat.mul_comm]; exact Nat.div_add_mod (Lbps * SPLIT_SCALE) den
  have hmodW : (Lbps * SPLIT_SCALE) % den < den := Nat.mod_lt _ hdenPos
  have hdivE : eLp' * SPLIT_SCALE + (E' * flpW) % SPLIT_SCALE = E' * flpW := by
    show ((E' * flpW) / SPLIT_SCALE) * SPLIT_SCALE + (E' * flpW) % SPLIT_SCALE = E' * flpW
    rw [Nat.mul_comm]; exact Nat.div_add_mod (E' * flpW) SPLIT_SCALE
  have hmodE : (E' * flpW) % SPLIT_SCALE < SPLIT_SCALE := Nat.mod_lt _ (by decide)
  have hkey1 : eLp' * den ≤ E' * Lbps := by
    have ha : eLp' * SPLIT_SCALE ≤ E' * flpW := by omega
    have hb : eLp' * SPLIT_SCALE * den ≤ E' * flpW * den := Nat.mul_le_mul_right den ha
    have hc : E' * flpW * den ≤ E' * (Lbps * SPLIT_SCALE) := by
      rw [Nat.mul_assoc E' flpW den]
      exact Nat.mul_le_mul_left E' (by omega)
    have hd : SPLIT_SCALE * (eLp' * den) ≤ SPLIT_SCALE * (E' * Lbps) := by
      have hl : SPLIT_SCALE * (eLp' * den) = eLp' * SPLIT_SCALE * den := by
        rw [Nat.mul_comm SPLIT_SCALE _, Nat.mul_assoc, Nat.mul_comm den SPLIT_SCALE, ← Nat.mul_assoc]
      have hr : SPLIT_SCALE * (E' * Lbps) = E' * (Lbps * SPLIT_SCALE) := by
        rw [Nat.mul_comm SPLIT_SCALE _, Nat.mul_assoc]
      rw [hl, hr]; exact Nat.le_trans hb hc
    exact Nat.le_of_mul_le_mul_left hd (by decide)
  have hwbLePerp : wb' * eLp' ≤ Lbps * ePerp' := by
    have hsum : Lbps * ePerp' + Lbps * eLp' = Lbps * E' := by
      rw [← Nat.mul_add]; congr 1; omega
    have hmul : eLp' * den = Lbps * eLp' + wb' * eLp' := by
      rw [Nat.mul_comm eLp' den, Nat.add_mul]
    have hEL : E' * Lbps = Lbps * E' := Nat.mul_comm E' Lbps
    omega
  have hgapEq :
      (Lbps * ePerp' - wb' * eLp') * SPLIT_SCALE =
      E' * ((Lbps * SPLIT_SCALE) % den) + den * ((E' * flpW) % SPLIT_SCALE) := by
    have hdiff : Lbps * ePerp' - wb' * eLp' = Lbps * E' - den * eLp' := by
      have hsum : Lbps * ePerp' + Lbps * eLp' = Lbps * E' := by
        rw [← Nat.mul_add]; congr 1; omega
      have hmul : den * eLp' = Lbps * eLp' + wb' * eLp' := Nat.add_mul Lbps wb' eLp'
      omega
    rw [hdiff, Nat.sub_mul]
    have hL1 : Lbps * E' * SPLIT_SCALE = E' * (Lbps * SPLIT_SCALE) := by
      rw [Nat.mul_comm Lbps E', Nat.mul_assoc]
    have hL2 : den * eLp' * SPLIT_SCALE = den * (eLp' * SPLIT_SCALE) := Nat.mul_assoc _ _ _
    have hL3 : E' * (Lbps * SPLIT_SCALE) = E' * (flpW * den) + E' * ((Lbps * SPLIT_SCALE) % den) := by
      rw [← Nat.mul_add, hdivW]
    have hL4 : den * (E' * flpW) = E' * (flpW * den) := by
      rw [Nat.mul_comm den _, Nat.mul_assoc]
    have hL5 : den * (eLp' * SPLIT_SCALE) + den * ((E' * flpW) % SPLIT_SCALE) = den * (E' * flpW) := by
      rw [← Nat.mul_add, hdivE]
    omega
  have hgapLt : (Lbps * ePerp' - wb' * eLp') * SPLIT_SCALE < den * (E' + SPLIT_SCALE) := by
    rw [hgapEq, Nat.mul_add]
    have ht1 : E' * ((Lbps * SPLIT_SCALE) % den) ≤ E' * den := Nat.mul_le_mul_left E' (Nat.le_of_lt hmodW)
    have ht2 : den * ((E' * flpW) % SPLIT_SCALE) < den * SPLIT_SCALE := Nat.mul_lt_mul_of_pos_left hmodE hdenPos
    have hcomm : E' * den = den * E' := Nat.mul_comm E' den
    omega
  refine ⟨hwbLePerp, hgapLt, ?_⟩
  intro hEbig
  dsimp only [MAX_LEVERAGE_BPS, BPS, SPLIT_SCALE] at hLMax hwbLe hgapLt ⊢
  have hdenBound : den ≤ 210000 := by omega
  have h1 : den * (E' + 1000000000) ≤ 210000 * (E' + 1000000000) :=
    Nat.mul_le_mul_right (E' + 1000000000) hdenBound
  have h2 : 210000 * (E' + 1000000000) ≤ E' * 1000000000 := by
    rw [Nat.mul_add]
    have hc1 : 210000 * 1000000000 ≤ 999790000 * 250000 := by decide
    have hc2 : 999790000 * 250000 ≤ 999790000 * E' := Nat.mul_le_mul_left 999790000 hEbig
    have hc3 : 210000 * E' + 999790000 * E' = E' * 1000000000 := by
      rw [← Nat.add_mul, Nat.mul_comm]
    omega
  have h3 : E' * 1000000000 ≤ (epsBps * E') * 1000000000 := by
    have : E' ≤ epsBps * E' := by
      have := Nat.mul_le_mul_right E' heps
      rwa [Nat.one_mul] at this
    exact Nat.mul_le_mul_right 1000000000 this
  have h4 : (Lbps * ePerp' - wb' * eLp') * 1000000000 ≤ (epsBps * E') * 1000000000 :=
    Nat.le_of_lt (Nat.lt_of_lt_of_le hgapLt (Nat.le_trans h1 (Nat.le_trans h2 h3)))
  exact Nat.le_of_mul_le_mul_right h4 (by decide)

/-! ### Theorem T9: Rebalance Equity Conservation & Bounded Fee Loss -/

/-- **THEOREM T9**: For any rebalance with bounded fee rate `feeBps <= MAX_REBALANCE_FEE_BPS`:
    1. Post-rebalance equity splits with zero dust leak: `eLp' + ePerp' = E'`.
    2. Equity never increases from fees (`E' <= E`) and cannot drop below `E - ceil(E * feeBps / BPS)`. -/
theorem rebalance_equity_conservation_bounded_fees
    (totalEquity turnover Lbps wbBps feeBps : Nat)
    (hL : 0 < Lbps) (_hfee : feeBps ≤ MAX_REBALANCE_FEE_BPS) :
    let (eLp', ePerp', E') := rebalanceStep totalEquity turnover Lbps wbBps feeBps
    eLp' + ePerp' = E' ∧
    totalEquity - ceilDiv (totalEquity * feeBps) BPS ≤ E' ∧
    E' ≤ totalEquity := by
  dsimp only [rebalanceStep, allocateDeployableEquity]
  have hdenNe : Lbps + wbBps ≠ 0 := by omega
  have hflpW_le : fLpWad Lbps wbBps ≤ SPLIT_SCALE := by
    unfold fLpWad; simp only [hdenNe, ↓reduceIte]
    exact Nat.div_le_of_le_mul (Nat.mul_le_mul_right SPLIT_SCALE (by omega))
  let effTurn := min turnover totalEquity
  let fee := ceilDiv (effTurn * feeBps) BPS
  let E' := totalEquity - fee
  show (E' * fLpWad Lbps wbBps) / SPLIT_SCALE + (E' - (E' * fLpWad Lbps wbBps) / SPLIT_SCALE) = E' ∧
    totalEquity - ceilDiv (totalEquity * feeBps) BPS ≤ E' ∧
    E' ≤ totalEquity
  have heLp_le : (E' * fLpWad Lbps wbBps) / SPLIT_SCALE ≤ E' :=
    Nat.div_le_of_le_mul (by
      rw [Nat.mul_comm SPLIT_SCALE E']
      exact Nat.mul_le_mul_left E' hflpW_le)
  have hfeeMono : fee ≤ ceilDiv (totalEquity * feeBps) BPS :=
    ceilDiv_mono_left (Nat.mul_le_mul_right feeBps (Nat.min_le_right turnover totalEquity))
  refine ⟨by omega, by omega, by omega⟩

end BlenderFormal.ClmmRebalance
