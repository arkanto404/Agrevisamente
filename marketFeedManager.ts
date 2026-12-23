import type {
  Candle,
  MarketFeedResult,
  SecondaryFeedProviderConfig,
  SecondaryFeedProviderKind,
  SupportedTradingPairId,
  Timeframe,
} from '../types/market.ts';
import { authFetch } from './auth.ts';
import {
  DEFAULT_CONNECT_TIMEOUT_MS,
  clampConnectionTimeoutMs,
  classifyFeedError,
  mapCanonicalSymbolForProvider,
  normalizeFeedResultForEngine,
  runCascadeFailover,
  type CascadeAttemptLog,
  type FeedFailureKind,
  type NormalizedPriceTick,
} from './priceFeedNormalizer.ts';

export const SECONDARY_FEEDS_STORAGE_KEY = 'meridian_secondary_feeds_v1';
export const DEFAULT_LATENCY_FAILOVER_MS = 2500;

export interface SecondaryFeedPresetMeta {
  kind: SecondaryFeedProviderKind;
  label: string;
  protocol: 'rest' | 'ws';
  defaultBaseUrl: string;
  defaultTimeframes: Timeframe[];
  defaultSymbols: Record<SupportedTradingPairId, string>;
  docsHint: string;
  requiresKey: boolean;
}

export const SECONDARY_FEED_PRESETS: Record<SecondaryFeedProviderKind, SecondaryFeedPresetMeta> = {
  twelvedata: {
    kind: 'twelvedata',
    label: 'Twelve Data',
    protocol: 'rest',
    defaultBaseUrl: 'https://api.twelvedata.com',
    defaultTimeframes: ['1m', '5m', '15m', '1h'],
    defaultSymbols: {
      'XAU/USD': 'XAU/USD',
      'EUR/USD': 'EUR/USD',
      'BTC/USD': 'BTC/USD',
    },
    docsHint: 'Soporta XAU/USD, EUR/USD y BTC/USD con velas M1/M5 reales.',
    requiresKey: true,
  },
  finnhub: {
    kind: 'finnhub',
    label: 'Finnhub',
    protocol: 'rest',
    defaultBaseUrl: 'https://finnhub.io/api/v1',
    defaultTimeframes: ['1m', '5m', '15m', '1h'],
    defaultSymbols: {
      'XAU/USD': 'OANDA:XAU_USD',
      'EUR/USD': 'OANDA:EUR_USD',
      'BTC/USD': 'BINANCE:BTCUSDT',
    },
    docsHint: 'Forex y metales vía OANDA:XAU_USD · Cripto vía BINANCE:BTCUSDT.',
    requiresKey: true,
  },
  polygon: {
    kind: 'polygon',
    label: 'Polygon.io',
    protocol: 'rest',
    defaultBaseUrl: 'https://api.polygon.io',
    defaultTimeframes: ['1m', '3m', '5m', '15m', '1h'],
    defaultSymbols: {
      'XAU/USD': 'C:XAUUSD',
      'EUR/USD': 'C:EURUSD',
      'BTC/USD': 'X:BTCUSD',
    },
    docsHint: 'Tickers Forex/Oro con prefijo C: (C:XAUUSD) · Cripto con X:.',
    requiresKey: true,
  },
  alphavantage: {
    kind: 'alphavantage',
    label: 'Alpha Vantage',
    protocol: 'rest',
    defaultBaseUrl: 'https://www.alphavantage.co',
    defaultTimeframes: ['1m', '5m', '15m', '1h'],
    defaultSymbols: {
      'XAU/USD': 'XAU/USD',
      'EUR/USD': 'EUR/USD',
      'BTC/USD': 'BTC/USD',
    },
    docsHint: 'Usa FX_INTRADAY (plan con intradía) o CRYPTO_INTRADAY.',
    requiresKey: true,
  },
  custom_rest: {
    kind: 'custom_rest',
    label: 'Custom REST',
    protocol: 'rest',
    defaultBaseUrl: 'https://api.example.com/v1/candles?symbol={symbol}&interval={interval}&limit={limit}',
    defaultTimeframes: ['1m', '3m', '5m', '15m'],
    defaultSymbols: {
      'XAU/USD': 'XAUUSD',
      'EUR/USD': 'EURUSD',
      'BTC/USD': 'BTCUSDT',
    },
    docsHint: 'Placeholders opcionales: {symbol}, {interval}, {limit}, {apiKey}.',
    requiresKey: false,
  },
  custom_ws: {
    kind: 'custom_ws',
    label: 'Custom WebSocket',
    protocol: 'ws',
    defaultBaseUrl: 'wss://ws.example.com/stream',
    defaultTimeframes: ['1m', '5m'],
    defaultSymbols: {
      'XAU/USD': 'XAUUSD',
      'EUR/USD': 'EURUSD',
      'BTC/USD': 'BTCUSDT',
    },
    docsHint: 'Endpoint WS/WSS para verificación de handshake y latencia en vivo.',
    requiresKey: false,
  },
};

