import { PublicKey } from "@solana/web3.js";
import {
  BLENDER_BINARY_PROGRAM_ID,
  BLENDER_KERNEL_PROGRAM_ID,
  BLENDER_VAULTS_PROGRAM_ID,
  BLENDER_VENUE_PROGRAM_ID,
} from "./constants.js";
import { u64ToLeBytes, utf8Bytes } from "./crypto.js";

export type PdaResult = readonly [PublicKey, number];

// ============================================================================
// Program 1: blender_venue PDAs (docs/architecture.md §5.1)
// ============================================================================

export function findVenueMarketPda(
  baseMint: PublicKey,
  quoteMint: PublicKey,
  programId: PublicKey = BLENDER_VENUE_PROGRAM_ID,
): PdaResult {
  return PublicKey.findProgramAddressSync(
    [utf8Bytes("venue_market"), baseMint.toBytes(), quoteMint.toBytes()],
    programId,
  );
}

export function findVenueBaseVaultPda(
  venueMarket: PublicKey,
  programId: PublicKey = BLENDER_VENUE_PROGRAM_ID,
): PdaResult {
  return PublicKey.findProgramAddressSync(
    [utf8Bytes("venue_base_vault"), venueMarket.toBytes()],
    programId,
  );
}

export function findVenueQuoteVaultPda(
  venueMarket: PublicKey,
  programId: PublicKey = BLENDER_VENUE_PROGRAM_ID,
): PdaResult {
  return PublicKey.findProgramAddressSync(
    [utf8Bytes("venue_quote_vault"), venueMarket.toBytes()],
    programId,
  );
}

export function findVenuePerpVaultPda(
  venueMarket: PublicKey,
  programId: PublicKey = BLENDER_VENUE_PROGRAM_ID,
): PdaResult {
  return PublicKey.findProgramAddressSync(
    [utf8Bytes("venue_perp_vault"), venueMarket.toBytes()],
    programId,
  );
}

export function findPerpPositionPda(
  venueMarket: PublicKey,
  owner: PublicKey,
  programId: PublicKey = BLENDER_VENUE_PROGRAM_ID,
): PdaResult {
  return PublicKey.findProgramAddressSync(
    [utf8Bytes("perp_pos"), venueMarket.toBytes(), owner.toBytes()],
    programId,
  );
}

export function findLpPositionPda(
  venueMarket: PublicKey,
  owner: PublicKey,
  programId: PublicKey = BLENDER_VENUE_PROGRAM_ID,
): PdaResult {
  return PublicKey.findProgramAddressSync(
    [utf8Bytes("lp_pos"), venueMarket.toBytes(), owner.toBytes()],
    programId,
  );
}

export function deriveVenueMarketAddresses(
  baseMint: PublicKey,
  quoteMint: PublicKey,
  programId: PublicKey = BLENDER_VENUE_PROGRAM_ID,
) {
  const [venueMarket, bump] = findVenueMarketPda(baseMint, quoteMint, programId);
  const [baseVault, baseVaultBump] = findVenueBaseVaultPda(venueMarket, programId);
  const [quoteVault, quoteVaultBump] = findVenueQuoteVaultPda(venueMarket, programId);
  const [perpVault, perpVaultBump] = findVenuePerpVaultPda(venueMarket, programId);
  return {
    venueMarket,
    bump,
    baseVault,
    baseVaultBump,
    quoteVault,
    quoteVaultBump,
    perpVault,
    perpVaultBump,
  };
}

// ============================================================================
// Program 2: blender_binary PDAs (docs/architecture.md §5.2)
// ============================================================================

export function findBinaryMarketPda(
  marketId: bigint | number,
  programId: PublicKey = BLENDER_BINARY_PROGRAM_ID,
): PdaResult {
  return PublicKey.findProgramAddressSync(
    [utf8Bytes("binary_market"), u64ToLeBytes(marketId)],
    programId,
  );
}

