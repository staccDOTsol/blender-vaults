/-
  BlenderFormal.VaultShares
  Machine-checked Lean 4 proofs for ERC-4626 Virtual-Shares Tokenized Vault Accounting
  & Composable Leveraged Short Receipt (`bSHORT-Lx`) Conservation (Theorems T14–T18):
  - T14: `vault_redeem_deposit_no_free_lunch` (redeem(deposit(x)) <= x unconditionally)
  - T15: `vault_round_down_solvency_and_nav_preservation` (unconditional redeem solvency
         `previewRedeem s A S <= A` for ALL `s <= S`, plus deposit & redeem NAV preservation)
  - T16: `vault_universal_anti_inflation_attack` (universal zero-profit first-depositor
         donation immunity: `attackerOut <= a + D` for ALL `a >= 1, D, x`)
  - T17: `vault_withdraw_mint_round_up_favors_vault` (round-up withdraw/mint bounds)
  - T18: `short_receipt_leverage_conservation_and_solvency` (`bSHORT-Lx` receipt parity & notional bounds)

  Matches `crates/blender-math/src/shares.rs` bit-for-bit (`VIRTUAL_ASSETS = 1, VIRTUAL_SHARES = 1000`).
  Contributor: ANON.
  Zero `sorry`, zero custom axioms, strictly `[propext, Classical.choice, Quot.sound]`.
-/
import BlenderFormal.MathCore

namespace BlenderFormal.VaultShares

open BlenderFormal.MathCore

/-- ERC-4626 virtual-shares `preview_deposit`: rounds DOWN (favors vault). -/
def previewDeposit (assets totalAssets totalShares : Nat) : Nat :=
  (assets * (totalShares + VIRTUAL_SHARES)) / (totalAssets + VIRTUAL_ASSETS)

/-- ERC-4626 virtual-shares `preview_redeem`: rounds DOWN (favors vault). -/
def previewRedeem (shares totalAssets totalShares : Nat) : Nat :=
  (shares * (totalAssets + VIRTUAL_ASSETS)) / (totalShares + VIRTUAL_SHARES)

/-- ERC-4626 virtual-shares `preview_withdraw`: rounds UP shares burned (favors vault). -/
def previewWithdraw (assets totalAssets totalShares : Nat) : Nat :=
  ceilDiv (assets * (totalShares + VIRTUAL_SHARES)) (totalAssets + VIRTUAL_ASSETS)

/-- ERC-4626 virtual-shares `preview_mint`: rounds UP assets pulled (favors vault). -/
def previewMint (shares totalAssets totalShares : Nat) : Nat :=
  ceilDiv (shares * (totalAssets + VIRTUAL_ASSETS)) (totalShares + VIRTUAL_SHARES)

/-- Target short notional `N_short = floor(E_perp * Lbps / BPS)` for `bSHORT-Lx`. -/
def targetShortNotional (ePerp Lbps : Nat) : Nat :=
  (ePerp * Lbps) / BPS

/-! ### Theorem T14: No-Free-Lunch Roundtrip (`redeem(deposit(x)) <= x`) -/

/-- **THEOREM T14**: Unconditionally for ALL `assets`, `totalAssets`, `totalShares`:
    immediately redeeming the shares minted from depositing `assets` returns at most `assets`. -/
theorem vault_redeem_deposit_no_free_lunch (x A S : Nat) :
    let s := previewDeposit x A S
    previewRedeem s (A + x) (S + s) ≤ x := by
  dsimp only [previewDeposit, previewRedeem]
  let s := (x * (S + VIRTUAL_SHARES)) / (A + VIRTUAL_ASSETS)
  show (s * (A + x + VIRTUAL_ASSETS)) / (S + s + VIRTUAL_SHARES) ≤ x
  have hsMul : s * (A + VIRTUAL_ASSETS) ≤ x * (S + VIRTUAL_SHARES) :=
    div_mul_le (x * (S + VIRTUAL_SHARES)) (A + VIRTUAL_ASSETS)
  have hnum : s * (A + x + VIRTUAL_ASSETS) ≤ x * (S + s + VIRTUAL_SHARES) := by
    have hl : s * (A + x + VIRTUAL_ASSETS) = s * (A + VIRTUAL_ASSETS) + s * x := by
      have : A + x + VIRTUAL_ASSETS = (A + VIRTUAL_ASSETS) + x := by omega
      rw [this, Nat.mul_add]
    have hr : x * (S + s + VIRTUAL_SHARES) = x * (S + VIRTUAL_SHARES) + s * x := by
      have : S + s + VIRTUAL_SHARES = (S + VIRTUAL_SHARES) + s := by omega
      rw [this, Nat.mul_add, Nat.mul_comm x s]
    omega
  exact Nat.div_le_of_le_mul (by rwa [Nat.mul_comm x _] at hnum)

