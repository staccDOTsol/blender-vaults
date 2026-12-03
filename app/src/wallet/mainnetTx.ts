import {
  ComputeBudgetProgram,
  Connection,
  PublicKey,
  Transaction,
  TransactionInstruction,
} from '@solana/web3.js';
import {
  createAssociatedTokenAccountIdempotentInstruction,
  getAssociatedTokenAddressSync,
} from '@solana/spl-token';
import type { Wallet, WalletAccount } from '@wallet-standard/base';
import {
  decodeMainnetError,
  MAINNET_ACCOUNTS,
  MAINNET_PROGRAMS,
  type ActionKind,
} from '../mainnet/config';

const BLENDER_VAULTS_PID = new PublicKey(MAINNET_PROGRAMS.blenderVaults);
const BLENDER_VENUE_PID = new PublicKey(MAINNET_PROGRAMS.blenderVenue);
const BLENDER_BINARY_PID = new PublicKey(MAINNET_PROGRAMS.blenderBinary);
const TOKEN_PROGRAM_ID = new PublicKey(MAINNET_PROGRAMS.splToken);
const TOKEN_2022_PROGRAM_ID = new PublicKey(MAINNET_PROGRAMS.token2022);
const USDC_MINT = new PublicKey(MAINNET_PROGRAMS.mainnetUsdc);
const TOROSOL_MINT = new PublicKey(MAINNET_PROGRAMS.toroSol);

function encodeDiscOnly(disc: number): Buffer {
  const buf = Buffer.alloc(1);
  buf[0] = disc;
  return buf;
}

function encodeU64Pair(disc: number, a: bigint, b: bigint): Buffer {
  const buf = Buffer.alloc(17);
  buf[0] = disc;
  buf.writeBigUInt64LE(a, 1);
  buf.writeBigUInt64LE(b, 9);
  return buf;
}

function encodeBuyOutcomeAmm(collateralIn: bigint, buyPass: boolean, minOut: bigint): Buffer {
  const buf = Buffer.alloc(18);
  buf[0] = 5;
  buf.writeBigUInt64LE(collateralIn, 1);
  buf[9] = buyPass ? 1 : 0;
  buf.writeBigUInt64LE(minOut, 10);
  return buf;
}

function encodeBase58(bytes: Uint8Array): string {
  const ALPHABET = '123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz';
  if (bytes.length === 0) return '';
  const digits = [0];
  for (let i = 0; i < bytes.length; i++) {
    let carry = bytes[i];
    for (let j = 0; j < digits.length; j++) {
      carry += digits[j] << 8;
      digits[j] = carry % 58;
      carry = (carry / 58) | 0;
    }
    while (carry > 0) {
      digits.push(carry % 58);
      carry = (carry / 58) | 0;
    }
  }
  let out = '';
  for (let i = 0; i < bytes.length && bytes[i] === 0; i++) out += '1';
  for (let i = digits.length - 1; i >= 0; i--) out += ALPHABET[digits[i]];
  return out;
}

async function preflightCheck(
  connection: Connection,
  tx: Transaction,
  action: ActionKind,
): Promise<void> {
  const sim = await connection.simulateTransaction(tx);
  if (sim.value.err) {
    throw new Error(decodeMainnetError(sim.value.err, sim.value.logs ?? undefined, action));
  }
}