export function findBinaryEscrowPda(
  binaryMarket: PublicKey,
  programId: PublicKey = BLENDER_BINARY_PROGRAM_ID,
): PdaResult {
  return PublicKey.findProgramAddressSync(
    [utf8Bytes("binary_escrow"), binaryMarket.toBytes()],
    programId,
  );
}

export function findBinaryPassMintPda(
  binaryMarket: PublicKey,
  programId: PublicKey = BLENDER_BINARY_PROGRAM_ID,
): PdaResult {
  return PublicKey.findProgramAddressSync(
    [utf8Bytes("binary_pass"), binaryMarket.toBytes()],
    programId,
  );
}

export function findBinaryFailMintPda(
  binaryMarket: PublicKey,
  programId: PublicKey = BLENDER_BINARY_PROGRAM_ID,
): PdaResult {
  return PublicKey.findProgramAddressSync(
    [utf8Bytes("binary_fail"), binaryMarket.toBytes()],
    programId,
  );
}

export function findBinaryAmmPassVaultPda(
  binaryMarket: PublicKey,
  programId: PublicKey = BLENDER_BINARY_PROGRAM_ID,
): PdaResult {
  return PublicKey.findProgramAddressSync(
    [utf8Bytes("binary_amm_pass"), binaryMarket.toBytes()],
    programId,
  );
}

export function findBinaryAmmFailVaultPda(
  binaryMarket: PublicKey,
  programId: PublicKey = BLENDER_BINARY_PROGRAM_ID,
): PdaResult {
  return PublicKey.findProgramAddressSync(
    [utf8Bytes("binary_amm_fail"), binaryMarket.toBytes()],
    programId,
  );
}

export function deriveBinaryMarketAddresses(
  marketId: bigint | number,
  programId: PublicKey = BLENDER_BINARY_PROGRAM_ID,
) {
  const [binaryMarket, bump] = findBinaryMarketPda(marketId, programId);
  const [collateralEscrow, escrowBump] = findBinaryEscrowPda(binaryMarket, programId);
  const [passMint, passMintBump] = findBinaryPassMintPda(binaryMarket, programId);
  const [failMint, failMintBump] = findBinaryFailMintPda(binaryMarket, programId);
  const [ammPassVault, ammPassVaultBump] = findBinaryAmmPassVaultPda(binaryMarket, programId);
  const [ammFailVault, ammFailVaultBump] = findBinaryAmmFailVaultPda(binaryMarket, programId);
  return {
    binaryMarket,
    bump,
    collateralEscrow,
    escrowBump,
    passMint,
    passMintBump,
    failMint,
    failMintBump,
    ammPassVault,
    ammPassVaultBump,
    ammFailVault,
    ammFailVaultBump,
  };
}

// ============================================================================
// Program 3: blender_vaults PDAs (docs/architecture.md §5.3)
// ============================================================================

export function findShortPoolPda(
  quoteMint: PublicKey,
  baseMint: PublicKey,
  poolId: bigint | number,
  programId: PublicKey = BLENDER_VAULTS_PROGRAM_ID,
): PdaResult {
  return PublicKey.findProgramAddressSync(
    [
      utf8Bytes("short_pool"),
      quoteMint.toBytes(),
      baseMint.toBytes(),
      u64ToLeBytes(poolId),
    ],
    programId,
  );
}

export function findShortShareMintPda(
  shortPool: PublicKey,
  programId: PublicKey = BLENDER_VAULTS_PROGRAM_ID,
): PdaResult {
  return PublicKey.findProgramAddressSync(
    [utf8Bytes("short_mint"), shortPool.toBytes()],
    programId,
  );
}

export function findShortQuoteVaultPda(
  shortPool: PublicKey,
  programId: PublicKey = BLENDER_VAULTS_PROGRAM_ID,
): PdaResult {
  return PublicKey.findProgramAddressSync(
    [utf8Bytes("short_qvault"), shortPool.toBytes()],
    programId,
  );
}

