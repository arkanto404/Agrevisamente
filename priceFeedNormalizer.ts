import type {
  Candle,
  DataSource,
  MarketFeedResult,
  SupportedTradingPairId,
} from '../types/market.ts';

export const STRICT_MIN_CONNECT_TIMEOUT_MS = 3_000;
export const STRICT_MAX_CONNECT_TIMEOUT_MS = 5_000;
export const DEFAULT_CONNECT_TIMEOUT_MS = 4_000;

/**
 * Clamps any connect / auth / fetch timeout strictly into the 3–5s window
 * so no WebSocket or REST market endpoint can block the trading loop.
 */
export function clampConnectionTimeoutMs(
  rawMs?: number | null,
  fallbackMs: number = DEFAULT_CONNECT_TIMEOUT_MS,
): number {
  const base =
    typeof rawMs === 'number' && Number.isFinite(rawMs) && rawMs > 0
      ? Math.round(rawMs)
      : fallbackMs;
  return Math.max(STRICT_MIN_CONNECT_TIMEOUT_MS, Math.min(STRICT_MAX_CONNECT_TIMEOUT_MS, base));
}

export type FeedFailureKind =
  | 'timeout'
  | 'auth_error'
  | 'socket_closed'
  | 'rate_limit'
  | 'invalid_url'
  | 'empty_data'
  | 'network_error'
  | 'unknown';

export interface ClassifiedFeedError {
  kind: FeedFailureKind;
  label: string;
  detail: string;
  permanentAuth: boolean;
  shouldFailoverImmediately: boolean;
}

const FAILURE_LABELS: Record<FeedFailureKind, string> = {
  timeout: 'TIMEOUT',
  auth_error: 'ERROR DE AUTH',
  socket_closed: 'CIERRE DE SOCKET',
  rate_limit: 'RATE LIMIT',
  invalid_url: 'URL INVÁLIDA',
  empty_data: 'SIN DATOS',
  network_error: 'ERROR DE RED',
  unknown: 'ERROR',
};

export function classifyFeedError(
  err: unknown,
  context?: { closeCode?: number; statusCode?: number; timeoutMs?: number },
): ClassifiedFeedError {
  const rawMsg = err instanceof Error ? err.message : String(err ?? 'Error desconocido');
  const lower = rawMsg.toLowerCase();
  const statusCode = context?.statusCode;
  const closeCode = context?.closeCode;
  const isAbort =
    (err instanceof Error && err.name === 'AbortError') ||
    lower.includes('aborted') ||
    lower.includes('abort');

  let kind: FeedFailureKind = 'unknown';

  if (
    isAbort ||
    lower.includes('timeout') ||
    lower.includes('tiempo de espera') ||
    lower.includes('timed out')
  ) {
    kind = 'timeout';
  } else if (
    statusCode === 401 ||
    statusCode === 403 ||
    /http 401\b|http 403\b|unauthorized|forbidden|invalid token|invalid api key|expired token|missing authorization|falta ingresar api key|api key inválida|no autorizado|invalid or expired|scope/i.test(
      rawMsg,
    )
  ) {
    kind = 'auth_error';
  } else if (
    statusCode === 429 ||
    /http 429\b|rate limit|too many requests|quota exceeded|límite de solicitudes/i.test(rawMsg)
  ) {
    kind = 'rate_limit';
  } else if (
    typeof closeCode === 'number' ||
    /cerrad[oa]|socket closed|connection closed|before handshake|antes de completar handshake|ws closed|desconectad[oa]/i.test(
      rawMsg,
    )
  ) {
    kind = 'socket_closed';
  } else if (
    /url inválida|protocolo no permitido|host privado|invalid url/i.test(rawMsg)
  ) {
    kind = 'invalid_url';
  } else if (
    /no devolvió velas|menos de 20 velas|sin velas|empty|no_data/i.test(rawMsg)
  ) {
    kind = 'empty_data';
  } else if (
    /failed to fetch|econnrefused|enotfound|econnreset|etimedout|network|error de red|fetch failed/i.test(
      rawMsg,
    )
  ) {
    kind = 'network_error';
  }

  const label = FAILURE_LABELS[kind];
  const extras: string[] = [];
  if (typeof closeCode === 'number') extras.push(`code=${closeCode}`);
  if (typeof statusCode === 'number') extras.push(`HTTP ${statusCode}`);
  if (kind === 'timeout' && typeof context?.timeoutMs === 'number') {
    extras.push(`${context.timeoutMs}ms`);
  }
  const suffix = extras.length > 0 ? ` (${extras.join(', ')})` : '';
  const detail = `[${label}${suffix}] ${rawMsg}`;

  return {
    kind,
    label,
    detail,
    permanentAuth: kind === 'auth_error',
    shouldFailoverImmediately: true,
  };
}

export const CANONICAL_PAIR_DECIMALS: Record<SupportedTradingPairId, number> = {
  'BTC/USD': 2,
  'EUR/USD': 5,
  'XAU/USD': 2,
};

export const SYMBOL_PROVIDER_MAP: Record<
  SupportedTradingPairId,
  Record<string, string>