export function createDefaultSecondaryFeeds(): SecondaryFeedProviderConfig[] {
  const presets: SecondaryFeedProviderKind[] = [
    'twelvedata',
    'finnhub',
    'polygon',
    'alphavantage',
  ];
  return presets.map((kind, idx) => {
    const meta = SECONDARY_FEED_PRESETS[kind];
    return {
      id: kind,
      name: meta.label,
      kind,
      protocol: meta.protocol,
      enabled: false,
      priority: idx + 1,
      apiKey: '',
      baseUrl: meta.defaultBaseUrl,
      symbol: meta.defaultSymbols['XAU/USD'],
      symbolMap: { ...meta.defaultSymbols },
      supportedTimeframes: [...meta.defaultTimeframes],
      status: 'idle',
      lastPingMs: null,
      lastCandleTimeUtc: null,
      lastCheckedAtUtc: null,
      lastPrice: null,
      lastErrorMessage: null,
      consecutiveFailures: 0,
    };
  });
}

export function sortFeedsByPriority(
  feeds: SecondaryFeedProviderConfig[],
): SecondaryFeedProviderConfig[] {
  return [...feeds].sort((a, b) => a.priority - b.priority || a.name.localeCompare(b.name));
}

export function normalizeFeedPriorities(
  feeds: SecondaryFeedProviderConfig[],
): SecondaryFeedProviderConfig[] {
  return sortFeedsByPriority(feeds).map((f, index) => ({
    ...f,
    priority: index + 1,
  }));
}

export function moveFeedPriority(
  feeds: SecondaryFeedProviderConfig[],
  feedId: string,
  direction: 'up' | 'down',
): SecondaryFeedProviderConfig[] {
  const sorted = sortFeedsByPriority(feeds);
  const idx = sorted.findIndex((f) => f.id === feedId);
  if (idx < 0) return sorted;
  const swapIdx = direction === 'up' ? idx - 1 : idx + 1;
  if (swapIdx < 0 || swapIdx >= sorted.length) return sorted;
  const next = [...sorted];
  const tmp = next[idx];
  next[idx] = next[swapIdx];
  next[swapIdx] = tmp;
  return next.map((f, i) => ({ ...f, priority: i + 1 }));
}

export function resolveSymbolForFeedAndPair(
  feed: SecondaryFeedProviderConfig,
  pairId: SupportedTradingPairId,
): string {
  const mapped = feed.symbolMap?.[pairId]?.trim();
  if (mapped) return mapped;
  if (pairId === 'XAU/USD' && feed.symbol.trim()) return feed.symbol.trim();
  const preset = SECONDARY_FEED_PRESETS[feed.kind]?.defaultSymbols[pairId];
  return preset || mapCanonicalSymbolForProvider(pairId, feed.kind) || feed.symbol.trim();
}

