import type {
  AuditedTradeRecord,
  CapitalRiskConfig,
  DerivAccountMode,
  DerivSymbol,
  EntryConfirmationRecord,
  InversePatternAnalysis,
  OrderFlowAuditRecord,
  OrderFlowSoftFilterConfig,
  SupportedTradingPairId,
  SupportedTradingPairInfo,
} from '../types/market';

export const SUPPORTED_TRADING_PAIRS: Record<SupportedTradingPairId, SupportedTradingPairInfo> = {
  'BTC/USD': {
    id: 'BTC/USD',
    name: 'Bitcoin / US Dollar',
    derivSymbol: 'cryBTCUSD',
    binanceSymbol: 'BTCUSDT',
    category: 'Cripto',
    priceDecimals: 2,
    pipSize: 0.1,
    pipLabel: '$0.10',
    defaultSpreadBps: 2.0,
    iconText: '₿',
    description: 'Alta liquidez institucional, order flow profundo y respaldo Binance activo.',
  },
  'EUR/USD': {
    id: 'EUR/USD',
    name: 'Euro / US Dollar',
    derivSymbol: 'frxEURUSD',
    category: 'Forex',
    priceDecimals: 5,
    pipSize: 0.0001,
    pipLabel: '1 pip (0.0001)',
    defaultSpreadBps: 0.8,
    iconText: '€',
    description: 'Par mayor Forex con alta sensibilidad a macroeconomía y sesiones Londres / NY.',
  },
  'XAU/USD': {
    id: 'XAU/USD',
    name: 'Gold / US Dollar (Oro)',
    derivSymbol: 'frxXAUUSD',
    category: 'Metales',
    priceDecimals: 2,
    pipSize: 0.1,
    pipLabel: '0.10 USD',
    defaultSpreadBps: 2.5,
    iconText: 'Au',
    description: 'Metal institucional, expansiones de volatilidad y barridos de liquidez claros.',
  },
};

export interface IsolatedPairModeMetrics {
  totalTrades: number;
  closedTrades: number;
  wins: number;
  losses: number;
  winRatePct: number;
  profitFactor: number | null;
  netR: number;
  totalPnlUsd: number;
  slCount: number;
  tpCount: number;
  manualCloseCount: number;
}

export interface IsolatedPairModeState {
  pairId: SupportedTradingPairId;
  mode: DerivAccountMode;
  derivSymbol: DerivSymbol;
  // Isolated history & audit ledger per (pair, mode)
  confirmations: EntryConfirmationRecord[];
  auditLedger: AuditedTradeRecord[];
  capitalRiskConfig?: CapitalRiskConfig;
  softFilterConfig?: OrderFlowSoftFilterConfig;
  // 10-trade tracking per pattern
  patternCounts: Record<
    string,
    {
      total: number;
      closed: number;
      wins: number;
      losses: number;
      lastExitReason?: string;
      slRatePct: number;
    }
  >;
  patternLockouts: Record<
    string,
    {
      locked: boolean;
      lockedAtUtc: string;
      reason: string;
      cooldownUntilMs?: number;
    }
  >;
  inverseAnalyses: Record<string, InversePatternAnalysis>;
  confirmedInvertedPatterns: Record<string, boolean>;
  metrics: IsolatedPairModeMetrics;
  updatedAtUtc: string;
}

export function buildCompositePartitionKey(
  pairId: SupportedTradingPairId,
  mode: DerivAccountMode,
): string {
  return `${pairId}:${mode}`;
}

export function findSupportedPairByDerivSymbol(
  symbol: DerivSymbol,
): SupportedTradingPairId | null {
  for (const [id, info] of Object.entries(SUPPORTED_TRADING_PAIRS) as Array<
    [SupportedTradingPairId, SupportedTradingPairInfo]
  >) {
    if (info.derivSymbol === symbol) return id;
  }
  return null;
}