> = {
  'BTC/USD': {
    canonical: 'BTC/USD',
    deriv: 'cryBTCUSD',
    binance: 'BTCUSDT',
    twelvedata: 'BTC/USD',
    finnhub: 'BINANCE:BTCUSDT',
    polygon: 'X:BTCUSD',
    alphavantage: 'BTC/USD',
    yahoo: 'BTC-USD',
    custom_rest: 'BTCUSDT',
    custom_ws: 'BTCUSDT',
  },
  'EUR/USD': {
    canonical: 'EUR/USD',
    deriv: 'frxEURUSD',
    twelvedata: 'EUR/USD',
    finnhub: 'OANDA:EUR_USD',
    polygon: 'C:EURUSD',
    alphavantage: 'EUR/USD',
    yahoo: 'EURUSD=X',
    custom_rest: 'EURUSD',
    custom_ws: 'EURUSD',
  },
  'XAU/USD': {
    canonical: 'XAU/USD',
    deriv: 'frxXAUUSD',
    twelvedata: 'XAU/USD',
    finnhub: 'OANDA:XAU_USD',
    polygon: 'C:XAUUSD',
    alphavantage: 'XAU/USD',
    yahoo: 'GC=F',
    custom_rest: 'XAUUSD',
    custom_ws: 'XAUUSD',
  },
};

export function normalizeSymbolToCanonical(
  rawSymbol: string | null | undefined,
): SupportedTradingPairId | null {
  const s = (rawSymbol ?? '').trim().toUpperCase();
  if (!s) return null;
  const compact = s.replace(/^(OANDA:|FX:|BINANCE:|C:|X:|FRX|CRY)/, '').replace(/[^A-Z0-9]/g, '');
  if (compact.includes('XAUUSD') || compact === 'XAU' || compact === 'GCF' || compact === 'GOLD') {
    return 'XAU/USD';
  }
  if (compact.includes('EURUSD')) {
    return 'EUR/USD';
  }
  if (compact.includes('BTCUSD') || compact.includes('BTCUSDT')) {
    return 'BTC/USD';
  }
  return null;
}

export function mapCanonicalSymbolForProvider(
  pair: SupportedTradingPairId,
  providerKind: string,
): string {
  const table = SYMBOL_PROVIDER_MAP[pair];
  if (!table) return pair;
  return table[providerKind.toLowerCase()] ?? table.canonical;
}

export function roundPriceForPair(price: number, pair: SupportedTradingPairId | null): number {
  if (!Number.isFinite(price)) return 0;
  const decimals = pair ? CANONICAL_PAIR_DECIMALS[pair] : 2;
  return Number(price.toFixed(decimals));
}

export interface NormalizedPriceTick {
  pair: SupportedTradingPairId;
  providerId: string;
  providerSymbol: string;
  price: number;
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number;
  timestampSec: number;
  timestampUtc: string;
  decimals: number;
  source: DataSource;
  latencyMs: number;
  volumeIsProxy: boolean;
}

/**
 * Normalizes, validates, deduplicates (by unix second), and sorts candles
 * so the strategy engine receives identical numeric precision across APIs.
 */
export function normalizeCandlesForPair(
  rawCandles: Candle[],
  pair: SupportedTradingPairId | null,
): Candle[] {
  const byTime = new Map<number, Candle>();
  for (const c of rawCandles) {
    if (!c) continue;
    const rawTime = Number(c.time);
    const time = rawTime > 1e12 ? Math.floor(rawTime / 1000) : Math.floor(rawTime);
    const open = Number(c.open);
    const high = Number(c.high);
    const low = Number(c.low);
    const close = Number(c.close);
    const volume = Number.isFinite(Number(c.volume)) && Number(c.volume) >= 0 ? Number(c.volume) : 0;
    if (
      !Number.isFinite(time) ||
      time <= 0 ||
      !Number.isFinite(open) ||
      !Number.isFinite(high) ||
      !Number.isFinite(low) ||
      !Number.isFinite(close) ||
      open <= 0 ||
      close <= 0
    ) {
      continue;
    }
    const fixedHigh = Math.max(high, open, close, low);
    const fixedLow = Math.min(low, open, close, high);
    byTime.set(time, {
      time,
      open: roundPriceForPair(open, pair),
      high: roundPriceForPair(fixedHigh, pair),
      low: roundPriceForPair(fixedLow, pair),
      close: roundPriceForPair(close, pair),
      volume: Number(volume.toFixed(4)),
    });
  }
  return Array.from(byTime.values()).sort((a, b) => a.time - b.time);
}

