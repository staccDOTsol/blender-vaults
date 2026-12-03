// Live Solana Mainnet program IDs, accounts, exact ERC-4626 math, and error decoders.
// Mainnet only. Zero mock or off-chain placeholder balances.

export const MAINNET_PROGRAMS = {
  blenderVaults: '8gyrzcYivmXj4itFgTTbXbdnusVUQRQ6AyqhQvqo8XXQ',
  blenderBinary: '55U6wiXKCSjh8YzN1hmcaag2cEmRKW7NXGVpC15dKwen',
  blenderVenue: '9ENg28pf5XrzQb9syLZyb9VWmUT4widnNyR3aaCN43k7',
  blenderKernel: '2sLAGcn8JnD3gvkQUbcAw3JrjGUgfhXuJkgR9BzALxvS',
  predictPmAmm: 'EvWE8LGzzyZRDASKLnLBy9qZRuL8iaJYiPf2mRZh75yV',
  token2022: 'TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb',
  splToken: 'TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA',
  mainnetUsdc: 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v',
  toroSol: 'Gmd2K22WVRjhMH7eFfAWNa2y782zKSgHcgd8Gd457Mzt',
} as const;

export const MAINNET_ACCOUNTS = {
  blenderVault: 'DjZvjPiaZKgmfmgZoypAME6xJKPware2RTb1d62bxFon',
  vaultShareMint: '6gVze9WAr9e5qY8NQ2eZdw2BiGvLN7h3dFgJR7ZezkL6',
  vaultQuoteVault: '5e468QaEZE2NVbkWja6Aa8FD2i5ppEbA1Pdmmjn42kEv',
  vaultBaseVault: 'AZZkNzd7JuukDd2iLWvw9VVgWhZB3sjJevHBcgQ1pupw',
  vaultShortReceiptVault: 'Evs9RcYy7Kr8DQXcQGdiSewdHQY1aiFKx7mbgztkxEnz',
  vaultHedgeTokenVault: '4bqcsFUaE6VXTDYp48c44KjvAgpoYAJj7TAu1jAuzp54',
  vaultPerpPosition: '5FwcY6KVbQBKw3Sxe5fvvsv1uZkuZSU9VSfHRXgUW8hd',
  vaultLpPosition: 'Gy6fq3NZErM1vVxwwwW6ZXzFpAyXgiXTk8aN9KtcgNS1',
  venueMarket: 'FwX2X3iFyk41A6PwQAYnBfMCf313j4YbptgWWUbiyERi',
  venueBaseVault: '28NtPNzE1W3WyAhz3iu9N9oDbDghHMTaPUeyFNxgU4hY',
  venueQuoteVault: '75TcXwQZCreAKTmTLft7Ewk5uhngpxAy3711ztsbnkS3',
  venuePerpVault: '5Vg5p4WkE5Fif2LF3yqA69b9tm4ipQrPj3kQ6LS4oz8g',
  venueBank: 'DeNZ5P3ohEDJ4YjRKEMfTPYtDLVVF2BSyLrAYGQu3xuh',
  shortPool: 'GnsbrqxuWD2bgAow7DYxJAdnbEBFANmt2jjKBK7zWDJP',
  shortShareMint: '85uVh4QS9aC3vwhbTaXE8K36QKaV64CRQctzkarysRTe',
  shortQuoteVault: 'FzoDD24dbtpAtdCUNvCe2VZcBgiqX9HLwRkdHpE5YJWn',
  shortPerpPosition: '3GrHg6njHtXEZM4uF8e6RmWUfk8pJSGEDpTSLVjzp6Y3',
  binaryMarket: 'HnmDxSe9Bmn1cw6LkEhPa46w3avycMMVxjRVjLqCsdDJ',
  binaryCollateralEscrow: 'A6BWxRTm4EJyVfxBBntDoi7H8G5fDfxzYRgzmc5iHZdK',
  binaryPassMint: '2avHXujwvH1kTCnBddGEJFSpVC6zNZW6XPaYu8JyGFzh',
  binaryFailMint: '9MMAxrt4x3qmubioJU9eboSDb1gdvJMKBmtj2z64miqX',
  binaryAmmPassVault: '51PuHS6wYoxtRHd3byvKMSPYF7kuwnGAMwimfXUJ3GZw',
  binaryAmmFailVault: 'ApScFn3cPXkqSwA8kcDYTEERHn9kzDt58BVU14Q3iWN2',
} as const;

