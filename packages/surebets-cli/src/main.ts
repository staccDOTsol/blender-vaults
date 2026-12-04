// Argument parsing and dispatch. Exit codes: 0 ok, 1 failed (or verification mismatch), 2 usage.
import { parseArgs } from 'node:util';
import type { Period } from 'surebets-sdk';
import { feed, leaderboard } from './commands/api';
import { markets, pool, verifyProgram } from './commands/chain';
import { earnDeposit, earnWithdraw, lock } from './commands/txs';
import type { Ctx, GlobalOptions } from './context';
import { DEFAULT_RPC_URL, RpcMethodRefused, rpcUrlFrom } from './rpc';

export const VERSION = '0.1.0';

const HELP = `surebets ${VERSION}: SUREBET site and blender_binary (55U6wiXKCSjh8YzN1hmcaag2cEmRKW7NXGVpC15dKwen) from the command line

Usage: surebets <command> [options]

Read-only:
  feed                         live surebets from https://surebets.fun/api
      --kind atomic|race       only this kind          --limit <n>   rows (default 50)
  leaderboard                  lock leaderboard
      --period today|week|all  (default today)         --wallet <pubkey>
  markets                      every blender_binary market read from chain (getProgramAccounts)
  pool <market|id>             one market: price, reserves, depth, fees, LP, swap quotes
      --sizes 1,10,100         swap sizes to quote (outcome tokens)
  verify-program               hash the deployed program (ProgramData) and compare
      --file <path.so>         against a local build
      --sha256 <hex> --length <n>   against a given hash (default: the known release)
      --program-id <pubkey>    another upgradeable program

Transactions (built and simulated with sigVerify false, then printed; never sent unless asked):
  earn deposit <market|id>     split_mint + deposit_liquidity, creating missing token accounts
      --owner <pubkey>  --amount <decimal> | --atoms <n>  --slippage-bps <n> (default 200)
  earn withdraw <market|id>    withdraw_liquidity + merge_burn (while merging is open)
      --owner <pubkey>  --shares <n> | --all  --slippage-bps <n>  --no-merge
  lock                         begin_lock + legs + record_lock (+ optional profit guard)
      --owner <pubkey>  --opportunity <64 hex> | --surebet-id <id>  --notional <decimal>
      --base usdc|cash  --kind atomic|race  --legs <file.json>  --min-profit <decimal>
      --cu-limit <n> (default 400000)
  Common: --cu-price <microLamports>
  Sending: --keypair <path> --send   signs with that keypair (it must be --owner) after printing a
           summary and reading the typed word "send"; needs an interactive terminal.

Global options:
  --rpc <url>     Solana RPC (default $SOLANA_RPC_URL or ${DEFAULT_RPC_URL})
  --api <url>     surebets.fun API base (default https://surebets.fun/api)
  --json          machine-readable output
  --help, -h      this help        --version   print the version
`;

const GLOBAL = {
  rpc: { type: 'string' },
  api: { type: 'string' },
  json: { type: 'boolean', default: false },
  verbose: { type: 'boolean', default: false },
  help: { type: 'boolean', short: 'h', default: false },
  version: { type: 'boolean', default: false },
} as const;

const SEND = { keypair: { type: 'string' }, send: { type: 'boolean', default: false }, 'cu-price': { type: 'string' } } as const;

class UsageError extends Error {}

function int(v: string | undefined, name: string, dflt: number, min = 0, max = Number.MAX_SAFE_INTEGER): number {
  if (v === undefined) return dflt;
  if (!/^\d+$/.test(v)) throw new UsageError(`--${name} must be a non-negative integer`);
  const n = Number(v);
  if (n < min || n > max) throw new UsageError(`--${name} must be within ${min}..${max}`);
  return n;
}

function oneOf<T extends string>(v: string | undefined, name: string, allowed: readonly T[], dflt: T): T {
  if (v === undefined) return dflt;
  const x = v.toLowerCase() as T;
  if (!allowed.includes(x)) throw new UsageError(`--${name} must be one of ${allowed.join(', ')}`);
  return x;
}

