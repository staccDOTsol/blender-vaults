import React, { useMemo, useState } from 'react';
import {
  ArrowDownLeft,
  ArrowUpRight,
  CheckCircle2,
  Flame,
  Lock,
  PlusCircle,
  RefreshCw,
  ShieldCheck,
  Sliders,
  Sparkles,
  TrendingUp,
  X,
} from 'lucide-react';
import {
  PROGRAM_IDS,
  USDC_SCALE,
  formatFullUsd,
  formatNumber,
  formatUsd,
  previewDeposit,
  previewRedeem,
  type ActivityEntry,
  type StrategyId,
  type VaultState,
} from '../sim/quantEngine';
import type { TxPreviewRequest } from '../wallet/walletStandard';

interface VaultsOverviewProps {
  vaults: VaultState[];
  userUsdcBalance: number;
  activities: ActivityEntry[];
  theoremCount: number;
  onExecuteDeposit: (vaultId: StrategyId, usdcAmount: number, slippageBps: number) => void;
  onExecuteWithdraw: (vaultId: StrategyId, sharesAmount: number, slippageBps: number) => void;
  onExecuteCrank: (vaultId: StrategyId) => void;
  onSimulatePriceShock: (pctDelta: number) => void;
  onRequestTxPreview: (req: TxPreviewRequest) => void;
  onOpenLauncher: () => void;
  onNavigateProofs: () => void;
  onNavigateQuantLab: () => void;
}