/-! ### Theorem T15: Unconditional Redeem Solvency & Share-Backing Preservation -/

/-- **THEOREM T15**: With `VIRTUAL_ASSETS = 1` and `VIRTUAL_SHARES = 1000`:
    1. **Unconditional Solvency**: For ANY `s <= S` and ANY `A` (even after 99.99% drawdown),
       `previewRedeem s A S <= A` (vault can NEVER promise more assets than it holds!).
    2. **Deposit NAV Preservation**: Minting `s = previewDeposit x A S` never dilutes effective
       backing per share: `(A + 1) * (S + s + 1000) <= (A + x + 1) * (S + 1000)`.
    3. **Redeem NAV Preservation**: Redeeming `s <= S` for `out = previewRedeem s A S` never
       dilutes remaining holders: `(A + 1) * (S - s + 1000) <= (A - out + 1) * (S + 1000)`. -/
theorem vault_round_down_solvency_and_nav_preservation (x s A S : Nat) (hs : s ≤ S) :
    let sm := previewDeposit x A S
    let out := previewRedeem s A S
    out ≤ A ∧
    (A + VIRTUAL_ASSETS) * (S + sm + VIRTUAL_SHARES) ≤
      (A + x + VIRTUAL_ASSETS) * (S + VIRTUAL_SHARES) ∧
    (A + VIRTUAL_ASSETS) * (S - s + VIRTUAL_SHARES) ≤
      (A - out + VIRTUAL_ASSETS) * (S + VIRTUAL_SHARES) := by
  dsimp only [previewDeposit, previewRedeem, VIRTUAL_ASSETS, VIRTUAL_SHARES]
  let sm := (x * (S + 1000)) / (A + 1)
  let out := (s * (A + 1)) / (S + 1000)
  show out ≤ A ∧
    (A + 1) * (S + sm + 1000) ≤ (A + x + 1) * (S + 1000) ∧
    (A + 1) * (S - s + 1000) ≤ (A - out + 1) * (S + 1000)
  -- 1. Unconditional solvency: s <= S < S + 1000 -> s*(A+1) < (S+1000)*(A+1) -> out < A + 1 -> out <= A
  have houtLe : out ≤ A := by
    have hlt1 : s < S + 1000 := by omega
    have hlt2 : s * (A + 1) < (S + 1000) * (A + 1) :=
      Nat.mul_lt_mul_of_pos_right hlt1 (by omega)
    have hlt3 : out < A + 1 := Nat.div_lt_of_lt_mul hlt2
    omega
  -- 2. Deposit preserves/raises backing
  have hdep : (A + 1) * (S + sm + 1000) ≤ (A + x + 1) * (S + 1000) := by
    have hsmMul : sm * (A + 1) ≤ x * (S + 1000) := div_mul_le (x * (S + 1000)) (A + 1)
    have hl : (A + 1) * (S + sm + 1000) = (A + 1) * (S + 1000) + sm * (A + 1) := by
      have : S + sm + 1000 = (S + 1000) + sm := by omega
      rw [this, Nat.mul_add, Nat.mul_comm (A + 1) sm]
    have hr : (A + x + 1) * (S + 1000) = (A + 1) * (S + 1000) + x * (S + 1000) := by
      have : A + x + 1 = (A + 1) + x := by omega
      rw [this, Nat.add_mul]
    omega
  -- 3. Redeem preserves/raises backing for remaining holders
  have hred : (A + 1) * (S - s + 1000) ≤ (A - out + 1) * (S + 1000) := by
    have houtMul : out * (S + 1000) ≤ s * (A + 1) := div_mul_le (s * (A + 1)) (S + 1000)
    have hl : (A + 1) * (S - s + 1000) + s * (A + 1) = (A + 1) * (S + 1000) := by
      rw [Nat.mul_comm s (A + 1), ← Nat.mul_add]
      congr 1; omega
    have hr : (A - out + 1) * (S + 1000) + out * (S + 1000) = (A + 1) * (S + 1000) := by
      rw [← Nat.add_mul]
      congr 1; omega
    have hsum : (A + 1) * (S - s + 1000) + out * (S + 1000) ≤
        (A - out + 1) * (S + 1000) + out * (S + 1000) := by
      rw [hr, ← hl]
      exact Nat.add_le_add_left houtMul _
    exact Nat.le_of_add_le_add_right hsum
  exact ⟨houtLe, hdep, hred⟩

