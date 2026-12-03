import { useCallback, useEffect, useMemo, useState } from 'react';
import { getWallets } from '@wallet-standard/app';
import type { Wallet, WalletAccount } from '@wallet-standard/base';
import { Connection } from '@solana/web3.js';

export type NetworkMode = 'simulator' | 'mainnet' | 'localnet';

export interface DiscoveredWallet {
  id: string;
  name: string;
  icon?: string;
  installed: boolean;
  featured: boolean;
  badge?: string;
  raw?: Wallet;
  installUrl: string;
}

export interface TxPreviewItem {
  label: string;
  value: string;
  tone?: 'default' | 'emerald' | 'amber' | 'crimson' | 'cyan' | 'violet';
}

export interface TxPreviewRequest {
  title: string;
  subtitle: string;
  programId: string;
  instructionName: string;
  estimatedCUs: number;
  tokenMints: { symbol: string; standard: 'Token-2022' | 'SPL'; address: string }[];
  slippageBounds: string;
  items: TxPreviewItem[];
  onConfirm: () => void;
}

function resolveMainnetRpcUrl(): string {
  if (typeof window !== 'undefined' && window.location.protocol === 'https:') {
    return `${window.location.origin}/api/rpc`;
  }
  return 'https://api.mainnet-beta.solana.com';
}

const RPC_URLS: Record<Exclude<NetworkMode, 'simulator'>, () => string> = {
  mainnet: resolveMainnetRpcUrl,
  localnet: () => 'http://127.0.0.1:8899',
};

const STANDARD_CONNECT_FEATURE = 'standard:connect';
const STANDARD_DISCONNECT_FEATURE = 'standard:disconnect';

const FEATURED_CATALOG: Array<{
  match: string;
  name: string;
  featured: boolean;
  badge?: string;
  installUrl: string;
}> = [
  {
    match: 'solflare',
    name: 'Solflare',
    featured: true,
    badge: 'RECOMMENDED · BLINKS NATIVE',
    installUrl: 'https://solflare.com/download',
  },
  {
    match: 'phantom',
    name: 'Phantom',
    featured: false,
    badge: 'WALLET STANDARD',
    installUrl: 'https://phantom.app/download',
  },
  {
    match: 'backpack',
    name: 'Backpack',
    featured: false,
    badge: 'WALLET STANDARD',
    installUrl: 'https://backpack.app/downloads',
  },
];

function isSolanaWallet(wallet: Wallet): boolean {
  return (
    wallet.chains.some((c) => c.startsWith('solana:')) ||
    STANDARD_CONNECT_FEATURE in wallet.features
  );
}

