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
import { MAINNET_ACCOUNTS, PROGRAM_IDS } from '../sim/quantEngine';

const BLENDER_VAULTS_PID = new PublicKey(PROGRAM_IDS.blenderVaults);
const BLENDER_VENUE_PID = new PublicKey(PROGRAM_IDS.blenderVenue);
const TOKEN_PROGRAM_ID = new PublicKey(PROGRAM_IDS.splToken);
const TOKEN_2022_PROGRAM_ID = new PublicKey(PROGRAM_IDS.token2022);
const USDC_MINT = new PublicKey(PROGRAM_IDS.mainnetUsdc);
const TOROSOL_MINT = new PublicKey(PROGRAM_IDS.toroSol);

function encodeU64Pair(disc: number, a: bigint, b: bigint): Buffer {
  const buf = Buffer.alloc(17);
  buf[0] = disc;
  buf.writeBigUInt64LE(a, 1);
  buf.writeBigUInt64LE(b, 9);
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

  const depositorQuoteAta = getAssociatedTokenAddressSync(
    USDC_MINT,
    params.owner,
    false,
    TOKEN_PROGRAM_ID,
  );
  const depositorShareAta = getAssociatedTokenAddressSync(
    shareMint,
    params.owner,
    false,
    TOKEN_2022_PROGRAM_ID,
  );

  const createShareAtaIx = createAssociatedTokenAccountIdempotentInstruction(
    params.owner,
    depositorShareAta,
    params.owner,
    shareMint,
    TOKEN_2022_PROGRAM_ID,
  );

  // blender_vaults::deposit (disc 5)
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

  const withdrawerQuoteAta = getAssociatedTokenAddressSync(
    USDC_MINT,
    params.owner,
    false,
    TOKEN_PROGRAM_ID,
  );
  const withdrawerShareAta = getAssociatedTokenAddressSync(
    shareMint,
    params.owner,
    false,
    TOKEN_2022_PROGRAM_ID,
  );

  const createQuoteAtaIx = createAssociatedTokenAccountIdempotentInstruction(
    params.owner,
    withdrawerQuoteAta,
    params.owner,
    USDC_MINT,
    TOKEN_PROGRAM_ID,
  );

  // blender_vaults::withdraw (disc 6)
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

export async function signAndSendWithWallet(
  wallet: Wallet,
  account: WalletAccount,
  tx: Transaction,
  connection: Connection,
): Promise<string> {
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
    const [out] = await signAndSend.signAndSendTransaction({
      transaction: new Uint8Array(serialized),
      account,
      chain: 'solana:mainnet',
    });
    return encodeBase58(out.signature);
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
    throw new Error(`${wallet.name} does not expose solana:signAndSendTransaction or solana:signTransaction`);
  }

  const [signed] = await signTx.signTransaction({
    transaction: new Uint8Array(serialized),
    account,
    chain: 'solana:mainnet',
  });

  // Prefer same-origin /api/send-tx when hosted on torosol.fun to avoid browser public RPC 403s
  if (typeof window !== 'undefined' && window.location.protocol === 'https:') {
    try {
      const b64 = Buffer.from(signed.signedTransaction).toString('base64');
      const res = await fetch(`${window.location.origin}/api/send-tx`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ signedTxBase64: b64 }),
      });
      if (res.ok) {
        const data = (await res.json()) as { signature?: string };
        if (data.signature) return data.signature;
      }
    } catch {
      // Fall through to direct RPC broadcast
    }
  }

  return connection.sendRawTransaction(signed.signedTransaction, {
    skipPreflight: false,
    preflightCommitment: 'confirmed',
  });
}
