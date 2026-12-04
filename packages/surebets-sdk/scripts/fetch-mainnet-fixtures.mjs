#!/usr/bin/env node
// Snapshots real mainnet accounts for the decoder tests (test/fixtures/mainnet_accounts.json):
// every blender_binary program account (getProgramAccounts), the mints, vaults and escrow each
// market names, USDC and CASH, and the program and ProgramData headers (dataSlice, 45 bytes).
// Read-only JSON-RPC (getProgramAccounts, getMultipleAccounts, getAccountInfo, getSlot), with
// exponential backoff on HTTP 429. RPC: $SOLANA_RPC_URL or the public mainnet endpoint.
import { writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const RPC = process.env.SOLANA_RPC_URL || 'https://api.mainnet-beta.solana.com';
const PROGRAM = '55U6wiXKCSjh8YzN1hmcaag2cEmRKW7NXGVpC15dKwen';
const OUT = join(dirname(fileURLToPath(import.meta.url)), '..', 'test', 'fixtures', 'mainnet_accounts.json');
const ALLOWED = new Set(['getProgramAccounts', 'getMultipleAccounts', 'getAccountInfo', 'getSlot']);

async function rpc(method, params) {
  if (!ALLOWED.has(method)) throw new Error(`refusing ${method}: read-only script`);
  for (let attempt = 0; ; attempt++) {
    const res = await fetch(RPC, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }) });
    if (res.status === 429 && attempt < 6) {
      const wait = Number(res.headers.get('retry-after')) * 1000 || 500 * 2 ** attempt;
      await new Promise((r) => setTimeout(r, wait));
      continue;
    }
    const body = await res.json();
    if (body.error) throw new Error(`${method}: ${JSON.stringify(body.error)}`);
    return body.result;
  }
}

const B58 = '123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz';
function b58(bytes) {
  let n = 0n;
  for (const b of bytes) n = (n << 8n) | BigInt(b);
  let s = '';
  while (n > 0n) { s = B58[Number(n % 58n)] + s; n /= 58n; }
  for (const b of bytes) { if (b !== 0) break; s = '1' + s; }
  return s;
}

const gpa = await rpc('getProgramAccounts', [PROGRAM, { encoding: 'base64', withContext: true, commitment: 'confirmed' }]);
const accounts = {};
const keep = (pubkey, a, role) => {
  if (!a) return;
  accounts[pubkey] = { role, owner: a.owner, lamports: a.lamports, executable: a.executable, data: a.data[0] };
};
const related = new Set(['EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v', 'CASHx9KJUStyftLFWGvEVf59SGeG9sh5FfcnZMVPCASH']);
for (const { pubkey, account } of gpa.value) {
  keep(pubkey, account, 'program_account');
  const d = Buffer.from(account.data[0], 'base64');
  if (d.length === 504) for (const off of [96, 128, 160, 192, 224, 256]) related.add(b58(d.subarray(8 + off, 8 + off + 32)));
}
const keys = [...related];
const multi = await rpc('getMultipleAccounts', [keys, { encoding: 'base64', commitment: 'confirmed' }]);
const roles = { 96: 'collateral_mint', 128: 'collateral_escrow', 160: 'pass_mint', 192: 'fail_mint', 224: 'amm_pass_vault', 256: 'amm_fail_vault' };
keys.forEach((k, i) => keep(k, multi.value[i], k.startsWith('EPjF') ? 'usdc_mint' : k.startsWith('CASH') ? 'cash_mint' : 'market_related'));
for (const { account } of gpa.value) {
  const d = Buffer.from(account.data[0], 'base64');
  if (d.length !== 504) continue;
  for (const [off, role] of Object.entries(roles)) { const k = b58(d.subarray(8 + Number(off), 8 + Number(off) + 32)); if (accounts[k] && accounts[k].role === 'market_related') accounts[k].role = role; }
}
const prog = await rpc('getAccountInfo', [PROGRAM, { encoding: 'base64', commitment: 'confirmed' }]);
keep(PROGRAM, prog.value, 'program');
const pdAddr = b58(Buffer.from(prog.value.data[0], 'base64').subarray(4, 36));
const pdHead = await rpc('getAccountInfo', [pdAddr, { encoding: 'base64', commitment: 'confirmed', dataSlice: { offset: 0, length: 45 } }]);
keep(pdAddr, pdHead.value, 'programdata_header_45_bytes');
const slot = await rpc('getSlot', [{ commitment: 'confirmed' }]);
const out = {
  about: 'Real mainnet accounts read with read-only JSON-RPC by scripts/fetch-mainnet-fixtures.mjs; data is base64. Test input only.',
  rpc: RPC.replace(/\?.*$/, ''),
  fetchedAt: new Date().toISOString(),
  programAccountsSlot: gpa.context.slot,
  slot,
  accounts,
};
writeFileSync(OUT, JSON.stringify(out, null, 1) + '\n');
console.log(`wrote ${Object.keys(accounts).length} accounts (gPA slot ${gpa.context.slot}) to ${OUT}`);
