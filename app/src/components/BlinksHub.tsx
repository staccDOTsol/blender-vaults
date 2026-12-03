import React, { useState } from 'react';
import { Check, Copy, ExternalLink, Play, ShieldCheck, Sparkles, Zap } from 'lucide-react';
import { PAIR_PRESETS } from '../sim/ecoVenues';
import { PROGRAM_IDS, formatFullUsd, shortAddr } from '../sim/quantEngine';
import type { TxPreviewRequest } from '../wallet/walletStandard';

interface BlinksHubProps {
  onExecuteBlinkAction: (kind: 'deposit' | 'short' | 'long' | 'hedge', amountUsdc: number) => void;
  onRequestTxPreview: (req: TxPreviewRequest) => void;
}

interface BlinkSpec {
  id: 'deposit' | 'short' | 'long' | 'hedge';
  endpoint: string;
  title: string;
  tag: string;
  tagTone: 'amber' | 'crimson' | 'emerald' | 'violet';
  description: string;
  presets: number[];
  instruction: string;
  programId: string;
  mintSymbol: string;
  mintAddress: string;
  cuEstimate: number;
}

const BLINKS: BlinkSpec[] = [
  {
    id: 'deposit',
    endpoint: '/api/actions/deposit',
    title: 'Deposit into Any-Pair Delta-Neutral Vault',
    tag: 'bVAULT-DNLP · +41.9% APR',
    tagTone: 'amber',
    description:
      '1-click Solflare Blink to mint Token-2022 bVAULT shares for ANY base/quote mint with ERC-4626 virtual-shares protection.',
    presets: [100, 500, 2500],
    instruction: 'blender_vaults::deposit (#5)',
    programId: PROGRAM_IDS.blenderVaults,
    mintSymbol: 'bVAULT-DNLP',
    mintAddress: '6gVze9WAr9e5qY8NQ2eZdw2BiGvLN7h3dFgJR7ZezkL6',
    cuEstimate: 48_400,
  },
  {
    id: 'short',
    endpoint: '/api/actions/short',
    title: 'Mint Composable 3x Leveraged Short',
    tag: 'bSHORT-Lx · Positive Funding',
    tagTone: 'crimson',
    description:
      '1-click Solflare Blink to mint standalone bSHORT-Lx receipts earning positive perp funding inside a [2.5x-3.5x] leverage band.',
    presets: [250, 1000, 5000],
    instruction: 'blender_vaults::mint_short_receipt (#1)',
    programId: PROGRAM_IDS.blenderVaults,
    mintSymbol: 'bSHORT-3x',
    mintAddress: '85uVh4QS9aC3vwhbTaXE8K36QKaV64CRQctzkarysRTe',
    cuEstimate: 64_200,
  },
  {
    id: 'long',
    endpoint: '/api/actions/long',
    title: 'Mint Composable 3x Leveraged Long',
    tag: 'bLONG-Lx · Negative Funding Arb',
    tagTone: 'emerald',
    description:
      '1-click Solflare Blink to mint standalone bLONG-Lx receipts (ix #14) capturing negative perp funding or pairing with Marginfi/VenueBank borrowed base.',
    presets: [250, 1000, 5000],
    instruction: 'blender_vaults::mint_long_receipt (#14)',
    programId: PROGRAM_IDS.blenderVaults,
    mintSymbol: 'bLONG-3x',
    mintAddress: '5VwaVWkSErWZ4kXiLwMtjkzNcXgSbwJMZeDz9e6osobd',
    cuEstimate: 64_200,
  },
  {
    id: 'hedge',
    endpoint: '/api/actions/hedge',
    title: 'Buy Binary Tail Hedge via $PREDICT pm-AMM',
    tag: '$PREDICT pm-AMM · Binary Shield',
    tagTone: 'violet',
    description:
      '1-click Solflare Blink executing an atomic complete-set split+swap via Paradigm Gaussian pm-AMM for FUNDING_NEG or OUT_OF_RANGE protection.',
    presets: [100, 500, 1000],
    instruction: 'blender_binary::buy_outcome_amm (#5)',
    programId: PROGRAM_IDS.blenderBinary,
    mintSymbol: 'FUNDING_NEG',
    mintAddress: '9MMAxrt4x3qmubioJU9eboSDb1gdvJMKBmtj2z64miqX',
    cuEstimate: 54_800,
  },
];