/-! ### Theorem T16: Universal First-Depositor Inflation / Donation Attack Immunity -/

/-- **THEOREM T16**: Starting from an empty vault `(0, 0)`, for **ANY** attacker initial
    deposit `a >= 1`, **ANY** direct donation `D >= 0`, and **ANY** victim deposit `x >= 0`:
    1. Attacker mints `s_att = previewDeposit a 0 0`.
    2. Attacker donates `D` directly to vault (`totalAssets = a + D`).
    3. Victim deposits `x`, minting `s_vic = previewDeposit x (a + D) s_att`.
    4. Attacker redeems `s_att`, receiving `attOut = previewRedeem s_att (a + D + x) (s_att + s_vic)`.
    Then **`attOut <= a + D`** holds **UNCONDITIONALLY**!
    No first-depositor donation attack can EVER extract even 1 atomic unit of profit! -/
theorem vault_universal_anti_inflation_attack (a D x : Nat) (_ha : 1 ≤ a) :
    let sAtt := previewDeposit a 0 0
    let sVic := previewDeposit x (a + D) sAtt
    let attOut := previewRedeem sAtt (a + D + x) (sAtt + sVic)
    attOut ≤ a + D := by
  dsimp only [previewDeposit, previewRedeem, VIRTUAL_ASSETS, VIRTUAL_SHARES]
  have hsAttEq : (a * (0 + 1000)) / (0 + 1) = a * 1000 := by simp
  rw [hsAttEq]
  let sVic := (x * (a * 1000 + 1000)) / (a + D + 1)
  show (a * 1000 * (a + D + x + 1)) / (a * 1000 + sVic + 1000) ≤ a + D
  have hdenPos : 0 < a + D + 1 := by omega
  have hvicLower : x * (a * 1000 + 1000) < sVic * (a + D + 1) + (a + D + 1) :=
    lt_div_mul_add (x * (a * 1000 + 1000)) (a + D + 1) hdenPos
  have hltNum :
      a * 1000 * (a + D + x + 1) < (a * 1000 + sVic + 1000) * (a + D + 1) := by
    have hL : a * 1000 * (a + D + x + 1) = a * 1000 * (a + D + 1) + a * 1000 * x := by
      have : a + D + x + 1 = (a + D + 1) + x := by omega
      rw [this, Nat.mul_add]
    have hR : (a * 1000 + sVic + 1000) * (a + D + 1) =
        a * 1000 * (a + D + 1) + sVic * (a + D + 1) + 1000 * (a + D + 1) := by
      rw [Nat.add_mul, Nat.add_mul]
    have hxSplit : x * (a * 1000 + 1000) = a * 1000 * x + 1000 * x := by
      rw [Nat.mul_add, Nat.mul_comm x (a * 1000), Nat.mul_comm x 1000]
    omega
  have hltQuot :
      (a * 1000 * (a + D + x + 1)) / (a * 1000 + sVic + 1000) < a + D + 1 :=
    Nat.div_lt_of_lt_mul hltNum
  omega

/-! ### Theorem T17: Round-Up Withdraw & Mint Favor Vault Solvency -/

/-- **THEOREM T17**:
    1. `previewWithdraw x A S >= previewDeposit x A S` (withdrawing `x` always burns at least
       as many shares as depositing `x` would mint) and `previewRedeem (previewWithdraw x A S) A S >= x`.
    2. `previewMint s A S >= previewRedeem s A S` (minting `s` always requires at least as many
       assets as redeeming `s` would return) and `previewDeposit (previewMint s A S) A S >= s`. -/