export async function buildMainnetVaultDepositTx(params: {
  owner: PublicKey;
  connection: Connection;
  quoteInAtoms: bigint;
  minSharesOutAtoms: bigint;
}): Promise<Transaction> {
  const vault = new PublicKey(MAINNET_ACCOUNTS.blenderVault);
  const shareMint = new PublicKey(MAINNET_ACCOUNTS.vaultShareMint);
  const quoteVault = new PublicKey(MAINNET_ACCOUNTS.vaultQuoteVault);
  const baseVault = new PublicKey(MAINNET_ACCOUNTS.vaultBaseVault);
  const venueMarket = new PublicKey(MAINNET_ACCOUNTS.venueMarket);
  const perpPosition = new PublicKey(MAINNET_ACCOUNTS.vaultPerpPosition);
  const lpPosition = new PublicKey(MAINNET_ACCOUNTS.vaultLpPosition);
  const shortPool = new PublicKey(MAINNET_ACCOUNTS.shortPool);
  const shortReceiptVault = new PublicKey(MAINNET_ACCOUNTS.vaultShortReceiptVault);

  const depositorQuoteAta = getAssociatedTokenAddressSync(USDC_MINT, params.owner, false, TOKEN_PROGRAM_ID);
  const depositorShareAta = getAssociatedTokenAddressSync(shareMint, params.owner, false, TOKEN_2022_PROGRAM_ID);

  const createShareAtaIx = createAssociatedTokenAccountIdempotentInstruction(
    params.owner,
    depositorShareAta,
    params.owner,
    shareMint,
    TOKEN_2022_PROGRAM_ID,
  );

  const depositIx = new TransactionInstruction({
    programId: BLENDER_VAULTS_PID,
    keys: [
      { pubkey: params.owner, isSigner: true, isWritable: false },
      { pubkey: vault, isSigner: false, isWritable: true },
      { pubkey: shareMint, isSigner: false, isWritable: true },
      { pubkey: quoteVault, isSigner: false, isWritable: true },
      { pubkey: baseVault, isSigner: false, isWritable: false },
      { pubkey: USDC_MINT, isSigner: false, isWritable: false },
      { pubkey: depositorQuoteAta, isSigner: false, isWritable: true },
      { pubkey: depositorShareAta, isSigner: false, isWritable: true },
      { pubkey: venueMarket, isSigner: false, isWritable: false },
      { pubkey: perpPosition, isSigner: false, isWritable: false },
      { pubkey: lpPosition, isSigner: false, isWritable: false },
      { pubkey: shortPool, isSigner: false, isWritable: false },
      { pubkey: shortReceiptVault, isSigner: false, isWritable: false },
      { pubkey: TOKEN_PROGRAM_ID, isSigner: false, isWritable: false },
      { pubkey: TOKEN_2022_PROGRAM_ID, isSigner: false, isWritable: false },
    ],
    data: encodeU64Pair(5, params.quoteInAtoms, params.minSharesOutAtoms),
  });

  const { blockhash } = await params.connection.getLatestBlockhash('confirmed');
  const tx = new Transaction().add(
    ComputeBudgetProgram.setComputeUnitLimit({ units: 200_000 }),
    ComputeBudgetProgram.setComputeUnitPrice({ microLamports: 15_000 }),
    createShareAtaIx,
    depositIx,
  );
  tx.recentBlockhash = blockhash;
  tx.feePayer = params.owner;
  return tx;
}