export function deriveShortPoolAddresses(
  quoteMint: PublicKey,
  baseMint: PublicKey,
  poolId: bigint | number,
  programId: PublicKey = BLENDER_VAULTS_PROGRAM_ID,
) {
  const [shortPool, bump] = findShortPoolPda(quoteMint, baseMint, poolId, programId);
  const [shortShareMint, mintBump] = findShortShareMintPda(shortPool, programId);
  const [quoteVault, quoteVaultBump] = findShortQuoteVaultPda(shortPool, programId);
  return {
    shortPool,
    bump,
    shortShareMint,
    mintBump,
    quoteVault,
    quoteVaultBump,
  };
}

export function findBlenderVaultPda(
  quoteMint: PublicKey,
  baseMint: PublicKey,
  vaultId: bigint | number,
  programId: PublicKey = BLENDER_VAULTS_PROGRAM_ID,
): PdaResult {
  return PublicKey.findProgramAddressSync(
    [
      utf8Bytes("vault"),
      quoteMint.toBytes(),
      baseMint.toBytes(),
      u64ToLeBytes(vaultId),
    ],
    programId,
  );
}

export function findVaultShareMintPda(
  vault: PublicKey,
  programId: PublicKey = BLENDER_VAULTS_PROGRAM_ID,
): PdaResult {
  return PublicKey.findProgramAddressSync(
    [utf8Bytes("vault_mint"), vault.toBytes()],
    programId,
  );
}

export function findVaultQuoteVaultPda(
  vault: PublicKey,
  programId: PublicKey = BLENDER_VAULTS_PROGRAM_ID,
): PdaResult {
  return PublicKey.findProgramAddressSync(
    [utf8Bytes("vault_qvault"), vault.toBytes()],
    programId,
  );
}

export function findVaultBaseVaultPda(
  vault: PublicKey,
  programId: PublicKey = BLENDER_VAULTS_PROGRAM_ID,
): PdaResult {
  return PublicKey.findProgramAddressSync(
    [utf8Bytes("vault_bvault"), vault.toBytes()],
    programId,
  );
}

export function findVaultShortReceiptVaultPda(
  vault: PublicKey,
  programId: PublicKey = BLENDER_VAULTS_PROGRAM_ID,
): PdaResult {
  return PublicKey.findProgramAddressSync(
    [utf8Bytes("vault_short_rcpt"), vault.toBytes()],
    programId,
  );
}

export function findVaultHedgeTokenVaultPda(
  vault: PublicKey,
  activeHedgeMarket: PublicKey,
  programId: PublicKey = BLENDER_VAULTS_PROGRAM_ID,
): PdaResult {
  return PublicKey.findProgramAddressSync(
    [utf8Bytes("vault_hedge"), vault.toBytes(), activeHedgeMarket.toBytes()],
    programId,
  );
}

export function deriveVaultAddresses(
  quoteMint: PublicKey,
  baseMint: PublicKey,
  vaultId: bigint | number,
  activeHedgeMarket?: PublicKey,
  programId: PublicKey = BLENDER_VAULTS_PROGRAM_ID,
) {
  const [vault, bump] = findBlenderVaultPda(quoteMint, baseMint, vaultId, programId);
  const [shareMint, shareMintBump] = findVaultShareMintPda(vault, programId);
  const [quoteVault, quoteVaultBump] = findVaultQuoteVaultPda(vault, programId);
  const [baseVault, baseVaultBump] = findVaultBaseVaultPda(vault, programId);
  const [shortReceiptVault, shortReceiptVaultBump] = findVaultShortReceiptVaultPda(
    vault,
    programId,
  );
  const hedgeTuple = activeHedgeMarket
    ? findVaultHedgeTokenVaultPda(vault, activeHedgeMarket, programId)
    : null;
  return {
    vault,
    bump,
    shareMint,
    shareMintBump,
    quoteVault,
    quoteVaultBump,
    baseVault,
    baseVaultBump,
    shortReceiptVault,
    shortReceiptVaultBump,
    hedgeTokenVault: hedgeTuple ? hedgeTuple[0] : null,
    hedgeTokenVaultBump: hedgeTuple ? hedgeTuple[1] : null,
  };
}

