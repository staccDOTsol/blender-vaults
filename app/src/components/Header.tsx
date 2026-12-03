import React, { useState } from 'react';
import {
  Activity,
  Binary,
  CheckCircle2,
  Compass,
  Cpu,
  ExternalLink,
  Layers,
  ShieldCheck,
  Sparkles,
  TrendingDown,
  Wallet as WalletIcon,
  X,
  Zap,
} from 'lucide-react';
import type { DiscoveredWallet, NetworkMode } from '../wallet/walletStandard';
import { shortAddr } from '../sim/quantEngine';

export type TabId = 'vaults' | 'quant' | 'short' | 'binary' | 'eco' | 'proofs' | 'blinks';

interface HeaderProps {
  activeTab: TabId;
  onSelectTab: (tab: TabId) => void;
  networkMode: NetworkMode;
  onSelectNetwork: (mode: NetworkMode) => void;
  discoveredWallets: DiscoveredWallet[];
  connectedAddress: string | null;
  connectedWalletName: string | null;
  connecting: boolean;
  connectError: string | null;
  rpcSlot: number | null;
  rpcStatus: 'sim' | 'connected' | 'unreachable';
  onConnect: (wallet: DiscoveredWallet) => Promise<void>;
  onDisconnect: () => Promise<void>;
  theoremCount: number;
}

const TABS: Array<{ id: TabId; label: string; color: string; icon: React.ReactNode }> = [
  { id: 'vaults', label: 'Vaults', color: '#FF9C24', icon: <Layers size={13} /> },
  { id: 'quant', label: 'Quant Lab', color: '#10E5A0', icon: <Activity size={13} /> },
  { id: 'short', label: 'Perp Desk', color: '#FF4D6D', icon: <TrendingDown size={13} /> },
  { id: 'binary', label: 'Binary pm-AMM', color: '#9B6BFF', icon: <Binary size={13} /> },
  { id: 'eco', label: 'Eco Router', color: '#FF9C24', icon: <Compass size={13} /> },
  { id: 'proofs', label: 'Proofs', color: '#38BDF8', icon: <ShieldCheck size={13} /> },
  { id: 'blinks', label: 'Blinks', color: '#10E5A0', icon: <Zap size={13} /> },
];