export async function buildMainnetVaultWithdrawTx(params: {
  owner: PublicKey;
  connection: Connection;
  sharesInAtoms: bigint;
  minQuoteOutAtoms: bigint;
}): Promise<Transaction> {
  const vault = new PublicKey(MAINNET_ACCOUNTS.blenderVault);
  const shareMint = new PublicKey(MAINNET_ACCOUNTS.vaultShareMint);
  const quoteVault = new PublicKey(MAINNET_ACCOUNTS.vaultQuoteVault);
  const baseVault = new PublicKey(MAINNET_ACCOUNTS.vaultBaseVault);
  const venueMarket = new PublicKey(MAINNET_ACCOUNTS.venueMarket);
  const venueBaseVault = new PublicKey(MAINNET_ACCOUNTS.venueBaseVault);
  const venueQuoteVault = new PublicKey(MAINNET_ACCOUNTS.venueQuoteVault);
  const venuePerpVault = new PublicKey(MAINNET_ACCOUNTS.venuePerpVault);
  const perpPosition = new PublicKey(MAINNET_ACCOUNTS.vaultPerpPosition);
  const lpPosition = new PublicKey(MAINNET_ACCOUNTS.vaultLpPosition);
  const shortPool = new PublicKey(MAINNET_ACCOUNTS.shortPool);
  const shortShareMint = new PublicKey(MAINNET_ACCOUNTS.shortShareMint);
  const shortQuoteVault = new PublicKey(MAINNET_ACCOUNTS.shortQuoteVault);
  const shortPerpPosition = new PublicKey(MAINNET_ACCOUNTS.shortPerpPosition);
  const shortReceiptVault = new PublicKey(MAINNET_ACCOUNTS.vaultShortReceiptVault);

  const withdrawerQuoteAta = getAssociatedTokenAddressSync(USDC_MINT, params.owner, false, TOKEN_PROGRAM_ID);
  const withdrawerShareAta = getAssociatedTokenAddressSync(shareMint, params.owner, false, TOKEN_2022_PROGRAM_ID);

  const createQuoteAtaIx = createAssociatedTokenAccountIdempotentInstruction(
    params.owner,
    withdrawerQuoteAta,
    params.owner,
    USDC_MINT,
    TOKEN_PROGRAM_ID,
  );

  const withdrawIx = new TransactionInstruction({
    programId: BLENDER_VAULTS_PID,
    keys: [
      { pubkey: params.owner, isSigner: true, isWritable: false },
      { pubkey: vault, isSigner: false, isWritable: true },
      { pubkey: shareMint, isSigner: false, isWritable: true },
      { pubkey: quoteVault, isSigner: false, isWritable: true },
      { pubkey: baseVault, isSigner: false, isWritable: true },
      { pubkey: USDC_MINT, isSigner: false, isWritable: false },
      { pubkey: TOROSOL_MINT, isSigner: false, isWritable: false },
      { pubkey: withdrawerQuoteAta, isSigner: false, isWritable: true },
      { pubkey: withdrawerShareAta, isSigner: false, isWritable: true },
      { pubkey: venueMarket, isSigner: false, isWritable: true },
      { pubkey: venueBaseVault, isSigner: false, isWritable: true },
      { pubkey: venueQuoteVault, isSigner: false, isWritable: true },
      { pubkey: venuePerpVault, isSigner: false, isWritable: true },
      { pubkey: perpPosition, isSigner: false, isWritable: true },
      { pubkey: lpPosition, isSigner: false, isWritable: true },
      { pubkey: shortPool, isSigner: false, isWritable: true },
      { pubkey: shortShareMint, isSigner: false, isWritable: true },
      { pubkey: shortQuoteVault, isSigner: false, isWritable: true },
      { pubkey: shortPerpPosition, isSigner: false, isWritable: true },
      { pubkey: shortReceiptVault, isSigner: false, isWritable: true },
      { pubkey: BLENDER_VENUE_PID, isSigner: false, isWritable: false },
      { pubkey: TOKEN_PROGRAM_ID, isSigner: false, isWritable: false },
      { pubkey: TOKEN_2022_PROGRAM_ID, isSigner: false, isWritable: false },
      { pubkey: TOKEN_2022_PROGRAM_ID, isSigner: false, isWritable: false },
    ],
    data: encodeU64Pair(6, params.sharesInAtoms, params.minQuoteOutAtoms),
  });

  const { blockhash } = await params.connection.getLatestBlockhash('confirmed');
  const tx = new Transaction().add(
    ComputeBudgetProgram.setComputeUnitLimit({ units: 260_000 }),
    ComputeBudgetProgram.setComputeUnitPrice({ microLamports: 15_000 }),
    createQuoteAtaIx,
    withdrawIx,
  );
  tx.recentBlockhash = blockhash;
  tx.feePayer = params.owner;
  return tx;
}