export async function run(argv: string[], ctx: Ctx): Promise<number> {
  const [cmd, sub] = argv;
  try {
    if (!cmd || cmd === 'help' || cmd === '--help' || cmd === '-h') {
      ctx.out(HELP);
      return cmd ? 0 : 2;
    }
    if (cmd === '--version' || cmd === 'version') {
      ctx.out(VERSION);
      return 0;
    }
    const parse = <O extends Record<string, unknown>>(options: O, from: number) => {
      const p = parseArgs({ args: argv.slice(from), options: { ...GLOBAL, ...options } as never, allowPositionals: true, strict: true });
      const v = p.values as Record<string, string | boolean | undefined>;
      if (v.help) {
        ctx.out(HELP);
        return null;
      }
      const g: GlobalOptions = { rpc: rpcUrlFrom(v.rpc as string | undefined, ctx.env), api: v.api as string | undefined, json: !!v.json, verbose: !!v.verbose };
      return { v, g, positionals: p.positionals };
    };

    switch (cmd) {
      case 'feed': {
        const p = parse({ kind: { type: 'string' }, limit: { type: 'string' } }, 1);
        if (!p) return 0;
        const kind = p.v.kind === undefined ? undefined : (oneOf(p.v.kind as string, 'kind', ['atomic', 'race'] as const, 'atomic').toUpperCase() as 'ATOMIC' | 'RACE');
        return await feed(ctx, p.g, { kind, limit: int(p.v.limit as string, 'limit', 50, 1, 1000) });
      }
      case 'leaderboard': {
        const p = parse({ period: { type: 'string' }, wallet: { type: 'string' } }, 1);
        if (!p) return 0;
        return await leaderboard(ctx, p.g, { period: oneOf<Period>(p.v.period as string, 'period', ['today', 'week', 'all'], 'today'), wallet: p.v.wallet as string | undefined });
      }
      case 'markets': {
        const p = parse({}, 1);
        if (!p) return 0;
        return await markets(ctx, p.g);
      }
      case 'pool': {
        const p = parse({ sizes: { type: 'string' } }, 1);
        if (!p) return 0;
        const market = p.positionals[0];
        if (!market) throw new UsageError('pool needs a market address or market id');
        const sizes = ((p.v.sizes as string | undefined) ?? '1,10,100,1000').split(',').map((s) => {
          if (!/^\d+$/.test(s.trim()) || BigInt(s.trim()) === 0n) throw new UsageError('--sizes must be positive integers, comma separated');
          return BigInt(s.trim());
        });
        return await pool(ctx, p.g, { market, sizes });
      }
      case 'verify-program': {
        const p = parse({ file: { type: 'string' }, sha256: { type: 'string' }, length: { type: 'string' }, 'program-id': { type: 'string' } }, 1);
        if (!p) return 0;
        return await verifyProgram(ctx, p.g, {
          file: p.v.file as string | undefined, sha256: p.v.sha256 as string | undefined,
          length: p.v.length === undefined ? undefined : int(p.v.length as string, 'length', 0, 1), programId: p.v['program-id'] as string | undefined,
        });
      }
      case 'earn': {
        if (sub !== 'deposit' && sub !== 'withdraw') throw new UsageError('earn needs deposit or withdraw');
        const common = { owner: { type: 'string' }, 'slippage-bps': { type: 'string' }, ...SEND } as const;
        if (sub === 'deposit') {
          const p = parse({ ...common, amount: { type: 'string' }, atoms: { type: 'string' } }, 2);
          if (!p) return 0;
          const market = p.positionals[0];
          if (!market) throw new UsageError('earn deposit needs a market address or id');
          return await earnDeposit(ctx, p.g, {
            market, owner: p.v.owner as string | undefined, amount: p.v.amount as string | undefined, atoms: p.v.atoms as string | undefined,
            slippageBps: int(p.v['slippage-bps'] as string, 'slippage-bps', 200, 0, 10_000), cuPrice: int(p.v['cu-price'] as string, 'cu-price', 0),
            keypair: p.v.keypair as string | undefined, send: !!p.v.send,
          });
        }
        const p = parse({ ...common, shares: { type: 'string' }, all: { type: 'boolean', default: false }, 'no-merge': { type: 'boolean', default: false } }, 2);
        if (!p) return 0;
        const market = p.positionals[0];
        if (!market) throw new UsageError('earn withdraw needs a market address or id');
        return await earnWithdraw(ctx, p.g, {
          market, owner: p.v.owner as string | undefined, shares: p.v.shares as string | undefined, all: !!p.v.all, merge: !p.v['no-merge'],
          slippageBps: int(p.v['slippage-bps'] as string, 'slippage-bps', 200, 0, 10_000), cuPrice: int(p.v['cu-price'] as string, 'cu-price', 0),
          keypair: p.v.keypair as string | undefined, send: !!p.v.send,
        });
      }
      case 'lock': {
        const p = parse({
          owner: { type: 'string' }, opportunity: { type: 'string' }, 'surebet-id': { type: 'string' }, notional: { type: 'string' }, base: { type: 'string' },
          kind: { type: 'string' }, legs: { type: 'string' }, 'min-profit': { type: 'string' }, 'cu-limit': { type: 'string' }, ...SEND,
        }, 1);
        if (!p) return 0;
        return await lock(ctx, p.g, {
          owner: p.v.owner as string | undefined, opportunity: p.v.opportunity as string | undefined, surebetId: p.v['surebet-id'] as string | undefined,
          notional: p.v.notional as string | undefined, base: oneOf(p.v.base as string, 'base', ['usdc', 'cash'] as const, 'usdc'),
          kind: oneOf(p.v.kind as string, 'kind', ['atomic', 'race'] as const, 'atomic'), legs: p.v.legs as string | undefined,
          minProfit: p.v['min-profit'] as string | undefined, cuLimit: int(p.v['cu-limit'] as string, 'cu-limit', 400_000, 0, 1_400_000),
          cuPrice: int(p.v['cu-price'] as string, 'cu-price', 0), keypair: p.v.keypair as string | undefined, send: !!p.v.send,
        });
      }
      default:
        throw new UsageError(`unknown command: ${cmd} (see surebets --help)`);
    }
  } catch (e) {
    const err = e as Error & { code?: string };
    if (e instanceof UsageError || err.code === 'ERR_PARSE_ARGS_UNKNOWN_OPTION' || err.code === 'ERR_PARSE_ARGS_INVALID_OPTION_VALUE' || err.code === 'ERR_PARSE_ARGS_UNEXPECTED_POSITIONAL') {
      ctx.err(`usage error: ${err.message}`);
      return 2;
    }
    if (e instanceof RpcMethodRefused) {
      ctx.err(`refused: ${err.message}`);
      return 1;
    }
    ctx.err(`error: ${err.message}`);
    return 1;
  }
}
