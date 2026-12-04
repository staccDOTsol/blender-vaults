// Everything a command touches outside its own arguments, so tests can replace it.
import { readFileSync } from 'node:fs';
import { createInterface } from 'node:readline/promises';
import type { Connection } from '@solana/web3.js';
import { SurebetsApiClient } from 'surebets-sdk';
import { readOnlyConnection, rpcUrlFrom, sendingConnection } from './rpc';

export interface Ctx {
  env: Record<string, string | undefined>;
  out(line: string): void;
  err(line: string): void;
  fetch: typeof fetch;
  /** read-only JSON-RPC connection (sendTransaction refused) */
  connection(url: string): Connection;
  /** connection that may send; only the confirmed --send path calls this */
  sendConnection(url: string): Connection;
  api(baseUrl?: string): SurebetsApiClient;
  now(): number;
  stdinIsTTY: boolean;
  prompt(question: string): Promise<string>;
  readFile(path: string): Uint8Array;
}

export interface GlobalOptions {
  rpc: string;
  api?: string;
  json: boolean;
  verbose: boolean;
}

export function nodeContext(): Ctx {
  const log = (line: string) => process.stderr.write(`${line}\n`);
  return {
    env: process.env,
    out: (line) => process.stdout.write(`${line}\n`),
    err: log,
    fetch: globalThis.fetch.bind(globalThis),
    connection: (url) => readOnlyConnection(url, { log: process.env.SUREBETS_VERBOSE ? log : undefined }),
    sendConnection: (url) => sendingConnection(url, { log }),
    api: (baseUrl) => new SurebetsApiClient({ baseUrl }),
    now: () => Date.now(),
    stdinIsTTY: !!process.stdin.isTTY,
    prompt: async (question) => {
      const rl = createInterface({ input: process.stdin, output: process.stderr });
      try {
        return await rl.question(question);
      } finally {
        rl.close();
      }
    },
    readFile: (path) => new Uint8Array(readFileSync(path)),
  };
}

export const rpcFromCtx = (ctx: Ctx, flag?: string) => rpcUrlFrom(flag, ctx.env);
