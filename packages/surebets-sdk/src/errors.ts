// BinaryError (programs/blender-binary/src/errors.rs), `#[error_code(offset = 6100)]`: the custom
// error code of a failed instruction is 6100 + the variant index.

export const BINARY_ERROR_OFFSET = 6100;

const VARIANTS: ReadonlyArray<readonly [string, string]> = [
  ['InvalidSlotWindow', 'Invalid slot window: require current_slot < mint_end_slot < decide_end_slot'],
  ['MintWindowClosed', 'Mint/trade window is closed (require slot < mint_end_slot)'],
  ['DecideWindowClosed', 'Decision window is closed or not yet open'],
  ['AlreadySettled', 'Binary market is already settled'],
  ['NotSettled', 'Binary market is not settled yet'],
  ['UnauthorizedDecider', 'Signer is not the authorized decider'],
  ['InvalidPriceSum', 'buy_price + sell_price must equal unit_collateral'],
  ['SelfTradeForbidden', 'Buyer and seller cannot be the same account'],
  ['ZeroAmount', 'Amount must be strictly positive'],
  ['InsufficientPairBalance', 'Insufficient symmetric PASS/FAIL balance for complete-set merge'],
  ['WrongWinningMint', 'Provided mint does not match expected winning or outcome mint'],
  ['SlippageExceeded', 'Slippage tolerance exceeded'],
  ['AmmNotSeeded', 'Binary AMM pool is disabled or not seeded'],
  ['OracleNotReady', 'Oracle account is invalid or market has not reached expiry'],
  ['InvalidPredicate', 'Invalid predicate or market configuration'],
  ['MathOverflow', 'Arithmetic overflow, underflow, or solvency violation'],
  ['ReentrancyDetected', 'Reentrancy detected on binary market'],
  ['InvalidExternalProgram', 'External program or pool account does not match canonical target'],
  ['AliasedAccounts', 'Source and destination accounts cannot alias'],
  ['WorldMarketInvalid', 'World market account is not a valid prediCt Market for this binary market'],
  ['WorldNotDetermined', 'World market is not determined yet'],
  ['WorldResolving', 'World market is already determined or has an indicative outcome posted'],
  ['WorldAccountMismatch', 'Account does not match the linked World account'],
  ['ExtRequired', 'This market needs its MarketExt for this instruction'],
  ['ExtMarketUseV2', 'Market has a MarketExt: use the v2 AMM instructions'],
  ['SpeedBumpActive', 'Speed bump is active: commit the swap and execute it after the bump'],
  ['OrderNotExecutable', 'Order cannot execute in this slot'],
  ['OrderNotCancellable', 'Order cannot be cancelled by this signer in this slot'],
  ['TakerCapExceeded', 'Per-slot taker size cap exceeded'],
  ['Unauthorized', 'Signer is not authorized for this market action'],
  ['WindowExtensionDenied', 'Decide window extension refused'],
  ['VoidNotAllowed', 'Void is not allowed for this market now'],
  ['BackingViolation', 'World token backing would fall below outstanding PASS/FAIL'],
  ['InvalidPayout', 'Payout bps must be within 0..=10000'],
  ['PoolNotEmpty', 'Pool must be empty for this instruction'],
  ['WrongPredicateKind', 'Wrong predicate kind for this instruction'],
  ['WorldFallbackNotOpen', 'World fallback is not open: settle_world is the only path before world_fallback_slot'],
  ['LockBaseMint', 'Lock base mint must be USDC (SPL Token) or CASH (Token-2022) with its token program'],
  ['LockParamsInvalid', 'Lock notional must be positive and kind 0 (ATOMIC) or 1 (RACE)'],
  ['LockNotTopLevel', 'record_lock must be a top-level instruction'],
  ['LockNotBegun', 'No top-level begin_lock for this user earlier in this transaction'],
  ['LockInactive', 'Lock cursor has no open lock'],
  ['LockNoProfit', 'Base balance did not rise since begin_lock'],
];

export interface ProgramErrorInfo {
  code: number;
  name: string;
  message: string;
}

/** Program errors by custom code (6100..6142). */
export const PROGRAM_ERRORS: Readonly<Record<number, ProgramErrorInfo>> = Object.freeze(
  Object.fromEntries(VARIANTS.map(([name, message], i) => [BINARY_ERROR_OFFSET + i, { code: BINARY_ERROR_OFFSET + i, name, message }])),
);

/** The program error of a custom code, or null when the code is not one of blender_binary's. */
export function programError(code: number): ProgramErrorInfo | null {
  return PROGRAM_ERRORS[code] ?? null;
}

/**
 * Finds the custom error code of a failed transaction, from its error object
 * (`{ InstructionError: [index, { Custom: code }] }`) or from its logs
 * ("custom program error: 0x..."). Returns the failing instruction index when known.
 */
export function customErrorOf(err: unknown, logs?: readonly string[] | null): { code: number; instruction: number | null } | null {
  if (err && typeof err === 'object' && 'InstructionError' in err) {
    const ie = (err as { InstructionError: unknown }).InstructionError;
    if (Array.isArray(ie) && ie.length === 2 && typeof ie[0] === 'number') {
      const inner = ie[1] as unknown;
      if (inner && typeof inner === 'object' && 'Custom' in inner && typeof (inner as { Custom: unknown }).Custom === 'number') {
        return { code: (inner as { Custom: number }).Custom, instruction: ie[0] };
      }
    }
  }
  for (const line of logs ?? []) {
    const m = /custom program error: 0x([0-9a-f]+)/i.exec(line);
    if (m) return { code: parseInt(m[1], 16), instruction: null };
  }
  return null;
}

/** Thrown by decoders on data that is not the expected account. */
export class SurebetsDecodeError extends Error {
  override readonly name = 'SurebetsDecodeError';
}