export async function buildMainnetCrankRebalanceTx(params: {
  keeper: PublicKey;
  connection: Connection;
}): Promise<Transaction> {
  const keeperQuoteAta = getAssociatedTokenAddressSync(USDC_MINT, params.keeper, false, TOKEN_PROGRAM_ID);
  const createQuoteAtaIx = createAssociatedTokenAccountIdempotentInstruction(
    params.keeper,
    keeperQuoteAta,
    params.keeper,
    USDC_MINT,
    TOKEN_PROGRAM_ID,
  );

  const crankIx = new TransactionInstruction({
    programId: BLENDER_VAULTS_PID,
    keys: [
      { pubkey: params.keeper, isSigner: true, isWritable: false },
      { pubkey: keeperQuoteAta, isSigner: false, isWritable: true },
      { pubkey: new PublicKey(MAINNET_ACCOUNTS.blenderVault), isSigner: false, isWritable: true },
      { pubkey: new PublicKey(MAINNET_ACCOUNTS.vaultQuoteVault), isSigner: false, isWritable: true },
      { pubkey: new PublicKey(MAINNET_ACCOUNTS.vaultBaseVault), isSigner: false, isWritable: true },
      { pubkey: USDC_MINT, isSigner: false, isWritable: false },
      { pubkey: TOROSOL_MINT, isSigner: false, isWritable: false },
      { pubkey: new PublicKey(MAINNET_ACCOUNTS.venueMarket), isSigner: false, isWritable: true },
      { pubkey: new PublicKey(MAINNET_ACCOUNTS.venueBaseVault), isSigner: false, isWritable: true },
      { pubkey: new PublicKey(MAINNET_ACCOUNTS.venueQuoteVault), isSigner: false, isWritable: true },
      { pubkey: new PublicKey(MAINNET_ACCOUNTS.venuePerpVault), isSigner: false, isWritable: true },
      { pubkey: new PublicKey(MAINNET_ACCOUNTS.vaultPerpPosition), isSigner: false, isWritable: true },
      { pubkey: new PublicKey(MAINNET_ACCOUNTS.vaultLpPosition), isSigner: false, isWritable: true },
      { pubkey: new PublicKey(MAINNET_ACCOUNTS.shortPool), isSigner: false, isWritable: true },
      { pubkey: new PublicKey(MAINNET_ACCOUNTS.shortShareMint), isSigner: false, isWritable: true },
      { pubkey: new PublicKey(MAINNET_ACCOUNTS.shortQuoteVault), isSigner: false, isWritable: true },
      { pubkey: new PublicKey(MAINNET_ACCOUNTS.shortPerpPosition), isSigner: false, isWritable: true },
      { pubkey: new PublicKey(MAINNET_ACCOUNTS.vaultShortReceiptVault), isSigner: false, isWritable: true },
      { pubkey: BLENDER_VENUE_PID, isSigner: false, isWritable: false },
      { pubkey: TOKEN_PROGRAM_ID, isSigner: false, isWritable: false },
      { pubkey: TOKEN_2022_PROGRAM_ID, isSigner: false, isWritable: false },
      { pubkey: TOKEN_2022_PROGRAM_ID, isSigner: false, isWritable: false },
    ],
    data: encodeDiscOnly(7),
  });

  const { blockhash } = await params.connection.getLatestBlockhash('confirmed');
  const tx = new Transaction().add(
    ComputeBudgetProgram.setComputeUnitLimit({ units: 400_000 }),
    ComputeBudgetProgram.setComputeUnitPrice({ microLamports: 15_000 }),
    createQuoteAtaIx,
    crankIx,
  );
  tx.recentBlockhash = blockhash;
  tx.feePayer = params.keeper;
  return tx;
}

