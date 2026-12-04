// Program ids, seeds, discriminators and enums of blender_binary, from
// programs/blender-binary/src/{lib.rs,state.rs,events.rs} (blender-vaults, branch blender-binary-v2).
import { PublicKey } from '@solana/web3.js';

/** blender_binary program id (mainnet). */
export const PROGRAM_ID_STRING = '55U6wiXKCSjh8YzN1hmcaag2cEmRKW7NXGVpC15dKwen';
export const PROGRAM_ID = /* @__PURE__ */ new PublicKey(PROGRAM_ID_STRING);

/** The build that runs on mainnet: ProgramData body sha256 and length, and where it came from. */
export const PROGRAM_RELEASE = {
  programId: PROGRAM_ID_STRING,
  sha256: '211be0b67a759d1cc40b76dd8b297400638ea97026bc5d814bfad997668edf65',
  length: 457_704,
  sbpfVersion: 0,
  upgradeSlot: 477_507_020,
  repository: 'https://github.com/staccDOTsol/blender-vaults',
  branch: 'blender-binary-v2',
  commit: '61b2563',
} as const;

export const TOKEN_PROGRAM_ID = /* @__PURE__ */ new PublicKey('TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA');
export const TOKEN_2022_PROGRAM_ID = /* @__PURE__ */ new PublicKey('TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb');
export const ASSOCIATED_TOKEN_PROGRAM_ID = /* @__PURE__ */ new PublicKey('ATokenGPvbdGVxr1b2hvZbsiqW5xWH25efTNsLJA8knL');
export const SYSTEM_PROGRAM_ID = /* @__PURE__ */ new PublicKey('11111111111111111111111111111111');
export const SYSVAR_INSTRUCTIONS_ID = /* @__PURE__ */ new PublicKey('Sysvar1nstructions1111111111111111111111111');
export const BPF_UPGRADEABLE_LOADER_ID = /* @__PURE__ */ new PublicKey('BPFLoaderUpgradeab1e11111111111111111111111');
/** World (prediCt) program; markets of predicate kinds 4 and 5 read its `Market` accounts. */
export const WORLD_PREDICT_PROGRAM_ID = /* @__PURE__ */ new PublicKey('prediCtPZCttYMvm2W3PtxmMxLmT1dtN7riU6Cxh6tM');

/** USDC (SPL Token) and World's CASH (Token-2022): the two lock base mints `begin_lock` accepts. */
export const USDC_MINT = /* @__PURE__ */ new PublicKey('EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v');
export const CASH_MINT = /* @__PURE__ */ new PublicKey('CASHx9KJUStyftLFWGvEVf59SGeG9sh5FfcnZMVPCASH');

/** Lock base mints with symbol, decimals and token program. */
export const LOCK_BASE_MINTS: Readonly<Record<string, { symbol: 'USDC' | 'CASH'; decimals: number; tokenProgram: string }>> = {
  EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v: { symbol: 'USDC', decimals: 6, tokenProgram: 'TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA' },
  CASHx9KJUStyftLFWGvEVf59SGeG9sh5FfcnZMVPCASH: { symbol: 'CASH', decimals: 6, tokenProgram: 'TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb' },
};

/** First data byte (`#[discrim = N]`) of each instruction this SDK builds. */
export const IX = {
  initBinaryMarket: 0,
  splitMint: 1,
  mergeBurn: 2,
  redeemSettled: 9,
  initMarketExt: 14,
  seedAmmV2: 16,
  depositLiquidity: 17,
  withdrawLiquidity: 18,
  syncLiquidity: 19,
  sweepFees: 20,
  swapV2: 21,
  commitSwap: 22,
  executeSwap: 23,
  cancelSwap: 24,
  beginLock: 32,
  recordLock: 33,
} as const;

/** Every discriminator of the program (0..33), for decoding transactions. */
export const INSTRUCTION_NAMES: Readonly<Record<number, string>> = {
  0: 'init_binary_market', 1: 'split_mint', 2: 'merge_burn', 3: 'trade_binary', 4: 'seed_binary_amm', 5: 'buy_outcome_amm',
  6: 'sell_outcome_amm', 7: 'settle_from_oracle', 8: 'decide_authority', 9: 'redeem_settled', 10: 'route_predict_pm_amm',
  11: 'decide_authority_split', 12: 'void_market', 13: 'extend_decide_window', 14: 'init_market_ext', 15: 'update_market_ext',
  16: 'seed_amm_v2', 17: 'deposit_liquidity', 18: 'withdraw_liquidity', 19: 'sync_liquidity', 20: 'sweep_fees', 21: 'swap_v2',
  22: 'commit_swap', 23: 'execute_swap', 24: 'cancel_swap', 25: 'init_world_market', 26: 'init_world_settings',
  27: 'split_mint_world', 28: 'merge_burn_world', 29: 'wrap_world', 30: 'unwrap_world', 31: 'settle_world',
  32: 'begin_lock', 33: 'record_lock',
};

