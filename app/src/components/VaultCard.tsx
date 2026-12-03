import React, { useEffect, useState } from 'react';
import { ExternalLink } from 'lucide-react';
import {
  formatMaxUsdc,
  formatTokenAmount,
  formatUsdExact,
  previewDeposit,
  previewRedeem,
  SHARE_SCALE,
  solscanTxUrl,
  USDC_SCALE,
} from '../mainnet/config';
import type { MainnetSnapshot } from '../mainnet/client';

export interface TxStatus {
  ok: boolean;
  text: string;
  sig?: string;
}

interface VaultCardProps {
  snapshot: MainnetSnapshot;
  connectedAddress: string | null;
  busy: boolean;
  status: TxStatus | null;
  onClearStatus: () => void;
  onOpenWalletModal: () => void;
  onDeposit: (amountUsdc: number) => Promise<void>;
  onWithdraw: (sharesAmount: number, exactRaw?: string) => Promise<void>;
}

const DEPOSIT_PRESETS = ['1', '5', '25'] as const;
const WITHDRAW_FRACTIONS: Array<{ label: string; frac: number }> = [
  { label: '25%', frac: 0.25 },
  { label: '50%', frac: 0.5 },
  { label: '75%', frac: 0.75 },
  { label: 'Max', frac: 1 },
];

