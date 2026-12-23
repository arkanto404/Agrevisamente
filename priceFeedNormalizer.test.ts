import assert from 'node:assert/strict';
import test from 'node:test';
import {
  DEFAULT_CONNECT_TIMEOUT_MS,
  STRICT_MAX_CONNECT_TIMEOUT_MS,
  STRICT_MIN_CONNECT_TIMEOUT_MS,
  clampConnectionTimeoutMs,
  classifyFeedError,
  mapCanonicalSymbolForProvider,
  normalizeCandlesForPair,
  normalizeFeedResultForEngine,
  normalizeSymbolToCanonical,
  runCascadeFailover,
  withStrictTimeout,
} from '../src/lib/priceFeedNormalizer.ts';
import type { MarketFeedResult } from '../src/types/market.ts';

test('clampConnectionTimeoutMs enforces strict 3–5s window', () => {
  assert.equal(STRICT_MIN_CONNECT_TIMEOUT_MS, 3_000);
  assert.equal(STRICT_MAX_CONNECT_TIMEOUT_MS, 5_000);
  assert.equal(DEFAULT_CONNECT_TIMEOUT_MS, 4_000);

  assert.equal(clampConnectionTimeoutMs(undefined), 4_000);
  assert.equal(clampConnectionTimeoutMs(null), 4_000);
  assert.equal(clampConnectionTimeoutMs(0), 4_000);
  assert.equal(clampConnectionTimeoutMs(-500), 4_000);
  assert.equal(clampConnectionTimeoutMs(500), 3_000);
  assert.equal(clampConnectionTimeoutMs(2_000), 3_000);
  assert.equal(clampConnectionTimeoutMs(4_200), 4_200);
  assert.equal(clampConnectionTimeoutMs(8_500), 5_000);
  assert.equal(clampConnectionTimeoutMs(30_000), 5_000);
});

test('classifyFeedError tags timeout, auth, socket close, rate limit and network errors clearly', () => {
  const timeoutErr = classifyFeedError(new Error('Tiempo de espera agotado'), { timeoutMs: 4_000 });
  assert.equal(timeoutErr.kind, 'timeout');
  assert.equal(timeoutErr.label, 'TIMEOUT');
  assert.ok(timeoutErr.detail.includes('[TIMEOUT (4000ms)]'));

  const abortErr = new Error('The operation was aborted.');
  abortErr.name = 'AbortError';
  assert.equal(classifyFeedError(abortErr).kind, 'timeout');

  const authErr = classifyFeedError(new Error('Invalid token supplied'), { statusCode: 401 });
  assert.equal(authErr.kind, 'auth_error');
  assert.equal(authErr.label, 'ERROR DE AUTH');
  assert.equal(authErr.permanentAuth, true);
  assert.ok(authErr.detail.includes('HTTP 401'));

  const closeErr = classifyFeedError(new Error('Socket cerrado inesperadamente'), { closeCode: 1006 });
  assert.equal(closeErr.kind, 'socket_closed');
  assert.equal(closeErr.label, 'CIERRE DE SOCKET');
  assert.ok(closeErr.detail.includes('code=1006'));

  const rateErr = classifyFeedError(new Error('Too many requests'), { statusCode: 429 });
  assert.equal(rateErr.kind, 'rate_limit');
  assert.equal(rateErr.label, 'RATE LIMIT');

  const netErr = classifyFeedError(new Error('ECONNRESET while reading stream'));
  assert.equal(netErr.kind, 'network_error');
  assert.equal(netErr.label, 'ERROR DE RED');
});

test('Symbol normalization & mapping unifies Deriv, Finnhub, Polygon, Twelve Data and Binance', () => {
  assert.equal(normalizeSymbolToCanonical('frxXAUUSD'), 'XAU/USD');
  assert.equal(normalizeSymbolToCanonical('OANDA:XAU_USD'), 'XAU/USD');
  assert.equal(normalizeSymbolToCanonical('C:XAUUSD'), 'XAU/USD');
  assert.equal(normalizeSymbolToCanonical('GC=F'), 'XAU/USD');
  assert.equal(normalizeSymbolToCanonical('XAU/USD'), 'XAU/USD');

  assert.equal(normalizeSymbolToCanonical('frxEURUSD'), 'EUR/USD');
  assert.equal(normalizeSymbolToCanonical('OANDA:EUR_USD'), 'EUR/USD');
  assert.equal(normalizeSymbolToCanonical('C:EURUSD'), 'EUR/USD');

  assert.equal(normalizeSymbolToCanonical('cryBTCUSD'), 'BTC/USD');
  assert.equal(normalizeSymbolToCanonical('BINANCE:BTCUSDT'), 'BTC/USD');
  assert.equal(normalizeSymbolToCanonical('X:BTCUSD'), 'BTC/USD');
  assert.equal(normalizeSymbolToCanonical('BTCUSDT'), 'BTC/USD');

  assert.equal(mapCanonicalSymbolForProvider('XAU/USD', 'deriv'), 'frxXAUUSD');
  assert.equal(mapCanonicalSymbolForProvider('XAU/USD', 'finnhub'), 'OANDA:XAU_USD');
  assert.equal(mapCanonicalSymbolForProvider('XAU/USD', 'polygon'), 'C:XAUUSD');
  assert.equal(mapCanonicalSymbolForProvider('BTC/USD', 'binance'), 'BTCUSDT');
});

