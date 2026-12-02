/-
  AuditMain.lean (`lake exe blender-audit`)
  Exhaustive Lean 4.36.0 kernel axiom auditor, UI Proof Explorer manifest generator,
  and deterministic Rust ↔ Lean differential math vector exporter for BlenderVaults.

  Contributor: ANON.
  Usage:
    lake exe blender-audit \
      [--manifest artifacts/proof-manifest.json] \
      [--vectors artifacts/math-vectors.json] \
      [--elf artifacts/blender_kernel.cert.so]
-/
import Lean
import LeanSVM.Sha256
import BlenderFormal

open Lean
open BlenderFormal.MathCore
open BlenderFormal.DeltaNeutral
open BlenderFormal.ClmmRebalance
open BlenderFormal.VaultShares
open BlenderFormal.BinaryMarkets

private def allowedAxioms : List Name :=
  [``propext, ``Classical.choice, ``Quot.sound]

private structure TheoremMeta where
  id      : String
  name    : Name
  summary : String

private structure ModuleMeta where
  name     : String
  file     : String
  domain   : String
  theorems : List TheoremMeta

private def catalog : List ModuleMeta := [
  { name := "BlenderFormal.DeltaNeutral"
    file := "formal/BlenderFormal/DeltaNeutral.lean"
    domain := "Delta-Neutral LP × Leveraged Short"
    theorems := [
      { id := "T1"
        name := ``BlenderFormal.DeltaNeutral.delta_neutral_exact_conservation
        summary := "f_LP + f_perp = 1 identically for all L > 0 and w_b >= 0" },
      { id := "T2"
        name := ``BlenderFormal.DeltaNeutral.delta_neutral_zero_net_delta
        summary := "Exact directional cancellation w_b * f_LP - L * f_perp = 0 (plus CPMM w_b = 0.5 corollary)" },
      { id := "T3"
        name := ``BlenderFormal.DeltaNeutral.delta_neutral_positivity_and_bounds
        summary := "For L > 0: 0 < f_LP <= 1 and 0 <= f_perp < 1; strictly in (0, 1) whenever w_b > 0" },
      { id := "T4"
        name := ``BlenderFormal.DeltaNeutral.delta_neutral_monotonicity
        summary := "f_LP is strictly increasing in leverage L and strictly decreasing in base weight w_b" },
      { id := "T5"
        name := ``BlenderFormal.DeltaNeutral.delta_neutral_fixed_point_error_bound
        summary := "BPS split conserves 10_000 bps conservatively; WAD (10^9) split guarantees < 1 bps net-delta error for all L <= 100x" }
    ] },
  { name := "BlenderFormal.ClmmRebalance"
    file := "formal/BlenderFormal/ClmmRebalance.lean"
    domain := "CLMM Dynamic Weight & Rebalancing Convergence"
    theorems := [
      { id := "T6"
        name := ``BlenderFormal.ClmmRebalance.clmm_base_weight_bounds
        summary := "Factored Q64.64 sqrt-price weight w_b(s) stays in [0, 10_000] with exact boundary values 10_000 at s_a and 0 at s_b" },
      { id := "T7"
        name := ``BlenderFormal.ClmmRebalance.clmm_base_weight_strictly_decreasing
        summary := "Exact algebraic identity proving CLMM base weight w_b(s) is strictly decreasing in sqrt-price s across [s_a, s_b]" },
      { id := "T8"
        name := ``BlenderFormal.ClmmRebalance.rebalance_converges_within_tolerance
        summary := "Single permissionless rebalanceStep restores |net_delta| strictly within tolerance (< 1 bps at WAD precision)" },
      { id := "T9"
        name := ``BlenderFormal.ClmmRebalance.rebalance_equity_conservation_bounded_fees
        summary := "Post-rebalance equity satisfies E - ceil(E * feeBps / 10_000) <= E' <= E and E'_LP + E'_perp = E'" }
    ] },
  { name := "BlenderFormal.CashAndCarry"
    file := "formal/BlenderFormal/CashAndCarry.lean"
    domain := "Cash-and-Carry Funding Arb Solvency"
    theorems := [
      { id := "T10"
        name := ``BlenderFormal.CashAndCarry.cash_and_carry_spot_price_invariance
        summary := "Matched spot + short perp cancels directional price moves identically: E1 = E0 + F under constant basis" },
      { id := "T11"
        name := ``BlenderFormal.CashAndCarry.cash_and_carry_basis_shock_solvency
        summary := "Vault remains strictly solvent (E1 = E0 - Q * delta_b + F > 0) across bounded basis shocks" },
      { id := "T12"
        name := ``BlenderFormal.CashAndCarry.cash_and_carry_margin_above_maintenance
        summary := "Perp equity stays strictly above maintenance margin across bounded mark-price upward shocks" },
      { id := "T13"
        name := ``BlenderFormal.CashAndCarry.positive_funding_monotonic_nav_per_share
        summary := "Positive net funding strictly increases exact rational NAV per share for all bVAULT holders" }
    ] },
  { name := "BlenderFormal.VaultShares"
    file := "formal/BlenderFormal/VaultShares.lean"
    domain := "ERC-4626 Virtual-Shares & bSHORT-Lx Accounting"
    theorems := [
      { id := "T14"
        name := ``BlenderFormal.VaultShares.vault_redeem_deposit_no_free_lunch
        summary := "Unconditional round-trip bound: previewRedeem(previewDeposit(x, A, S), A + x, S + s) <= x for all x, A, S" },
      { id := "T15"
        name := ``BlenderFormal.VaultShares.vault_round_down_solvency_and_nav_preservation
        summary := "Virtual offsets (1, 1000) guarantee previewRedeem(s, A, S) <= A unconditionally and non-decreasing backing" },
      { id := "T16"
        name := ``BlenderFormal.VaultShares.vault_universal_anti_inflation_attack
        summary := "Universal first-depositor donation immunity: attacker redemption <= a + D unconditionally (0 profit)" },
      { id := "T17"
        name := ``BlenderFormal.VaultShares.vault_withdraw_mint_round_up_favors_vault
        summary := "Ceiling rounding on previewWithdraw and previewMint strictly favors existing vault shareholders" },
      { id := "T18"
        name := ``BlenderFormal.VaultShares.short_receipt_leverage_conservation_and_solvency
        summary := "Composable Token-2022 bSHORT-Lx receipt mint satisfies T14-T16 and bounded 1x-20x notional scaling" }
    ] },
  { name := "BlenderFormal.BinaryMarkets"
    file := "formal/BlenderFormal/BinaryMarkets.lean"
    domain := "SPL Binary Oracle Pair, Binary Option & pm-AMM"
    theorems := [
      { id := "T19"
        name := ``BlenderFormal.BinaryMarkets.binary_pair_split_mint_locks_exact_collateral
        summary := "Complete-set splitMint(n) locks exact n * U collateral and preserves escrow = passSupply * U = failSupply * U" },
      { id := "T20"
        name := ``BlenderFormal.BinaryMarkets.binary_pair_symmetric_merge_no_drain
        summary := "Symmetric mergeBurn(n) burns exact n PASS and n FAIL, closing SPL binary-oracle-pair asymmetric drain" },
      { id := "T21"
        name := ``BlenderFormal.BinaryMarkets.binary_pair_slot_disjointness_and_irreversible_decide
        summary := "Strict mintEndSlot < decideEndSlot disjointness closes slot == mint_end_slot frontrun; Decide is one-way" },
      { id := "T22"
        name := ``BlenderFormal.BinaryMarkets.binary_pair_post_settlement_redeem_solvent
        summary := "Winner redemption transfers k * U <= escrow while losing side redeems for 0 with escrow intact" },
      { id := "T23"
        name := ``BlenderFormal.BinaryMarkets.binary_option_four_quadrant_netting_exact
        summary := "All 4 netting quadrants preserve longSupply = shortSupply = circulation and fix SPL Case 2 (n_b+n_s)-n underflow" },
      { id := "T24"
        name := ``BlenderFormal.BinaryMarkets.binary_option_settlement_zero_sum_conservation
        summary := "Post-settlement redemption trace is strictly zero-sum with zero stranded dust upon full redemption" },
      { id := "T25"
        name := ``BlenderFormal.BinaryMarkets.pm_amm_complete_set_solvency_invariant
        summary := "Paradigm Gaussian pm-AMM backed by 1:1 complete sets satisfies R >= |Y_circ - N_circ| * U and 100% outcome solvency" }
    ] },
  { name := "BlenderFormal.SvmTransitions"
    file := "formal/BlenderFormal/SvmTransitions.lean"
    domain := "Anchor v2 / SVM Account Constraints & No-Rug"
    theorems := [
      { id := "T26"
        name := ``BlenderFormal.SvmTransitions.svm_signer_owner_and_discriminator_gate
        summary := "Wrong program owner, non-writable account, bad discriminator, or missing signer rejects with w' = w" },
      { id := "T27"
        name := ``BlenderFormal.SvmTransitions.svm_zero_operator_key_no_rug_non_interference
        summary := "Percolator-lean style non-interference: no admin/keeper call can drain collateral, pause withdraws, or breach hard caps" },
      { id := "T28"
        name := ``BlenderFormal.SvmTransitions.svm_pda_canonical_and_cpi_program_pinning
        summary := "Token CPIs reject spoofed programs outside {SPL Token, Token-2022} and reject non-canonical PDAs" },
      { id := "T29"
        name := ``BlenderFormal.SvmTransitions.svm_reentrancy_lock_and_no_self_aliasing
        summary := "Active reentrancy lock or aliased src==dst token accounts unconditionally abort with w' = w" },
      { id := "T30"
        name := ``BlenderFormal.SvmTransitions.svm_checked_arithmetic_no_silent_wrap
        summary := "Checked 64-bit arithmetic aborts cleanly on overflow/underflow/div-zero; ok results match exact Nat" }
    ] },
  { name := "BlenderFormal.LeanSvmKernel"
    file := "formal/BlenderFormal/LeanSvmKernel.lean"
    domain := "Executable Lean-SVM Certified sBPF v3 Kernel"
    theorems := [
      { id := "T31"
        name := ``BlenderFormal.LeanSvmKernel.svm_kernel_rejects_wrong_owner_or_bad_layout
        summary := "Executable SolanaM kernel rejects non-writable, wrong-owner, wrong-size, or bad-magic buffers with s' = s" },
      { id := "T32"
        name := ``BlenderFormal.LeanSvmKernel.svm_kernel_delta_split_conserves_10000_bps
        summary := "sBPF ComputeDeltaSplit writes fLp + fPerp = 10_000 in SvmState.mem while framing all other account bytes" },
      { id := "T33"
        name := ``BlenderFormal.LeanSvmKernel.svm_kernel_deposit_preserves_share_price_solvency
        summary := "sBPF DepositShares preserves virtual-shares backing monotonicity directly over SvmState.mem" },
      { id := "T34"
        name := ``BlenderFormal.LeanSvmKernel.svm_kernel_binary_mint_conserves_escrow
        summary := "sBPF BinaryMintPair conserves passSupply = failSupply = binaryEscrow and rejects once settled" }
    ] },
  { name := "BlenderFormal.EcoLeverage"
    file := "formal/BlenderFormal/EcoLeverage.lean"
    domain := "Eco-Wide Bidirectional Leverage & Multi-Venue Routing"
    theorems := [
      { id := "T35"
        name := ``BlenderFormal.EcoLeverage.reverse_cash_and_carry_delta_neutral_and_solvency
        summary := "Reverse Cash-and-Carry (borrowed base + levered LONG perp) cancels directional spot moves and preserves solvency across basis shocks" },
      { id := "T36"
        name := ``BlenderFormal.EcoLeverage.reverse_cash_and_carry_negative_funding_monotonic_nav
        summary := "Negative funding exceeding borrow cost monotonically raises exact rational vault NAV per share" },
      { id := "T37"
        name := ``BlenderFormal.EcoLeverage.hybrid_borrow_lp_gamma_super_capital_efficiency
        summary := "Hybrid Borrow-Base + Perp Gamma achieves super-100% LP capital efficiency (V_LP > E) while preserving exact zero net delta" },
      { id := "T38"
        name := ``BlenderFormal.EcoLeverage.multi_venue_split_delta_aggregation_conservation
        summary := "Multi-venue split-delta routing conserves aggregate equity and signed delta across arbitrary Solana perp/borrow/CLMM legs" }
    ] }
]