export const Header: React.FC<HeaderProps> = ({
  activeTab,
  onSelectTab,
  networkMode,
  onSelectNetwork,
  discoveredWallets,
  connectedAddress,
  connectedWalletName,
  connecting,
  connectError,
  rpcSlot,
  rpcStatus,
  onConnect,
  onDisconnect,
  theoremCount,
}) => {
  const [walletModalOpen, setWalletModalOpen] = useState(false);

  return (
    <>
      <header className="terminal-header">
        <div className="header-inner">
          <div className="brand-group">
            <a
              href="/"
              className="btn btn-sm"
              style={{
                textDecoration: 'none',
                padding: '4px 9px',
                fontSize: 11.5,
                background: 'rgba(255, 255, 255, 0.05)',
                border: '1px solid rgba(255, 255, 255, 0.12)',
                color: '#E6E2F5',
                marginRight: 4,
              }}
              title="Back to toroSOL Mainnet Terminal"
            >
              ← toroSOL
            </a>
            <div className="brand-mark" aria-hidden="true">
              <svg width="20" height="20" viewBox="0 0 64 64" fill="none">
                <path d="M12 50L32 10L52 50H42.5L32 29L21.5 50H12Z" fill="#FF9C24" />
                <circle cx="32" cy="44" r="6" fill="#10E5A0" />
              </svg>
            </div>
            <div>
              <div className="brand-title">
                BlenderVaults
                <span className="badge amber" style={{ padding: '1px 6px', fontSize: '10px' }}>
                  v2
                </span>
              </div>
              <div className="brand-sub mono">
                Anchor v2 · Token-2022 · {theoremCount}/{theoremCount} Lean-SVM
              </div>
            </div>
          </div>

          <nav className="nav-tabs" aria-label="Terminal Views">
            {TABS.map((tab) => (
              <button
                key={tab.id}
                type="button"
                data-tab={tab.id}
                className={`nav-tab ${activeTab === tab.id ? 'active' : ''}`}
                onClick={() => onSelectTab(tab.id)}
              >
                <span style={{ color: tab.color, display: 'inline-flex', alignItems: 'center' }}>
                  {tab.icon}
                </span>
                <span>{tab.label}</span>
              </button>
            ))}
          </nav>

          <div className="header-controls">
            <div className="net-switcher" role="group" aria-label="Execution Network">
              <button
                type="button"
                className={`net-btn ${networkMode === 'simulator' ? 'active' : ''}`}
                onClick={() => onSelectNetwork('simulator')}
              >
                Sim
              </button>
              <button
                type="button"
                className={`net-btn ${networkMode === 'mainnet' ? 'active mainnet' : ''}`}
                onClick={() => onSelectNetwork('mainnet')}
              >
                Mainnet
              </button>
              <button
                type="button"
                className={`net-btn ${networkMode === 'localnet' ? 'active localnet' : ''}`}
                onClick={() => onSelectNetwork('localnet')}
              >
                Local
              </button>
            </div>

            {connectedAddress ? (
              <button
                type="button"
                className="btn btn-emerald btn-sm"
                onClick={() => setWalletModalOpen(true)}
                title={`Connected via ${connectedWalletName ?? 'Wallet Standard'}`}
              >
                <CheckCircle2 size={14} />
                <span className="mono">{shortAddr(connectedAddress, 4)}</span>
              </button>
            ) : (
              <button
                type="button"
                className="btn btn-primary btn-sm"
                onClick={() => setWalletModalOpen(true)}
              >
                <WalletIcon size={14} />
                <span>Connect Solflare</span>
              </button>
            )}
          </div>
        </div>
      </header>

      {walletModalOpen && (
        <div
          className="overlay-backdrop center"
          onClick={() => setWalletModalOpen(false)}
          role="dialog"
          aria-modal="true"
          aria-label="Connect Solana Wallet"
        >
          <div className="modal-panel" onClick={(e) => e.stopPropagation()}>
            <div className="section-header" style={{ marginBottom: 0 }}>
              <div>
                <h2 className="section-title">
                  <WalletIcon size={18} className="text-amber" />
                  Solana Wallet Standard
                </h2>
                <p className="section-desc">
                  Auto-discovers Solflare, Phantom, and Backpack via <span className="mono">@wallet-standard/app</span>
                </p>
              </div>
              <button
                type="button"
                className="btn btn-sm"
                onClick={() => setWalletModalOpen(false)}
                aria-label="Close wallet dialog"
              >
                <X size={15} />
              </button>
            </div>

            <div className="card-elevated" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10 }}>
              <div>
                <div style={{ fontSize: 12, fontWeight: 600 }}>Active Execution Mode</div>
                <div className="mono text-secondary" style={{ fontSize: 11.5 }}>
                  {networkMode === 'simulator'
                    ? 'Zero-Wallet Instant Quant Simulator (Exact BigInt Math)'
                    : networkMode === 'mainnet'
                      ? `Solana Mainnet RPC ${rpcStatus === 'connected' && rpcSlot ? `· Slot ${rpcSlot.toLocaleString()}` : '· Live Ready'}`
                      : `Solana Localnet 127.0.0.1:8899 ${rpcStatus === 'connected' && rpcSlot ? `· Slot ${rpcSlot.toLocaleString()}` : '· Standby'}`}
                </div>
              </div>
              <span className={`badge ${networkMode === 'simulator' ? 'emerald' : networkMode === 'mainnet' ? 'amber' : 'cyan'}`}>
                <Cpu size={11} />
                {networkMode.toUpperCase()}
              </span>
            </div>

            {connectedAddress && (
              <div className="card-elevated" style={{ borderColor: 'rgba(16, 229, 160, 0.45)' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10 }}>
                  <div>
                    <div className="text-emerald" style={{ fontSize: 12, fontWeight: 700 }}>
                      Connected · {connectedWalletName}
                    </div>
                    <div className="mono" style={{ fontSize: 12, marginTop: 2 }}>
                      {connectedAddress}
                    </div>
                  </div>
                  <button
                    type="button"
                    className="btn btn-crimson btn-sm"
                    onClick={() => {
                      void onDisconnect();
                    }}
                  >
                    Disconnect
                  </button>
                </div>
              </div>
            )}

            <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
              {discoveredWallets.map((w) => (
                <div
                  key={w.id}
                  className="card-elevated"
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    gap: 12,
                    borderColor: w.featured ? 'rgba(255, 156, 36, 0.5)' : undefined,
                    background: w.featured
                      ? 'linear-gradient(135deg, rgba(255, 156, 36, 0.09), rgba(29, 24, 54, 0.95))'
                      : undefined,
                  }}
                >
                  <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                    <div
                      style={{
                        width: 34,
                        height: 34,
                        borderRadius: 8,
                        background: w.featured ? 'rgba(255, 156, 36, 0.16)' : '#141026',
                        border: '1px solid var(--border-subtle)',
                        display: 'grid',
                        placeItems: 'center',
                        overflow: 'hidden',
                      }}
                    >
                      {w.icon ? (
                        <img src={w.icon} alt="" width={22} height={22} />
                      ) : (
                        <Sparkles size={16} className={w.featured ? 'text-amber' : 'text-secondary'} />
                      )}
                    </div>
                    <div>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 6, fontWeight: 700 }}>
                        <span>{w.name}</span>
                        {w.badge && (
                          <span className={`badge ${w.featured ? 'amber' : ''}`} style={{ fontSize: 10 }}>
                            {w.badge}
                          </span>
                        )}
                      </div>
                      <div style={{ fontSize: 11.5, color: 'var(--text-muted)' }}>
                        {w.installed ? 'Detected via Wallet Standard' : 'Not detected in this browser'}
                      </div>
                    </div>
                  </div>

                  {w.installed ? (
                    <button
                      type="button"
                      className={`btn btn-sm ${w.featured ? 'btn-primary' : ''}`}
                      disabled={connecting}
                      onClick={() => {
                        void onConnect(w).then(() => setWalletModalOpen(false));
                      }}
                    >
                      {connecting ? 'Connecting…' : 'Connect'}
                    </button>
                  ) : (
                    <a
                      href={w.installUrl}
                      target="_blank"
                      rel="noreferrer"
                      className="btn btn-sm"
                      style={{ textDecoration: 'none' }}
                    >
                      <span>Install</span>
                      <ExternalLink size={12} />
                    </a>
                  )}
                </div>
              ))}
            </div>

            {connectError && (
              <div
                className="card-elevated"
                style={{ borderColor: 'rgba(255, 156, 36, 0.45)', fontSize: 12, color: 'var(--accent-amber)' }}
              >
                {connectError}
              </div>
            )}

            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10 }}>
              <span style={{ fontSize: 11.5, color: 'var(--text-muted)' }}>
                Zero blind signing: every instruction opens a human-readable CU &amp; slippage preview.
              </span>
              <button
                type="button"
                className="btn btn-emerald btn-sm"
                onClick={() => {
                  onSelectNetwork('simulator');
                  setWalletModalOpen(false);
                }}
              >
                Use Instant Simulator
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
};