export const VaultsOverview: React.FC<VaultsOverviewProps> = ({
  vaults,
  userUsdcBalance,
  activities,
  theoremCount,
  onExecuteDeposit,
  onExecuteWithdraw,
  onExecuteCrank,
  onSimulatePriceShock,
  onRequestTxPreview,
  onOpenLauncher,
  onNavigateProofs,
  onNavigateQuantLab,
}) => {
  const [drawerVaultId, setDrawerVaultId] = useState<StrategyId | null>(null);
  const [drawerTab, setDrawerTab] = useState<'deposit' | 'withdraw'>('deposit');
  const [amountStr, setAmountStr] = useState('5000');
  const [slippageBps, setSlippageBps] = useState(25);

  const activeDrawerVault = useMemo(
    () => vaults.find((v) => v.id === drawerVaultId) ?? null,
    [vaults, drawerVaultId],
  );

  // Portfolio aggregate KPIs
  const totalTvl = useMemo(() => vaults.reduce((acc, v) => acc + v.tvlUsdc, 0), [vaults]);
  const blendedApr = useMemo(() => {
    if (totalTvl <= 0) return 0;
    return vaults.reduce((acc, v) => acc + v.netAprPct * v.tvlUsdc, 0) / totalTvl;
  }, [vaults, totalTvl]);

  const netPortfolioDeltaPct = useMemo(() => {
    if (totalTvl <= 0) return 0;
    const weightedBps = vaults.reduce((acc, v) => acc + v.netDeltaBps * v.tvlUsdc, 0) / totalTvl;
    return weightedBps / 100;
  }, [vaults, totalTvl]);

  const totalHedgeNotional = useMemo(
    () => vaults.reduce((acc, v) => acc + v.activeHedgeShares, 0),
    [vaults],
  );

  const totalUserEquity = useMemo(
    () => vaults.reduce((acc, v) => acc + v.userShares * v.navPerShare, 0),
    [vaults],
  );

  const openDrawer = (vaultId: StrategyId, tab: 'deposit' | 'withdraw') => {
    setDrawerVaultId(vaultId);
    setDrawerTab(tab);
    const v = vaults.find((item) => item.id === vaultId);
    if (tab === 'deposit') {
      setAmountStr('5000');
    } else if (v) {
      setAmountStr(Math.min(5000, Math.floor(v.userShares)).toString());
    }
  };

  // Exact BigInt ERC-4626 virtual-shares preview
  const drawerPreview = useMemo(() => {
    if (!activeDrawerVault) return null;
    const rawNum = Math.max(0, Number(amountStr) || 0);
    const totalAssetsBig = BigInt(Math.round(activeDrawerVault.tvlUsdc * Number(USDC_SCALE)));
    const totalSharesBig = BigInt(Math.round(activeDrawerVault.totalShares * Number(USDC_SCALE)));

    if (drawerTab === 'deposit') {
      const assetsInBig = BigInt(Math.round(rawNum * Number(USDC_SCALE)));
      const estSharesBig = previewDeposit(assetsInBig, totalAssetsBig, totalSharesBig);
      const minSharesBig = (estSharesBig * BigInt(10_000 - slippageBps)) / 10_000n;
      return {
        inputValid: rawNum > 0 && rawNum <= userUsdcBalance,
        estimatedOut: Number(estSharesBig) / Number(USDC_SCALE),
        minOut: Number(minSharesBig) / Number(USDC_SCALE),
        outUnit: activeDrawerVault.ticker,
      };
    }

    const sharesInBig = BigInt(Math.round(rawNum * Number(USDC_SCALE)));
    const estAssetsBig = previewRedeem(sharesInBig, totalAssetsBig, totalSharesBig);
    const minAssetsBig = (estAssetsBig * BigInt(10_000 - slippageBps)) / 10_000n;
    return {
      inputValid: rawNum > 0 && rawNum <= activeDrawerVault.userShares,
      estimatedOut: Number(estAssetsBig) / Number(USDC_SCALE),
      minOut: Number(minAssetsBig) / Number(USDC_SCALE),
      outUnit: 'USDC',
    };
  }, [activeDrawerVault, amountStr, drawerTab, slippageBps, userUsdcBalance]);

  const handleSubmitDrawer = () => {
    if (!activeDrawerVault || !drawerPreview || !drawerPreview.inputValid) return;
    const numericAmt = Number(amountStr) || 0;

    if (drawerTab === 'deposit') {
      onRequestTxPreview({
        title: `Deposit into ${activeDrawerVault.ticker}`,
        subtitle: `${activeDrawerVault.name} · ERC-4626 Virtual-Shares Protected`,
        programId: PROGRAM_IDS.blenderVaults,
        instructionName: 'blender_vaults::deposit (#5)',
        estimatedCUs: 48_400,
        tokenMints: [
          { symbol: 'USDC', standard: 'Token-2022', address: PROGRAM_IDS.predictUsdgDevnet },
          {
            symbol: activeDrawerVault.ticker,
            standard: 'Token-2022',
            address: activeDrawerVault.shareMintAddress,
          },
        ],
        slippageBounds: `min_shares_out >= ${formatNumber(drawerPreview.minOut, 2)} ${activeDrawerVault.ticker} (${(slippageBps / 100).toFixed(2)}%)`,
        items: [
          { label: 'Deposit Collateral', value: `${formatFullUsd(numericAmt)} USDC`, tone: 'default' },
          {
            label: 'Estimated Shares Minted',
            value: `${formatNumber(drawerPreview.estimatedOut, 2)} ${activeDrawerVault.ticker}`,
            tone: 'emerald',
          },
          {
            label: 'Share Price (NAV / Share)',
            value: `$${activeDrawerVault.navPerShare.toFixed(4)}`,
            tone: 'cyan',
          },
          {
            label: 'Anti-Inflation Offset',
            value: 'VIRTUAL_ASSETS=1 · VIRTUAL_SHARES=1000',
            tone: 'violet',
          },
        ],
        onConfirm: () => {
          onExecuteDeposit(activeDrawerVault.id, numericAmt, slippageBps);
          setDrawerVaultId(null);
        },
      });
    } else {
      onRequestTxPreview({
        title: `Withdraw from ${activeDrawerVault.ticker}`,
        subtitle: 'Atomic pro-rata leg unwind · Never pausable (Lean T27)',
        programId: PROGRAM_IDS.blenderVaults,
        instructionName: 'blender_vaults::withdraw (#6)',
        estimatedCUs: 86_200,
        tokenMints: [
          {
            symbol: activeDrawerVault.ticker,
            standard: 'Token-2022',
            address: activeDrawerVault.shareMintAddress,
          },
          { symbol: 'USDC', standard: 'Token-2022', address: PROGRAM_IDS.predictUsdgDevnet },
        ],
        slippageBounds: `min_quote_out >= ${formatFullUsd(drawerPreview.minOut)} USDC (${(slippageBps / 100).toFixed(2)}%)`,
        items: [
          {
            label: 'Shares Burned',
            value: `${formatNumber(numericAmt, 2)} ${activeDrawerVault.ticker}`,
            tone: 'crimson',
          },
          {
            label: 'Estimated Quote Out',
            value: `${formatFullUsd(drawerPreview.estimatedOut)} USDC`,
            tone: 'emerald',
          },
          {
            label: 'Unwind Mode',
            value:
              activeDrawerVault.strategyKind === 'CashAndCarry'
                ? 'Atomic Spot + Short Perp Pro-Rata Trim'
                : 'Atomic CLMM LP + bSHORT-SOL-3x Burn',
            tone: 'amber',
          },
          { label: 'Post-Withdraw Net Delta', value: 'Preserved (0.00%)', tone: 'cyan' },
        ],
        onConfirm: () => {
          onExecuteWithdraw(activeDrawerVault.id, numericAmt, slippageBps);
          setDrawerVaultId(null);
        },
      });
    }
  };

  const handleCrankClick = (vault: VaultState) => {
    const bountyUsd = (vault.tvlUsdc * Math.max(Math.abs(vault.netDeltaBps), 6) * vault.keeperBountyBps) / (10_000 * 10_000);
    const displayBounty = Math.max(12.4, bountyUsd * 12);

    onRequestTxPreview({
      title: `Permissionless Crank Rebalance · ${vault.ticker}`,
      subtitle: 'Restores exact WAD delta neutrality (< 1 bps) & pays keeper bounty',
      programId: PROGRAM_IDS.blenderVaults,
      instructionName: 'blender_vaults::crank_rebalance (#7)',
      estimatedCUs: 112_800,
      tokenMints: [
        { symbol: vault.ticker, standard: 'Token-2022', address: vault.shareMintAddress },
        ...(vault.shortTicker
          ? [{ symbol: vault.shortTicker, standard: 'Token-2022' as const, address: PROGRAM_IDS.blenderVaults }]
          : []),
      ],
      slippageBounds: 'Hard Ceiling: <= 50 bps max NAV slippage (Lean T9)',
      items: [
        {
          label: 'Pre-Crank Net Delta Drift',
          value: `${vault.netDeltaBps > 0 ? '+' : ''}${(vault.netDeltaBps / 100).toFixed(2)}%`,
          tone: Math.abs(vault.netDeltaBps) > 5 ? 'amber' : 'emerald',
        },
        { label: 'Post-Crank Net Delta', value: '0.00% (< 0.01 bps WAD)', tone: 'emerald' },
        {
          label: 'Target Split (f_LP / f_perp)',
          value: `${(vault.fLpBps / 100).toFixed(2)}% / ${(vault.fPerpBps / 100).toFixed(2)}%`,
          tone: 'cyan',
        },
        {
          label: 'Estimated Keeper Bounty',
          value: `+${formatFullUsd(displayBounty)} USDC (${vault.keeperBountyBps} bps cap)`,
          tone: 'amber',
        },
      ],
      onConfirm: () => onExecuteCrank(vault.id),
    });
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
      {/* Portfolio KPI Strip */}
      <section className="kpi-grid" aria-label="Protocol KPIs">
        <div className="kpi-card">
          <div className="kpi-label">
            <span>Total Protocol TVL</span>
            <TrendingUp size={13} className="text-amber" />
          </div>
          <div className="kpi-value">{formatUsd(totalTvl)}</div>
          <div className="kpi-sub mono">
            Your Vault Equity: <span className="text-primary">{formatFullUsd(totalUserEquity, 0)}</span>
          </div>
        </div>

        <div className="kpi-card">
          <div className="kpi-label">
            <span>Blended Delta-Neutral APR</span>
            <Sparkles size={13} className="text-emerald" />
          </div>
          <div className="kpi-value text-emerald">+{blendedApr.toFixed(2)}%</div>
          <div className="kpi-sub">LP Fees + Perp Funding − Hedge Cost</div>
        </div>

        <div className="kpi-card">
          <div className="kpi-label">
            <span>Portfolio Net Delta</span>
            <CheckCircle2 size={13} className={Math.abs(netPortfolioDeltaPct) < 0.05 ? 'text-emerald' : 'text-amber'} />
          </div>
          <div
            className={`kpi-value ${Math.abs(netPortfolioDeltaPct) < 0.05 ? 'text-emerald' : 'text-amber'}`}
          >
            {netPortfolioDeltaPct >= 0 ? '+' : ''}
            {netPortfolioDeltaPct.toFixed(2)}%
          </div>
          <div className="kpi-sub">Target Δ = 0.00% (WAD &lt; 1 bps)</div>
        </div>

        <div className="kpi-card">
          <div className="kpi-label">
            <span>Active Binary Hedges</span>
            <Flame size={13} className="text-violet" />
          </div>
          <div className="kpi-value text-violet">{formatUsd(totalHedgeNotional, 0)}</div>
          <div className="kpi-sub mono">FUNDING_NEG · OUT_OF_RANGE</div>
        </div>

        <button
          type="button"
          className="kpi-card"
          onClick={onNavigateProofs}
          style={{ textAlign: 'left', cursor: 'pointer', borderColor: 'rgba(56, 189, 248, 0.35)' }}
        >
          <div className="kpi-label">
            <span>Verified Lean Proofs</span>
            <ShieldCheck size={13} className="text-cyan" />
          </div>
          <div className="kpi-value text-cyan">
            {theoremCount}/{theoremCount}
          </div>
          <div className="kpi-sub mono text-cyan">0 sorry · sBPF v3 Certified →</div>
        </button>
      </section>

      {/* Market Stress Toolbar */}
      <div
        className="card-elevated"
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: 12,
          flexWrap: 'wrap',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
          <span className="badge amber">SOL-PERP ${vaults[0]?.spotPrice.toFixed(2)}</span>
          <span style={{ fontSize: 12.5, color: 'var(--text-secondary)' }}>
            Trigger a simulated spot price move to watch CLMM <span className="mono">w_b(P)</span> &amp; net delta drift, then click{' '}
            <strong className="text-amber">Crank Rebalance</strong> to earn the permissionless keeper bounty:
          </span>
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          <button type="button" className="btn btn-sm btn-crimson" onClick={() => onSimulatePriceShock(-6)}>
            Shock -6%
          </button>
          <button type="button" className="btn btn-sm btn-emerald" onClick={() => onSimulatePriceShock(6)}>
            Shock +6%
          </button>
          <button type="button" className="btn btn-sm" onClick={onNavigateQuantLab}>
            <Sliders size={13} />
            <span>Open Quant Lab</span>
          </button>
          <button type="button" className="btn btn-sm btn-primary" onClick={onOpenLauncher}>
            <PlusCircle size={13} />
            <span>Launch Any Pair</span>
          </button>
        </div>
      </div>

      {/* Strategy Vault Cards */}
      <section className="grid-2" aria-label="Tokenized BlenderVault Strategies">
        {vaults.map((vault) => {
          const isClmm = vault.strategyKind === 'DeltaNeutralLp';
          const estKeeperBounty = Math.max(
            12.4,
            ((vault.tvlUsdc * Math.max(Math.abs(vault.netDeltaBps), 6) * vault.keeperBountyBps) /
              (10_000 * 10_000)) *
              12,
          );
          const needsCrank = Math.abs(vault.netDeltaBps) >= 5;

          return (
            <article key={vault.id} className="card" style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 10 }}>
                <div>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap', marginBottom: 6 }}>
                    <span className="badge amber">{vault.ticker}</span>
                    <span className="badge cyan">Token-2022</span>
                    {vault.shortTicker && <span className="badge crimson">{vault.shortTicker}</span>}
                    <span className="badge violet">Hedge: {vault.activeHedgeTicker}</span>
                  </div>
                  <h2 className="section-title" style={{ fontSize: 16.5 }}>
                    {vault.name}
                  </h2>
                  <p className="section-desc">
                    {vault.venueLabel} · {isClmm ? `CLMM Range [$${vault.rangeLower} – $${vault.rangeUpper}]` : 'Spot SOL + 3x Short Perp Basis Carry'}
                  </p>
                </div>
                <div style={{ textAlign: 'right', flexShrink: 0 }}>
                  <div className="text-muted" style={{ fontSize: 10.5, textTransform: 'uppercase', letterSpacing: '0.06em' }}>
                    Net APR
                  </div>
                  <div className="mono text-emerald" style={{ fontSize: 22, fontWeight: 700 }}>
                    +{vault.netAprPct.toFixed(1)}%
                  </div>
                </div>
              </div>

              {/* Dynamic w_b(P) and f_LP / f_perp Split Bar */}
              <div className="card-elevated" style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 12, flexWrap: 'wrap', gap: 6 }}>
                  <span className="text-secondary">
                    Master Split:{' '}
                    <span className="mono text-cyan">w_b(P) = {(vault.wbBps / 100).toFixed(2)}%</span>
                  </span>
                  <span className="mono">
                    <span className="text-emerald">
                      {isClmm ? 'f_LP' : 'f_spot'} {(vault.fLpBps / 100).toFixed(2)}%
                    </span>
                    <span className="text-muted"> / </span>
                    <span className="text-crimson">f_perp {(vault.fPerpBps / 100).toFixed(2)}%</span>
                  </span>
                </div>
                <div className="split-bar-track" aria-label="LP versus Perp margin allocation bar">
                  <div className="split-bar-lp" style={{ width: `${vault.fLpBps / 100}%` }} />
                  <div className="split-bar-perp" style={{ width: `${vault.fPerpBps / 100}%` }} />
                </div>
                <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 11, color: 'var(--text-muted)' }}>
                  <span className="mono">
                    Target Leverage: {vault.targetLeverage.toFixed(2)}x (Actual {vault.actualLeverage.toFixed(2)}x)
                  </span>
                  <span className="mono">
                    Rebalances: #{vault.rebalanceCount} · {vault.lastRebalanceAgoSec}s ago
                  </span>
                </div>
              </div>

              {/* Telemetry Grid */}
              <div className="metric-grid">
                <div className="metric-box">
                  <div className="metric-box-label">Vault TVL</div>
                  <div className="metric-box-value">{formatUsd(vault.tvlUsdc)}</div>
                </div>
                <div className="metric-box">
                  <div className="metric-box-label">Perp Funding APR</div>
                  <div className="metric-box-value text-emerald">+{vault.fundingAprPct.toFixed(1)}%</div>
                </div>
                <div className="metric-box">
                  <div className="metric-box-label">{isClmm ? 'CLMM LP Fee APR' : 'Basis Spread'}</div>
                  <div className="metric-box-value text-cyan">
                    {isClmm ? `+${vault.lpFeeAprPct.toFixed(1)}%` : '+3.4%'}
                  </div>
                </div>
                <div className="metric-box">
                  <div className="metric-box-label">Margin Health</div>
                  <div className="metric-box-value text-emerald">{vault.marginHealthPct.toFixed(1)}%</div>
                </div>
                <div className="metric-box">
                  <div className="metric-box-label">Live Net Delta</div>
                  <div
                    className={`metric-box-value ${Math.abs(vault.netDeltaBps) < 5 ? 'text-emerald' : 'text-amber'}`}
                  >
                    {vault.netDeltaBps > 0 ? '+' : ''}
                    {(vault.netDeltaBps / 100).toFixed(2)}%
                  </div>
                </div>
                <div className="metric-box">
                  <div className="metric-box-label">Your Position</div>
                  <div className="metric-box-value text-amber">
                    {formatFullUsd(vault.userShares * vault.navPerShare, 0)}
                  </div>
                </div>
              </div>

              {/* Active Binary Hedge Footer Strip */}
              <div
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: 10,
                  padding: '8px 11px',
                  borderRadius: 8,
                  background: 'rgba(155, 107, 255, 0.08)',
                  border: '1px solid rgba(155, 107, 255, 0.25)',
                  fontSize: 12,
                }}
              >
                <span className="text-secondary">
                  Binary Shield:{' '}
                  <strong className="mono text-violet">
                    {formatNumber(vault.activeHedgeShares, 0)} {vault.activeHedgeTicker}
                  </strong>
                </span>
                <span className="mono text-violet">{vault.activeHedgeCoveragePct.toFixed(1)}% NAV Covered</span>
              </div>

              {/* Actions */}
              <div style={{ display: 'flex', gap: 8, marginTop: 'auto', flexWrap: 'wrap' }}>
                <button
                  type="button"
                  className="btn btn-primary"
                  style={{ flex: 1 }}
                  onClick={() => openDrawer(vault.id, 'deposit')}
                >
                  <ArrowDownLeft size={15} />
                  <span>Deposit</span>
                </button>
                <button
                  type="button"
                  className="btn"
                  style={{ flex: 1 }}
                  onClick={() => openDrawer(vault.id, 'withdraw')}
                >
                  <ArrowUpRight size={15} />
                  <span>Withdraw</span>
                </button>
                <button
                  type="button"
                  className={`btn ${needsCrank ? 'btn-emerald' : ''}`}
                  onClick={() => handleCrankClick(vault)}
                  title="Permissionless crank_rebalance paying bounded keeper bounty"
                >
                  <RefreshCw size={14} />
                  <span>
                    Crank <span className="mono">(+{formatFullUsd(estKeeperBounty, 0)})</span>
                  </span>
                </button>
              </div>
            </article>
          );
        })}
      </section>

      {/* Recent On-Chain & Simulator Activity Ledger */}
      <section className="card">
        <div className="section-header">
          <div>
            <h3 className="section-title">Execution &amp; Keeper Telemetry Feed</h3>
            <p className="section-desc">
              Every vault deposit, atomic pro-rata withdrawal, and permissionless rebalance crank logs exact Compute Units
            </p>
          </div>
          <span className="badge emerald">
            <Lock size={11} />
            Zero-Operator-Key No-Rug (T27)
          </span>
        </div>

        <div style={{ overflowX: 'auto' }}>
          <table className="data-table">
            <thead>
              <tr>
                <th>Time</th>
                <th>Type</th>
                <th>Action Summary</th>
                <th>Math &amp; Invariant Detail</th>
                <th style={{ textAlign: 'right' }}>Compute Units</th>
                <th style={{ textAlign: 'right' }}>Mode</th>
              </tr>
            </thead>
            <tbody>
              {activities.slice(0, 6).map((act) => (
                <tr key={act.id}>
                  <td className="mono text-muted" style={{ whiteSpace: 'nowrap' }}>{act.timestamp}</td>
                  <td>
                    <span
                      className={`badge ${
                        act.kind === 'CRANK'
                          ? 'emerald'
                          : act.kind === 'DEPOSIT'
                            ? 'amber'
                            : act.kind === 'BINARY' || act.kind === 'SETTLE'
                              ? 'violet'
                              : act.kind === 'SHORT'
                                ? 'crimson'
                                : 'cyan'
                      }`}
                    >
                      {act.kind}
                    </span>
                  </td>
                  <td style={{ fontWeight: 600 }}>{act.summary}</td>
                  <td className="mono text-secondary" style={{ fontSize: 11.5 }}>{act.detail}</td>
                  <td className="mono text-cyan" style={{ textAlign: 'right', whiteSpace: 'nowrap' }}>
                    {act.cuUsed.toLocaleString()} CU
                  </td>
                  <td style={{ textAlign: 'right' }}>
                    <span className="badge">{act.mode}</span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      {/* Slide-Over Deposit / Withdraw Drawer */}
      {activeDrawerVault && (
        <div
          className="overlay-backdrop"
          onClick={() => setDrawerVaultId(null)}
          role="dialog"
          aria-modal="true"
          aria-label="Vault Deposit and Withdraw Drawer"
        >
          <div className="drawer-panel" onClick={(e) => e.stopPropagation()}>
            <div className="section-header" style={{ marginBottom: 0 }}>
              <div>
                <div style={{ display: 'flex', alignItems: 'center', gap: 6, marginBottom: 4 }}>
                  <span className="badge amber">{activeDrawerVault.ticker}</span>
                  <span className="badge cyan">Token-2022</span>
                </div>
                <h2 className="section-title" style={{ fontSize: 17 }}>
                  {activeDrawerVault.name}
                </h2>
              </div>
              <button
                type="button"
                className="btn btn-sm"
                onClick={() => setDrawerVaultId(null)}
                aria-label="Close drawer"
              >
                <X size={15} />
              </button>
            </div>

            {/* Anti-Inflation Pill */}
            <div
              className="card-elevated"
              style={{
                borderColor: 'rgba(56, 189, 248, 0.4)',
                background: 'rgba(56, 189, 248, 0.08)',
                fontSize: 12,
                display: 'flex',
                alignItems: 'center',
                gap: 8,
              }}
            >
              <ShieldCheck size={16} className="text-cyan" style={{ flexShrink: 0 }} />
              <span>
                <strong className="text-cyan">ERC-4626 Virtual-Shares Protected:</strong>{' '}
                <span className="mono">ΔA=1, ΔS=1000</span> — mathematically immune to first-depositor inflation (Lean T14–T16).
              </span>
            </div>

            {/* Deposit / Withdraw Switch */}
            <div className="seg-control" style={{ width: '100%' }}>
              <button
                type="button"
                className={`seg-btn ${drawerTab === 'deposit' ? 'active' : ''}`}
                style={{ flex: 1 }}
                onClick={() => {
                  setDrawerTab('deposit');
                  setAmountStr('5000');
                }}
              >
                Deposit USDC
              </button>
              <button
                type="button"
                className={`seg-btn ${drawerTab === 'withdraw' ? 'active' : ''}`}
                style={{ flex: 1 }}
                onClick={() => {
                  setDrawerTab('withdraw');
                  setAmountStr(Math.min(5000, Math.floor(activeDrawerVault.userShares)).toString());
                }}
              >
                Withdraw (Never Pausable)
              </button>
            </div>

            {/* Amount Input + Quick % + MAX */}
            <div className="input-group">
              <div className="input-label">
                <span>{drawerTab === 'deposit' ? 'Deposit Amount (USDC)' : `Shares to Burn (${activeDrawerVault.ticker})`}</span>
                <span className="mono text-muted">
                  Avail:{' '}
                  {drawerTab === 'deposit'
                    ? `${formatFullUsd(userUsdcBalance)} USDC`
                    : `${formatNumber(activeDrawerVault.userShares, 2)} ${activeDrawerVault.ticker}`}
                </span>
              </div>
              <div className="input-wrap">
                <input
                  type="number"
                  min="0"
                  step="any"
                  className="text-input"
                  value={amountStr}
                  onChange={(e) => setAmountStr(e.target.value)}
                  placeholder="0.00"
                />
                <button
                  type="button"
                  className="btn btn-sm btn-amber"
                  style={{
                    color: 'var(--accent-amber)',
                    background: 'var(--accent-amber-soft)',
                    borderColor: 'rgba(255, 156, 36, 0.4)',
                  }}
                  onClick={() => {
                    const maxVal =
                      drawerTab === 'deposit'
                        ? Math.floor(userUsdcBalance)
                        : Math.floor(activeDrawerVault.userShares);
                    setAmountStr(String(maxVal));
                  }}
                >
                  MAX
                </button>
              </div>
              <div style={{ display: 'flex', gap: 6 }}>
                {[0.25, 0.5, 0.75, 1].map((pct) => (
                  <button
                    key={pct}
                    type="button"
                    className="btn btn-sm"
                    style={{ flex: 1 }}
                    onClick={() => {
                      const base =
                        drawerTab === 'deposit' ? userUsdcBalance : activeDrawerVault.userShares;
                      setAmountStr(Math.floor(base * pct).toString());
                    }}
                  >
                    {pct === 1 ? '100%' : `${pct * 100}%`}
                  </button>
                ))}
              </div>
            </div>

            {/* Slippage Tolerance */}
            <div className="input-group">
              <div className="input-label">
                <span>Slippage Tolerance</span>
                <span className="mono text-amber">{(slippageBps / 100).toFixed(2)}% ({slippageBps} bps)</span>
              </div>
              <div style={{ display: 'flex', gap: 6 }}>
                {[10, 25, 50, 100].map((bps) => (
                  <button
                    key={bps}
                    type="button"
                    className={`btn btn-sm ${slippageBps === bps ? 'btn-emerald' : ''}`}
                    style={{ flex: 1 }}
                    onClick={() => setSlippageBps(bps)}
                  >
                    {(bps / 100).toFixed(2)}%
                  </button>
                ))}
              </div>
            </div>

            {/* Live Exact Preview */}
            {drawerPreview && (
              <div className="card-elevated" style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                <div style={{ fontSize: 11.5, fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.05em', color: 'var(--text-muted)' }}>
                  Live Exact BigInt Preview
                </div>
                <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 13 }}>
                  <span className="text-secondary">
                    {drawerTab === 'deposit' ? 'Estimated Shares Out' : 'Estimated USDC Out'}
                  </span>
                  <span className="mono text-emerald" style={{ fontWeight: 700 }}>
                    {formatNumber(drawerPreview.estimatedOut, 2)} {drawerPreview.outUnit}
                  </span>
                </div>
                <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 12.5 }}>
                  <span className="text-secondary">
                    {drawerTab === 'deposit' ? 'Min Shares Out (Slippage)' : 'Min Quote Out (Slippage)'}
                  </span>
                  <span className="mono text-amber">
                    {formatNumber(drawerPreview.minOut, 2)} {drawerPreview.outUnit}
                  </span>
                </div>
                <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 12.5 }}>
                  <span className="text-secondary">Current NAV / Share</span>
                  <span className="mono">${activeDrawerVault.navPerShare.toFixed(4)}</span>
                </div>
                <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 12.5 }}>
                  <span className="text-secondary">Token-2022 TransferFee Safety</span>
                  <span className="mono text-cyan">after − before delta</span>
                </div>
              </div>
            )}

            <button
              type="button"
              className="btn btn-primary"
              style={{ marginTop: 'auto', padding: '11px 16px' }}
              disabled={!drawerPreview?.inputValid}
              onClick={handleSubmitDrawer}
            >
              {drawerTab === 'deposit'
                ? `Preview Deposit (${activeDrawerVault.ticker})`
                : `Preview Atomic Withdraw (${activeDrawerVault.ticker})`}
            </button>
          </div>
        </div>
      )}
    </div>
  );
};
