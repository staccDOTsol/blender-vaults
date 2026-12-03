import React, { useState } from 'react';
import { Check, ChevronDown, Copy, ExternalLink, RefreshCw, ShieldCheck } from 'lucide-react';
import {
  BLINK_ACTIONS,
  formatTokenAmount,
  formatUsdExact,
  MAINNET_ACCOUNTS,
  MAINNET_LINKS,
  MAINNET_PROGRAMS,
  shortAddr,
  solscanAccountUrl,
  solscanTxUrl,
  TOTAL_LEAN_PROOFS,
} from '../mainnet/config';
import type { MainnetSnapshot } from '../mainnet/client';
import type { TxStatus } from './VaultCard';
import manifest from '../generated/proof-manifest.json';

interface AdvancedDrawerProps {
  snapshot: MainnetSnapshot;
  connectedAddress: string | null;
  busyAction: string | null;
  actionStatus: TxStatus | null;
  onOpenWalletModal: () => void;
  onCrankRebalance: () => Promise<void>;
  onMintShort: (amountUsdc: number) => Promise<void>;
  onBuyBinaryHedge: (amountUsdc: number, buyPass: boolean) => Promise<void>;
}

const ADDRESS_ROWS: Array<{ label: string; address: string }> = [
  { label: 'blender_vaults', address: MAINNET_PROGRAMS.blenderVaults },
  { label: 'blender_venue', address: MAINNET_PROGRAMS.blenderVenue },
  { label: 'blender_binary', address: MAINNET_PROGRAMS.blenderBinary },
  { label: 'blender_kernel', address: MAINNET_PROGRAMS.blenderKernel },
  { label: 'Vault (DjZvjP)', address: MAINNET_ACCOUNTS.blenderVault },
  { label: 'bVAULT Mint', address: MAINNET_ACCOUNTS.vaultShareMint },
  { label: 'Venue / Oracle', address: MAINNET_ACCOUNTS.venueMarket },
  { label: 'ShortPool (3x)', address: MAINNET_ACCOUNTS.shortPool },
  { label: 'BinaryMarket #1', address: MAINNET_ACCOUNTS.binaryMarket },
];