export const VaultCard: React.FC<VaultCardProps> = ({
  snapshot,
  connectedAddress,
  busy,
  status,
  onClearStatus,
  onOpenWalletModal,
  onDeposit,
  onWithdraw,
}) => {
  const [mode, setMode] = useState<'deposit' | 'withdraw'>('deposit');
  const [amountStr, setAmountStr] = useState<string>('1');
  const [dirty, setDirty] = useState<boolean>(false);
  const [useMaxWithdrawRaw, setUseMaxWithdrawRaw] = useState<boolean>(false);

  // Smart default when wallet connects with real USDC balance < 1
  useEffect(() => {
    if (!connectedAddress) {
      setDirty(false);
      setUseMaxWithdrawRaw(false);
      return;
    }
    if (!dirty && snapshot.loaded && mode === 'deposit') {
      if (snapshot.walletUsdc >= 0.01 && snapshot.walletUsdc < 1) {
        setAmountStr(formatMaxUsdc(snapshot.walletUsdc));
      } else if (snapshot.walletUsdc >= 5) {
        setAmountStr('5');
      } else if (snapshot.walletUsdc >= 1) {
        setAmountStr('1');
      }
    }
  }, [connectedAddress, snapshot.loaded, snapshot.walletUsdc, dirty, mode]);

  const parsedAmount = Number(amountStr);
  const validPositive = Number.isFinite(parsedAmount) && parsedAmount > 0;

  const isDeposit = mode === 'deposit';
  const tooSmallDeposit = isDeposit && validPositive && parsedAmount < 0.01;
  const insufficientBalance =
    Boolean(connectedAddress && snapshot.loaded && validPositive) &&
    (isDeposit
      ? parsedAmount > snapshot.walletUsdc + 1e-6
      : parsedAmount > snapshot.walletBvault + 1e-9);

  // Exact ERC-4626 virtual-shares output preview from real on-chain totals
  let previewLine: string | null = null;
  if (validPositive && snapshot.loaded) {
    if (isDeposit) {
      const inAtoms = BigInt(Math.max(0, Math.round(parsedAmount * Number(USDC_SCALE))));
      const outShares = previewDeposit(inAtoms, snapshot.totalAssetsRaw, snapshot.totalSharesRaw);
      const outUi = Number(outShares) / Number(SHARE_SCALE);
      previewLine = `Est. receive ~${formatTokenAmount(outUi, 4)} bVAULT`;
    } else {
      const sharesAtoms =
        useMaxWithdrawRaw && snapshot.walletBvaultRaw !== '0'
          ? BigInt(snapshot.walletBvaultRaw)
          : BigInt(Math.max(0, Math.round(parsedAmount * Number(SHARE_SCALE))));
      const grossOut = previewRedeem(sharesAtoms, snapshot.totalAssetsRaw, snapshot.totalSharesRaw);
      const netOut = (grossOut * BigInt(10_000 - snapshot.withdrawFeeBps)) / 10_000n;
      const outUi = Number(netOut) / Number(USDC_SCALE);
      previewLine = `Est. receive ~${formatUsdExact(outUi, 4).replace(/^\$/, '')} USDC (${(snapshot.withdrawFeeBps / 100).toFixed(2)}% fee)`;
    }
  }

  const switchMode = (next: 'deposit' | 'withdraw') => {
    setMode(next);
    setDirty(false);
    setUseMaxWithdrawRaw(false);
    onClearStatus();
    if (next === 'deposit') {
      if (connectedAddress && snapshot.walletUsdc >= 0.01 && snapshot.walletUsdc < 1) {
        setAmountStr(formatMaxUsdc(snapshot.walletUsdc));
      } else {
        setAmountStr('1');
      }
    } else {
      if (connectedAddress && snapshot.walletBvault > 0) {
        setAmountStr(formatTokenAmount(snapshot.walletBvault, 6));
        setUseMaxWithdrawRaw(true);
      } else {
        setAmountStr('');
      }
    }
  };

  const applyDepositMax = () => {
    setDirty(true);
    onClearStatus();
    if (connectedAddress && snapshot.walletUsdc > 0) {
      setAmountStr(formatMaxUsdc(snapshot.walletUsdc));
    }
  };

  const applyWithdrawFraction = (frac: number) => {
    setDirty(true);
    onClearStatus();
    if (!connectedAddress || snapshot.walletBvault <= 0) {
      setAmountStr('0');
      setUseMaxWithdrawRaw(false);
      return;
    }
    if (frac >= 1) {
      setAmountStr(formatTokenAmount(snapshot.walletBvault, 6));
      setUseMaxWithdrawRaw(true);
    } else {
      setAmountStr(formatTokenAmount(snapshot.walletBvault * frac, 6));
      setUseMaxWithdrawRaw(false);
    }
  };

  let ctaLabel = 'Connect Wallet';
  let ctaDisabled = busy;
  if (busy) {
    ctaLabel = 'Confirm in Wallet...';
  } else if (connectedAddress) {
    if (snapshot.depositsPaused && isDeposit) {
      ctaLabel = 'Deposits Paused';
      ctaDisabled = true;
    } else if (!validPositive) {
      ctaLabel = 'Enter amount';
      ctaDisabled = true;
    } else if (tooSmallDeposit) {
      ctaLabel = 'Minimum 0.01 USDC';
      ctaDisabled = true;
    } else if (insufficientBalance) {
      ctaLabel = isDeposit
        ? `Insufficient USDC (have ${formatTokenAmount(snapshot.walletUsdc, 2)})`
        : `Insufficient bVAULT (have ${formatTokenAmount(snapshot.walletBvault, 4)})`;
      ctaDisabled = true;
    } else {
      ctaLabel = isDeposit
        ? `Deposit ${amountStr} USDC`
        : `Withdraw ${amountStr} bVAULT`;
    }
  }

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!connectedAddress) {
      onOpenWalletModal();
      return;
    }
    if (ctaDisabled) return;
    if (isDeposit) {
      void onDeposit(parsedAmount);
    } else {
      void onWithdraw(
        parsedAmount,
        useMaxWithdrawRaw && snapshot.walletBvaultRaw !== '0' ? snapshot.walletBvaultRaw : undefined,
      );
    }
  };

  const aprDisplay =
    snapshot.liveAprPct !== null ? `${snapshot.liveAprPct.toFixed(1)}%` : snapshot.loaded ? '--' : '...';
  const t22Label =
    snapshot.torosolT22FeeBps !== null
      ? `${(snapshot.torosolT22FeeBps / 100).toFixed(0)}% T22`
      : 'Mainnet';

  return (
    <section className="hero-card" aria-label="BlenderVaults Mainnet Vault">
      <div className="hero-top">
        <h1 className="hero-title">toroSOL / USDC</h1>
        <span className="pill-bvault mono">bVAULT</span>
      </div>

      {/* 3 crisp live mainnet numbers */}
      <div className="stats-strip">
        <div className="stat-cell">
          <div className="stat-label">Vault TVL</div>
          <div className="stat-value mono">
            {snapshot.loaded ? formatUsdExact(snapshot.tvlUsdc, 2) : '...'}
          </div>
          <div className="stat-sub mono">
            {snapshot.loaded ? `${formatTokenAmount(snapshot.totalShares, 2)} bVAULT` : 'Mainnet'}
          </div>
        </div>

        <div className="stat-cell">
          <div className="stat-label">toroSOL Oracle</div>
          <div className="stat-value mono">
            {snapshot.oraclePriceUsd !== null ? formatUsdExact(snapshot.oraclePriceUsd, 2) : '...'}
          </div>
          <div className="stat-sub mono">Live Venue</div>
        </div>

        <div className="stat-cell">
          <div className="stat-label">Mainnet APR</div>
          <div className="stat-value mono accent-emerald">{aprDisplay}</div>
          <div className="stat-sub mono">
            {snapshot.netDeltaBps} bps delta · {t22Label}
          </div>
        </div>
      </div>

      {/* Deposit / Withdraw toggle */}
      <div className="mode-toggle" role="tablist" aria-label="Vault Action">
        <button
          type="button"
          role="tab"
          aria-selected={isDeposit}
          className={`mode-tab ${isDeposit ? 'active' : ''}`}
          onClick={() => switchMode('deposit')}
        >
          Deposit
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={!isDeposit}
          className={`mode-tab ${!isDeposit ? 'active' : ''}`}
          onClick={() => switchMode('withdraw')}
        >
          Withdraw
        </button>
      </div>

      <form className="vault-form" onSubmit={handleSubmit}>
        <div className="amount-header">
          <label htmlFor="vault-amount-input" className="amount-label">
            {isDeposit ? 'USDC Amount' : 'bVAULT Shares'}
          </label>
          <span className="balance-text mono">
            {connectedAddress
              ? isDeposit
                ? `Balance: ${formatTokenAmount(snapshot.walletUsdc, 2)} USDC`
                : `Balance: ${formatTokenAmount(snapshot.walletBvault, 4)} bVAULT`
              : isDeposit
                ? 'SPL USDC'
                : 'Token-2022'}
          </span>
        </div>

        <div className={`amount-box ${insufficientBalance ? 'has-error' : ''}`}>
          <input
            id="vault-amount-input"
            type="number"
            inputMode="decimal"
            min="0"
            step="any"
            value={amountStr}
            onChange={(e) => {
              setDirty(true);
              setUseMaxWithdrawRaw(false);
              setAmountStr(e.target.value);
              onClearStatus();
            }}
            placeholder={isDeposit ? '1.00' : '0.0000'}
            className="amount-input mono"
            autoComplete="off"
          />
          <span className="amount-unit mono">{isDeposit ? 'USDC' : 'bVAULT'}</span>
        </div>

        <div className="preset-row">
          {isDeposit ? (
            <>
              {DEPOSIT_PRESETS.map((val) => (
                <button
                  key={val}
                  type="button"
                  className={`preset-btn mono ${amountStr === val ? 'active' : ''}`}
                  onClick={() => {
                    setDirty(true);
                    setAmountStr(val);
                    onClearStatus();
                  }}
                >
                  ${val}
                </button>
              ))}
              <button
                type="button"
                className="preset-btn mono preset-max"
                disabled={!connectedAddress || snapshot.walletUsdc <= 0}
                onClick={applyDepositMax}
              >
                Max
              </button>
            </>
          ) : (
            WITHDRAW_FRACTIONS.map(({ label, frac }) => (
              <button
                key={label}
                type="button"
                className={`preset-btn mono ${label === 'Max' ? 'preset-max' : ''}`}
                disabled={!connectedAddress || snapshot.walletBvault <= 0}
                onClick={() => applyWithdrawFraction(frac)}
              >
                {label}
              </button>
            ))
          )}
        </div>

        {previewLine && <div className="preview-line mono">{previewLine}</div>}

        <button
          type="submit"
          className={`btn cta-btn ${!connectedAddress || !ctaDisabled ? 'btn-primary' : 'btn-disabled-state'}`}
          disabled={connectedAddress ? ctaDisabled : false}
        >
          {ctaLabel}
        </button>

        {status && (
          <div className={`inline-notice ${status.ok ? 'ok' : 'error'}`} role="status">
            <span>{status.text}</span>
            {status.sig && (
              <a
                href={solscanTxUrl(status.sig)}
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
      </form>
    </section>
  );
};