export function loadSecondaryFeedConfigs(): SecondaryFeedProviderConfig[] {
  if (typeof window === 'undefined') return createDefaultSecondaryFeeds();
  try {
    const raw = window.localStorage.getItem(SECONDARY_FEEDS_STORAGE_KEY);
    if (!raw) return createDefaultSecondaryFeeds();
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed) || parsed.length === 0) return createDefaultSecondaryFeeds();
    const normalized: SecondaryFeedProviderConfig[] = parsed
      .filter((item): item is Record<string, unknown> => Boolean(item && typeof item === 'object'))
      .map((item, idx) => {
        const rawKind = String(item.kind || 'custom_rest') as SecondaryFeedProviderKind;
        const kind: SecondaryFeedProviderKind =
          rawKind in SECONDARY_FEED_PRESETS ? rawKind : 'custom_rest';
        const meta = SECONDARY_FEED_PRESETS[kind];
        return {
          id: typeof item.id === 'string' && item.id.trim() ? item.id.trim() : `${kind}-${idx + 1}`,
          name: typeof item.name === 'string' && item.name.trim() ? item.name.trim() : meta.label,
          kind,
          protocol: item.protocol === 'ws' ? 'ws' : meta.protocol,
          enabled: Boolean(item.enabled),
          priority: typeof item.priority === 'number' && Number.isFinite(item.priority) ? item.priority : idx + 1,
          apiKey: typeof item.apiKey === 'string' ? item.apiKey : '',
          baseUrl:
            typeof item.baseUrl === 'string' && item.baseUrl.trim()
              ? item.baseUrl.trim()
              : meta.defaultBaseUrl,
          symbol:
            typeof item.symbol === 'string' && item.symbol.trim()
              ? item.symbol.trim()
              : meta.defaultSymbols['XAU/USD'],
          symbolMap:
            item.symbolMap && typeof item.symbolMap === 'object'
              ? { ...meta.defaultSymbols, ...(item.symbolMap as Record<string, string>) }
              : { ...meta.defaultSymbols },
          supportedTimeframes: Array.isArray(item.supportedTimeframes)
            ? (item.supportedTimeframes as Timeframe[])
            : [...meta.defaultTimeframes],
          status: 'idle',
          lastPingMs: typeof item.lastPingMs === 'number' ? item.lastPingMs : null,
          lastCandleTimeUtc: typeof item.lastCandleTimeUtc === 'string' ? item.lastCandleTimeUtc : null,
          lastCheckedAtUtc: typeof item.lastCheckedAtUtc === 'string' ? item.lastCheckedAtUtc : null,
          lastPrice: typeof item.lastPrice === 'number' ? item.lastPrice : null,
          lastErrorMessage: null,
          consecutiveFailures: 0,
        };
      });
    return normalizeFeedPriorities(normalized);
  } catch {
    return createDefaultSecondaryFeeds();
  }
}

export function saveSecondaryFeedConfigs(feeds: SecondaryFeedProviderConfig[]): void {
  if (typeof window === 'undefined') return;
  try {
    const clean = normalizeFeedPriorities(feeds).map((f) => ({
      id: f.id,
      name: f.name,
      kind: f.kind,
      protocol: f.protocol,
      enabled: f.enabled,
      priority: f.priority,
      apiKey: f.apiKey,
      baseUrl: f.baseUrl,
      symbol: f.symbol,
      symbolMap: f.symbolMap,
      supportedTimeframes: f.supportedTimeframes,
    }));
    window.localStorage.setItem(SECONDARY_FEEDS_STORAGE_KEY, JSON.stringify(clean));
  } catch {
    // Ignore storage quota issues
  }
}

export function secondsSinceIso(iso: string | null | undefined, nowMs = Date.now()): number | null {
  if (!iso) return null;
  const ms = Date.parse(iso);
  if (!Number.isFinite(ms)) return null;
  return Math.max(0, Math.floor((nowMs - ms) / 1000));
}

export function isFeedEligibleForFailover(
  feed: SecondaryFeedProviderConfig,
  timeframe: Timeframe,
): boolean {
  if (!feed.enabled) return false;
  if (feed.protocol === 'ws') return false; // WS custom slot handles ping diagnostics; REST feeds supply normalized M1/M5 candle arrays
  const preset = SECONDARY_FEED_PRESETS[feed.kind];
  if (preset.requiresKey && !feed.apiKey.trim()) return false;
  if (!feed.baseUrl.trim()) return false;
  if (feed.supportedTimeframes.length > 0 && !feed.supportedTimeframes.includes(timeframe)) {
    return false;
  }
  return true;
}

export interface FailoverSelectionInput {
  derivStaleSeconds: number;
  derivLatencyMs: number | null;
  derivStatus: 'ok' | 'degraded' | 'error' | 'idle';
  maxStaleSeconds: number;
  latencyFailoverMs: number;
  autoFailoverEnabled: boolean;
  secondaryFeeds: SecondaryFeedProviderConfig[];
  timeframe: Timeframe;
  currentActiveFeedId: string;
}

export interface FailoverSelectionResult {
  shouldFailover: boolean;
  targetFeedId: string; // 'deriv' or secondary id
  reason: string;
  candidates: SecondaryFeedProviderConfig[];
}

/**
 * Pure deterministic failover selector:
 * Keeps Deriv as active feed while healthy (fresh candles & acceptable latency).
 * Switches to the fastest healthy enabled secondary feed (breaking ties by priority)
 * whenever Deriv breaches stale threshold, goes into error, or exceeds latency threshold.
 */
