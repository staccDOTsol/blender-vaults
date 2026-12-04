#!/usr/bin/env node
// Reads the deployed blender_binary ELF from its mainnet ProgramData account (read-only
// getAccountInfo, backoff on HTTP 429), checks it against the release sha256 and length, and
// writes it to .cache/blender_binary.so for the LiteSVM end-to-end tests.
import { createHash } from 'node:crypto';
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const RPC = process.env.SOLANA_RPC_URL || 'https://api.mainnet-beta.solana.com';
const PROGRAM = '55U6wiXKCSjh8YzN1hmcaag2cEmRKW7NXGVpC15dKwen';
const RELEASE = { sha256: '211be0b67a759d1cc40b76dd8b297400638ea97026bc5d814bfad997668edf65', length: 457_704 };
const OUT = join(dirname(fileURLToPath(import.meta.url)), '..', '.cache', 'blender_binary.so');

async function getAccountInfo(pubkey) {
  for (let attempt = 0; ; attempt++) {
    const res = await fetch(RPC, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'getAccountInfo', params: [pubkey, { encoding: 'base64', commitment: 'confirmed' }] }) });
    if (res.status === 429 && attempt < 6) { await new Promise((r) => setTimeout(r, Number(res.headers.get('retry-after')) * 1000 || 500 * 2 ** attempt)); continue; }
    const body = await res.json();
    if (body.error) throw new Error(JSON.stringify(body.error));
    if (!body.result.value) throw new Error(`${pubkey} not found`);
    return Buffer.from(body.result.value.data[0], 'base64');
  }
}

const B58 = '123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz';
const b58 = (bytes) => { let n = 0n; for (const b of bytes) n = (n << 8n) | BigInt(b); let s = ''; while (n > 0n) { s = B58[Number(n % 58n)] + s; n /= 58n; } for (const b of bytes) { if (b) break; s = '1' + s; } return s; };

const prog = await getAccountInfo(PROGRAM);
if (prog.readUInt32LE(0) !== 2) throw new Error('not an upgradeable program account');
const pd = await getAccountInfo(b58(prog.subarray(4, 36)));
if (pd.readUInt32LE(0) !== 3) throw new Error('not a ProgramData account');
const body = pd.subarray(45);
const elf = body.subarray(0, RELEASE.length);
const sha = createHash('sha256').update(elf).digest('hex');
const padOk = body.subarray(RELEASE.length).every((b) => b === 0);
if (sha !== RELEASE.sha256 || !padOk) throw new Error(`deployed bytes differ from the release: sha256 ${sha}, zero padding ${padOk}`);
mkdirSync(dirname(OUT), { recursive: true });
writeFileSync(OUT, elf);
console.log(`wrote ${OUT} (${elf.length} bytes, sha256 ${sha}, deploy slot ${pd.readBigUInt64LE(4)})`);