export function getInitialPairModeState(
  pairId: SupportedTradingPairId,
  mode: DerivAccountMode,
): IsolatedPairModeState {
  const pairInfo = SUPPORTED_TRADING_PAIRS[pairId] || SUPPORTED_TRADING_PAIRS['BTC/USD'];
  return {
    pairId,
    mode,
    derivSymbol: pairInfo.derivSymbol,
    confirmations: [],
    auditLedger: [],
    patternCounts: {},
    patternLockouts: {},
    inverseAnalyses: {},
    confirmedInvertedPatterns: {},
    metrics: {
      totalTrades: 0,
      closedTrades: 0,
      wins: 0,
      losses: 0,
      winRatePct: 0,
      profitFactor: null,
      netR: 0,
      totalPnlUsd: 0,
      slCount: 0,
      tpCount: 0,
      manualCloseCount: 0,
    },
    updatedAtUtc: new Date().toISOString(),
  };
}

export function computeIsolatedMetricsFromLedger(
  ledger: AuditedTradeRecord[],
): IsolatedPairModeMetrics {
  const closed = ledger.filter((r) => r.outcome === 'win' || r.outcome === 'loss');
  const wins = closed.filter((r) => r.outcome === 'win');
  const losses = closed.filter((r) => r.outcome === 'loss');
  const grossWinR = wins.reduce((acc, r) => acc + Math.max(0, r.rMultiple || 0), 0);
  const grossLossR = losses.reduce((acc, r) => acc + Math.abs(r.rMultiple || -1), 0);
  const netR = Number(closed.reduce((acc, r) => acc + (r.rMultiple || 0), 0).toFixed(2));
  const profitFactor =
    grossLossR > 0
      ? Number((grossWinR / grossLossR).toFixed(2))
      : grossWinR > 0
        ? 99
        : null;
  return {
    totalTrades: ledger.length,
    closedTrades: closed.length,
    wins: wins.length,
    losses: losses.length,
    winRatePct: closed.length > 0 ? Number(((wins.length / closed.length) * 100).toFixed(1)) : 0,
    profitFactor,
    netR,
    totalPnlUsd: 0,
    slCount: ledger.filter((r) => r.closedReason === 'SL').length,
    tpCount: ledger.filter(
      (r) => r.closedReason === 'TP' || r.closedReason === 'TP1' || r.closedReason === 'TP2',
    ).length,
    manualCloseCount: ledger.filter((r) => r.closedReason === 'MANUAL').length,
  };
}

const STORAGE_PREFIX = 'meridian_pair_partition_v1_';

export function loadPairPartition(
  pairId: SupportedTradingPairId,
  mode: DerivAccountMode,
): IsolatedPairModeState {
  const key = `${STORAGE_PREFIX}${pairId.replace('/', '_')}_${mode}`;
  try {
    const raw = typeof window !== 'undefined' ? window.localStorage.getItem(key) : null;
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<IsolatedPairModeState>;
      if (parsed.pairId === pairId && parsed.mode === mode) {
        return {
          ...getInitialPairModeState(pairId, mode),
          ...parsed,
          confirmations: Array.isArray(parsed.confirmations) ? parsed.confirmations : [],
          auditLedger: Array.isArray(parsed.auditLedger) ? parsed.auditLedger : [],
          patternCounts: parsed.patternCounts || {},
          patternLockouts: parsed.patternLockouts || {},
          inverseAnalyses: parsed.inverseAnalyses || {},
          confirmedInvertedPatterns: parsed.confirmedInvertedPatterns || {},
        };
      }
    }
  } catch {
    // Ignore storage parse errors
  }
  return getInitialPairModeState(pairId, mode);
}

export function savePairPartition(state: IsolatedPairModeState): void {
  const key = `${STORAGE_PREFIX}${state.pairId.replace('/', '_')}_${state.mode}`;
  try {
    if (typeof window !== 'undefined') {
      const trimmed: IsolatedPairModeState = {
        ...state,
        confirmations: state.confirmations.slice(0, 80),
        auditLedger: state.auditLedger.slice(0, 1500),
        updatedAtUtc: new Date().toISOString(),
      };
      window.localStorage.setItem(key, JSON.stringify(trimmed));
    }
  } catch {
    // Storage full or quota exceeded
  }
}

