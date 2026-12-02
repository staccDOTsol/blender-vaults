/-
  BlenderFormal.SvmTransitions
  Machine-checked Lean 4 proofs for Anchor v2 / SVM Account-Constraint Security Model
  and `percolator-lean`-style Zero-Operator-Key No-Rug Non-Interference (Theorems T26–T30):
  - T26: `svm_signer_owner_and_discriminator_gate`
  - T27: `svm_zero_operator_key_no_rug_non_interference`
  - T28: `svm_pda_canonical_and_cpi_program_pinning`
  - T29: `svm_reentrancy_lock_and_no_self_aliasing`
  - T30: `svm_checked_arithmetic_no_silent_wrap`

  Directly models `programs/blender-vaults` and `programs/blender-binary` security boundaries.
  Contributor: ANON.
  Zero `sorry`, zero custom axioms, strictly `[propext, Classical.choice, Quot.sound]`.
-/
import BlenderFormal.MathCore
import BlenderFormal.VaultShares

namespace BlenderFormal.SvmTransitions

open BlenderFormal.MathCore
open BlenderFormal.VaultShares

abbrev PubkeyId := Nat

-- Canonical pinned Solana token program identifiers (symbolic 256-bit addresses)
abbrev TOKEN_PROGRAM_ID : PubkeyId := 1001
abbrev TOKEN_2022_PROGRAM_ID : PubkeyId := 1002
abbrev SYSTEM_PROGRAM_ID : PubkeyId := 1000
abbrev VAULT_DISCRIM : Nat := 1
abbrev BINARY_DISCRIM : Nat := 2

inductive SvmErr where
  | missingRequiredSignature
  | illegalOwner
  | accountNotWritable
  | wrongDiscriminator
  | invalidTokenProgram
  | invalidPdaAuthority
  | reentrancyDetected
  | aliasedAccounts
  | hardCeilingExceeded
  | arithmeticOverflow
  | insufficientFunds
  deriving DecidableEq, Repr

/-- Account metadata envelope matching Anchor v2 / Solana runtime ABI checks. -/
structure AccountMeta where
  pubkey        : PubkeyId
  owner         : PubkeyId
  isSigner      : Bool
  isWritable    : Bool
  discriminator : Nat
  deriving DecidableEq, Repr

/-- Deterministic canonical PDA derivation `(vaultKey, bump) -> pdaKey`. -/
def deriveVaultPda (programId vaultKey bump : Nat) : PubkeyId :=
  programId * 65536 + vaultKey * 256 + bump

/-- Immutable hard risk ceilings locked at `init_vault` (`BlenderVault.hard_max_*`). -/
structure HardRiskCeilings where
  hardMaxLeverageBps         : Nat
  hardMaxRebalanceSlippageBps : Nat
  hardMaxKeeperBountyBps     : Nat
  hardMaxHedgeBudgetBps      : Nat
  hLevBound                  : hardMaxLeverageBps ≤ MAX_LEVERAGE_BPS
  hSlipBound                 : hardMaxRebalanceSlippageBps ≤ MAX_REBALANCE_FEE_BPS
  hBountyBound               : hardMaxKeeperBountyBps ≤ MAX_KEEPER_BOUNTY_BPS
  hHedgeBound                : hardMaxHedgeBudgetBps ≤ MAX_HEDGE_BUDGET_BPS

/-- Abstract on-chain SVM world state for BlenderVaults transition verification. -/
structure SvmWorld where
  programId         : PubkeyId
  vaultKey          : PubkeyId
  vaultBump         : Nat
  authority         : PubkeyId
  ceilings          : HardRiskCeilings
  targetLeverageBps : Nat
  keeperBountyBps   : Nat
  depositsPaused    : Bool
  reentrancyLocked  : Bool
  vaultAssets       : Nat
  totalShares       : Nat
  userShares        : Nat
  keeperPaid        : Nat
  oracleSettled     : Bool

/-- Validated account gate mirroring Anchor v2 `#[derive(Accounts)]` checks. -/
def checkVaultAccount (w : SvmWorld) (acc : AccountMeta) (expectedDiscrim : Nat) :
    Except SvmErr Unit :=
  if acc.owner ≠ w.programId then .error .illegalOwner
  else if !acc.isWritable then .error .accountNotWritable
  else if acc.discriminator ≠ expectedDiscrim then .error .wrongDiscriminator
  else .ok ()