export const MAINNET_LINKS = {
  origin: 'https://torosol.fun',
  blenderRepo: 'https://github.com/staccDOTsol/blender-vaults',
  blenderFormal: 'https://github.com/staccDOTsol/blender-vaults/tree/main/formal',
  torosolInteropProof: 'https://github.com/staccDOTsol/torosol/blob/main/formal/ToroFormal/BlenderInterop.lean',
  torosolFormal: 'https://github.com/staccDOTsol/torosol/tree/main/formal',
} as const;

export const BLINK_ACTIONS = [
  { id: 'deposit', label: 'Deposit USDC', path: '/api/actions/deposit' },
  { id: 'short', label: 'Mint bSHORT-3x', path: '/api/actions/short' },
  { id: 'long', label: 'Mint bLONG-3x', path: '/api/actions/long' },
  { id: 'hedge', label: 'Buy Binary Hedge', path: '/api/actions/hedge' },
] as const;

export const TOTAL_LEAN_PROOFS = 194;
export const VIRTUAL_ASSETS = 1n;
export const VIRTUAL_SHARES = 1_000n;
export const USDC_SCALE = 1_000_000n;
export const SHARE_SCALE = 1_000_000_000n;

export function previewDeposit(assetsIn: bigint, totalAssets: bigint, totalShares: bigint): bigint {
  if (assetsIn <= 0n) return 0n;
  return (assetsIn * (totalShares + VIRTUAL_SHARES)) / (totalAssets + VIRTUAL_ASSETS);
}

export function previewRedeem(sharesIn: bigint, totalAssets: bigint, totalShares: bigint): bigint {
  if (sharesIn <= 0n) return 0n;
  return (sharesIn * (totalAssets + VIRTUAL_ASSETS)) / (totalShares + VIRTUAL_SHARES);
}

export function shortAddr(addr: string, head = 6, tail = 4): string {
  if (!addr || addr.length <= head + tail + 3) return addr;
  return `${addr.slice(0, head)}...${addr.slice(-tail)}`;
}

export function solscanAccountUrl(addr: string): string {
  return `https://solscan.io/account/${addr}`;
}

export function solscanTxUrl(sig: string): string {
  return `https://solscan.io/tx/${sig}`;
}

export function formatInt(n: number): string {
  if (!Number.isFinite(n)) return '0';
  return Math.round(n)
    .toString()
    .replace(/\B(?=(\d{3})+(?!\d))/g, ',');
}

export function formatUsdExact(n: number, decimals = 2): string {
  if (!Number.isFinite(n)) return '$0.00';
  const sign = n < 0 ? '-' : '';
  const fixed = Math.abs(n).toFixed(decimals);
  const [whole, frac] = fixed.split('.');
  const withCommas = whole.replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  return frac !== undefined ? `${sign}$${withCommas}.${frac}` : `${sign}$${withCommas}`;
}

export function formatTokenAmount(n: number, maxDecimals = 4): string {
  if (!Number.isFinite(n) || n <= 0) return '0';
  const fixed = n.toFixed(maxDecimals);
  return fixed.replace(/\.?0+$/, '') || '0';
}

export function formatMaxUsdc(bal: number): string {
  if (!Number.isFinite(bal) || bal <= 0) return '0';
  const floored = Math.floor(bal * 100) / 100;
  if (floored >= 0.01) return floored.toFixed(2);
  return bal.toFixed(4).replace(/0+$/, '').replace(/\.$/, '') || '0';
}

const VAULT_ERROR_MAP: Record<number, string> = {
  6000: 'Unauthorized caller for this instruction.',
  6001: 'Vault deposits are paused on-chain.',
  6002: 'Amount must be greater than zero.',
  6003: 'Amount is too small for share minting.',
  6004: 'Price moved past slippage limit. Please retry.',
  6005: 'Oracle refresh in progress. Please retry in a few seconds.',
  6006: 'Oracle confidence too wide. Please retry shortly.',
  6007: 'Mark price deviates from oracle. Please retry shortly.',
  6008: 'Rebalance cooldown active on-chain.',
  6009: 'Vault is already balanced (no rebalance trigger active).',
  6010: 'Rebalance slippage ceiling exceeded.',
  6011: 'Post-rebalance delta outside tolerance.',
  6012: 'Margin ratio below maintenance floor.',
  6013: 'Parameter exceeds immutable protocol cap.',
  6014: 'Invalid vault configuration.',
  6015: 'Vault solvency guard triggered.',
  6016: 'Hedge allocation exceeds cap.',
  6017: 'Reentrancy guard triggered.',
  6018: 'Invalid venue account binding.',
  6019: 'Unsupported token program.',
  6020: 'Source and destination token accounts cannot match.',
  6021: 'Arithmetic bounds exceeded.',
};

