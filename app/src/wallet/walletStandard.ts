import { useCallback, useEffect, useMemo, useState } from 'react';
import { getWallets } from '@wallet-standard/app';
import type { Wallet, WalletAccount } from '@wallet-standard/base';
import { Connection } from '@solana/web3.js';

export interface DiscoveredWallet {
  id: string;
  name: string;
  icon?: string;
  installed: boolean;
  featured: boolean;
  raw?: Wallet;
  installUrl: string;
}

export function resolveMainnetRpcUrl(): string {
  if (typeof window !== 'undefined' && window.location.protocol === 'https:') {
    return `${window.location.origin}/api/rpc`;
  }
  return 'https://api.mainnet-beta.solana.com';
}

const STANDARD_CONNECT_FEATURE = 'standard:connect';
const STANDARD_DISCONNECT_FEATURE = 'standard:disconnect';

const WALLET_CATALOG: Array<{
  match: string;
  name: string;
  featured: boolean;
  installUrl: string;
}> = [
  { match: 'solflare', name: 'Solflare', featured: true, installUrl: 'https://solflare.com/download' },
  { match: 'phantom', name: 'Phantom', featured: false, installUrl: 'https://phantom.app/download' },
  { match: 'backpack', name: 'Backpack', featured: false, installUrl: 'https://backpack.app/downloads' },
];

function isSolanaWallet(wallet: Wallet): boolean {
  return (
    wallet.chains.some((c) => c.startsWith('solana:')) ||
    STANDARD_CONNECT_FEATURE in wallet.features
  );
}

export function useWalletStandard() {
  const [registeredWallets, setRegisteredWallets] = useState<Wallet[]>([]);
  const [connectedWallet, setConnectedWallet] = useState<Wallet | null>(null);
  const [account, setAccount] = useState<WalletAccount | null>(null);
  const [connecting, setConnecting] = useState(false);
  const [connectError, setConnectError] = useState<string | null>(null);
  const [rpcSlot, setRpcSlot] = useState<number | null>(null);
  const [rpcOnline, setRpcOnline] = useState<boolean>(true);

  const rpcUrl = useMemo(() => resolveMainnetRpcUrl(), []);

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

  useEffect(() => {
    let cancelled = false;
    const probeSlot = async () => {
      try {
        if (typeof window !== 'undefined' && window.location.protocol === 'https:') {
          const res = await fetch(rpcUrl, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'getSlot' }),
          }).catch(() => null);
          if (res && res.ok) {
            const j = (await res.json()) as { result?: number };
            if (!cancelled && typeof j.result === 'number') {
              setRpcSlot(j.result);
              setRpcOnline(true);
              return;
            }
          }
        }
        const conn = new Connection(rpcUrl, 'confirmed');
        const slot = await conn.getSlot('confirmed');
        if (!cancelled) {
          setRpcSlot(slot);
          setRpcOnline(true);
        }
      } catch {
        if (!cancelled) {
          setRpcOnline(false);
        }
      }
    };
    void probeSlot();
    const timer = window.setInterval(() => {
      void probeSlot();
    }, 20_000);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
  }, [rpcUrl]);

  const discoveredWallets: DiscoveredWallet[] = useMemo(() => {
    const result: DiscoveredWallet[] = [];
    const seen = new Set<string>();

    for (const cat of WALLET_CATALOG) {
      const found = registeredWallets.find((w) => w.name.toLowerCase().includes(cat.match));
      if (found) {
        seen.add(found.name);
        result.push({
          id: found.name.toLowerCase(),
          name: found.name,
          icon: found.icon,
          installed: true,
          featured: cat.featured,
          raw: found,
          installUrl: cat.installUrl,
        });
      } else {
        result.push({
          id: cat.match,
          name: cat.name,
          installed: false,
          featured: cat.featured,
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
          raw: w,
          installUrl: 'https://solflare.com/download',
        });
      }
    }

    return result;
  }, [registeredWallets]);

  const connect = useCallback(async (wallet: DiscoveredWallet): Promise<boolean> => {
    setConnectError(null);
    if (!wallet.installed || !wallet.raw) {
      setConnectError(`${wallet.name} wallet not detected in this browser.`);
      return false;
    }

    setConnecting(true);
    try {
      const connectFeature = wallet.raw.features[STANDARD_CONNECT_FEATURE] as
        | { connect: () => Promise<{ accounts: readonly WalletAccount[] }> }
        | undefined;
      if (!connectFeature) {
        throw new Error(`${wallet.name} does not support Wallet Standard connect.`);
      }
      const res = await connectFeature.connect();
      const first = res.accounts[0] ?? wallet.raw.accounts[0] ?? null;
      if (!first) {
        throw new Error(`No Solana account returned by ${wallet.name}.`);
      }
      setConnectedWallet(wallet.raw);
      setAccount(first);
      return true;
    } catch (err) {
      setConnectError(err instanceof Error ? err.message : 'Wallet connection cancelled.');
      return false;
    } finally {
      setConnecting(false);
    }
  }, []);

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
    discoveredWallets,
    connectedWallet,
    account,
    address: account?.address ?? null,
    connecting,
    connectError,
    rpcSlot,
    rpcOnline,
    rpcUrl,
    connect,
    disconnect,
  };
}