/-- Privileged authority gate (`update_vault_params`, `set_deposits_paused`). -/
def checkAuthoritySigner (w : SvmWorld) (signer : AccountMeta) : Except SvmErr Unit :=
  if !signer.isSigner then .error .missingRequiredSignature
  else if signer.pubkey ≠ w.authority then .error .illegalOwner
  else .ok ()

/-- Pinned Token / Token-2022 CPI & canonical PDA authority gate (blocks spoofed `noop.so` CPIs). -/
def checkTokenCpiAndPda (w : SvmWorld) (tokenProgram pdaAuth : PubkeyId) : Except SvmErr Unit :=
  if tokenProgram ≠ TOKEN_PROGRAM_ID ∧ tokenProgram ≠ TOKEN_2022_PROGRAM_ID then
    .error .invalidTokenProgram
  else if pdaAuth ≠ deriveVaultPda w.programId w.vaultKey w.vaultBump then
    .error .invalidPdaAuthority
  else .ok ()

/-- Reentrancy lock & non-aliased source/destination token account gate. -/
def checkReentrancyAndAlias (w : SvmWorld) (srcTokenAcc dstTokenAcc : PubkeyId) :
    Except SvmErr Unit :=
  if w.reentrancyLocked then .error .reentrancyDetected
  else if srcTokenAcc = dstTokenAcc then .error .aliasedAccounts
  else .ok ()

/-- All non-user privileged/permissionless instructions on `BlenderVault`:
    Notice `withdraw` is NEVER pausable and no operator instruction can withdraw user collateral! -/
inductive NonUserIx where
  | updateRiskParams (newLevBps newBountyBps : Nat)
  | setDepositsPaused (paused : Bool)
  | settleOracle
  | crankRebalance (yieldAccrued bountyReq : Nat)

/-- Executable state transition for every non-user instruction (authority or permissionless keeper). -/
def execNonUserIx (w : SvmWorld) (vaultAcc caller : AccountMeta) (ix : NonUserIx) :
    Except SvmErr SvmWorld := do
  checkVaultAccount w vaultAcc VAULT_DISCRIM
  if w.reentrancyLocked then .error .reentrancyDetected
  match ix with
  | .updateRiskParams newLev newBounty =>
    checkAuthoritySigner w caller
    if newLev < MIN_LEVERAGE_BPS ∨ newLev > w.ceilings.hardMaxLeverageBps ∨
       newBounty > w.ceilings.hardMaxKeeperBountyBps then
      .error .hardCeilingExceeded
    else
      .ok { w with targetLeverageBps := newLev, keeperBountyBps := newBounty }
  | .setDepositsPaused paused =>
    checkAuthoritySigner w caller
    -- Only toggles depositsPaused; NEVER pauses withdraw or touches collateral/shares!
    .ok { w with depositsPaused := paused }
  | .settleOracle =>
    .ok { w with oracleSettled := true }
  | .crankRebalance yieldAccrued bountyReq =>
    let maxBounty := (w.vaultAssets * w.ceilings.hardMaxKeeperBountyBps) / BPS
    if bountyReq > maxBounty ∨ bountyReq > yieldAccrued then
      .error .hardCeilingExceeded
    else
      .ok { w with
        vaultAssets := w.vaultAssets + yieldAccrued - bountyReq
        keeperPaid  := w.keeperPaid + bountyReq }

/-- Checked 64-bit unsigned addition (`none` on overflow, exact mathematical sum otherwise). -/
def checkedAddU64 (a b : Nat) : Except SvmErr Nat :=
  if a + b < U64_MOD then .ok (a + b) else .error .arithmeticOverflow

/-- Checked 64-bit unsigned subtraction (`none` on underflow, exact difference otherwise). -/
def checkedSubU64 (a b : Nat) : Except SvmErr Nat :=
  if b ≤ a then .ok (a - b) else .error .insufficientFunds

/-- Checked 64-bit `mulDivFloor` (`none` on zero divisor or quotient `>= 2^64`). -/
def checkedMulDivU64 (a b d : Nat) : Except SvmErr Nat :=
  if d = 0 then .error .arithmeticOverflow
  else
    let q := (a * b) / d
    if q < U64_MOD then .ok q else .error .arithmeticOverflow

/-! ### Theorem T26: Signer, Owner & Discriminator Gate -/

/-- **THEOREM T26**: Any instruction touching a vault account with wrong owner, non-writable
    flag, or wrong discriminator — or any privileged config/pause call without a valid
    `authority` signature — strictly fails with the exact error code and produces ZERO state change! -/