export async function buildMainnetMintShortTx(params: {
  owner: PublicKey;
  connection: Connection;
  quoteInAtoms: bigint;
  minSharesOutAtoms: bigint;
}): Promise<Transaction> {
  const shortPool = new PublicKey(MAINNET_ACCOUNTS.shortPool);
  const shortShareMint = new PublicKey(MAINNET_ACCOUNTS.shortShareMint);
  const shortQuoteVault = new PublicKey(MAINNET_ACCOUNTS.shortQuoteVault);
  const venueMarket = new PublicKey(MAINNET_ACCOUNTS.venueMarket);
  const shortPerpPosition = new PublicKey(MAINNET_ACCOUNTS.shortPerpPosition);
  const venuePerpVault = new PublicKey(MAINNET_ACCOUNTS.venuePerpVault);

  const depositorQuoteAta = getAssociatedTokenAddressSync(USDC_MINT, params.owner, false, TOKEN_PROGRAM_ID);
  const depositorShortAta = getAssociatedTokenAddressSync(shortShareMint, params.owner, false, TOKEN_2022_PROGRAM_ID);

  const createShortAtaIx = createAssociatedTokenAccountIdempotentInstruction(
    params.owner,
    depositorShortAta,
    params.owner,
    shortShareMint,
    TOKEN_2022_PROGRAM_ID,
  );

  const mintShortIx = new TransactionInstruction({
    programId: BLENDER_VAULTS_PID,
    keys: [
      { pubkey: params.owner, isSigner: true, isWritable: false },
      { pubkey: shortPool, isSigner: false, isWritable: true },
      { pubkey: shortShareMint, isSigner: false, isWritable: true },
      { pubkey: shortQuoteVault, isSigner: false, isWritable: true },
      { pubkey: USDC_MINT, isSigner: false, isWritable: false },
      { pubkey: depositorQuoteAta, isSigner: false, isWritable: true },
      { pubkey: depositorShortAta, isSigner: false, isWritable: true },
      { pubkey: venueMarket, isSigner: false, isWritable: true },
      { pubkey: shortPerpPosition, isSigner: false, isWritable: true },
      { pubkey: venuePerpVault, isSigner: false, isWritable: true },
      { pubkey: BLENDER_VENUE_PID, isSigner: false, isWritable: false },
      { pubkey: TOKEN_PROGRAM_ID, isSigner: false, isWritable: false },
      { pubkey: TOKEN_2022_PROGRAM_ID, isSigner: false, isWritable: false },
    ],
    data: encodeU64Pair(1, params.quoteInAtoms, params.minSharesOutAtoms),
  });

  const { blockhash } = await params.connection.getLatestBlockhash('confirmed');
  const tx = new Transaction().add(
    ComputeBudgetProgram.setComputeUnitLimit({ units: 220_000 }),
    ComputeBudgetProgram.setComputeUnitPrice({ microLamports: 15_000 }),
    createShortAtaIx,
    mintShortIx,
  );
  tx.recentBlockhash = blockhash;
  tx.feePayer = params.owner;
  return tx;
}

export async function buildMainnetBuyBinaryHedgeTx(params: {
  owner: PublicKey;
  connection: Connection;
  collateralInAtoms: bigint;
  buyPass: boolean;
  minOutcomeOutAtoms: bigint;
}): Promise<Transaction> {
  const binaryMarket = new PublicKey(MAINNET_ACCOUNTS.binaryMarket);
  const collateralEscrow = new PublicKey(MAINNET_ACCOUNTS.binaryCollateralEscrow);
  const passMint = new PublicKey(MAINNET_ACCOUNTS.binaryPassMint);
  const failMint = new PublicKey(MAINNET_ACCOUNTS.binaryFailMint);
  const ammPassVault = new PublicKey(MAINNET_ACCOUNTS.binaryAmmPassVault);
  const ammFailVault = new PublicKey(MAINNET_ACCOUNTS.binaryAmmFailVault);
  const outcomeMint = params.buyPass ? passMint : failMint;

  const traderQuoteAta = getAssociatedTokenAddressSync(USDC_MINT, params.owner, false, TOKEN_PROGRAM_ID);
  const traderOutcomeAta = getAssociatedTokenAddressSync(outcomeMint, params.owner, false, TOKEN_PROGRAM_ID);

  const createOutcomeAtaIx = createAssociatedTokenAccountIdempotentInstruction(
    params.owner,
    traderOutcomeAta,
    params.owner,
    outcomeMint,
    TOKEN_PROGRAM_ID,
  );

  const buyIx = new TransactionInstruction({
    programId: BLENDER_BINARY_PID,
    keys: [
      { pubkey: params.owner, isSigner: true, isWritable: false },
      { pubkey: binaryMarket, isSigner: false, isWritable: true },
      { pubkey: USDC_MINT, isSigner: false, isWritable: false },
      { pubkey: collateralEscrow, isSigner: false, isWritable: true },
      { pubkey: passMint, isSigner: false, isWritable: true },
      { pubkey: failMint, isSigner: false, isWritable: true },
      { pubkey: ammPassVault, isSigner: false, isWritable: true },
      { pubkey: ammFailVault, isSigner: false, isWritable: true },
      { pubkey: traderQuoteAta, isSigner: false, isWritable: true },
      { pubkey: traderOutcomeAta, isSigner: false, isWritable: true },
      { pubkey: TOKEN_PROGRAM_ID, isSigner: false, isWritable: false },
    ],
    data: encodeBuyOutcomeAmm(params.collateralInAtoms, params.buyPass, params.minOutcomeOutAtoms),
  });

  const { blockhash } = await params.connection.getLatestBlockhash('confirmed');
  const tx = new Transaction().add(
    ComputeBudgetProgram.setComputeUnitLimit({ units: 200_000 }),
    ComputeBudgetProgram.setComputeUnitPrice({ microLamports: 15_000 }),
    createOutcomeAtaIx,
    buyIx,
  );
  tx.recentBlockhash = blockhash;
  tx.feePayer = params.owner;
  return tx;
}