// ============================================================================
// Program 4: blender_kernel.cert.so (Lean-SVM Certified sBPF v3)
// ============================================================================

export function findKernelGuardStatePda(
  authority: PublicKey,
  programId: PublicKey = BLENDER_KERNEL_PROGRAM_ID,
): PdaResult {
  return PublicKey.findProgramAddressSync(
    [utf8Bytes("blender_guard"), authority.toBytes()],
    programId,
  );
}

// ============================================================================
// Additive: Tokenized Levered LONG Pool (bLONG-Lx) PDAs (Same 400B layout)
// Permissionless for ANY quoteMint & ANY baseMint!
// ============================================================================

export function findLongPoolPda(
  quoteMint: PublicKey,
  baseMint: PublicKey,
  poolId: bigint | number,
  programId: PublicKey = BLENDER_VAULTS_PROGRAM_ID,
): PdaResult {
  return PublicKey.findProgramAddressSync(
    [
      utf8Bytes("long_pool"),
      quoteMint.toBytes(),
      baseMint.toBytes(),
      u64ToLeBytes(poolId),
    ],
    programId,
  );
}

export function findLongShareMintPda(
  longPool: PublicKey,
  programId: PublicKey = BLENDER_VAULTS_PROGRAM_ID,
): PdaResult {
  return PublicKey.findProgramAddressSync(
    [utf8Bytes("long_mint"), longPool.toBytes()],
    programId,
  );
}

export function findLongQuoteVaultPda(
  longPool: PublicKey,
  programId: PublicKey = BLENDER_VAULTS_PROGRAM_ID,
): PdaResult {
  return PublicKey.findProgramAddressSync(
    [utf8Bytes("long_qvault"), longPool.toBytes()],
    programId,
  );
}

export function deriveLongPoolAddresses(
  quoteMint: PublicKey,
  baseMint: PublicKey,
  poolId: bigint | number,
  programId: PublicKey = BLENDER_VAULTS_PROGRAM_ID,
) {
  const [longPool, bump] = findLongPoolPda(quoteMint, baseMint, poolId, programId);
  const [longShareMint, mintBump] = findLongShareMintPda(longPool, programId);
  const [quoteVault, quoteVaultBump] = findLongQuoteVaultPda(longPool, programId);
  return {
    longPool,
    bump,
    longShareMint,
    mintBump,
    quoteVault,
    quoteVaultBump,
  };
}

// ============================================================================
// Additive: Permissionless Any-Mint Lending Banks (VenueBank on blender_venue)
// ============================================================================

export function findVenueBankPda(
  mint: PublicKey,
  programId: PublicKey = BLENDER_VENUE_PROGRAM_ID,
): PdaResult {
  return PublicKey.findProgramAddressSync(
    [utf8Bytes("venue_bank"), mint.toBytes()],
    programId,
  );
}

export function findVenueBankVaultPda(
  venueBank: PublicKey,
  programId: PublicKey = BLENDER_VENUE_PROGRAM_ID,
): PdaResult {
  return PublicKey.findProgramAddressSync(
    [utf8Bytes("venue_bank_vault"), venueBank.toBytes()],
    programId,
  );
}

export function findBankPositionPda(
  venueBank: PublicKey,
  owner: PublicKey,
  programId: PublicKey = BLENDER_VENUE_PROGRAM_ID,
): PdaResult {
  return PublicKey.findProgramAddressSync(
    [utf8Bytes("bank_pos"), venueBank.toBytes(), owner.toBytes()],
    programId,
  );
}

export function deriveVenueBankAddresses(
  mint: PublicKey,
  programId: PublicKey = BLENDER_VENUE_PROGRAM_ID,
) {
  const [venueBank, bump] = findVenueBankPda(mint, programId);
  const [bankVault, bankVaultBump] = findVenueBankVaultPda(venueBank, programId);
  return {
    venueBank,
    bump,
    bankVault,
    bankVaultBump,
  };
}