export function selectBestHealthyFeed(input: FailoverSelectionInput): FailoverSelectionResult {
  const {
    derivStaleSeconds,
    derivLatencyMs,
    derivStatus,
    maxStaleSeconds,
    latencyFailoverMs,
    autoFailoverEnabled,
    secondaryFeeds,
    timeframe,
    currentActiveFeedId,
  } = input;

  const eligible = sortFeedsByPriority(secondaryFeeds).filter((f) =>
    isFeedEligibleForFailover(f, timeframe),
  );

  // Rank healthy candidates by latency first (when measured), then priority
  const rankedCandidates = [...eligible].sort((a, b) => {
    const aErrorPenalty = a.status === 'error' ? 1 : 0;
    const bErrorPenalty = b.status === 'error' ? 1 : 0;
    if (aErrorPenalty !== bErrorPenalty) return aErrorPenalty - bErrorPenalty;

    const aLat = a.lastPingMs ?? Number.POSITIVE_INFINITY;
    const bLat = b.lastPingMs ?? Number.POSITIVE_INFINITY;
    if (aLat !== bLat && Number.isFinite(aLat) && Number.isFinite(bLat)) {
      return aLat - bLat;
    }
    if (Number.isFinite(aLat) !== Number.isFinite(bLat)) {
      return Number.isFinite(aLat) ? -1 : 1;
    }
    return a.priority - b.priority;
  });

  const derivStale = derivStaleSeconds >= maxStaleSeconds;
  const derivSlow = derivLatencyMs !== null && derivLatencyMs >= latencyFailoverMs;
  const derivDown = derivStatus === 'error';

  if (!derivStale && !derivSlow && !derivDown) {
    return {
      shouldFailover: false,
      targetFeedId: 'deriv',
      reason: 'Deriv saludable y dentro de umbral.',
      candidates: rankedCandidates,
    };
  }

  if (!autoFailoverEnabled || rankedCandidates.length === 0) {
    return {
      shouldFailover: false,
      targetFeedId: currentActiveFeedId === 'deriv' ? 'deriv' : currentActiveFeedId,
      reason: !autoFailoverEnabled
        ? 'Failover automático desactivado.'
        : 'No hay proveedores secundarios habilitados y configurados para esta temporalidad.',
      candidates: rankedCandidates,
    };
  }

  const healthy = rankedCandidates.filter((f) => f.status !== 'error' || f.consecutiveFailures < 3);
  const chosen = healthy[0] ?? rankedCandidates[0];

  const triggerReason = derivDown
    ? 'Deriv en estado de error'
    : derivStale
      ? `Deriv sin velas nuevas hace ${derivStaleSeconds}s (umbral ${maxStaleSeconds}s)`
      : `Latencia alta en Deriv (${derivLatencyMs}ms ≥ ${latencyFailoverMs}ms)`;

  return {
    shouldFailover: true,
    targetFeedId: chosen.id,
    reason: `${triggerReason} → Conmutado a ${chosen.name}`,
    candidates: rankedCandidates,
  };
}

export interface SecondaryFeedTestResponse {
  ok: boolean;
  providerId: string;
  latencyMs: number | null;
  candleCount: number;
  lastCandleTimeUtc: string | null;
  lastPrice: number | null;
  detail: string;
  error?: string;
  failureKind?: FeedFailureKind;
  failureLabel?: string;
}

export async function testSecondaryFeedConnection(
  feed: SecondaryFeedProviderConfig,
  pairId: SupportedTradingPairId,
  interval: '1m' | '3m' | '5m' = '1m',
  timeoutMs: number = 4_500,
): Promise<SecondaryFeedTestResponse> {
  const symbol = resolveSymbolForFeedAndPair(feed, pairId);
  const clampedMs = clampConnectionTimeoutMs(timeoutMs, DEFAULT_CONNECT_TIMEOUT_MS);
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), clampedMs);
  try {
    const res = await authFetch('/api/market/feeds/test', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      signal: controller.signal,
      body: JSON.stringify({
        providerId: feed.id,
        kind: feed.kind,
        protocol: feed.protocol,
        baseUrl: feed.baseUrl,
        apiKey: feed.apiKey,
        symbol,
        interval,
      }),
    });
    const data = (await res.json().catch(() => null)) as SecondaryFeedTestResponse | null;
    if (!data) {
      const classified = classifyFeedError(
        new Error(`Respuesta inválida del servidor (HTTP ${res.status}) al probar ${feed.name}.`),
        { statusCode: res.status },
      );
      return {
        ok: false,
        providerId: feed.id,
        latencyMs: null,
        candleCount: 0,
        lastCandleTimeUtc: null,
        lastPrice: null,
        detail: classified.detail,
        error: classified.detail,
        failureKind: classified.kind,
        failureLabel: classified.label,
      };
    }
    return data;
  } catch (err) {
    const classified = classifyFeedError(err, { timeoutMs: clampedMs });
    return {
      ok: false,
      providerId: feed.id,
      latencyMs: null,
      candleCount: 0,
      lastCandleTimeUtc: null,
      lastPrice: null,
      detail: classified.detail,
      error: classified.detail,
      failureKind: classified.kind,
      failureLabel: classified.label,
    };
  } finally {
    clearTimeout(timer);
  }
}

