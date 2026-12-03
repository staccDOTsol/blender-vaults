import React, { useCallback, useEffect, useState } from 'react';
import { Connection, PublicKey } from '@solana/web3.js';
import { Header } from './components/Header';
import { VaultCard, type TxStatus } from './components/VaultCard';
import { AdvancedDrawer } from './components/AdvancedDrawer';
import { useWalletStandard } from './wallet/walletStandard';
import {
  buildMainnetBuyBinaryHedgeTx,
  buildMainnetCrankRebalanceTx,
  buildMainnetMintShortTx,
  buildMainnetVaultDepositTx,
  buildMainnetVaultWithdrawTx,
  signAndSendWithWallet,
} from './wallet/mainnetTx';
import { fetchMainnetSnapshot, INITIAL_SNAPSHOT, type MainnetSnapshot } from './mainnet/client';
import {
  decodeMainnetError,
  previewDeposit,
  previewRedeem,
  SHARE_SCALE,
  USDC_SCALE,
} from './mainnet/config';

export const App: React.FC = () => {
  const wallet = useWalletStandard();
  const [walletModalOpen, setWalletModalOpen] = useState(false);
  const [snapshot, setSnapshot] = useState<MainnetSnapshot>(INITIAL_SNAPSHOT);
  const [vaultBusy, setVaultBusy] = useState(false);
  const [vaultStatus, setVaultStatus] = useState<TxStatus | null>(null);
  const [advBusy, setAdvBusy] = useState<string | null>(null);
  const [advStatus, setAdvStatus] = useState<TxStatus | null>(null);

  const refreshSnapshot = useCallback(async () => {
    try {
      const next = await fetchMainnetSnapshot(wallet.rpcUrl, wallet.address);
      setSnapshot(next);
    } catch (err) {
      setSnapshot((prev) => ({
        ...prev,
        error: err instanceof Error ? err.message : 'Mainnet RPC refresh failed',
      }));
    }
  }, [wallet.rpcUrl, wallet.address]);

  useEffect(() => {
    void refreshSnapshot();
    const timer = window.setInterval(() => {
      void refreshSnapshot();
    }, 20_000);
    return () => window.clearInterval(timer);
  }, [refreshSnapshot]);

  const handleDeposit = useCallback(
    async (amountUsdc: number) => {
      if (!wallet.connectedWallet || !wallet.account) {
        setWalletModalOpen(true);
        return;
      }
      setVaultBusy(true);
      setVaultStatus(null);
      try {
        const owner = new PublicKey(wallet.account.address);
        const conn = new Connection(wallet.rpcUrl, 'confirmed');
        const quoteInAtoms = BigInt(Math.max(1, Math.round(amountUsdc * Number(USDC_SCALE))));
        const expectedShares = previewDeposit(quoteInAtoms, snapshot.totalAssetsRaw, snapshot.totalSharesRaw);
        const minSharesOutAtoms = expectedShares > 100n ? (expectedShares * 9_900n) / 10_000n : 1n;

        const tx = await buildMainnetVaultDepositTx({
          owner,
          connection: conn,
          quoteInAtoms,
          minSharesOutAtoms,
        });
        const sig = await signAndSendWithWallet(
          wallet.connectedWallet,
          wallet.account,
          tx,
          conn,
          'deposit',
        );
        setVaultStatus({
          ok: true,
          text: `Deposited ${amountUsdc} USDC on Solana Mainnet.`,
          sig,
        });
        void refreshSnapshot();
      } catch (err) {
        setVaultStatus({
          ok: false,
          text: decodeMainnetError(err, undefined, 'deposit'),
        });
      } finally {
        setVaultBusy(false);
      }
    },
    [wallet.connectedWallet, wallet.account, wallet.rpcUrl, snapshot.totalAssetsRaw, snapshot.totalSharesRaw, refreshSnapshot],
  );

  const handleWithdraw = useCallback(
    async (sharesAmount: number, exactRaw?: string) => {
      if (!wallet.connectedWallet || !wallet.account) {
        setWalletModalOpen(true);
        return;
      }
      setVaultBusy(true);
      setVaultStatus(null);
      try {
        const owner = new PublicKey(wallet.account.address);
        const conn = new Connection(wallet.rpcUrl, 'confirmed');
        const sharesInAtoms =
          exactRaw && /^\d+$/.test(exactRaw)
            ? BigInt(exactRaw)
            : BigInt(Math.max(1, Math.round(sharesAmount * Number(SHARE_SCALE))));
        const grossOut = previewRedeem(sharesInAtoms, snapshot.totalAssetsRaw, snapshot.totalSharesRaw);
        const netOut = (grossOut * BigInt(10_000 - snapshot.withdrawFeeBps)) / 10_000n;
        const minQuoteOutAtoms = netOut > 100n ? (netOut * 9_900n) / 10_000n : 1n;

        const tx = await buildMainnetVaultWithdrawTx({
          owner,
          connection: conn,
          sharesInAtoms,
          minQuoteOutAtoms,
        });
        const sig = await signAndSendWithWallet(
          wallet.connectedWallet,
          wallet.account,
          tx,
          conn,
          'withdraw',
        );
        setVaultStatus({
          ok: true,
          text: `Withdrew ${sharesAmount} bVAULT on Solana Mainnet.`,
          sig,
        });
        void refreshSnapshot();
      } catch (err) {
        setVaultStatus({
          ok: false,
          text: decodeMainnetError(err, undefined, 'withdraw'),
        });
      } finally {
        setVaultBusy(false);
      }
    },
    [
      wallet.connectedWallet,
      wallet.account,
      wallet.rpcUrl,
      snapshot.totalAssetsRaw,
      snapshot.totalSharesRaw,
      snapshot.withdrawFeeBps,
      refreshSnapshot,
    ],
  );

  const handleCrankRebalance = useCallback(async () => {
    if (!wallet.connectedWallet || !wallet.account) {
      setWalletModalOpen(true);
      return;
    }
    setAdvBusy('crank');
    setAdvStatus(null);
    try {
      const keeper = new PublicKey(wallet.account.address);
      const conn = new Connection(wallet.rpcUrl, 'confirmed');
      const tx = await buildMainnetCrankRebalanceTx({ keeper, connection: conn });
      const sig = await signAndSendWithWallet(wallet.connectedWallet, wallet.account, tx, conn, 'crank');
      setAdvStatus({ ok: true, text: 'Crank rebalance submitted on Mainnet.', sig });
      void refreshSnapshot();
    } catch (err) {
      setAdvStatus({ ok: false, text: decodeMainnetError(err, undefined, 'crank') });
    } finally {
      setAdvBusy(null);
    }
  }, [wallet.connectedWallet, wallet.account, wallet.rpcUrl, refreshSnapshot]);

  const handleMintShort = useCallback(
    async (amountUsdc: number) => {
      if (!wallet.connectedWallet || !wallet.account) {
        setWalletModalOpen(true);
        return;
      }
      setAdvBusy('short');
      setAdvStatus(null);
      try {
        const owner = new PublicKey(wallet.account.address);
        const conn = new Connection(wallet.rpcUrl, 'confirmed');
        const quoteInAtoms = BigInt(Math.max(1, Math.round(amountUsdc * Number(USDC_SCALE))));
        const tx = await buildMainnetMintShortTx({
          owner,
          connection: conn,
          quoteInAtoms,
          minSharesOutAtoms: 1n,
        });
        const sig = await signAndSendWithWallet(wallet.connectedWallet, wallet.account, tx, conn, 'short');
        setAdvStatus({ ok: true, text: `Minted bSHORT-3x (${amountUsdc} USDC) on Mainnet.`, sig });
        void refreshSnapshot();
      } catch (err) {
        setAdvStatus({ ok: false, text: decodeMainnetError(err, undefined, 'short') });
      } finally {
        setAdvBusy(null);
      }
    },
    [wallet.connectedWallet, wallet.account, wallet.rpcUrl, refreshSnapshot],
  );

  const handleBuyBinaryHedge = useCallback(
    async (amountUsdc: number, buyPass: boolean) => {
      if (!wallet.connectedWallet || !wallet.account) {
        setWalletModalOpen(true);
        return;
      }
      setAdvBusy('binary');
      setAdvStatus(null);
      try {
        const owner = new PublicKey(wallet.account.address);
        const conn = new Connection(wallet.rpcUrl, 'confirmed');
        const collateralInAtoms = BigInt(Math.max(1_000_000, Math.round(amountUsdc * Number(USDC_SCALE))));
        const tx = await buildMainnetBuyBinaryHedgeTx({
          owner,
          connection: conn,
          collateralInAtoms,
          buyPass,
          minOutcomeOutAtoms: 1n,
        });
        const sig = await signAndSendWithWallet(wallet.connectedWallet, wallet.account, tx, conn, 'binary');
        setAdvStatus({
          ok: true,
          text: `Bought ${buyPass ? 'PASS' : 'FAIL'} binary hedge (${amountUsdc} USDC).`,
          sig,
        });
        void refreshSnapshot();
      } catch (err) {
        setAdvStatus({ ok: false, text: decodeMainnetError(err, undefined, 'binary') });
      } finally {
        setAdvBusy(null);
      }
    },
    [wallet.connectedWallet, wallet.account, wallet.rpcUrl, refreshSnapshot],
  );

  const displaySlot = wallet.rpcSlot ?? snapshot.slot;

  return (
    <div className="app-shell">
      <Header
        discoveredWallets={wallet.discoveredWallets}
        connectedAddress={wallet.address}
        connectedWalletName={wallet.connectedWallet?.name ?? null}
        connecting={wallet.connecting}
        connectError={wallet.connectError}
        rpcSlot={displaySlot}
        rpcOnline={wallet.rpcOnline}
        walletModalOpen={walletModalOpen}
        onOpenWalletModal={() => setWalletModalOpen(true)}
        onCloseWalletModal={() => setWalletModalOpen(false)}
        onConnect={wallet.connect}
        onDisconnect={wallet.disconnect}
      />

      <main className="main-stage">
        <VaultCard
          snapshot={snapshot}
          connectedAddress={wallet.address}
          busy={vaultBusy}
          status={vaultStatus}
          onClearStatus={() => setVaultStatus(null)}
          onOpenWalletModal={() => setWalletModalOpen(true)}
          onDeposit={handleDeposit}
          onWithdraw={handleWithdraw}
        />

        <AdvancedDrawer
          snapshot={snapshot}
          connectedAddress={wallet.address}
          busyAction={advBusy}
          actionStatus={advStatus}
          onOpenWalletModal={() => setWalletModalOpen(true)}
          onCrankRebalance={handleCrankRebalance}
          onMintShort={handleMintShort}
          onBuyBinaryHedge={handleBuyBinaryHedge}
        />
      </main>
    </div>
  );
};

export default App;
