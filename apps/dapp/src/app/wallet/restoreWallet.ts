import { useEffect } from 'react';
import { useConfig, type Config } from 'wagmi';
import { reconnect, watchConnectors } from 'wagmi/actions';

/**
 * When, after the page loads, the connection is looked for again. Wagmi asks every wallet
 * once on load and never again; these are the later looks.
 */
export const RESTORE_CHECKS_MS: readonly number[] = [500, 1_500, 3_000, 6_000];

/** How soon after a wallet ends the connection during that window it is looked for again. */
const AFTER_DROP_MS = 250;

/**
 * Restores the last wallet when the one attempt wagmi makes on load came too early for it.
 *
 * Some wallets are not ready when the page loads (Brave Wallet was the one reported): they
 * answer `eth_accounts` with no account for a moment, announce themselves a little later, or
 * report no account just after the connection was restored. Wagmi then leaves the visitor
 * disconnected although the wallet still trusts the site, and one click on Connect brings
 * the wallet straight back without a prompt.
 *
 * For a few seconds after load this looks again, and only at the wallet the visitor used
 * last. It asks that wallet whether it is still authorised, which never opens a prompt, and
 * reconnects only on a yes. A visitor who disconnected here, or revoked the site in the
 * wallet, gets a no and stays disconnected. Returns the function that stops it.
 */
export function restoreLateWallet(config: Config, delays: readonly number[] = RESTORE_CHECKS_MS): () => void {
  let stopped = false;
  let looking = false;
  const timers = new Set<ReturnType<typeof setTimeout>>();

  const look = async (): Promise<void> => {
    if (stopped || looking || config.state.status !== 'disconnected') return;
    looking = true;
    try {
      const recent = await config.storage?.getItem('recentConnectorId');
      const connector = recent ? config.connectors.find((candidate) => candidate.id === recent) : undefined;
      if (!connector) return;
      const authorised = await connector.isAuthorized();
      // The visitor may have connected by hand while the wallet was being asked.
      if (!authorised || stopped || config.state.status !== 'disconnected') return;
      await reconnect(config, { connectors: [connector] });
    } catch {
      // Storage that refuses reads or a wallet that throws: there is nothing to restore.
    } finally {
      looking = false;
    }
  };
  const lookIn = (delay: number): void => {
    const timer = setTimeout(() => {
      timers.delete(timer);
      void look();
    }, delay);
    timers.add(timer);
  };

  for (const delay of delays) lookIn(delay);
  // A wallet that announces itself after wagmi's attempt arrives as a new connector.
  const unwatchConnectors = watchConnectors(config, { onChange: () => void look() });
  // A wallet that reports no account just after load ends the connection wagmi restored.
  const unwatchStatus = config.subscribe(
    (state) => state.status,
    (status) => {
      if (status === 'disconnected') lookIn(AFTER_DROP_MS);
    }
  );

  const stop = (): void => {
    stopped = true;
    for (const timer of timers) clearTimeout(timer);
    timers.clear();
    unwatchConnectors();
    unwatchStatus();
  };
  // The window closes with the last look: after it, a disconnect is the visitor's or the wallet's.
  const end = setTimeout(() => {
    timers.delete(end);
    stop();
  }, Math.max(0, ...delays) + AFTER_DROP_MS);
  timers.add(end);
  return stop;
}

/** Runs restoreLateWallet for the page's wallet configuration. Renders nothing. */
export function RestoreLateWallet(): null {
  const config = useConfig();
  useEffect(() => restoreLateWallet(config), [config]);
  return null;
}