export function normalizeFeedResultForEngine(
  feed: MarketFeedResult,
  canonicalPair: SupportedTradingPairId | null,
  providerId: string,
  latencyMs = 0,
): {
  feed: MarketFeedResult;
  latestTick: NormalizedPriceTick | null;
} {
  const resolvedPair = canonicalPair ?? normalizeSymbolToCanonical(feed.symbol);
  const candles = normalizeCandlesForPair(feed.candles, resolvedPair);
  const normalizedFeed: MarketFeedResult = {
    ...feed,
    symbol: resolvedPair ?? feed.symbol,
    candles,
  };
  const last = candles[candles.length - 1];
  if (!last || !resolvedPair) {
    return { feed: normalizedFeed, latestTick: null };
  }
  return {
    feed: normalizedFeed,
    latestTick: {
      pair: resolvedPair,
      providerId,
      providerSymbol: feed.symbol,
      price: last.close,
      open: last.open,
      high: last.high,
      low: last.low,
      close: last.close,
      volume: last.volume,
      timestampSec: last.time,
      timestampUtc: new Date(last.time * 1000).toISOString(),
      decimals: CANONICAL_PAIR_DECIMALS[resolvedPair],
      source: feed.source,
      latencyMs: Math.max(0, Math.round(latencyMs)),
      volumeIsProxy: Boolean(feed.volumeIsProxy),
    },
  };
}

export async function withStrictTimeout<T>(
  operation: () => Promise<T>,
  timeoutMs: number,
  label: string,
): Promise<T> {
  const clampedMs = clampConnectionTimeoutMs(timeoutMs);
  let timer: ReturnType<typeof setTimeout> | null = null;
  try {
    return await Promise.race([
      operation(),
      new Promise<T>((_, reject) => {
        timer = setTimeout(() => {
          reject(new Error(`Timeout (${clampedMs}ms) en ${label}`));
        }, clampedMs);
        const withUnref = timer as unknown as { unref?: () => void };
        if (typeof withUnref.unref === 'function') {
          withUnref.unref();
        }
      }),
    ]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}

export interface CascadeProviderStep<T> {
  id: string;
  name: string;
  timeoutMs?: number;
  run: () => Promise<T>;
}

export interface CascadeAttemptLog {
  providerId: string;
  providerName: string;
  ok: boolean;
  latencyMs: number;
  failureKind?: FeedFailureKind;
  failureLabel?: string;
  errorDetail?: string;
}

export interface CascadeFailoverResult<T> {
  ok: boolean;
  activeProviderId: string | null;
  activeProviderName: string | null;
  result: T | null;
  failoverTriggered: boolean;
  exhausted: boolean;
  totalLatencyMs: number;
  attempts: CascadeAttemptLog[];
}

/**
 * Executes an ordered cascade: Primary -> Backup 1 -> Backup 2 -> ...
 * Each endpoint runs with a strict 3–5s timeout and classified error logging.
 * Never throws or breaks the caller's main loop.
 */
export async function runCascadeFailover<T>(
  steps: Array<CascadeProviderStep<T>>,
  options?: {
    onAttempt?: (entry: CascadeAttemptLog) => void;
    validate?: (value: T) => { ok: boolean; reason?: string };
  },
): Promise<CascadeFailoverResult<T>> {
  const attempts: CascadeAttemptLog[] = [];
  const overallStart = Date.now();

  for (let i = 0; i < steps.length; i += 1) {
    const step = steps[i];
    const stepTimeout = clampConnectionTimeoutMs(step.timeoutMs);
    const t0 = Date.now();
    try {
      const value = await withStrictTimeout(step.run, stepTimeout, step.name);
      const latencyMs = Math.max(1, Date.now() - t0);
      if (options?.validate) {
        const check = options.validate(value);
        if (!check.ok) {
          const classified = classifyFeedError(
            new Error(check.reason || `${step.name} devolvió datos vacíos`),
          );
          const logEntry: CascadeAttemptLog = {
            providerId: step.id,
            providerName: step.name,
            ok: false,
            latencyMs,
            failureKind: classified.kind,
            failureLabel: classified.label,
            errorDetail: classified.detail,
          };
          attempts.push(logEntry);
          options?.onAttempt?.(logEntry);
          continue;
        }
      }
      const okEntry: CascadeAttemptLog = {
        providerId: step.id,
        providerName: step.name,
        ok: true,
        latencyMs,
      };
      attempts.push(okEntry);
      options?.onAttempt?.(okEntry);
      return {
        ok: true,
        activeProviderId: step.id,
        activeProviderName: step.name,
        result: value,
        failoverTriggered: i > 0,
        exhausted: false,
        totalLatencyMs: Math.max(1, Date.now() - overallStart),
        attempts,
      };
    } catch (err) {
      const latencyMs = Math.max(1, Date.now() - t0);
      const classified = classifyFeedError(err, { timeoutMs: stepTimeout });
      const failEntry: CascadeAttemptLog = {
        providerId: step.id,
        providerName: step.name,
        ok: false,
        latencyMs,
        failureKind: classified.kind,
        failureLabel: classified.label,
        errorDetail: classified.detail,
      };
      attempts.push(failEntry);
      options?.onAttempt?.(failEntry);
    }
  }

  return {
    ok: false,
    activeProviderId: null,
    activeProviderName: null,
    result: null,
    failoverTriggered: steps.length > 1,
    exhausted: true,
    totalLatencyMs: Math.max(1, Date.now() - overallStart),
    attempts,
  };
}