theorem svm_signer_owner_and_discriminator_gate
    (w : SvmWorld) (vaultAcc caller : AccountMeta) :
    (vaultAcc.owner ≠ w.programId →
      ∀ ix, execNonUserIx w vaultAcc caller ix = .error .illegalOwner) ∧
    (vaultAcc.owner = w.programId → vaultAcc.isWritable = false →
      ∀ ix, execNonUserIx w vaultAcc caller ix = .error .accountNotWritable) ∧
    (vaultAcc.owner = w.programId → vaultAcc.isWritable = true →
      vaultAcc.discriminator ≠ VAULT_DISCRIM →
      ∀ ix, execNonUserIx w vaultAcc caller ix = .error .wrongDiscriminator) ∧
    (vaultAcc.owner = w.programId → vaultAcc.isWritable = true →
      vaultAcc.discriminator = VAULT_DISCRIM → w.reentrancyLocked = false →
      caller.isSigner = false →
      execNonUserIx w vaultAcc caller (.setDepositsPaused true) = .error .missingRequiredSignature) ∧
    (vaultAcc.owner = w.programId → vaultAcc.isWritable = true →
      vaultAcc.discriminator = VAULT_DISCRIM → w.reentrancyLocked = false →
      caller.isSigner = true → caller.pubkey ≠ w.authority →
      execNonUserIx w vaultAcc caller (.setDepositsPaused true) = .error .illegalOwner) := by
  refine ⟨?_, ?_, ?_, ?_, ?_⟩
  · intro hown ix
    simp [execNonUserIx, checkVaultAccount, hown, Bind.bind, Except.bind]
  · intro hown hnw ix
    simp [execNonUserIx, checkVaultAccount, hown, hnw, Bind.bind, Except.bind]
  · intro hown hw hdisc ix
    simp [execNonUserIx, checkVaultAccount, hown, hw, hdisc, Bind.bind, Except.bind]
  · intro hown hw hdisc hlock hnsig
    simp [execNonUserIx, checkVaultAccount, checkAuthoritySigner, hown, hw, hdisc, hlock, hnsig, Bind.bind, Except.bind]
  · intro hown hw hdisc hlock hsig hauth
    simp [execNonUserIx, checkVaultAccount, checkAuthoritySigner, hown, hw, hdisc, hlock, hsig, hauth, Bind.bind, Except.bind]

/-! ### Theorem T27: Zero-Operator-Key No-Rug Non-Interference (`percolator-lean` Style!) -/

/-- User's live withdrawable collateral entitlement (using ERC-4626 virtual-shares `previewRedeem`). -/
def userWithdrawable (w : SvmWorld) : Nat :=
  previewRedeem w.userShares w.vaultAssets w.totalShares

/-- **THEOREM T27**: **Zero-Operator-Key No-Rug Non-Interference**!
    For **EVERY** non-user instruction `ix` (`updateRiskParams`, `setDepositsPaused`,
    `settleOracle`, `crankRebalance`), whenever `execNonUserIx w vaultAcc caller ix = .ok w'`:
    1. User shares and total shares are **strictly unchanged** (`w'.userShares = w.userShares ∧ w'.totalShares = w.totalShares`).
    2. Immutable hard risk ceilings (`w'.ceilings = w.ceilings`) can NEVER be weakened or bypassed!
    3. Vault collateral NEVER decreases (`w.vaultAssets ≤ w'.vaultAssets`), and **user withdrawable
       entitlement NEVER decreases** (`userWithdrawable w ≤ userWithdrawable w'`)!
    4. Any keeper bounty paid is strictly bounded by `(w.vaultAssets * MAX_KEEPER_BOUNTY_BPS) / BPS`! -/
