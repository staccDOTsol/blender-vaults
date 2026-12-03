import React, { useEffect } from 'react';
import { createPortal } from 'react-dom';
import { ArrowLeft, CheckCircle2, ExternalLink, Wallet as WalletIcon, X } from 'lucide-react';
import type { DiscoveredWallet } from '../wallet/walletStandard';
import { formatInt, shortAddr } from '../mainnet/config';

interface HeaderProps {
  discoveredWallets: DiscoveredWallet[];
  connectedAddress: string | null;
  connectedWalletName: string | null;
  connecting: boolean;
  connectError: string | null;
  rpcSlot: number | null;
  rpcOnline: boolean;
  walletModalOpen: boolean;
  onOpenWalletModal: () => void;
  onCloseWalletModal: () => void;
  onConnect: (wallet: DiscoveredWallet) => Promise<boolean>;
  onDisconnect: () => Promise<void>;
}

export const Header: React.FC<HeaderProps> = ({
  discoveredWallets,
  connectedAddress,
  connectedWalletName,
  connecting,
  connectError,
  rpcSlot,
  rpcOnline,
  walletModalOpen,
  onOpenWalletModal,
  onCloseWalletModal,
  onConnect,
  onDisconnect,
}) => {
  useEffect(() => {
    if (!walletModalOpen) return undefined;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onCloseWalletModal();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [walletModalOpen, onCloseWalletModal]);

  const modalNode = walletModalOpen ? (
    <div
      className="modal-backdrop"
      onClick={onCloseWalletModal}
      role="dialog"
      aria-modal="true"
      aria-label="Connect Solana Wallet"
    >
      <div className="modal-card" onClick={(e) => e.stopPropagation()}>
        <div className="modal-head">
          <h2 className="modal-title">Connect Wallet</h2>
          <button
            type="button"
            className="icon-btn"
            onClick={onCloseWalletModal}
            aria-label="Close wallet dialog"
          >
            <X size={16} />
          </button>
        </div>

        {connectedAddress && (
          <div className="connected-box">
            <div className="connected-meta">
              <div className="connected-label">{connectedWalletName ?? 'Connected'}</div>
              <div className="mono connected-addr">{shortAddr(connectedAddress, 8, 8)}</div>
            </div>
            <button
              type="button"
              className="btn btn-danger-ghost btn-sm"
              onClick={() => {
                void onDisconnect();
              }}
            >
              Disconnect
            </button>
          </div>
        )}

        <div className="wallet-list">
          {discoveredWallets.map((w) => (
            <div key={w.id} className={`wallet-row ${w.featured ? 'featured' : ''}`}>
              <div className="wallet-info">
                <div className="wallet-icon-box">
                  {w.icon ? (
                    <img src={w.icon} alt="" width={22} height={22} />
                  ) : (
                    <WalletIcon size={16} />
                  )}
                </div>
                <div>
                  <div className="wallet-name">{w.name}</div>
                  <div className="wallet-status">
                    {w.installed ? 'Detected' : 'Not installed'}
                  </div>
                </div>
              </div>

              {w.installed ? (
                <button
                  type="button"
                  className={`btn btn-sm ${w.featured ? 'btn-primary' : 'btn-subtle'}`}
                  disabled={connecting}
                  onClick={() => {
                    void onConnect(w).then((ok) => {
                      if (ok) onCloseWalletModal();
                    });
                  }}
                >
                  {connecting ? 'Connecting...' : 'Connect'}
                </button>
              ) : (
                <a
                  href={w.installUrl}
                  target="_blank"
                  rel="noreferrer"
                  className="btn btn-subtle btn-sm"
                >
                  <span>Install</span>
                  <ExternalLink size={12} />
                </a>
              )}
            </div>
          ))}
        </div>

        {connectError && <div className="inline-notice error">{connectError}</div>}
      </div>
    </div>
  ) : null;

  return (
    <>
      <header className="minimal-header">
        <div className="minimal-header-inner">
          <div className="brand-row">
            <a href="/" className="back-link" title="Back to toroSOL">
              <ArrowLeft size={14} />
              <span>toroSOL</span>
            </a>
            <span className="header-divider" aria-hidden="true" />
            <div className="brand-lockup">
              <div className="brand-mark" aria-hidden="true">
                <svg width="18" height="18" viewBox="0 0 64 64" fill="none">
                  <path d="M12 50L32 10L52 50H42.5L32 29L21.5 50H12Z" fill="#FF9C24" />
                  <circle cx="32" cy="44" r="6" fill="#10E5A0" />
                </svg>
              </div>
              <span className="brand-name">BlenderVaults</span>
            </div>
          </div>

          <div className="header-right">
            <div
              className="mainnet-pill mono"
              title={rpcSlot ? `Solana Mainnet Slot ${formatInt(rpcSlot)}` : 'Solana Mainnet'}
            >
              <span className={`live-dot ${rpcOnline ? 'online' : 'warn'}`} />
              <span>Mainnet</span>
              {rpcSlot ? <span className="slot-text">{formatInt(rpcSlot)}</span> : null}
            </div>

            {connectedAddress ? (
              <button
                type="button"
                className="btn btn-wallet-connected mono"
                onClick={onOpenWalletModal}
                title={`Connected via ${connectedWalletName ?? 'Wallet'}`}
              >
                <CheckCircle2 size={14} />
                <span>{shortAddr(connectedAddress, 4, 4)}</span>
              </button>
            ) : (
              <button
                type="button"
                className="btn btn-primary btn-connect"
                onClick={onOpenWalletModal}
              >
                <WalletIcon size={14} />
                <span>Connect Wallet</span>
              </button>
            )}
          </div>
        </div>
      </header>

      {modalNode && typeof document !== 'undefined' ? createPortal(modalNode, document.body) : null}
    </>
  );
};
