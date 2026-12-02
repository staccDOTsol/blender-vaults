/-
  BlenderFormal
  Root barrel importing all 8 machine-checked Lean 4.36.0 + Lean-SVM verification modules
  for BlenderVaults (38 theorems: T1–T34 core + T35–T38 eco-wide leverage, 0 `sorry`,
  strictly `[propext, Classical.choice, Quot.sound]`).

  Contributor: ANON.
-/
import BlenderFormal.MathCore
import BlenderFormal.DeltaNeutral
import BlenderFormal.ClmmRebalance
import BlenderFormal.CashAndCarry
import BlenderFormal.VaultShares
import BlenderFormal.BinaryMarkets
import BlenderFormal.SvmTransitions
import BlenderFormal.LeanSvmKernel
import BlenderFormal.EcoLeverage

namespace BlenderFormal

def formalVersion : String := "blender-vaults-v1.0-lean-svm"

end BlenderFormal
