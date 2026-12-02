import React, { useMemo, useState } from 'react';
import {
  ArrowDownUp,
  Building2,
  CheckCircle2,
  Compass,
  Landmark,
  PlusCircle,
  Sparkles,
  Zap,
} from 'lucide-react';
import {
  ECO_VENUES,
  SUNSET_EXCLUDED_PROTOCOLS,
  type PermissionlessBank,
  type VenueCategory,
} from '../sim/ecoVenues';
import { PROGRAM_IDS, formatFullUsd, formatNumber, formatUsd, shortAddr } from '../sim/quantEngine';
import type { TxPreviewRequest } from '../wallet/walletStandard';

interface EcoRouterProps {
  banks: PermissionlessBank[];
  onSupplyBank: (bankId: string, amountUsd: number) => void;
  onBorrowBank: (bankId: string, amountUsd: number) => void;
  onOpenLauncher: () => void;
  onApplyRouteToQuantLab: (preset: 'positive' | 'negative' | 'hybrid-175') => void;
  onRequestTxPreview: (req: TxPreviewRequest) => void;
}

const CATEGORIES: Array<{ id: 'all' | VenueCategory; label: string }> = [
  { id: 'all', label: 'All Solana Venues (17)' },
  { id: 'banks-prime', label: 'Marginfi v2 · Project 0 · Banks' },
  { id: 'perps', label: 'Perps & Aggregators' },
  { id: 'rates-yield', label: 'Rate & PT/YT Strips' },
  { id: 'flash', label: 'Flash Loans' },
  { id: 'binary', label: 'Binary & pm-AMM' },
  { id: 'collateral', label: 'Yielding Collateral' },
];

