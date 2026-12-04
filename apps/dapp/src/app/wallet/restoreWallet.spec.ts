import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createConfig, createConnector, createStorage, http, type Config, type CreateConnectorFn } from '@wagmi/core';
import { mainnet } from 'viem/chains';
import { RESTORE_CHECKS_MS, restoreLateWallet } from './restoreWallet';

const ACCOUNT = '0x1111111111111111111111111111111111111111';

/** A wallet whose answer to "am I still authorised" the test controls. */
function testWallet(id: string, wallet: { authorised: boolean; asked: number }): CreateConnectorFn {
  return createConnector((config) => ({
    id, name: id, type: 'test',
    async connect() { return { accounts: [ACCOUNT] as never, chainId: mainnet.id }; },
    async disconnect() { return undefined; },
    async getAccounts() { return wallet.authorised ? [ACCOUNT] : []; },
    async getChainId() { return mainnet.id; },
    async getProvider() { return {}; },
    async isAuthorized() { wallet.asked += 1; return wallet.authorised; },
    onAccountsChanged() { return undefined; },
    onChainChanged() { return undefined; },
    onDisconnect() { config.emitter.emit('disconnect'); },
  }));
}

function memoryStorage(initial: Record<string, string> = {}) {
  const items = new Map(Object.entries(initial));
  return createStorage({
    storage: {
      getItem: (key) => items.get(key) ?? null,
      setItem: (key, value) => { items.set(key, value); },
      removeItem: (key) => { items.delete(key); },
    },
  });
}

function walletConfig(connectors: CreateConnectorFn[], recent?: string): Config {
  return createConfig({
    chains: [mainnet],
    connectors,
    multiInjectedProviderDiscovery: false,
    storage: memoryStorage(recent ? { 'wagmi.recentConnectorId': JSON.stringify(recent) } : {}),
    transports: { [mainnet.id]: http('http://127.0.0.1:1') },
  });
}

const LAST_LOOK = Math.max(...RESTORE_CHECKS_MS);

describe('restoreLateWallet', () => {
  let stop: (() => void) | undefined;
  beforeEach(() => { vi.useFakeTimers(); });
  afterEach(() => { stop?.(); stop = undefined; vi.useRealTimers(); });

  it('reconnects a wallet that reports its account only after the page has loaded', async () => {
    const wallet = { authorised: false, asked: 0 };
    const config = walletConfig([testWallet('late', wallet)], 'late');
    stop = restoreLateWallet(config);

    await vi.advanceTimersByTimeAsync(600);
    expect(wallet.asked).toBe(1);
    expect(config.state.status).toBe('disconnected');

    wallet.authorised = true;
    await vi.advanceTimersByTimeAsync(1_000);
    expect(config.state.status).toBe('connected');
    expect([...config.state.connections.values()][0]?.accounts).toEqual([ACCOUNT]);
  });

  it('reconnects a wallet that announces itself after the page has loaded', async () => {
    const wallet = { authorised: true, asked: 0 };
    const config = walletConfig([], 'announced');
    stop = restoreLateWallet(config);
    await vi.advanceTimersByTimeAsync(700);
    expect(config.state.status).toBe('disconnected');

    const connector = config._internal.connectors.setup(testWallet('announced', wallet));
    config._internal.connectors.setState((current) => [...current, connector]);
    await vi.advanceTimersByTimeAsync(0);
    expect(config.state.status).toBe('connected');
  });

  it('reconnects when the wallet ends the restored connection just after load', async () => {
    const wallet = { authorised: true, asked: 0 };
    const config = walletConfig([testWallet('drops', wallet)], 'drops');
    stop = restoreLateWallet(config);
    await vi.advanceTimersByTimeAsync(600);
    expect(config.state.status).toBe('connected');

    config.connectors[0].onDisconnect();
    expect(config.state.status).toBe('disconnected');
    await vi.advanceTimersByTimeAsync(300);
    expect(config.state.status).toBe('connected');
  });

  it('asks no wallet when the visitor has never connected one', async () => {
    const wallet = { authorised: true, asked: 0 };
    const config = walletConfig([testWallet('never', wallet)]);
    stop = restoreLateWallet(config);
    await vi.advanceTimersByTimeAsync(LAST_LOOK + 1_000);
    expect(wallet.asked).toBe(0);
    expect(config.state.status).toBe('disconnected');
  });

  it('asks only the wallet used last, and leaves a wallet that says no disconnected', async () => {
    const last = { authorised: false, asked: 0 };
    const other = { authorised: true, asked: 0 };
    const config = walletConfig([testWallet('other', other), testWallet('last', last)], 'last');
    const statuses: string[] = [];
    config.subscribe((state) => state.status, (status) => statuses.push(status));
    stop = restoreLateWallet(config);
    await vi.advanceTimersByTimeAsync(LAST_LOOK + 1_000);
    expect(last.asked).toBe(RESTORE_CHECKS_MS.length);
    expect(other.asked).toBe(0);
    expect(statuses).toEqual([]);
  });

  it('stops looking once the window has closed', async () => {
    const wallet = { authorised: false, asked: 0 };
    const config = walletConfig([testWallet('closed', wallet)], 'closed');
    stop = restoreLateWallet(config);
    await vi.advanceTimersByTimeAsync(LAST_LOOK + 1_000);
    const asked = wallet.asked;

    wallet.authorised = true;
    const connector = config._internal.connectors.setup(testWallet('closed-2', wallet));
    config._internal.connectors.setState((current) => [...current, connector]);
    await vi.advanceTimersByTimeAsync(10_000);
    expect(wallet.asked).toBe(asked);
    expect(config.state.status).toBe('disconnected');
  });

  it('leaves a connection the visitor made by hand alone', async () => {
    const wallet = { authorised: true, asked: 0 };
    const config = walletConfig([testWallet('manual', wallet)], 'manual');
    config.setState((state) => ({ ...state, status: 'connecting' }));
    stop = restoreLateWallet(config);
    await vi.advanceTimersByTimeAsync(LAST_LOOK + 1_000);
    expect(wallet.asked).toBe(0);
    expect(config.state.status).toBe('connecting');
  });
});