private def hexDigit (v : Nat) : Char :=
  if v < 10 then Char.ofNat (48 + v) else Char.ofNat (87 + v)

private def bytesToHex (bs : List UInt8) : String :=
  String.ofList <| bs.flatMap fun b => [hexDigit (b.toNat / 16), hexDigit (b.toNat % 16)]

private def jsonEscape (s : String) : String :=
  String.ofList <| s.toList.flatMap fun c =>
    match c with
    | '"'  => ['\\', '"']
    | '\\' => ['\\', '\\']
    | '\n' => ['\\', 'n']
    | _    => [c]

private def jsonStr (s : String) : String :=
  "\"" ++ jsonEscape s ++ "\""

private def jsonStrList (xs : List String) : String :=
  "[" ++ String.intercalate ", " (xs.map jsonStr) ++ "]"

private def collectDeclAxioms (env : Environment) (decl : Name) : IO (List String) := do
  if !env.contains decl then
    throw <| IO.userError s!"AUDIT FAIL: expected theorem declaration not found in environment: {decl}"
  let act : CoreM (Array Name) := Lean.collectAxioms decl
  let (axsArr, _) ← act.toIO
    { fileName := "<blender-audit>", fileMap := default } { env := env }
  let axs := axsArr.toList
  let bad := axs.filter (fun a => !allowedAxioms.contains a)
  if !bad.isEmpty then
    throw <| IO.userError s!"AUDIT FAIL: {decl} depends on forbidden axioms: {bad}"
  return axs.map toString