/** `BinaryMarket.predicate_kind` (state.rs). */
export const PREDICATE = {
  fundingRegime: 0,
  priceRangeBound: 1,
  priceAbove: 2,
  authorityDecider: 3,
  /** settles from a World `Market` account (`oracle_account`), scalar payout */
  worldMarket: 4,
  /** PASS/FAIL backed 1:1 by World YES/NO; created only by `init_world_market` */
  worldBacked: 5,
} as const;
export const PREDICATE_NAMES: Readonly<Record<number, string>> = {
  0: 'funding_regime', 1: 'price_range_bound', 2: 'price_above', 3: 'authority_decider', 4: 'world_market', 5: 'world_backed',
};

export const AMM_CURVE = { none: 0, cpmm: 1, gaussianPmAmm: 2 } as const;
export const DECISION = { undecided: 0, pass: 1, fail: 2, split: 3 } as const;
export const DECISION_NAMES: Readonly<Record<number, string>> = { 0: 'undecided', 1: 'pass', 2: 'fail', 3: 'split' };
export const WORLD_KIND = { none: 0, standalone: 1, groupMember: 2 } as const;
export const LOCK_KIND = { atomic: 0, race: 1 } as const;
export type LockKind = (typeof LOCK_KIND)[keyof typeof LOCK_KIND];

/** `BinaryMarket._pad[2]` flag: the market has a `MarketExt` (v2 AMM). */
export const FLAG_HAS_EXT = 1;
/** Upper bound on `MarketExtParams.protocol_fee_share_bps` (v2.rs). */
export const MAX_PROTOCOL_FEE_SHARE_BPS = 5_000;
/** `seed_amm_v2` accepts an opening PASS price in this range, bps. */
export const SEED_PRICE_BPS_RANGE = [500, 9_500] as const;
/** `init_binary_market` accepts at most this AMM fee, bps. */
export const MAX_AMM_FEE_BPS = 500;

export const SEEDS = {
  market: 'binary_market',
  escrow: 'binary_escrow',
  passMint: 'binary_pass',
  failMint: 'binary_fail',
  ammPassVault: 'binary_amm_pass',
  ammFailVault: 'binary_amm_fail',
  ext: 'binary_ext',
  lpMint: 'binary_lp',
  order: 'binary_order',
  lockCursor: 'lock',
} as const;

/** Account sizes including the 8-byte discriminator. */
export const ACCOUNT_SIZE = {
  BinaryMarket: 8 + 496,
  MarketExt: 8 + 464,
  PendingOrder: 8 + 184,
  LockCursor: 8 + 152,
} as const;
export type AccountName = keyof typeof ACCOUNT_SIZE;

/** Anchor account discriminators, sha256("account:<Name>")[0..8] (checked in the tests). */
export const ACCOUNT_DISCRIMINATOR: Readonly<Record<AccountName, Uint8Array>> = {
  BinaryMarket: /* @__PURE__ */ Uint8Array.from([11, 39, 215, 198, 158, 79, 254, 146]),
  MarketExt: /* @__PURE__ */ Uint8Array.from([153, 97, 208, 10, 64, 254, 143, 182]),
  PendingOrder: /* @__PURE__ */ Uint8Array.from([37, 33, 135, 93, 153, 120, 206, 95]),
  LockCursor: /* @__PURE__ */ Uint8Array.from([80, 174, 229, 18, 44, 151, 240, 223]),
};

/** The same discriminators in base58, for getProgramAccounts memcmp filters. */
export const ACCOUNT_DISCRIMINATOR_BASE58: Readonly<Record<AccountName, string>> = {
  BinaryMarket: '2sDyLvmFSdP',
  MarketExt: 'SezuLc4PFLq',
  PendingOrder: '7DDanG4w27Y',
  LockCursor: 'EVjDo7hdB1Q',
};

/** Anchor event discriminators, sha256("event:<Name>")[0..8]. */
export const EVENT_DISCRIMINATOR = {
  LockEvent: /* @__PURE__ */ Uint8Array.from([76, 37, 6, 186, 14, 42, 253, 15]),
  SwapV2Event: /* @__PURE__ */ Uint8Array.from([129, 204, 64, 235, 234, 237, 193, 136]),
  LiquidityEvent: /* @__PURE__ */ Uint8Array.from([164, 92, 200, 16, 136, 60, 73, 17]),
  OrderEvent: /* @__PURE__ */ Uint8Array.from([209, 51, 146, 206, 88, 127, 112, 69]),
} as const;

/** WAD (1e9) and BPS (1e4) scales of blender-math. */
export const WAD = 1_000_000_000n;
export const BPS = 10_000n;