export const AdvancedDrawer: React.FC<AdvancedDrawerProps> = ({
  snapshot,
  connectedAddress,
  busyAction,
  actionStatus,
  onOpenWalletModal,
  onCrankRebalance,
  onMintShort,
  onBuyBinaryHedge,
}) => {
  const [open, setOpen] = useState(false);
  const [shortAmt, setShortAmt] = useState('1');
  const [hedgeAmt, setHedgeAmt] = useState('1');
  const [hedgeSide, setHedgeSide] = useState<'fail' | 'pass'>('fail');
  const [copiedId, setCopiedId] = useState<string | null>(null);

  const parsedShort = Number(shortAmt);
  const parsedHedge = Number(hedgeAmt);

  const shortInsufficient =
    Boolean(connectedAddress && snapshot.loaded && Number.isFinite(parsedShort) && parsedShort > 0) &&
    parsedShort > snapshot.walletUsdc + 1e-6;

  const hedgeInsufficient =
    Boolean(connectedAddress && snapshot.loaded && Number.isFinite(parsedHedge) && parsedHedge > 0) &&
    parsedHedge > snapshot.walletUsdc + 1e-6;

  const copyBlink = (id: string, path: string) => {
    const fullUrl = `solana-action:${MAINNET_LINKS.origin}${path}`;
    if (navigator.clipboard) {
      void navigator.clipboard.writeText(fullUrl);
    }
    setCopiedId(id);
    window.setTimeout(() => setCopiedId((cur) => (cur === id ? null : cur)), 1500);
  };

  return (
    <section className="advanced-wrap" aria-label="Advanced and On-Chain Proof">
      <button
        type="button"
        className="advanced-toggle"
        aria-expanded={open}
        onClick={() => setOpen((prev) => !prev)}
      >
        <span>Advanced &amp; On-Chain Proof</span>
        <ChevronDown size={15} className={`chevron ${open ? 'rotated' : ''}`} />
      </button>

      {open && (
        <div className="advanced-panel">
          {/* 1. Real Mainnet Actions */}
          <div className="adv-block">
            <div className="adv-block-title">Mainnet Instructions</div>

            <div className="adv-action-row">
              <div>
                <div className="adv-action-name">Crank Rebalance</div>
                <div className="adv-action-meta mono">
                  Delta {snapshot.netDeltaBps} bps · Rebalances {snapshot.cumulativeRebalances}
                </div>
              </div>
              <button
                type="button"
                className="btn btn-subtle btn-sm"
                disabled={busyAction !== null}
                onClick={() => {
                  if (!connectedAddress) {
                    onOpenWalletModal();
                    return;
                  }
                  void onCrankRebalance();
                }}
              >
                <RefreshCw size={12} />
                <span>{busyAction === 'crank' ? 'Sending...' : 'crank_rebalance'}</span>
              </button>
            </div>

            <div className="adv-action-row wrap">
              <div>
                <div className="adv-action-name">bSHORT-{snapshot.shortPoolLeverageX}x Pool</div>
                <div className="adv-action-meta mono">
                  NAV {formatUsdExact(snapshot.shortPoolNavUsdc, 2)}
                  {connectedAddress && snapshot.walletBshort > 0
                    ? ` · You: ${formatTokenAmount(snapshot.walletBshort, 4)}`
                    : ''}
                </div>
              </div>
              <div className="adv-inline-form">
                <input
                  type="number"
                  min="0.01"
                  step="any"
                  value={shortAmt}
                  onChange={(e) => setShortAmt(e.target.value)}
                  className="mini-input mono"
                  aria-label="bSHORT USDC amount"
                />
                <button
                  type="button"
                  className="btn btn-subtle btn-sm"
                  disabled={
                    busyAction !== null ||
                    (Boolean(connectedAddress) && (!Number.isFinite(parsedShort) || parsedShort < 0.01 || shortInsufficient))
                  }
                  onClick={() => {
                    if (!connectedAddress) {
                      onOpenWalletModal();
                      return;
                    }
                    void onMintShort(parsedShort);
                  }}
                >
                  {busyAction === 'short'
                    ? 'Sending...'
                    : shortInsufficient
                      ? 'Low USDC'
                      : 'Mint bSHORT'}
                </button>
              </div>
            </div>

            <div className="adv-action-row wrap">
              <div>
                <div className="adv-action-name">Binary Market #1</div>
                <div className="adv-action-meta mono">
                  Unit {formatUsdExact(snapshot.binaryUnitUsdc, 2)} · Supply {snapshot.binaryCirculation}
                </div>
              </div>
              <div className="adv-inline-form">
                <button
                  type="button"
                  className={`mini-pill mono ${hedgeSide === 'fail' ? 'active' : ''}`}
                  onClick={() => setHedgeSide('fail')}
                >
                  FAIL
                </button>
                <button
                  type="button"
                  className={`mini-pill mono ${hedgeSide === 'pass' ? 'active' : ''}`}
                  onClick={() => setHedgeSide('pass')}
                >
                  PASS
                </button>
                <input
                  type="number"
                  min={snapshot.binaryUnitUsdc}
                  step="1"
                  value={hedgeAmt}
                  onChange={(e) => setHedgeAmt(e.target.value)}
                  className="mini-input mono"
                  aria-label="Binary hedge USDC amount"
                />
                <button
                  type="button"
                  className="btn btn-subtle btn-sm"
                  disabled={
                    busyAction !== null ||
                    snapshot.binarySettled ||
                    (Boolean(connectedAddress) &&
                      (!Number.isFinite(parsedHedge) || parsedHedge < snapshot.binaryUnitUsdc || hedgeInsufficient))
                  }
                  onClick={() => {
                    if (!connectedAddress) {
                      onOpenWalletModal();
                      return;
                    }
                    void onBuyBinaryHedge(parsedHedge, hedgeSide === 'pass');
                  }}
                >
                  {busyAction === 'binary'
                    ? 'Sending...'
                    : hedgeInsufficient
                      ? 'Low USDC'
                      : 'Buy Hedge'}
                </button>
              </div>
            </div>

            {actionStatus && (
              <div className={`inline-notice ${actionStatus.ok ? 'ok' : 'error'}`} role="status">
                <span>{actionStatus.text}</span>
                {actionStatus.sig && (
                  <a
                    href={solscanTxUrl(actionStatus.sig)}
                    target="_blank"
                    rel="noreferrer"
                    className="tx-link"
                  >
                    <span>Solscan</span>
                    <ExternalLink size={12} />
                  </a>
                )}
              </div>
            )}
          </div>

          {/* 2. Solana Actions / Blinks */}
          <div className="adv-block">
            <div className="adv-block-title">Solana Actions / Blinks</div>
            <div className="blinks-grid">
              {BLINK_ACTIONS.map((b) => {
                const actionUrl = `solana-action:${MAINNET_LINKS.origin}${b.path}`;
                const dialUrl = `https://dial.to/?action=${encodeURIComponent(actionUrl)}`;
                return (
                  <div key={b.id} className="blink-row">
                    <div>
                      <div className="blink-name">{b.label}</div>
                      <div className="blink-path mono">{b.path}</div>
                    </div>
                    <div className="blink-btns">
                      <button
                        type="button"
                        className="btn btn-subtle btn-xs"
                        onClick={() => copyBlink(b.id, b.path)}
                      >
                        {copiedId === b.id ? <Check size={12} /> : <Copy size={12} />}
                        <span>{copiedId === b.id ? 'Copied' : 'Copy'}</span>
                      </button>
                      <a
                        href={dialUrl}
                        target="_blank"
                        rel="noreferrer"
                        className="btn btn-subtle btn-xs"
                        title={`Inspect ${b.path} on dial.to`}
                      >
                        <ExternalLink size={12} />
                      </a>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          {/* 3. Mainnet Addresses */}
          <div className="adv-block">
            <div className="adv-block-title">Mainnet Accounts</div>
            <div className="addr-grid">
              {ADDRESS_ROWS.map((row) => (
                <a
                  key={row.address}
                  href={solscanAccountUrl(row.address)}
                  target="_blank"
                  rel="noreferrer"
                  className="addr-row"
                >
                  <span className="addr-label">{row.label}</span>
                  <span className="addr-val mono">
                    {shortAddr(row.address, 6, 4)}
                    <ExternalLink size={11} />
                  </span>
                </a>
              ))}
            </div>
          </div>

          {/* 4. Formal Verification Proofs */}
          <div className="adv-block">
            <div className="adv-block-title">
              <ShieldCheck size={14} className="accent-emerald" />
              <span>Formal Verification ({TOTAL_LEAN_PROOFS} Lean 4 Proofs · 0 sorry)</span>
            </div>
            <div className="proof-links-row">
              <a
                href={MAINNET_LINKS.blenderFormal}
                target="_blank"
                rel="noreferrer"
                className="proof-link mono"
              >
                <span>blender-vaults ({manifest.totalTheorems} proofs)</span>
                <ExternalLink size={12} />
              </a>
              <a
                href={MAINNET_LINKS.torosolInteropProof}
                target="_blank"
                rel="noreferrer"
                className="proof-link mono"
              >
                <span>BlenderInterop.lean</span>
                <ExternalLink size={12} />
              </a>
              <a
                href={MAINNET_LINKS.blenderRepo}
                target="_blank"
                rel="noreferrer"
                className="proof-link mono"
              >
                <span>GitHub Repo</span>
                <ExternalLink size={12} />
              </a>
            </div>
          </div>
        </div>
      )}
    </section>
  );
};