export interface SecondaryFeedCandlesResponse {
  ok: boolean;
  providerId: string;
  name: string;
  symbol: string;
  interval: '1m' | '3m' | '5m';
  latencyMs: number;
  candles: Candle[];
  lastCandleTimeUtc: string | null;
  lastPrice: number | null;
  error?: string;
  failureKind?: FeedFailureKind;
  failureLabel?: string;
}

export interface NormalizedSecondaryFeedFetch {
  feed: MarketFeedResult;
  providerSymbol: string;
  latestTick: NormalizedPriceTick | null;
  latencyMs: number;
  lastCandleTimeUtc: string | null;
  lastPrice: number | null;
}

export async function fetchSecondaryFeedCandlesStrict(
  feed: SecondaryFeedProviderConfig,
  pairId: SupportedTradingPairId,
  interval: '1m' | '3m' | '5m',
  limit = 160,
  timeoutMs: number = 4_500,
): Promise<NormalizedSecondaryFeedFetch> {
  const symbol = resolveSymbolForFeedAndPair(feed, pairId);
  const clampedMs = clampConnectionTimeoutMs(timeoutMs, DEFAULT_CONNECT_TIMEOUT_MS);
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), clampedMs);
  try {
    const res = await authFetch('/api/market/feeds/candles', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      signal: controller.signal,
      body: JSON.stringify({
        providerId: feed.id,
        name: feed.name,
        kind: feed.kind,
        baseUrl: feed.baseUrl,
        apiKey: feed.apiKey,
        symbol,
        interval,
        limit,
      }),
    });
    const data = (await res.json().catch(() => null)) as SecondaryFeedCandlesResponse | null;
    if (!data) {
      throw new Error(`HTTP ${res.status}: Respuesta inválida al consultar ${feed.name}.`);
    }
    if (!data.ok || !Array.isArray(data.candles) || data.candles.length < 2) {
      throw new Error(data.error || `${feed.name} no devolvió velas válidas para ${symbol}.`);
    }
    const rawFeed: MarketFeedResult = {
      symbol,
      interval,
      source: 'secondary',
      volumeIsProxy: true,
      candles: data.candles,
      fetchedAt: new Date().toISOString(),
      notice: `Failover activo vía ${feed.name} (${symbol} → ${pairId} · ${interval.toUpperCase()} · ${data.latencyMs}ms). Ejecución permanece en Deriv.`,
    };
    const normalized = normalizeFeedResultForEngine(rawFeed, pairId, feed.id, data.latencyMs);
    return {
      feed: normalized.feed,
      providerSymbol: symbol,
      latestTick: normalized.latestTick,
      latencyMs: data.latencyMs,
      lastCandleTimeUtc: data.lastCandleTimeUtc,
      lastPrice: normalized.latestTick?.price ?? data.lastPrice,
    };
  } catch (err) {
    const classified = classifyFeedError(err, { timeoutMs: clampedMs });
    throw new Error(classified.detail);
  } finally {
    clearTimeout(timer);
  }
}

export async function fetchSecondaryFeedCandles(
  feed: SecondaryFeedProviderConfig,
  pairId: SupportedTradingPairId,
  interval: '1m' | '3m' | '5m',
  limit = 160,
): Promise<NormalizedSecondaryFeedFetch | null> {
  try {
    return await fetchSecondaryFeedCandlesStrict(feed, pairId, interval, limit);
  } catch {
    return null;
  }
}

export async function executeCascadePriceFetch(params: {
  candidates: SecondaryFeedProviderConfig[];
  pairId: SupportedTradingPairId;
  interval: '1m' | '3m' | '5m';
  limit?: number;
  timeoutMs?: number;
  onAttempt?: (entry: CascadeAttemptLog) => void;
}) {
  const limit = params.limit ?? 160;
  const timeoutMs = clampConnectionTimeoutMs(params.timeoutMs, 4_500);
  return runCascadeFailover(
    params.candidates.map((candidate) => ({
      id: candidate.id,
      name: candidate.name,
      timeoutMs,
      run: () => fetchSecondaryFeedCandlesStrict(candidate, params.pairId, params.interval, limit, timeoutMs),
    })),
    {
      onAttempt: params.onAttempt,
      validate: (value) => ({
        ok: Array.isArray(value.feed.candles) && value.feed.candles.length >= 2,
        reason: `${params.pairId}: menos de 2 velas normalizadas`,
      }),
    },
  );
}