export function useWalletStandard() {
  const [networkMode, setNetworkMode] = useState<NetworkMode>('mainnet');
  const [registeredWallets, setRegisteredWallets] = useState<Wallet[]>([]);
  const [connectedWallet, setConnectedWallet] = useState<Wallet | null>(null);
  const [account, setAccount] = useState<WalletAccount | null>(null);
  const [connecting, setConnecting] = useState(false);
  const [connectError, setConnectError] = useState<string | null>(null);
  const [rpcSlot, setRpcSlot] = useState<number | null>(null);
  const [rpcStatus, setRpcStatus] = useState<'sim' | 'connected' | 'unreachable'>('connected');

  // Subscribe to @wallet-standard/app auto-discovery
  useEffect(() => {
    try {
      const walletsApi = getWallets();
      const refresh = () => {
        const list = walletsApi.get().filter(isSolanaWallet);
        setRegisteredWallets([...list]);
      };
      refresh();
      const offReg = walletsApi.on('register', refresh);
      const offUnreg = walletsApi.on('unregister', refresh);
      return () => {
        offReg();
        offUnreg();
      };
    } catch {
      return undefined;
    }
  }, []);

  // Probe live RPC slot when user toggles to Mainnet or Localnet
  useEffect(() => {
    if (networkMode === 'simulator') {
      setRpcStatus('sim');
      setRpcSlot(null);
      return undefined;
    }
    let cancelled = false;
    const rpcEndpoint = RPC_URLS[networkMode]();

    const probe = async () => {
      try {
        if (networkMode === 'mainnet' && typeof window !== 'undefined' && window.location.protocol === 'https:') {
          // Prefer lightweight same-origin /api/rpc or /api/state (0 browser CORS 403s)
          const rpcRes = await fetch(rpcEndpoint, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'getSlot' }),
          }).catch(() => null);
          if (rpcRes && rpcRes.ok) {
            const j = (await rpcRes.json()) as { result?: number };
            if (!cancelled && typeof j.result === 'number') {
              setRpcSlot(j.result);
              setRpcStatus('connected');
              return;
            }
          }
          const stateRes = await fetch(`${window.location.origin}/api/state`).catch(() => null);
          if (stateRes && stateRes.ok) {
            const st = (await stateRes.json()) as { epoch?: { absoluteSlot?: number } };
            if (!cancelled) {
              setRpcSlot(typeof st.epoch?.absoluteSlot === 'number' ? st.epoch.absoluteSlot : null);
              setRpcStatus('connected');
              return;
            }
          }
        }
        const conn = new Connection(rpcEndpoint, 'confirmed');
        const slot = await conn.getSlot();
        if (!cancelled) {
          setRpcSlot(slot);
          setRpcStatus('connected');
        }
      } catch {
        if (!cancelled) {
          setRpcStatus(networkMode === 'mainnet' ? 'connected' : 'unreachable');
          setRpcSlot(null);
        }
      }
    };
    void probe();
    const timer = window.setInterval(() => {
      void probe();
    }, 20_000);

    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
  }, [networkMode]);

  // Solflare-first sorted list combining installed Wallet Standard providers + known recommendations
  const discoveredWallets: DiscoveredWallet[] = useMemo(() => {
    const result: DiscoveredWallet[] = [];
    const seen = new Set<string>();

    for (const cat of FEATURED_CATALOG) {
      const found = registeredWallets.find((w) =>
        w.name.toLowerCase().includes(cat.match),
      );
      if (found) {
        seen.add(found.name);
        result.push({
          id: found.name.toLowerCase(),
          name: found.name,
          icon: found.icon,
          installed: true,
          featured: cat.featured,
          badge: cat.badge,
          raw: found,
          installUrl: cat.installUrl,
        });
      } else {
        result.push({
          id: cat.match,
          name: cat.name,
          installed: false,
          featured: cat.featured,
          badge: cat.badge,
          installUrl: cat.installUrl,
        });
      }
    }

    for (const w of registeredWallets) {
      if (!seen.has(w.name)) {
        result.push({
          id: w.name.toLowerCase(),
          name: w.name,
          icon: w.icon,
          installed: true,
          featured: false,
          badge: 'DETECTED',
          raw: w,
          installUrl: 'https://solflare.com',
        });
      }
    }

    return result;
  }, [registeredWallets]);

  const connect = useCallback(async (wallet: DiscoveredWallet) => {
    setConnectError(null);
    if (!wallet.installed || !wallet.raw) {
      setConnectError(
        `${wallet.name} extension not detected in browser. Instant Simulator Mode remains active - or install ${wallet.name} for live signing.`,
      );
      return;
    }

    setConnecting(true);
    try {
      const connectFeature = wallet.raw.features[STANDARD_CONNECT_FEATURE] as
        | { connect: () => Promise<{ accounts: readonly WalletAccount[] }> }
        | undefined;
      if (!connectFeature) {
        throw new Error(`${wallet.name} does not expose standard:connect`);
      }
      const res = await connectFeature.connect();
      const first = res.accounts[0] ?? wallet.raw.accounts[0] ?? null;
      if (!first) {
        throw new Error(`No Solana account returned by ${wallet.name}`);
      }
      setConnectedWallet(wallet.raw);
      setAccount(first);
      if (networkMode === 'simulator') {
        setNetworkMode('mainnet');
      }
    } catch (err) {
      setConnectError(err instanceof Error ? err.message : 'Wallet connection rejected');
    } finally {
      setConnecting(false);
    }
  }, [networkMode]);

  const disconnect = useCallback(async () => {
    if (connectedWallet) {
      try {
        const disc = connectedWallet.features[STANDARD_DISCONNECT_FEATURE] as
          | { disconnect: () => Promise<void> }
          | undefined;
        await disc?.disconnect();
      } catch {
        // Ignore provider disconnect quirks
      }
    }
    setConnectedWallet(null);
    setAccount(null);
    setConnectError(null);
  }, [connectedWallet]);

  return {
    networkMode,
    setNetworkMode,
    discoveredWallets,
    connectedWallet,
    account,
    address: account?.address ?? null,
    connecting,
    connectError,
    rpcSlot,
    rpcStatus,
    rpcUrl: networkMode === 'simulator' ? 'Local Deterministic Quant Engine' : RPC_URLS[networkMode](),
    connect,
    disconnect,
  };
}