theorem svm_zero_operator_key_no_rug_non_interference
    (w w' : SvmWorld) (vaultAcc caller : AccountMeta) (ix : NonUserIx)
    (hok : execNonUserIx w vaultAcc caller ix = .ok w') :
    w'.userShares = w.userShares ∧
    w'.totalShares = w.totalShares ∧
    w'.ceilings = w.ceilings ∧
    w.vaultAssets ≤ w'.vaultAssets ∧
    userWithdrawable w ≤ userWithdrawable w' ∧
    w'.keeperPaid - w.keeperPaid ≤ (w.vaultAssets * MAX_KEEPER_BOUNTY_BPS) / BPS := by
  unfold execNonUserIx at hok
  cases hchk : checkVaultAccount w vaultAcc VAULT_DISCRIM with
  | error e => rw [hchk] at hok; cases hok
  | ok _ =>
    rw [hchk] at hok
    simp only [Bind.bind, Except.bind] at hok
    cases hlock : w.reentrancyLocked with
    | true => rw [hlock] at hok; simp at hok
    | false =>
      rw [hlock] at hok
      simp only [Bool.false_eq_true, ↓reduceIte] at hok
      cases ix with
      | updateRiskParams newLev newBounty =>
        dsimp only at hok
        cases hauth : checkAuthoritySigner w caller with
        | error e => rw [hauth] at hok; cases hok
        | ok _ =>
          rw [hauth] at hok
          dsimp only at hok
          split at hok
          · cases hok
          · cases hok
            exact ⟨rfl, rfl, rfl, Nat.le_refl _, Nat.le_refl _, by dsimp only; rw [Nat.sub_self]; exact Nat.zero_le _⟩
      | setDepositsPaused paused =>
        dsimp only at hok
        cases hauth : checkAuthoritySigner w caller with
        | error e => rw [hauth] at hok; cases hok
        | ok _ =>
          rw [hauth] at hok
          dsimp only at hok
          cases hok
          exact ⟨rfl, rfl, rfl, Nat.le_refl _, Nat.le_refl _, by dsimp only; rw [Nat.sub_self]; exact Nat.zero_le _⟩
      | settleOracle =>
        dsimp only at hok
        cases hok
        exact ⟨rfl, rfl, rfl, Nat.le_refl _, Nat.le_refl _, by dsimp only; rw [Nat.sub_self]; exact Nat.zero_le _⟩
      | crankRebalance yieldAccrued bountyReq =>
        dsimp only at hok
        split at hok
        · cases hok
        · rename_i hnotExceed
          cases hok
          have hboLeMax : bountyReq ≤ (w.vaultAssets * w.ceilings.hardMaxKeeperBountyBps) / BPS := by
            omega
          have hboLeYield : bountyReq ≤ yieldAccrued := by omega
          have hassetsMono : w.vaultAssets ≤ w.vaultAssets + yieldAccrued - bountyReq := by omega
          have hmaxCap :
              (w.vaultAssets * w.ceilings.hardMaxKeeperBountyBps) / BPS ≤
              (w.vaultAssets * MAX_KEEPER_BOUNTY_BPS) / BPS :=
            Nat.div_le_div_right (Nat.mul_le_mul_left w.vaultAssets w.ceilings.hBountyBound)
          refine ⟨rfl, rfl, rfl, hassetsMono, ?_, ?_⟩
          · unfold userWithdrawable previewRedeem
            dsimp only
            exact Nat.div_le_div_right (Nat.mul_le_mul_left w.userShares (by omega))
          · dsimp only; omega

/-! ### Theorem T28: Canonical PDA Authority & Token/Token-2022 CPI Program Pinning -/

/-- **THEOREM T28**: Every token CPI strictly pins `tokenProgram ∈ {TOKEN_PROGRAM_ID, TOKEN_2022_PROGRAM_ID}`
    (blocking spoofed `noop.so` CPIs!) and strictly binds `pdaAuth = deriveVaultPda programId vaultKey vaultBump`. -/
theorem svm_pda_canonical_and_cpi_program_pinning
    (w : SvmWorld) (tokenProgram pdaAuth : PubkeyId) :
    (tokenProgram ≠ TOKEN_PROGRAM_ID → tokenProgram ≠ TOKEN_2022_PROGRAM_ID →
      checkTokenCpiAndPda w tokenProgram pdaAuth = .error .invalidTokenProgram) ∧
    ((tokenProgram = TOKEN_PROGRAM_ID ∨ tokenProgram = TOKEN_2022_PROGRAM_ID) →
      pdaAuth ≠ deriveVaultPda w.programId w.vaultKey w.vaultBump →
      checkTokenCpiAndPda w tokenProgram pdaAuth = .error .invalidPdaAuthority) ∧
    (checkTokenCpiAndPda w tokenProgram pdaAuth = .ok () →
      (tokenProgram = TOKEN_PROGRAM_ID ∨ tokenProgram = TOKEN_2022_PROGRAM_ID) ∧
      pdaAuth = deriveVaultPda w.programId w.vaultKey w.vaultBump) := by
  unfold checkTokenCpiAndPda
  refine ⟨?_, ?_, ?_⟩
  · intro h1 h2
    simp [h1, h2]
  · intro htok hpda
    rcases htok with rfl | rfl <;> simp [hpda]
  · intro hok
    split at hok
    · cases hok
    · rename_i hnotTok
      split at hok
      · cases hok
      · rename_i hnotPda
        have htok : tokenProgram = TOKEN_PROGRAM_ID ∨ tokenProgram = TOKEN_2022_PROGRAM_ID := by
          by_cases h1 : tokenProgram = TOKEN_PROGRAM_ID
          · exact Or.inl h1
          · by_cases h2 : tokenProgram = TOKEN_2022_PROGRAM_ID
            · exact Or.inr h2
            · exact absurd ⟨h1, h2⟩ hnotTok
        have hpda : pdaAuth = deriveVaultPda w.programId w.vaultKey w.vaultBump := by
          by_cases h : pdaAuth = deriveVaultPda w.programId w.vaultKey w.vaultBump
          · exact h
          · exact absurd h hnotPda
        exact ⟨htok, hpda⟩

/-! ### Theorem T29: Reentrancy Lock & Self-Transfer Aliasing Prevention -/

/-- **THEOREM T29**:
    1. When `w.reentrancyLocked = true`, every state-mutating instruction & transfer rejects with
       `SvmErr.reentrancyDetected` (zero nested mutation).
    2. When `srcTokenAcc = dstTokenAcc`, every transfer rejects with `SvmErr.aliasedAccounts`
       (preventing self-transfer balance double-crediting). -/
theorem svm_reentrancy_lock_and_no_self_aliasing
    (w : SvmWorld) (vaultAcc caller : AccountMeta) (src dst : PubkeyId) (ix : NonUserIx) :
    (w.reentrancyLocked = true →
      checkReentrancyAndAlias w src dst = .error .reentrancyDetected) ∧
    (w.reentrancyLocked = true →
      vaultAcc.owner = w.programId → vaultAcc.isWritable = true →
      vaultAcc.discriminator = VAULT_DISCRIM →
      execNonUserIx w vaultAcc caller ix = .error .reentrancyDetected) ∧
    (w.reentrancyLocked = false → src = dst →
      checkReentrancyAndAlias w src dst = .error .aliasedAccounts) := by
  refine ⟨?_, ?_, ?_⟩
  · intro hlock; unfold checkReentrancyAndAlias; simp only [hlock, ↓reduceIte]
  · intro hlock hown hw hdisc
    unfold execNonUserIx checkVaultAccount
    simp only [hown, hw, hdisc, hlock, ne_eq, not_true_eq_false, Bool.not_true,
      Bool.false_eq_true, ↓reduceIte, Bind.bind, Except.bind]
  · intro hlock heq
    unfold checkReentrancyAndAlias
    simp only [hlock, heq, Bool.false_eq_true, ↓reduceIte]

/-! ### Theorem T30: Checked Arithmetic No Silent Wrapping -/

/-- **THEOREM T30**: Every checked `u64` vault operation (`checkedAddU64`, `checkedSubU64`,
    `checkedMulDivU64`) either returns the exact unbounded mathematical `Nat` result `< 2^64`
    or aborts cleanly with an explicit error — silent modular wraparound is impossible! -/
theorem svm_checked_arithmetic_no_silent_wrap (a b d v : Nat) :
    (checkedAddU64 a b = .ok v → v = a + b ∧ v < U64_MOD) ∧
    (a + b ≥ U64_MOD → checkedAddU64 a b = .error .arithmeticOverflow) ∧
    (checkedSubU64 a b = .ok v → b ≤ a ∧ v + b = a) ∧
    (a < b → checkedSubU64 a b = .error .insufficientFunds) ∧
    (checkedMulDivU64 a b d = .ok v → 0 < d ∧ v = (a * b) / d ∧ v < U64_MOD) ∧
    (d = 0 → checkedMulDivU64 a b d = .error .arithmeticOverflow) := by
  unfold checkedAddU64 checkedSubU64 checkedMulDivU64
  refine ⟨?_, ?_, ?_, ?_, ?_, ?_⟩
  · intro h; split at h
    · cases h; exact ⟨rfl, by assumption⟩
    · cases h
  · intro hge; have hnot : ¬ (a + b < U64_MOD) := by omega
    simp only [hnot, ↓reduceIte]
  · intro h; split at h
    · cases h; exact ⟨by assumption, by omega⟩
    · cases h
  · intro hlt; have hnot : ¬ (b ≤ a) := by omega
    simp only [hnot, ↓reduceIte]
  · intro h; split at h
    · cases h
    · rename_i hdne
      dsimp only at h
      split at h
      · cases h; exact ⟨by omega, rfl, by assumption⟩
      · cases h
  · intro hd; simp only [hd, ↓reduceIte]

end BlenderFormal.SvmTransitions