export async function signAndSendWithWallet(
  wallet: Wallet,
  account: WalletAccount,
  tx: Transaction,
  connection: Connection,
  action: ActionKind,
): Promise<string> {
  await preflightCheck(connection, tx, action);

  const serialized = tx.serialize({ requireAllSignatures: false, verifySignatures: false });

  const signAndSend = wallet.features['solana:signAndSendTransaction'] as
    | {
        signAndSendTransaction: (
          ...inputs: Array<{
            transaction: Uint8Array;
            account: WalletAccount;
            chain: `${string}:${string}`;
          }>
        ) => Promise<Array<{ signature: Uint8Array }>>;
      }
    | undefined;

  if (signAndSend) {
    try {
      const [out] = await signAndSend.signAndSendTransaction({
        transaction: new Uint8Array(serialized),
        account,
        chain: 'solana:mainnet',
      });
      return encodeBase58(out.signature);
    } catch (err) {
      throw new Error(decodeMainnetError(err, undefined, action));
    }
  }

  const signTx = wallet.features['solana:signTransaction'] as
    | {
        signTransaction: (
          ...inputs: Array<{
            transaction: Uint8Array;
            account: WalletAccount;
            chain: `${string}:${string}`;
          }>
        ) => Promise<Array<{ signedTransaction: Uint8Array }>>;
      }
    | undefined;

  if (!signTx) {
    throw new Error(`${wallet.name} does not expose Solana transaction signing.`);
  }

  let signedBytes: Uint8Array;
  try {
    const [signed] = await signTx.signTransaction({
      transaction: new Uint8Array(serialized),
      account,
      chain: 'solana:mainnet',
    });
    signedBytes = signed.signedTransaction;
  } catch (err) {
    throw new Error(decodeMainnetError(err, undefined, action));
  }

  if (typeof window !== 'undefined' && window.location.protocol === 'https:') {
    try {
      const b64 = Buffer.from(signedBytes).toString('base64');
      const res = await fetch(`${window.location.origin}/api/send-tx`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ signedTxBase64: b64 }),
      });
      const data = (await res.json().catch(() => ({}))) as { signature?: string; error?: string };
      if (res.ok && data.signature) return data.signature;
      if (data.error) throw new Error(decodeMainnetError(data.error, undefined, action));
    } catch (err) {
      if (err instanceof Error && !err.message.toLowerCase().includes('fetch')) {
        throw err;
      }
    }
  }

  try {
    return await connection.sendRawTransaction(signedBytes, {
      skipPreflight: false,
      preflightCommitment: 'confirmed',
    });
  } catch (err) {
    throw new Error(decodeMainnetError(err, undefined, action));
  }
}