theorem vault_withdraw_mint_round_up_favors_vault (x s A S : Nat) :
    previewDeposit x A S ≤ previewWithdraw x A S ∧
    x ≤ previewRedeem (previewWithdraw x A S) A S ∧
    previewRedeem s A S ≤ previewMint s A S ∧
    s ≤ previewDeposit (previewMint s A S) A S := by
  unfold previewDeposit previewRedeem previewWithdraw previewMint
  dsimp only [VIRTUAL_ASSETS, VIRTUAL_SHARES]
  have hApos : 0 < A + 1 := by omega
  have hSpos : 0 < S + 1000 := by omega
  have h1 : (x * (S + 1000)) / (A + 1) ≤ ceilDiv (x * (S + 1000)) (A + 1) :=
    div_le_ceilDiv _ _ hApos
  have h2 : x ≤ (ceilDiv (x * (S + 1000)) (A + 1) * (A + 1)) / (S + 1000) := by
    exact (Nat.le_div_iff_mul_le hSpos).mpr (le_ceilDiv_mul (x * (S + 1000)) (A + 1) hApos)
  have h3 : (s * (A + 1)) / (S + 1000) ≤ ceilDiv (s * (A + 1)) (S + 1000) :=
    div_le_ceilDiv _ _ hSpos
  have h4 : s ≤ (ceilDiv (s * (A + 1)) (S + 1000) * (S + 1000)) / (A + 1) := by
    exact (Nat.le_div_iff_mul_le hApos).mpr (le_ceilDiv_mul (s * (A + 1)) (S + 1000) hSpos)
  exact ⟨h1, h2, h3, h4⟩

/-! ### Theorem T18: Tokenized Leveraged Short Receipt (`bSHORT-Lx`) Conservation & Bounds -/

/-- **THEOREM T18**: The standalone composable Token-2022 Leveraged Short Receipt (`bSHORT-Lx`)
    uses identical virtual-shares ERC-4626 accounting and bounded leverage `Lbps ∈ [1x, 20x]`:
    1. Deposit->Redeem roundtrip never extracts value (`previewRedeem (previewDeposit x E S) (E+x) (S+s) <= x`).
    2. Unconditional redeem solvency (`previewRedeem s E S <= E` for `s <= S`).
    3. Target short notional `N_short = floor(E * Lbps / 10000)` satisfies `E <= N_short <= 20 * E`
       and never overflows `UInt64` whenever `E < 2^44`. -/
theorem short_receipt_leverage_conservation_and_solvency
    (x s E S Lbps : Nat)
    (hs : s ≤ S)
    (hLmin : MIN_LEVERAGE_BPS ≤ Lbps)
    (hLmax : Lbps ≤ MAX_LEVERAGE_BPS) :
    previewRedeem (previewDeposit x E S) (E + x) (S + previewDeposit x E S) ≤ x ∧
    previewRedeem s E S ≤ E ∧
    E ≤ targetShortNotional E Lbps ∧
    targetShortNotional E Lbps ≤ 20 * E ∧
    (E < 2 ^ 44 → E * Lbps < U64_MOD) := by
  have h1 := vault_redeem_deposit_no_free_lunch x E S
  have ⟨h2, _, _⟩ := vault_round_down_solvency_and_nav_preservation x s E S hs
  unfold targetShortNotional
  dsimp only [BPS, MIN_LEVERAGE_BPS, MAX_LEVERAGE_BPS, U64_MOD] at hLmin hLmax ⊢
  have h3 : E ≤ (E * Lbps) / 10000 := by
    exact (Nat.le_div_iff_mul_le (by omega)).mpr (Nat.mul_le_mul_left E hLmin)
  have h4 : (E * Lbps) / 10000 ≤ 20 * E := by
    have hmul : E * Lbps ≤ 10000 * (20 * E) := by
      have htmp : E * Lbps ≤ E * 200000 := Nat.mul_le_mul_left E hLmax
      omega
    exact Nat.div_le_of_le_mul hmul
  refine ⟨h1, h2, h3, h4, ?_⟩
  intro hE
  have hmul : E * Lbps ≤ E * 200000 := Nat.mul_le_mul_left E hLmax
  have hpow : 2 ^ 44 * 200000 < 2 ^ 64 := by decide
  have hlt : E * 200000 < 2 ^ 44 * 200000 := Nat.mul_lt_mul_of_pos_right hE (by decide)
  omega

end BlenderFormal.VaultShares