test('normalizeCandlesForPair & normalizeFeedResultForEngine produce identical schema across providers', () => {
  const dirtyCandles = [
    // Duplicate epoch in ms should overwrite/deduplicate cleanly & sort ascending
    { time: 1740000060000, open: 2651.1234, high: 2650.0, low: 2652.0, close: 2651.555, volume: 12.34567 },
    { time: 1740000000, open: 2650.1, high: 2651.2, low: 2649.8, close: 2651.004, volume: -5 },
    { time: 1740000000, open: 2650.2, high: 2651.5, low: 2649.9, close: 2651.126, volume: 4.5 },
    { time: 1740000120, open: 0, high: 2652, low: 2650, close: 2651, volume: 1 }, // invalid open <= 0
  ];

  const clean = normalizeCandlesForPair(dirtyCandles, 'XAU/USD');
  assert.equal(clean.length, 2);
  assert.equal(clean[0].time, 1740000000);
  assert.equal(clean[0].close, 2651.13);
  assert.equal(clean[1].time, 1740000060);
  assert.equal(clean[1].high, 2652);
  assert.equal(clean[1].low, 2650);
  assert.equal(clean[1].close, 2651.55);

  const derivFeed: MarketFeedResult = {
    symbol: 'frxXAUUSD',
    interval: '1m',
    source: 'deriv',
    volumeIsProxy: true,
    candles: dirtyCandles,
    fetchedAt: '2026-01-01T00:00:00.000Z',
  };
  const finnhubFeed: MarketFeedResult = {
    symbol: 'OANDA:XAU_USD',
    interval: '1m',
    source: 'secondary',
    volumeIsProxy: true,
    candles: dirtyCandles,
    fetchedAt: '2026-01-01T00:00:00.000Z',
  };

  const n1 = normalizeFeedResultForEngine(derivFeed, null, 'deriv', 110);
  const n2 = normalizeFeedResultForEngine(finnhubFeed, null, 'finnhub', 180);

  assert.equal(n1.feed.symbol, 'XAU/USD');
  assert.equal(n2.feed.symbol, 'XAU/USD');
  assert.equal(n1.latestTick?.pair, 'XAU/USD');
  assert.equal(n2.latestTick?.pair, 'XAU/USD');
  assert.equal(n1.latestTick?.price, n2.latestTick?.price);
  assert.equal(n1.latestTick?.decimals, 2);
  assert.equal(n2.latestTick?.providerSymbol, 'OANDA:XAU_USD');
});

test('runCascadeFailover cascades Primary -> Backup 1 -> Backup 2 and logs each failure reason', async () => {
  const logs: Array<{ id: string; ok: boolean; kind?: string }> = [];

  const result = await runCascadeFailover(
    [
      {
        id: 'primary',
        name: 'Deriv Official',
        run: async () => {
          throw new Error('Timeout esperando respuesta de Deriv WS');
        },
      },
      {
        id: 'backup1',
        name: 'Twelve Data',
        run: async () => {
          throw new Error('HTTP 401: Invalid API key');
        },
      },
      {
        id: 'backup2',
        name: 'Polygon.io',
        run: async () => ({ price: 2652.45 }),
      },
    ],
    {
      onAttempt: (entry) => logs.push({ id: entry.providerId, ok: entry.ok, kind: entry.failureKind }),
    },
  );

  assert.equal(result.ok, true);
  assert.equal(result.activeProviderId, 'backup2');
  assert.equal(result.failoverTriggered, true);
  assert.equal(result.exhausted, false);
  assert.deepEqual(result.result, { price: 2652.45 });
  assert.deepEqual(logs, [
    { id: 'primary', ok: false, kind: 'timeout' },
    { id: 'backup1', ok: false, kind: 'auth_error' },
    { id: 'backup2', ok: true, kind: undefined },
  ]);
});

test('runCascadeFailover never throws when all endpoints fail', async () => {
  const result = await runCascadeFailover([
    {
      id: 'b1',
      name: 'Backup 1',
      run: async () => {
        throw new Error('Socket closed before handshake');
      },
    },
    {
      id: 'b2',
      name: 'Backup 2',
      run: async () => ({ candles: [] }),
    },
  ], {
    validate: (v) => ({ ok: v.candles.length > 0, reason: 'Sin velas' }),
  });

  assert.equal(result.ok, false);
  assert.equal(result.exhausted, true);
  assert.equal(result.attempts.length, 2);
  assert.equal(result.attempts[0].failureKind, 'socket_closed');
  assert.equal(result.attempts[1].failureKind, 'empty_data');
});

test('withStrictTimeout resolves fast operations cleanly', async () => {
  const val = await withStrictTimeout(async () => 42, 4_000, 'fast-op');
  assert.equal(val, 42);
});