export const EcoRouter: React.FC<EcoRouterProps> = ({
  banks,
  onSupplyBank,
  onBorrowBank,
  onOpenLauncher,
  onApplyRouteToQuantLab,
  onRequestTxPreview,
}) => {
  const [category, setCategory] = useState<'all' | VenueCategory>('all');
  const [regime, setRegime] = useState<'positive' | 'negative' | 'hybrid-175'>('hybrid-175');
  const [bankAmountStr, setBankAmountStr] = useState('2500');

  const filteredVenues = useMemo(
    () => (category === 'all' ? ECO_VENUES : ECO_VENUES.filter((v) => v.category === category)),
    [category],
  );

  const recommendedStack = useMemo(() => {
    if (regime === 'positive') {
      return {
        title: 'Positive Funding Harvest Stack (Cash-and-Carry + CLMM)',
        route: 'Phoenix Perps (5x Short) + Drift v2 HLM + JitoSOL Yielding Margin + $PREDICT FUNDING_NEG Shield',
        effectiveFlp: '94.6% (Multi-Venue Split-Delta)',
        estNetApr: '+36.4% APR',
        liqBuffer: '+31.5% Spot Buffer',
      };
    }
    if (regime === 'negative') {
      return {
        title: 'Negative Funding Flip Stack (Reverse Cash-and-Carry)',
        route: 'Marginfi v2 / BlenderVenue Bank (Borrow Base) + bLONG-Lx (Phoenix/Drift Long Perp) + $PREDICT FUNDING_POS',
        effectiveFlp: '100.0% Delta-Matched Reverse Arb',
        estNetApr: '+28.9% APR (Profits When Funding < 0!)',
        liqBuffer: '+38.0% Downside Buffer',
      };
    }
    return {
      title: 'Stack B / E Max-Efficiency Engine (DefiTuna 3× Borrow-Base + Phoenix Gamma + $PREDICT Tail Shield)',
      route: 'DefiTuna / Marginfi v2 / Project 0 (0.xyz) + Jupiter Lend 0 bps Flash + Phoenix 15× Gamma + OUT_OF_RANGE Shield',
      effectiveFlp: '285.0% Effective f_LP (> 100%!)',
      estNetApr: '+119.7% – +129.7% APR',
      liqBuffer: 'Survives +42% / -54% Un-Rebalanced',
    };
  }, [regime]);

  const handleBankAction = (bank: PermissionlessBank, action: 'supply' | 'borrow') => {
    const usd = Math.max(100, Number(bankAmountStr) || 1000);
    const ixName =
      action === 'supply' ? 'blender_venue::deposit_bank (#14)' : 'blender_venue::borrow_bank (#15)';
    onRequestTxPreview({
      title: `${action === 'supply' ? 'Supply to' : 'Borrow Base from'} ${bank.symbol} Bank`,
      subtitle: `${bank.venueSource} · Permissionless any-mint lending bank`,
      programId:
        bank.venueSource === 'Marginfi v2' || bank.venueSource === 'Project 0 (p0)'
          ? PROGRAM_IDS.marginfiV2
          : PROGRAM_IDS.blenderVenue,
      instructionName: ixName,
      estimatedCUs: 46_500,
      tokenMints: [{ symbol: bank.symbol, standard: bank.standard, address: bank.mintAddress }],
      slippageBounds: `Max LTV ${bank.maxLtvPct}% · Health Guard >= 1.15x`,
      items: [
        { label: 'Bank Venue', value: bank.venueSource, tone: 'cyan' },
        { label: action === 'supply' ? 'Supply Value' : 'Borrow Value', value: formatFullUsd(usd), tone: action === 'supply' ? 'emerald' : 'amber' },
        { label: 'Rate', value: action === 'supply' ? `+${bank.supplyAprPct}% Supply APR` : `-${bank.borrowAprPct}% Borrow APR`, tone: action === 'supply' ? 'emerald' : 'crimson' },
        { label: 'DN Use Case', value: 'Reverse Cash-and-Carry / Borrow-Base LP (>100% f_LP)', tone: 'violet' },
      ],
      onConfirm: () => {
        if (action === 'supply') onSupplyBank(bank.id, usd);
        else onBorrowBank(bank.id, usd);
      },
    });
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
      <div className="section-header" style={{ marginBottom: 0 }}>
        <div>
          <h1 className="section-title" style={{ fontSize: 19 }}>
            <Compass size={19} className="text-amber" />
            Solana Eco-Wide Leverage, Funding Router &amp; Permissionless Banks
          </h1>
          <p className="section-desc">
            Unified multi-venue DN capital-efficiency stack spanning <span className="mono">Marginfi v2</span>, <span className="mono">Project 0 (p0)</span>, <span className="mono">Kamino v2</span>, <span className="mono">DefiTuna</span>, <span className="mono">Loopscale</span>, <span className="mono">Phoenix</span>, <span className="mono">Drift HLM</span>, <span className="mono">Ranger</span>, and native <span className="mono">VenueBanks</span>
          </p>
        </div>
        <button type="button" className="btn btn-primary btn-sm" onClick={onOpenLauncher}>
          <PlusCircle size={14} />
          <span>Init Permissionless Bank / Vault</span>
        </button>
      </div>

      {/* Optimal Route Scorer Banner */}
      <section
        className="card"
        style={{
          borderColor: 'rgba(16, 229, 160, 0.38)',
          background: 'linear-gradient(135deg, rgba(16, 229, 160, 0.07), rgba(20, 16, 38, 0.98))',
          display: 'flex',
          flexDirection: 'column',
          gap: 12,
        }}
      >
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <Sparkles size={16} className="text-emerald" />
            <strong style={{ fontFamily: 'var(--font-display)', fontSize: 15 }}>
              Eco-Wide Best-Route DN Stack Optimizer
            </strong>
          </div>
          <div className="seg-control">
            <button
              type="button"
              className={`seg-btn ${regime === 'hybrid-175' ? 'active' : ''}`}
              onClick={() => setRegime('hybrid-175')}
            >
              Max LP Eff. (f_LP &gt; 100%)
            </button>
            <button
              type="button"
              className={`seg-btn ${regime === 'positive' ? 'active' : ''}`}
              onClick={() => setRegime('positive')}
            >
              Positive Funding (+24%)
            </button>
            <button
              type="button"
              className={`seg-btn ${regime === 'negative' ? 'active' : ''}`}
              onClick={() => setRegime('negative')}
            >
              Negative Funding (-19%)
            </button>
          </div>
        </div>

        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 16, flexWrap: 'wrap' }}>
          <div style={{ flex: 1, minWidth: 300 }}>
            <div style={{ fontWeight: 700, fontSize: 14.5, color: 'var(--text-primary)' }}>
              {recommendedStack.title}
            </div>
            <div className="mono text-cyan" style={{ fontSize: 12, marginTop: 4 }}>
              {recommendedStack.route}
            </div>
          </div>

          <div style={{ display: 'flex', gap: 10, alignItems: 'center', flexWrap: 'wrap' }}>
            <div className="metric-box" style={{ minWidth: 140 }}>
              <div className="metric-box-label">Effective f_LP</div>
              <div className="metric-box-value text-emerald">{recommendedStack.effectiveFlp}</div>
            </div>
            <div className="metric-box" style={{ minWidth: 130 }}>
              <div className="metric-box-label">Projected Net APR</div>
              <div className="metric-box-value text-amber">{recommendedStack.estNetApr}</div>
            </div>
            <button
              type="button"
              className="btn btn-emerald"
              onClick={() => onApplyRouteToQuantLab(regime)}
            >
              <Zap size={14} />
              <span>Simulate in Quant Lab →</span>
            </button>
          </div>
        </div>
      </section>

      {/* Permissionless Lending Banks Desk (Marginfi v2 + Project 0 + Native VenueBank) */}
      <section className="card" style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
        <div className="section-header" style={{ marginBottom: 0 }}>
          <div>
            <h2 className="section-title" style={{ fontSize: 16 }}>
              <Landmark size={16} className="text-cyan" />
              Permissionless Lending Banks (Marginfi v2 · Project 0 p0 · BlenderVenue Banks)
            </h2>
            <p className="section-desc">
              Borrow ANY SPL / Token-2022 base asset to run Reverse Cash-and-Carry or Hybrid Borrow-Base CLMM (&gt;100% <span className="mono">f_LP</span>)
            </p>
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <span className="text-muted" style={{ fontSize: 12 }}>Action Size (USD):</span>
            <div className="input-wrap" style={{ width: 120 }}>
              <input
                type="number"
                min={100}
                className="text-input"
                style={{ padding: '5px 0', fontSize: 13 }}
                value={bankAmountStr}
                onChange={(e) => setBankAmountStr(e.target.value)}
              />
            </div>
          </div>
        </div>

        <div style={{ overflowX: 'auto' }}>
          <table className="data-table">
            <thead>
              <tr>
                <th>Asset / Bank Mint</th>
                <th>Venue Engine</th>
                <th>TVL / Borrowed</th>
                <th>Supply / Borrow APR</th>
                <th>Max LTV</th>
                <th>Your Supply / Borrow</th>
                <th style={{ textAlign: 'right' }}>Permissionless Actions</th>
              </tr>
            </thead>
            <tbody>
              {banks.map((b) => (
                <tr key={b.id}>
                  <td>
                    <div style={{ fontWeight: 700, display: 'flex', alignItems: 'center', gap: 6 }}>
                      <span>{b.symbol}</span>
                      <span className={`badge ${b.standard === 'Token-2022' ? 'violet' : ''}`} style={{ fontSize: 10 }}>
                        {b.standard}
                      </span>
                    </div>
                    <div className="mono text-muted" style={{ fontSize: 11 }}>{shortAddr(b.mintAddress, 6)}</div>
                  </td>
                  <td>
                    <span
                      className={`badge ${
                        b.venueSource === 'Marginfi v2'
                          ? 'emerald'
                          : b.venueSource === 'Project 0 (p0)'
                            ? 'amber'
                            : 'cyan'
                      }`}
                    >
                      {b.venueSource}
                    </span>
                  </td>
                  <td className="mono">
                    {formatUsd(b.totalDepositsUsd)} <span className="text-muted">/ {formatUsd(b.totalBorrowsUsd)}</span>
                  </td>
                  <td className="mono">
                    <span className="text-emerald">+{b.supplyAprPct.toFixed(1)}%</span>
                    <span className="text-muted"> / </span>
                    <span className="text-crimson">-{b.borrowAprPct.toFixed(1)}%</span>
                  </td>
                  <td className="mono text-cyan">{b.maxLtvPct}%</td>
                  <td className="mono">
                    <span className="text-emerald">{formatNumber(b.userSupplied, 1)}</span>
                    <span className="text-muted"> / </span>
                    <span className="text-amber">{formatNumber(b.userBorrowed, 1)}</span>
                  </td>
                  <td style={{ textAlign: 'right', whiteSpace: 'nowrap' }}>
                    <div style={{ display: 'inline-flex', gap: 6 }}>
                      <button
                        type="button"
                        className="btn btn-sm btn-emerald"
                        onClick={() => handleBankAction(b, 'supply')}
                      >
                        Supply
                      </button>
                      <button
                        type="button"
                        className="btn btn-sm btn-violet"
                        onClick={() => handleBankAction(b, 'borrow')}
                      >
                        Borrow Base
                      </button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      {/* Complete Eco-Wide Venue Matrix */}
      <section className="card" style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
        <div className="section-header" style={{ marginBottom: 0 }}>
          <div>
            <h2 className="section-title" style={{ fontSize: 16 }}>
              <Building2 size={16} className="text-amber" />
              Verified Live 2026 Solana Leverage &amp; Funding Venue Matrix
            </h2>
            <p className="section-desc">
              Side-by-side adapter telemetry covering max leverage, LTV, funding/borrow dynamics, and effective <span className="mono">f_LP</span>
            </p>
          </div>
          <span className="badge emerald">
            <CheckCircle2 size={11} /> Sunset Venues Excluded (Adrena / Flash / Switchboard / Zeta L1)
          </span>
        </div>

        <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
          {CATEGORIES.map((c) => (
            <button
              key={c.id}
              type="button"
              className={`btn btn-sm ${category === c.id ? 'btn-primary' : ''}`}
              onClick={() => setCategory(c.id)}
            >
              {c.label}
            </button>
          ))}
        </div>

        <div style={{ overflowX: 'auto' }}>
          <table className="data-table">
            <thead>
              <tr>
                <th>Registry ID</th>
                <th>Protocol / Venue</th>
                <th>Live Dec 2026 Status</th>
                <th>Max Leverage / LTV</th>
                <th>Funding / Borrow Rate</th>
                <th>Effective f_LP</th>
                <th>Delta-Neutral Role &amp; Integration</th>
              </tr>
            </thead>
            <tbody>
              {filteredVenues.map((v) => (
                <tr key={v.id}>
                  <td className="mono text-cyan" style={{ fontSize: 11, whiteSpace: 'nowrap' }}>{v.registryCode}</td>
                  <td>
                    <div style={{ fontWeight: 700, display: 'flex', alignItems: 'center', gap: 6 }}>
                      <span>{v.name}</span>
                    </div>
                    <div className="mono text-muted" style={{ fontSize: 10.5 }}>{shortAddr(v.programId, 6)}</div>
                  </td>
                  <td>
                    <span
                      className={`badge ${
                        v.statusTag === 'LIVE TIER-1'
                          ? 'emerald'
                          : v.statusTag === 'PRIME · 0 bps FLASH'
                            ? 'amber'
                            : v.statusTag === 'LIVE'
                              ? 'cyan'
                              : 'crimson'
                      }`}
                    >
                      {v.statusTag}
                    </span>
                  </td>
                  <td className="mono">
                    <span className="text-cyan">{v.maxLeverage}</span>
                    <div className="text-muted" style={{ fontSize: 10.5 }}>LTV {v.maxLtvPct}%</div>
                  </td>
                  <td className="mono" style={{ fontSize: 12 }}>
                    <span className={v.statusTag.includes('CAVEAT') ? 'text-crimson' : 'text-emerald'}>
                      {v.fundingOrBorrowApr}
                    </span>
                  </td>
                  <td className="mono">
                    <span className={v.effectiveFlpPct > 100 ? 'text-amber' : 'text-emerald'} style={{ fontWeight: 700 }}>
                      {v.effectiveFlpPct.toFixed(1)}%
                    </span>
                    {v.effectiveFlpPct > 100 && (
                      <div className="text-amber" style={{ fontSize: 10 }}>
                        <ArrowDownUp size={10} style={{ verticalAlign: 'middle' }} /> Borrow-Boosted
                      </div>
                    )}
                  </td>
                  <td style={{ maxWidth: 340 }}>
                    <div style={{ fontSize: 12, fontWeight: 600 }}>{v.dnRole}</div>
                    <div style={{ fontSize: 11, color: 'var(--text-secondary)', marginTop: 2 }}>{v.note}</div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        <div className="card-elevated" style={{ display: 'flex', flexWrap: 'wrap', gap: 6, alignItems: 'center', borderColor: 'rgba(255, 77, 109, 0.3)' }}>
          <span className="badge crimson">HARD-EXCLUDED SUNSET FILTER (DEC 2026)</span>
          {SUNSET_EXCLUDED_PROTOCOLS.map((dead) => (
            <span key={dead} className="mono text-muted" style={{ fontSize: 11 }}>
              {dead} ·
            </span>
          ))}
        </div>
      </section>
    </div>
  );
};