export function loadAllPairPartitions(): Record<string, IsolatedPairModeState> {
  const pairs: SupportedTradingPairId[] = ['BTC/USD', 'EUR/USD', 'XAU/USD'];
  const modes: DerivAccountMode[] = ['demo', 'real'];
  const result: Record<string, IsolatedPairModeState> = {};
  for (const p of pairs) {
    for (const m of modes) {
      result[buildCompositePartitionKey(p, m)] = loadPairPartition(p, m);
    }
  }
  return result;
}

export interface AuditExportRow {
  id: string;
  timestampUtc: string;
  pair: SupportedTradingPairId;
  mode: DerivAccountMode;
  recordType: 'AUDITED_TRADE' | 'RADAR_SIGNAL' | 'SOFT_FILTER';
  direction: string;
  patternOrReason: string;
  stateOrOutcome: string;
  closedReason: string;
  rMultiple: string;
  filterReason: string;
}

export function buildAuditExportRows(params: {
  pair: SupportedTradingPairId;
  mode: DerivAccountMode;
  auditLedger: AuditedTradeRecord[];
  confirmations: EntryConfirmationRecord[];
  orderFlowAudit: OrderFlowAuditRecord[];
}): AuditExportRow[] {
  const { pair, mode, auditLedger, confirmations, orderFlowAudit } = params;
  const rows: AuditExportRow[] = [];

  for (const t of auditLedger) {
    rows.push({
      id: t.id,
      timestampUtc: t.timestampUtc,
      pair,
      mode,
      recordType: 'AUDITED_TRADE',
      direction: t.direction,
      patternOrReason: t.patternSignature,
      stateOrOutcome: t.outcome,
      closedReason: t.closedReason ?? t.outcome.toUpperCase(),
      rMultiple: String(t.rMultiple),
      filterReason: t.notes || (t.spreadAbnormal ? 'Spread anómalo' : 'Ejecutada'),
    });
  }

  for (const c of confirmations) {
    rows.push({
      id: c.id,
      timestampUtc: c.timestampUtc,
      pair,
      mode,
      recordType: 'RADAR_SIGNAL',
      direction: c.side,
      patternOrReason: c.smcPhase || c.reason,
      stateOrOutcome: c.state,
      closedReason: c.closedReason || 'OPEN',
      rMultiple: '0',
      filterReason: c.softFilter?.reason || c.aiNote || c.reason || 'Validación determinista',
    });
  }

  for (const o of orderFlowAudit) {
    rows.push({
      id: o.signal_id,
      timestampUtc: o.timestamp_utc,
      pair,
      mode,
      recordType: 'SOFT_FILTER',
      direction: o.direction,
      patternOrReason: `Score ${o.orderflow_score.toFixed(1)}`,
      stateOrOutcome: o.decision,
      closedReason: o.decision,
      rMultiple: '0',
      filterReason: o.reason || 'Soft Filter Order Flow',
    });
  }

  return rows;
}

function csvCell(val: string): string {
  const clean = String(val ?? '').replace(/\r?\n/g, ' ');
  if (/[",]/.test(clean)) {
    return `"${clean.replace(/"/g, '""')}"`;
  }
  return clean;
}

export function serializeAuditRowsToCsv(rows: AuditExportRow[]): string {
  const header = [
    'id',
    'timestamp_utc',
    'pair',
    'mode',
    'record_type',
    'direction',
    'pattern_or_trigger',
    'state_or_outcome',
    'closed_reason',
    'r_multiple',
    'filter_or_block_reason',
  ].join(',');

  const lines = rows.map((r) =>
    [
      csvCell(r.id),
      csvCell(r.timestampUtc),
      csvCell(r.pair),
      csvCell(r.mode),
      csvCell(r.recordType),
      csvCell(r.direction),
      csvCell(r.patternOrReason),
      csvCell(r.stateOrOutcome),
      csvCell(r.closedReason),
      csvCell(r.rMultiple),
      csvCell(r.filterReason),
    ].join(','),
  );

  return [header, ...lines].join('\n');
}