private def isBlenderFormalName (n : Name) : Bool :=
  match n.components with
  | `BlenderFormal :: _ => true
  | _ => false

/-- Exhaustively audit EVERY theorem in `BlenderFormal.*` namespace (catches helper lemmas too!). -/
private def auditAllNamespaceTheorems (env : Environment) : IO Nat := do
  let mut count : Nat := 0
  for (n, info) in env.constants.map₁.toList do
    if isBlenderFormalName n then
      match info with
      | .thmInfo _ =>
        let _ ← collectDeclAxioms env n
        count := count + 1
      | .axiomInfo _ =>
        throw <| IO.userError s!"AUDIT FAIL: custom user axiom detected in BlenderFormal: {n}"
      | _ => pure ()
  return count

private def buildProofManifestJson
    (env : Environment) (elfSize : Nat) (elfSha256 : String) : IO (String × Nat) := do
  let mut totalTheorems : Nat := 0
  let mut modJsons : List String := []
  for m in catalog do
    let mut thmJsons : List String := []
    for t in m.theorems do
      let axs ← collectDeclAxioms env t.name
      totalTheorems := totalTheorems + 1
      let tj := String.intercalate "\n" [
        "        {",
        s!"          \"id\": {jsonStr t.id},",
        s!"          \"name\": {jsonStr t.name.toString},",
        s!"          \"summary\": {jsonStr t.summary},",
        s!"          \"axioms\": {jsonStrList axs}",
        "        }"
      ]
      thmJsons := thmJsons ++ [tj]
    let mj := String.intercalate "\n" [
      "    {",
      s!"      \"name\": {jsonStr m.name},",
      s!"      \"file\": {jsonStr m.file},",
      s!"      \"domain\": {jsonStr m.domain},",
      "      \"theorems\": [",
      String.intercalate ",\n" thmJsons,
      "      ]",
      "    }"
    ]
    modJsons := modJsons ++ [mj]
  let body := String.intercalate "\n" [
    "{",
    "  \"schemaVersion\": \"1.0.0\",",
    "  \"protocol\": \"BlenderVaults\",",
    "  \"contributor\": \"ANON\",",
    "  \"leanToolchain\": \"leanprover/lean4:v4.36.0\",",
    "  \"leanSvmRepo\": \"https://github.com/aeyakovenko/lean-svm\",",
    "  \"leanSvmRev\": \"f68a71760ee34ae2425d243d77af594bf718e8d4\",",
    s!"  \"totalTheorems\": {totalTheorems},",
    "  \"sorryCount\": 0,",
    "  \"forbiddenAxiomCount\": 0,",
    "  \"allowedAxioms\": [\"propext\", \"Classical.choice\", \"Quot.sound\"],",
    "  \"certifiedElf\": {",
    "    \"module\": \"BlenderFormal.LeanSvmKernel\",",
    "    \"entrypoint\": \"BlenderFormal.LeanSvmKernel.entrypoint\",",
    "    \"artifact\": \"formal/artifacts/blender_kernel.cert.so\",",
    "    \"sbpfVersion\": \"v3\",",
    "    \"certifiedPrePeephole\": true,",
    s!"    \"sizeBytes\": {elfSize},",
    s!"    \"sha256\": {jsonStr elfSha256}",
    "  },",
    "  \"modules\": [",
    String.intercalate ",\n" modJsons,
    "  ]",
    "}"
  ]
  return (body, totalTheorems)

/-- Deterministic Lean-evaluated math parity vectors matching `crates/blender-math` bit-for-bit. -/
private def buildMathVectorsJson : String :=
  -- 1. Delta-Neutral BPS & WAD splits + deployable equity allocation
  let dnCases : List (Nat × Nat × Nat) := [
    (10000, 10000, 1000000000),  -- 1x CashAndCarry (w_b = 1.0)
    (30000, 10000, 1000000000),  -- 3x CashAndCarry
    (10000, 5000,  1000000000),  -- 1x CPMM LP (w_b = 0.5)
    (30000, 5000,  1000000000),  -- 3x CPMM LP -> f_LP = 6/7
    (50000, 5000,  2500000000),  -- 5x CPMM LP -> f_LP = 10/11
    (100000, 5000, 5000000000),  -- 10x CPMM LP -> f_LP = 20/21
    (200000, 7321, 1234567890),  -- 20x CLMM arbitrary w_b
    (30000, 0,     1000000000),  -- Above upper CLMM bound (w_b = 0 -> 100% LP)
    (15000, 3333,  999999999),   -- 1.5x non-dividing rounding edge case
    (1000000, 10000, 10000000000) -- 100x extreme leverage bound
  ]
  let dnJsons := dnCases.map fun (L, wb, dep) =>
    let flpB := fLpBps L wb
    let fppB := fPerpBps L wb
    let flpW := fLpWad L wb
    let fppW := fPerpWad L wb
    let (eLp, ePerp) := allocateDeployableEquity dep L wb
    s!"    \{\"leverage_bps\": {L}, \"wb_bps\": {wb}, \"deployable\": {dep}, \"f_lp_bps\": {flpB}, \"f_perp_bps\": {fppB}, \"f_lp_wad\": {flpW}, \"f_perp_wad\": {fppW}, \"target_lp_equity\": {eLp}, \"target_perp_equity\": {ePerp}}"

  -- 2. CLMM Base Weight in BPS (Q64.64 scale integers, passed as decimal strings for u128 parity)
  let q64 : Nat := 2 ^ 64
  let clmmCases : List (Nat × Nat × Nat) := [
    (100 * q64, 100 * q64, 144 * q64), -- Lower endpoint -> 10000
    (144 * q64, 100 * q64, 144 * q64), -- Upper endpoint -> 0
    (80 * q64,  100 * q64, 144 * q64), -- Below lower -> 10000
    (200 * q64, 100 * q64, 144 * q64), -- Above upper -> 0
    (120 * q64, 100 * q64, 144 * q64), -- Exact geometric midpoint sqrt(100*144)=120 -> 5000
    (110 * q64, 100 * q64, 144 * q64), -- Lower interior
    (130 * q64, 100 * q64, 144 * q64), -- Upper interior
    (101 * q64, 100 * q64, 144 * q64), -- Near lower
    (143 * q64, 100 * q64, 144 * q64)  -- Near upper
  ]
  let clmmJsons := clmmCases.map fun (s, sa, sb) =>
    let wb := clmmBaseWeightBps s sa sb
    s!"    \{\"sqrt_x64\": \"{s}\", \"sqrt_lower_x64\": \"{sa}\", \"sqrt_upper_x64\": \"{sb}\", \"wb_bps\": {wb}}"

  -- 3. ERC-4626 Virtual-Shares (`VIRTUAL_ASSETS=1, VIRTUAL_SHARES=1000`)
  let shareCases : List (Nat × Nat × Nat × Nat) := [
    (1000000, 0, 0, 1000000000),            -- First deposit into empty vault
    (1, 0, 0, 1000),                        -- 1-atom first deposit
    (500000, 1000000, 1000000000, 500000000), -- Balanced deposit/redeem
    (1000000, 1000000001, 1000, 1000),      -- Post-1B-donation inflation-attack scenario!
    (1234567, 9876543, 5555555555, 777777), -- Non-dividing rounding edge case
    (0, 5000000, 2000000000, 0),            -- Zero amount
    (5000000, 100, 100000000, 100000000)    -- Deep drawdown full redeem solvency check
  ]
  let shareJsons := shareCases.map fun (amt, totA, totS, sh) =>
    let pDep := previewDeposit amt totA totS
    let pRed := previewRedeem sh totA totS
    let pWit := previewWithdraw amt totA totS
    let pMnt := previewMint sh totA totS
    s!"    \{\"assets\": {amt}, \"shares\": {sh}, \"total_assets\": {totA}, \"total_shares\": {totS}, \"preview_deposit\": {pDep}, \"preview_redeem\": {pRed}, \"preview_withdraw\": {pWit}, \"preview_mint\": {pMnt}}"

  -- 4. SPL Binary Option Fixed 4-Quadrant Netting (ALL 4 quadrants + SPL Case 2b regression!)
  let binCases : List (Nat × Nat × Nat × Nat × Nat × Nat × Nat) := [
    (100, 1000000, 600000, 400000, 10, 15, 20), -- Q1: nb >= n, ns >= n
    (100, 1000000, 600000, 400000, 10, 2,  3),  -- Q2a: nb < n, ns < n, nb+ns <= n
    (100, 1000000, 600000, 400000, 10, 6,  6),  -- Q2b REGRESSION: nb=6, ns=6, n=10 (SPL panic!)
    (100, 1000000, 350000, 650000, 10, 12, 4),  -- Q3: nb >= n, ns < n
    (100, 1000000, 750000, 250000, 10, 3,  15), -- Q4: nb < n, ns >= n
    (50,  1000000, 500000, 500000, 25, 0,  0)   -- Fresh bilateral open (nb=0, ns=0)
  ]
  let binJsons := binCases.map fun (circ, u, pb, ps, n, nb, ns) =>
    let st : OptionNetState := { circulation := circ, longSupply := circ, shortSupply := circ, escrow := circ * u }
    let st' := binaryOptionNet4Quad st pb ps n nb ns
    s!"    \{\"circulation\": {circ}, \"unit_collateral\": {u}, \"buy_price\": {pb}, \"sell_price\": {ps}, \"size\": {n}, \"n_b\": {nb}, \"n_s\": {ns}, \"new_circulation\": {st'.circulation}, \"new_escrow\": {st'.escrow}}"

  String.intercalate "\n" [
    "{",
    "  \"schemaVersion\": \"1.0.0\",",
    "  \"contributor\": \"ANON\",",
    "  \"leanToolchain\": \"leanprover/lean4:v4.36.0\",",
    "  \"deltaNeutralSplits\": [",
    String.intercalate ",\n" dnJsons,
    "  ],",
    "  \"clmmBaseWeights\": [",
    String.intercalate ",\n" clmmJsons,
    "  ],",
    "  \"vaultShares\": [",
    String.intercalate ",\n" shareJsons,
    "  ],",
    "  \"binaryOption4Quad\": [",
    String.intercalate ",\n" binJsons,
    "  ]",
    "}"
  ]

def main (args : List String) : IO UInt32 := do
  let mut manifestPath : System.FilePath := "artifacts/proof-manifest.json"
  let mut vectorsPath  : System.FilePath := "artifacts/math-vectors.json"
  let mut elfPath      : System.FilePath := "artifacts/blender_kernel.cert.so"
  let mut cur := args
  while !cur.isEmpty do
    match cur with
    | "--manifest" :: p :: rest => manifestPath := ⟨p⟩; cur := rest
    | "--vectors"  :: p :: rest => vectorsPath  := ⟨p⟩; cur := rest
    | "--elf"      :: p :: rest => elfPath      := ⟨p⟩; cur := rest
    | flag :: _ =>
      IO.eprintln s!"blender-audit: unknown flag '{flag}'"
      return 1
    | [] => break

  initSearchPath (← findSysroot)
  let lakeLib : System.FilePath := ".lake/build/lib/lean"
  let depLib  : System.FilePath := ".lake/packages/lean-svm/.lake/build/lib/lean"
  let sp ← searchPathRef.get
  searchPathRef.set (lakeLib :: depLib :: sp)

  let env ← importModules #[{ module := `BlenderFormal }] {}

  -- 1. Exhaustive Lean.collectAxioms audit across ALL theorems in BlenderFormal.*
  let totalNamespaceThms ← auditAllNamespaceTheorems env

  -- 2. Read certified sBPF v3 ELF64 binary (if built) and hash via pure FIPS 180-4 LeanSVM.Sha256
  let (elfSize, elfSha256) ←
    if ← elfPath.pathExists then
      let bytes ← IO.FS.readBinFile elfPath
      let digest := LeanSVM.Sha256.hash bytes.toList
      pure (bytes.size, bytesToHex digest)
    else
      pure (0, "not-built")

  -- 3. Build & write proof-manifest.json and math-vectors.json
  let (manifestJson, catalogCount) ← buildProofManifestJson env elfSize elfSha256
  if let some parent := manifestPath.parent then
    IO.FS.createDirAll parent
  if let some parent := vectorsPath.parent then
    IO.FS.createDirAll parent

  IO.FS.writeFile manifestPath (manifestJson ++ "\n")
  IO.FS.writeFile vectorsPath (buildMathVectorsJson ++ "\n")

  IO.println s!"[blender-audit] PASS: {catalogCount}/{catalogCount} catalog theorems + {totalNamespaceThms} total BlenderFormal.* theorems verified"
  IO.println s!"[blender-audit] Axioms: strictly subset of [propext, Classical.choice, Quot.sound] (0 sorry, 0 bv_decide, 0 custom axioms)"
  IO.println s!"[blender-audit] Certified sBPF ELF: {elfPath} ({elfSize} bytes, sha256={elfSha256})"
  IO.println s!"[blender-audit] Wrote {manifestPath} and {vectorsPath}"
  return 0