export const BlinksHub: React.FC<BlinksHubProps> = ({
  onExecuteBlinkAction,
  onRequestTxPreview,
}) => {
  const [hostOrigin, setHostOrigin] = useState<'prod' | 'local'>('prod');
  const [pairId, setPairId] = useState<string>(PAIR_PRESETS[0].id);
  const [selectedAmounts, setSelectedAmounts] = useState<Record<BlinkSpec['id'], number>>({
    deposit: 500,
    short: 1000,
    long: 1000,
    hedge: 500,
  });
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [inspectId, setInspectId] = useState<BlinkSpec['id']>('deposit');

  const pair = PAIR_PRESETS.find((p) => p.id === pairId) ?? PAIR_PRESETS[0];
  const baseUrl =
    hostOrigin === 'prod' ? 'https://torosol.fun' : 'http://127.0.0.1:3001';

  const copyText = (id: string, text: string) => {
    if (navigator.clipboard) {
      void navigator.clipboard.writeText(text);
    }
    setCopiedId(id);
    window.setTimeout(() => setCopiedId(null), 1600);
  };

  const buildQuery = (amt: number) =>
    `amount=${amt}&baseMint=${pair.baseMint}&quoteMint=${pair.quoteMint}`;

  const handleTestBlink = (spec: BlinkSpec) => {
    const amt = selectedAmounts[spec.id];
    onRequestTxPreview({
      title: `Solflare Blink · ${spec.title}`,
      subtitle: `POST ${baseUrl}${spec.endpoint}?${buildQuery(amt)}`,
      programId: spec.programId,
      instructionName: spec.instruction,
      estimatedCUs: spec.cuEstimate,
      tokenMints: [
        {
          symbol: pair.baseSymbol,
          standard: pair.baseSymbol === 'toroSOL' ? 'Token-2022' : 'SPL',
          address: pair.baseMint,
        },
        {
          symbol: pair.quoteSymbol,
          standard: pair.quoteSymbol === 'USDC' || pair.quoteSymbol === 'USDT' ? 'SPL' : 'Token-2022',
          address: pair.quoteMint,
        },
        { symbol: spec.mintSymbol, standard: 'Token-2022', address: spec.mintAddress },
      ],
      slippageBounds: 'Encoded in unsigned VersionedTransaction (<= 50 bps slippage)',
      items: [
        { label: 'Permissionless Pair', value: `${pair.baseSymbol} / ${pair.quoteSymbol}`, tone: 'cyan' },
        { label: 'Amount Specified', value: `${formatFullUsd(amt)} ${pair.quoteSymbol}`, tone: 'amber' },
        { label: 'Output Mint', value: `${spec.mintSymbol} (Token-2022)`, tone: 'emerald' },
        { label: 'Solflare Unfurl Status', value: 'Compliant (@solana/actions v2.2)', tone: 'violet' },
      ],
      onConfirm: () => onExecuteBlinkAction(spec.id, amt),
    });
  };

  const activeSpec = BLINKS.find((b) => b.id === inspectId) ?? BLINKS[0];
  const sampleGetPayload = JSON.stringify(
    {
      type: 'action',
      icon: `${baseUrl}/icon.png`,
      title: `${activeSpec.title} (${pair.baseSymbol}/${pair.quoteSymbol})`,
      description: activeSpec.description,
      label: `Execute ${activeSpec.mintSymbol}`,
      links: {
        actions: [
          ...activeSpec.presets.map((p) => ({
            type: 'transaction',
            label: `$${p}`,
            href: `${activeSpec.endpoint}?${buildQuery(p)}`,
          })),
          {
            type: 'transaction',
            label: 'Custom Pair & Amount',
            href: `${activeSpec.endpoint}?amount={amount}&baseMint={baseMint}&quoteMint={quoteMint}`,
            parameters: [
              { name: 'amount', label: `Amount (${pair.quoteSymbol})`, required: true },
              { name: 'baseMint', label: 'Any SPL/T22 Base Mint', required: false },
              { name: 'quoteMint', label: 'Any SPL/T22 Quote Mint', required: false },
            ],
          },
        ],
      },
    },
    null,
    2,
  );

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
      <div className="section-header" style={{ marginBottom: 0 }}>
        <div>
          <h1 className="section-title" style={{ fontSize: 19 }}>
            <Zap size={19} className="text-amber" />
            Solflare Solana Actions &amp; Blinks Hub (Permissionless Any-Mint)
          </h1>
          <p className="section-desc">
            All 4 <span className="mono">@solana/actions</span> endpoints (<span className="mono">/deposit</span>, <span className="mono">/short</span>, <span className="mono">/long</span>, <span className="mono">/hedge</span>) accept arbitrary <span className="mono">baseMint</span> &amp; <span className="mono">quoteMint</span> params
          </p>
        </div>

        <div className="seg-control">
          <button
            type="button"
            className={`seg-btn ${hostOrigin === 'prod' ? 'active' : ''}`}
            onClick={() => setHostOrigin('prod')}
          >
            Production URL
          </button>
          <button
            type="button"
            className={`seg-btn ${hostOrigin === 'local' ? 'active' : ''}`}
            onClick={() => setHostOrigin('local')}
          >
            Local Server (:3001)
          </button>
        </div>
      </div>

      {/* Permissionless Pair Selector */}
      <div className="card-elevated" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
        <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', alignItems: 'center' }}>
          <span className="text-secondary" style={{ fontSize: 12, fontWeight: 600 }}>Target Mint Pair:</span>
          {PAIR_PRESETS.map((p) => (
            <button
              key={p.id}
              type="button"
              className={`btn btn-sm ${pairId === p.id ? 'btn-emerald' : ''}`}
              onClick={() => setPairId(p.id)}
            >
              {p.label}
            </button>
          ))}
        </div>
        <span className="mono text-muted" style={{ fontSize: 11 }}>
          base={shortAddr(pair.baseMint, 4)} · quote={shortAddr(pair.quoteMint, 4)}
        </span>
      </div>

      {/* 4 Interactive Solflare Blink Preview Cards (2x2 grid) */}
      <section className="grid-2">
        {BLINKS.map((spec) => {
          const amt = selectedAmounts[spec.id];
          const actionUrl = `solana-action:${baseUrl}${spec.endpoint}?${buildQuery(amt)}`;
          const dialUrl = `https://dial.to/?action=${encodeURIComponent(actionUrl)}`;

          return (
            <article
              key={spec.id}
              className="card"
              style={{
                display: 'flex',
                flexDirection: 'column',
                gap: 11,
                borderColor: inspectId === spec.id ? 'rgba(255, 156, 36, 0.55)' : undefined,
              }}
            >
              <div
                style={{
                  borderRadius: 10,
                  padding: 13,
                  background:
                    spec.id === 'deposit'
                      ? 'linear-gradient(135deg, rgba(255, 156, 36, 0.18), rgba(16, 229, 160, 0.1))'
                      : spec.id === 'short'
                        ? 'linear-gradient(135deg, rgba(255, 77, 109, 0.2), rgba(255, 156, 36, 0.1))'
                        : spec.id === 'long'
                          ? 'linear-gradient(135deg, rgba(16, 229, 160, 0.2), rgba(56, 189, 248, 0.1))'
                          : 'linear-gradient(135deg, rgba(155, 107, 255, 0.22), rgba(56, 189, 248, 0.1))',
                  border: '1px solid var(--border-subtle)',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: 5,
                }}
              >
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                  <span className={`badge ${spec.tagTone}`}>{spec.tag}</span>
                  <span className="mono text-muted" style={{ fontSize: 10.5 }}>
                    {pair.baseSymbol}/{pair.quoteSymbol}
                  </span>
                </div>
                <div style={{ fontFamily: 'var(--font-display)', fontWeight: 700, fontSize: 15 }}>
                  {spec.title}
                </div>
                <div className="mono text-cyan" style={{ fontSize: 11 }}>
                  {spec.endpoint}
                </div>
              </div>

              <p style={{ margin: 0, fontSize: 12.5, color: 'var(--text-secondary)' }}>
                {spec.description}
              </p>

              <div style={{ display: 'flex', gap: 6 }}>
                {spec.presets.map((p) => (
                  <button
                    key={p}
                    type="button"
                    className={`btn btn-sm ${amt === p ? 'btn-primary' : ''}`}
                    style={{ flex: 1 }}
                    onClick={() => {
                      setSelectedAmounts((prev) => ({ ...prev, [spec.id]: p }));
                      setInspectId(spec.id);
                    }}
                  >
                    ${p.toLocaleString()}
                  </button>
                ))}
              </div>

              <div style={{ display: 'flex', gap: 6, marginTop: 'auto' }}>
                <button
                  type="button"
                  className="btn btn-emerald btn-sm"
                  style={{ flex: 1 }}
                  onClick={() => {
                    setInspectId(spec.id);
                    handleTestBlink(spec);
                  }}
                >
                  <Play size={12} />
                  <span>Test Dry-Run (${amt})</span>
                </button>
                <button
                  type="button"
                  className="btn btn-sm"
                  onClick={() => copyText(spec.id, actionUrl)}
                >
                  {copiedId === spec.id ? <Check size={13} className="text-emerald" /> : <Copy size={13} />}
                  <span>{copiedId === spec.id ? 'Copied' : 'Copy Blink'}</span>
                </button>
                <a
                  href={dialUrl}
                  target="_blank"
                  rel="noreferrer"
                  className="btn btn-sm"
                  style={{ textDecoration: 'none' }}
                  title="Open in Dialect / Solflare Inspector"
                >
                  <ExternalLink size={12} />
                </a>
              </div>
            </article>
          );
        })}
      </section>

      {/* Live Action JSON Spec Inspector */}
      <section className="card">
        <div className="section-header">
          <div>
            <h2 className="section-title" style={{ fontSize: 15.5 }}>
              <Sparkles size={15} className="text-cyan" />
              Live Action JSON - GET {activeSpec.endpoint}
            </h2>
            <p className="section-desc">
              Served by <span className="mono">packages/actions</span> with <span className="mono">ACTIONS_CORS_HEADERS</span> &amp; permissionless mint params
            </p>
          </div>
          <div style={{ display: 'flex', gap: 6 }}>
            <span className="badge emerald">
              <ShieldCheck size={12} /> Zero Blind Signing
            </span>
            <button
              type="button"
              className="btn btn-sm"
              onClick={() => copyText('json', sampleGetPayload)}
            >
              {copiedId === 'json' ? <Check size={12} className="text-emerald" /> : <Copy size={12} />}
              <span>{copiedId === 'json' ? 'Copied JSON' : 'Copy JSON'}</span>
            </button>
          </div>
        </div>

        <pre
          className="mono"
          style={{
            margin: 0,
            padding: 14,
            borderRadius: 10,
            background: '#100C20',
            border: '1px solid var(--border-subtle)',
            color: '#C7ADFF',
            fontSize: 11.5,
            overflowX: 'auto',
            lineHeight: 1.5,
          }}
        >
          {sampleGetPayload}
        </pre>
      </section>
    </div>
  );
};