export type ActionKind = 'deposit' | 'withdraw' | 'crank' | 'short' | 'binary';

export function decodeMainnetError(
  err: unknown,
  logs?: string[],
  action: ActionKind = 'deposit',
): string {
  const joinedLogs = (logs ?? []).join('\n').toLowerCase();

  if (typeof err === 'string') {
    const low = err.toLowerCase();
    if (low.includes('user rejected') || low.includes('rejected the request') || low.includes('cancelled')) {
      return 'Transaction cancelled in wallet.';
    }
    if (err === 'AccountNotFound' || low.includes('accountnotfound')) {
      if (action === 'withdraw') return 'No bVAULT share account or SOL fee balance found in wallet.';
      return 'No USDC or SOL fee balance found in this wallet.';
    }
    if (err === 'InsufficientFundsForRent' || low.includes('insufficientfundsforrent')) {
      return 'Insufficient SOL balance for account rent and transaction fee.';
    }
    if (low.includes('custom":12005') || low.includes('custom":6005') || low.includes('0x2ee5') || low.includes('0x1775')) {
      return VAULT_ERROR_MAP[6005];
    }
    if (low.includes('custom":12009') || low.includes('custom":6009')) {
      return VAULT_ERROR_MAP[6009];
    }
    if (low.includes('insufficient funds') || low.includes('custom":1}')) {
      return action === 'withdraw' ? 'Insufficient bVAULT balance.' : 'Insufficient USDC balance.';
    }
    if (low.includes('instructionerror')) {
      return 'Mainnet transaction rejected on-chain. Verify wallet balance and retry.';
    }
    return err;
  }

  if (err instanceof Error) {
    const msg = err.message || '';
    const customMatch = /"Custom"\s*:\s*(\d+)/.exec(msg);
    if (customMatch) {
      const code = Number(customMatch[1]);
      return decodeCustomCode(code, joinedLogs, action);
    }
    const hexMatch = /custom program error:\s*0x([0-9a-f]+)/i.exec(msg);
    if (hexMatch) {
      const code = parseInt(hexMatch[1], 16);
      return decodeCustomCode(code, joinedLogs, action);
    }
    return decodeMainnetError(msg, logs, action);
  }

  if (err && typeof err === 'object') {
    const ixErr = (err as Record<string, unknown>).InstructionError;
    if (Array.isArray(ixErr) && ixErr.length >= 2) {
      const inner = ixErr[1];
      if (typeof inner === 'string') {
        if (inner === 'InsufficientFunds') {
          return action === 'withdraw'
            ? 'Insufficient bVAULT or SOL balance.'
            : 'Insufficient USDC or SOL balance.';
        }
        if (inner === 'UninitializedAccount' || inner === 'InvalidAccountData') {
          return action === 'withdraw'
            ? 'No bVAULT token account found in this wallet.'
            : 'No USDC token account found in this wallet.';
        }
        return `On-chain instruction rejected (${inner}).`;
      }
      if (inner && typeof inner === 'object' && 'Custom' in inner) {
        const code = Number((inner as Record<string, unknown>).Custom);
        return decodeCustomCode(code, joinedLogs, action);
      }
    }
  }

  if (joinedLogs.includes('insufficient funds')) {
    return action === 'withdraw' ? 'Insufficient bVAULT balance.' : 'Insufficient USDC balance.';
  }

  return 'Mainnet transaction could not complete. Verify wallet balance and retry.';
}

function decodeCustomCode(code: number, joinedLogs: string, action: ActionKind): string {
  const normalized = code >= 12000 && code <= 12021 ? code - 6000 : code;
  if (normalized === 6003 && action === 'withdraw') {
    return 'Insufficient bVAULT balance for this withdrawal.';
  }
  if (VAULT_ERROR_MAP[normalized]) {
    return VAULT_ERROR_MAP[normalized];
  }
  if (code === 1 || joinedLogs.includes('insufficient funds')) {
    return action === 'withdraw' ? 'Insufficient bVAULT balance.' : 'Insufficient USDC balance.';
  }
  if (action === 'binary' && code >= 6000) {
    return 'Binary market requires at least 1.00 USDC and active market epoch.';
  }
  return `Mainnet program rejected transaction (code ${code}).`;
}
