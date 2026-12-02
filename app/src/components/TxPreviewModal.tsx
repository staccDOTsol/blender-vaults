import React from 'react';
import { CheckCircle2, Cpu, ShieldCheck, X } from 'lucide-react';
import type { NetworkMode, TxPreviewRequest } from '../wallet/walletStandard';
import { shortAddr } from '../sim/quantEngine';

interface TxPreviewModalProps {
  request: TxPreviewRequest | null;
  networkMode: NetworkMode;
  connectedAddress: string | null;
  onClose: () => void;
}

export const TxPreviewModal: React.FC<TxPreviewModalProps> = ({
  request,
  networkMode,
  connectedAddress,
  onClose,
}) => {
  if (!request) return null;

  const toneClass = (tone?: string) => {
    switch (tone) {
      case 'emerald':
        return 'text-emerald';
      case 'amber':
        return 'text-amber';
      case 'crimson':
        return 'text-crimson';
      case 'cyan':
        return 'text-cyan';
      case 'violet':
        return 'text-violet';
      default:
        return '';
    }
  };

  return (
    <div
      className="overlay-backdrop center"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-label="Transaction Preview"
    >
      <div className="modal-panel" onClick={(e) => e.stopPropagation()}>
        <div className="section-header" style={{ marginBottom: 0 }}>
          <div>
            <h2 className="section-title">
              <ShieldCheck size={18} className="text-emerald" />
              {request.title}
            </h2>
            <p className="section-desc">{request.subtitle}</p>
          </div>
          <button type="button" className="btn btn-sm" onClick={onClose} aria-label="Close transaction preview">
            <X size={15} />
          </button>
        </div>

        <div className="card-elevated" style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <span className="text-muted" style={{ fontSize: 11.5 }}>Program &amp; Instruction</span>
            <span className="badge cyan">{request.instructionName}</span>
          </div>
          <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 12 }}>
            <span className="text-secondary">Program ID</span>
            <span className="mono">{shortAddr(request.programId, 6)}</span>
          </div>
          <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 12 }}>
            <span className="text-secondary">Estimated Compute Budget</span>
            <span className="mono text-emerald">{request.estimatedCUs.toLocaleString()} CUs</span>
          </div>
          <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 12 }}>
            <span className="text-secondary">Slippage Guard</span>
            <span className="mono text-amber">{request.slippageBounds}</span>
          </div>
        </div>

        <div>
          <div className="text-muted" style={{ fontSize: 11, fontWeight: 600, textTransform: 'uppercase', letterSpacing: '0.05em', marginBottom: 6 }}>
            Token-2022 &amp; SPL Mints Touched
          </div>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
            {request.tokenMints.map((m) => (
              <span key={`${m.symbol}-${m.address}`} className="badge violet">
                <span>{m.symbol}</span>
                <span className="text-muted">·</span>
                <span>{m.standard}</span>
                <span className="text-muted">({shortAddr(m.address, 4)})</span>
              </span>
            ))}
          </div>
        </div>

        <div className="card-elevated" style={{ display: 'flex', flexDirection: 'column', gap: 7 }}>
          {request.items.map((item) => (
            <div key={item.label} style={{ display: 'flex', justifyContent: 'space-between', fontSize: 12.5, gap: 10 }}>
              <span className="text-secondary">{item.label}</span>
              <span className={`mono ${toneClass(item.tone)}`} style={{ fontWeight: 600 }}>
                {item.value}
              </span>
            </div>
          ))}
        </div>

        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', fontSize: 11.5, color: 'var(--text-muted)' }}>
          <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}>
            <Cpu size={13} className="text-cyan" />
            TransferFee pre/post delta safe · Zero blind signing
          </span>
          <span className="mono">
            {networkMode === 'simulator'
              ? 'SIM MODE'
              : connectedAddress
                ? `SIGNER ${shortAddr(connectedAddress, 4)}`
                : `${networkMode.toUpperCase()} DRY-RUN`}
          </span>
        </div>

        <div style={{ display: 'flex', gap: 10, justifyContent: 'flex-end' }}>
          <button type="button" className="btn" onClick={onClose}>
            Cancel
          </button>
          <button
            type="button"
            className="btn btn-primary"
            onClick={() => {
              request.onConfirm();
              onClose();
            }}
          >
            <CheckCircle2 size={15} />
            <span>
              {networkMode === 'simulator'
                ? 'Execute in Simulator'
                : connectedAddress
                  ? `Sign & Send (${networkMode})`
                  : `Simulate on ${networkMode}`}
            </span>
          </button>
        </div>
      </div>
    </div>
  );
};
