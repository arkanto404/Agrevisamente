import React, { useMemo, useState } from 'react';
import {
  Activity,
  AlertOctagon,
  AlertTriangle,
  ArrowDown,
  ArrowUp,
  CheckCircle2,
  Clock,
  Download,
  Edit3,
  Eye,
  EyeOff,
  Globe,
  Loader2,
  Pause,
  Play,
  Plus,
  RefreshCw,
  Server,
  Shield,
  Trash2,
  Zap,
} from 'lucide-react';
import type {
  AuditedTradeRecord,
  DerivConnectionState,
  DerivSymbol,
  FeedRuntimeRole,
  MarketFailoverState,
  SecondaryFeedProviderConfig,
  SecondaryFeedProviderKind,
  StaleDataMonitorConfig,
  StaleDataMonitorState,
  SupportedTradingPairId,
  Timeframe,
} from '../types/market';
import {
  DEFAULT_LATENCY_FAILOVER_MS,
  moveFeedPriority,
  resolveSymbolForFeedAndPair,
  SECONDARY_FEED_PRESETS,
  secondsSinceIso,
  sortFeedsByPriority,
  type SecondaryFeedTestResponse,
} from '../lib/marketFeedManager';

interface MarketBackupFeedsPanelProps {
  activePair: SupportedTradingPairId;
  activeDerivSymbol: DerivSymbol;
  derivConnection: DerivConnectionState | null;
  derivSecondsSinceCandle: number | null;
  binanceActive: boolean;
  staleState: StaleDataMonitorState;
  staleConfig: StaleDataMonitorConfig;
  onChangeStaleConfig: (cfg: Partial<StaleDataMonitorConfig>) => void;
  globalPaused: boolean;
  onToggleGlobalPause: (paused: boolean, reason?: string) => void;
  pauseReason: string | null;
  auditedTrades: AuditedTradeRecord[];
  onExportAuditLog: (format: 'json' | 'csv') => void;
  onTestFeedPing?: (providerId: string) => Promise<number | null>;
  secondaryFeeds: SecondaryFeedProviderConfig[];
  onChangeSecondaryFeeds: (feeds: SecondaryFeedProviderConfig[]) => void;
  onTestSecondaryFeed: (feed: SecondaryFeedProviderConfig) => Promise<SecondaryFeedTestResponse>;
  failoverState: MarketFailoverState;
  onForceFailover: (feedId: string) => Promise<boolean>;
  onReturnToDeriv: () => void;
}

const ALL_TF_OPTIONS: Timeframe[] = ['1m', '3m', '5m', '15m', '1h'];

function formatAgeLabel(seconds: number | null): string {
  if (seconds === null) return 'sin datos';
  if (seconds < 60) return `hace ${seconds}s`;
  const m = Math.floor(seconds / 60);
  const s = seconds % 60;
  return `hace ${m}m ${s}s`;
}

function roleBadgeStyle(role: FeedRuntimeRole): { label: string; className: string } {
  switch (role) {
    case 'active':
      return {
        label: 'ACTIVO',
        className: 'border-emerald-500/60 bg-emerald-500/15 text-emerald-300',
      };
    case 'backup':
      return {
        label: 'RESPALDO',
        className: 'border-cyan-500/50 bg-cyan-500/10 text-cyan-200',
      };
    case 'down':
      return {
        label: 'CAÍDO',
        className: 'border-rose-500/60 bg-rose-500/15 text-rose-300',
      };
    case 'disabled':
      return {
        label: 'INACTIVO',
        className: 'border-slate-700 bg-slate-800/70 text-slate-400',
      };
    default:
      return {
        label: 'LISTO',
        className: 'border-amber-500/40 bg-amber-500/10 text-amber-200',
      };
  }
}

export const MarketBackupFeedsPanel: React.FC<MarketBackupFeedsPanelProps> = ({
  activePair,
  activeDerivSymbol,
  derivConnection,
  derivSecondsSinceCandle,
  binanceActive,
  staleState,
  staleConfig,
  onChangeStaleConfig,
  globalPaused,
  onToggleGlobalPause,
  pauseReason,
  onExportAuditLog,
  onTestFeedPing,
  secondaryFeeds,
  onChangeSecondaryFeeds,
  onTestSecondaryFeed,
  failoverState,
  onForceFailover,
  onReturnToDeriv,
}) => {
  const [testingPing, setTestingPing] = useState<string | null>(null);
  const [pingResults, setPingResults] = useState<Record<string, number | null>>({});
  const [feedTestFeedback, setFeedTestFeedback] = useState<
    Record<string, { ok: boolean; detail: string; checkedAt: string }>
  >({});
  const [editingId, setEditingId] = useState<string | null>(null);
  const [showKeyMap, setShowKeyMap] = useState<Record<string, boolean>>({});
  const [forcingFeedId, setForcingFeedId] = useState<string | null>(null);
  const [showAddForm, setShowAddForm] = useState(false);

  // Add form state
  const [newKind, setNewKind] = useState<SecondaryFeedProviderKind>('twelvedata');
  const [newName, setNewName] = useState('');
  const [newApiKey, setNewApiKey] = useState('');
  const [newBaseUrl, setNewBaseUrl] = useState(SECONDARY_FEED_PRESETS.twelvedata.defaultBaseUrl);
  const [newSymbol, setNewSymbol] = useState(SECONDARY_FEED_PRESETS.twelvedata.defaultSymbols[activePair]);
  const [newTimeframes, setNewTimeframes] = useState<Timeframe[]>(['1m', '5m']);

  const sortedFeeds = useMemo(() => sortFeedsByPriority(secondaryFeeds), [secondaryFeeds]);
  const latencyThresholdMs = staleConfig.latencyFailoverMs ?? DEFAULT_LATENCY_FAILOVER_MS;
  const autoFailoverEnabled = staleConfig.autoFailoverEnabled !== false;

  const derivRole: FeedRuntimeRole = useMemo(() => {
    if (derivConnection?.status === 'error') return 'down';
    if (
      derivSecondsSinceCandle !== null &&
      derivSecondsSinceCandle >= staleConfig.maxStaleSeconds
    ) {
      return 'down';
    }
    if (failoverState.activeFeedId === 'deriv' && !failoverState.failoverActive) {
      return 'active';
    }
    if (derivConnection?.status === 'ok') return 'backup';
    return 'idle';
  }, [derivConnection?.status, derivSecondsSinceCandle, staleConfig.maxStaleSeconds, failoverState]);

  const binanceSupportsPair = activeDerivSymbol === 'cryBTCUSD' || activeDerivSymbol === 'cryETHUSD';
  const binanceRole: FeedRuntimeRole = binanceActive
    ? 'active'
    : binanceSupportsPair
      ? 'backup'
      : 'disabled';

  const handleNativePing = async (feedId: 'deriv' | 'binance') => {
    setTestingPing(feedId);
    try {
      if (onTestFeedPing) {
        const ms = await onTestFeedPing(feedId);
        setPingResults((prev) => ({ ...prev, [feedId]: ms }));
        setFeedTestFeedback((prev) => ({
          ...prev,
          [feedId]: {
            ok: ms !== null,
            detail: ms !== null ? `Ping OK en ${ms}ms.` : 'Sin respuesta del endpoint.',
            checkedAt: new Date().toLocaleTimeString(),
          },
        }));
      }
    } finally {
      setTestingPing(null);
    }
  };

  const handleTestSecondary = async (feed: SecondaryFeedProviderConfig) => {
    setTestingPing(feed.id);
    try {
      const res = await onTestSecondaryFeed(feed);
      setPingResults((prev) => ({ ...prev, [feed.id]: res.latencyMs }));
      setFeedTestFeedback((prev) => ({
        ...prev,
        [feed.id]: {
          ok: res.ok,
          detail: res.detail,
          checkedAt: new Date().toLocaleTimeString(),
        },
      }));
    } finally {
      setTestingPing(null);
    }
  };

  const updateFeed = (id: string, patch: Partial<SecondaryFeedProviderConfig>) => {
    onChangeSecondaryFeeds(
      secondaryFeeds.map((f) => (f.id === id ? { ...f, ...patch } : f)),
    );
  };

  const handleDeleteFeed = (id: string) => {
    onChangeSecondaryFeeds(secondaryFeeds.filter((f) => f.id !== id));
    if (editingId === id) setEditingId(null);
  };

  const handleMove = (id: string, direction: 'up' | 'down') => {
    onChangeSecondaryFeeds(moveFeedPriority(secondaryFeeds, id, direction));
  };

  const handleSelectNewKind = (kind: SecondaryFeedProviderKind) => {
    const meta = SECONDARY_FEED_PRESETS[kind];
    setNewKind(kind);
    setNewBaseUrl(meta.defaultBaseUrl);
    setNewSymbol(meta.defaultSymbols[activePair]);
    setNewTimeframes([...meta.defaultTimeframes.filter((t) => ALL_TF_OPTIONS.includes(t))]);
    if (!newName.trim() || Object.values(SECONDARY_FEED_PRESETS).some((p) => p.label === newName.trim())) {
      setNewName(meta.label);
    }
  };

  const handleAddFeed = (e: React.FormEvent) => {
    e.preventDefault();
    const meta = SECONDARY_FEED_PRESETS[newKind];
    const cleanName = newName.trim() || `${meta.label} #${secondaryFeeds.length + 1}`;
    const cleanUrl = newBaseUrl.trim() || meta.defaultBaseUrl;
    const cleanSym = newSymbol.trim() || meta.defaultSymbols[activePair];
    const created: SecondaryFeedProviderConfig = {
      id: `${newKind}-${Date.now().toString(36)}`,
      name: cleanName,
      kind: newKind,
      protocol: meta.protocol,
      enabled: true,
      priority: secondaryFeeds.length + 1,
      apiKey: newApiKey.trim(),
      baseUrl: cleanUrl,
      symbol: cleanSym,
      symbolMap: {
        ...meta.defaultSymbols,
        [activePair]: cleanSym,
      },
      supportedTimeframes: newTimeframes.length > 0 ? newTimeframes : ['1m', '5m'],
      status: 'idle',
      lastPingMs: null,
      lastCandleTimeUtc: null,
      lastCheckedAtUtc: null,
      lastPrice: null,
      lastErrorMessage: null,
      consecutiveFailures: 0,
    };
    onChangeSecondaryFeeds([...secondaryFeeds, created]);
    setNewApiKey('');
    setNewName('');
    setShowAddForm(false);
    setEditingId(created.id);
  };

  const handleManualFailover = async (feedId: string) => {
    setForcingFeedId(feedId);
    try {
      await onForceFailover(feedId);
    } finally {
      setForcingFeedId(null);
    }
  };

  const toggleTimeframe = (list: Timeframe[], tf: Timeframe): Timeframe[] =>
    list.includes(tf) ? list.filter((t) => t !== tf) : [...list, tf];

  const derivBadge = roleBadgeStyle(derivRole);
  const binanceBadge = roleBadgeStyle(binanceRole);

  const activeHealthyBackupCount = sortedFeeds.filter((f) => f.enabled).length;

  return (
    <div className="space-y-6">
      {/* Top Banner: Kill-Switch, Active Data vs Execution Broker */}
      <div
        className={`rounded-2xl border p-5 transition-all shadow-xl ${
          globalPaused || staleState.isStale
            ? 'border-rose-500/60 bg-gradient-to-r from-rose-950/30 via-[#151924] to-rose-950/20 shadow-[0_0_30px_rgba(255,46,136,0.18)]'
            : failoverState.failoverActive
              ? 'border-cyan-500/50 bg-gradient-to-r from-cyan-950/30 via-[#151924] to-[#0E1118] shadow-[0_0_24px_rgba(6,182,212,0.12)]'
              : 'border-[#00F5D4]/40 bg-gradient-to-r from-[#0E1118] via-[#151924] to-[#0E1118] shadow-[0_0_24px_rgba(0,245,212,0.08)]'
        }`}
      >
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div className="space-y-2">
            <div className="flex items-center gap-2.5">
              <span
                className={`p-2 rounded-xl border ${
                  globalPaused || staleState.isStale
                    ? 'border-rose-500/50 bg-rose-500/15 text-rose-300 animate-pulse'
                    : failoverState.failoverActive
                      ? 'border-cyan-500/50 bg-cyan-500/15 text-cyan-300'
                      : 'border-[#00F5D4]/40 bg-[#00F5D4]/10 text-[#00F5D4]'
                }`}
              >
                {globalPaused ? (
                  <AlertOctagon className="w-5 h-5 text-rose-400" />
                ) : staleState.isStale ? (
                  <AlertTriangle className="w-5 h-5 text-amber-400" />
                ) : failoverState.failoverActive ? (
                  <Zap className="w-5 h-5 text-cyan-300" />
                ) : (
                  <Shield className="w-5 h-5 text-[#00F5D4]" />
                )}
              </span>
              <div>
                <h2 className="text-base font-bold text-slate-100 flex flex-wrap items-center gap-2">
                  <span>Respaldo & Gestor Multi-Feed con Failover</span>
                  <span
                    className={`px-2 py-0.5 rounded text-[10px] font-mono font-bold tracking-wider uppercase border ${
                      globalPaused
                        ? 'border-rose-500/60 bg-rose-500/20 text-rose-200'
                        : staleState.isStale
                          ? 'border-amber-500/60 bg-amber-500/20 text-amber-200'
                          : failoverState.failoverActive
                            ? 'border-cyan-500/60 bg-cyan-500/20 text-cyan-200'
                            : 'border-[#00F5D4]/60 bg-[#00F5D4]/15 text-[#00F5D4]'
                    }`}
                  >
                    {globalPaused
                      ? 'Kill-switch Activo'
                      : staleState.isStale
                        ? 'Todos los Feeds Stale'
                        : failoverState.failoverActive
                          ? `Failover: ${failoverState.activeFeedName}`
                          : 'Primario Deriv OK'}
                  </span>
                </h2>
                <p className="text-xs text-slate-400">
                  Par: <strong className="text-slate-200 font-mono">{activePair}</strong> ({activeDerivSymbol}) · Datos activos:{' '}
                  <strong className="text-[#00F5D4] font-mono">{failoverState.activeFeedName}</strong> · Ejecución:{' '}
                  <strong className="text-slate-200 font-mono">Deriv ({activeDerivSymbol})</strong> · Respaldos habilitados:{' '}
                  <strong className="text-slate-200 font-mono">{activeHealthyBackupCount}</strong>
                </p>
              </div>
            </div>

            {failoverState.failoverActive && failoverState.lastSwitchReason && (
              <div className="text-xs font-mono text-cyan-200 bg-cyan-950/35 border border-cyan-500/30 rounded-lg px-3 py-2 flex flex-wrap items-center justify-between gap-2">
                <span>
                  ⚡ <strong>Failover activo:</strong> {failoverState.lastSwitchReason} (ejecución protegida en Deriv · validación M1/M5 continua).
                </span>
                <button
                  type="button"
                  onClick={onReturnToDeriv}
                  className="rounded border border-cyan-400/50 bg-cyan-500/15 hover:bg-cyan-500/25 px-2 py-0.5 text-[11px] font-semibold text-cyan-100 cursor-pointer"
                >
                  Volver a Deriv
                </button>
              </div>
            )}

            {(globalPaused || staleState.isStale) && (
              <div className="text-xs font-mono text-rose-300 bg-rose-950/40 border border-rose-500/30 rounded-lg p-2.5">
                {globalPaused && (
                  <div>
                    🛑 <strong>PAUSA GLOBAL:</strong> {pauseReason || 'Operaciones detenidas por operador.'}
                  </div>
                )}
                {staleState.isStale && !globalPaused && (
                  <div>
                    ⚠️ <strong>DATOS OBSOLETOS:</strong> Sin velas frescas hace {staleState.secondsSinceLastData}s (umbral {staleConfig.maxStaleSeconds}s) en Deriv y respaldos secundarios. Configurá y habilitá un proveedor secundario para sostener continuidad sin pausar entradas.
                  </div>
                )}
              </div>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() =>
                onToggleGlobalPause(
                  !globalPaused,
                  globalPaused ? undefined : 'Pausa manual desde panel de respaldo',
                )
              }
              className={`inline-flex items-center gap-2 px-4 py-2.5 rounded-xl font-bold text-xs transition-all cursor-pointer ${
                globalPaused
                  ? 'bg-emerald-500 hover:bg-emerald-400 text-slate-950'
                  : 'bg-rose-600 hover:bg-rose-500 text-white'
              }`}
            >
              {globalPaused ? (
                <>
                  <Play className="w-4 h-4 fill-current" />
                  <span>Reanudar Entradas</span>
                </>
              ) : (
                <>
                  <Pause className="w-4 h-4 fill-current" />
                  <span>Kill-Switch / Pausa Global</span>
                </>
              )}
            </button>

            <button
              type="button"
              onClick={() => onExportAuditLog('json')}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-semibold border border-slate-700 bg-[#07080D] hover:bg-slate-800 text-slate-200 cursor-pointer"
            >
              <Download className="w-3.5 h-3.5 text-[#00F5D4]" />
              <span>JSON</span>
            </button>

            <button
              type="button"
              onClick={() => onExportAuditLog('csv')}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-semibold border border-slate-700 bg-[#07080D] hover:bg-slate-800 text-slate-200 cursor-pointer"
            >
              <Download className="w-3.5 h-3.5 text-blue-400" />
              <span>CSV</span>
            </button>
          </div>
        </div>
      </div>

      {/* Stale Data & Auto-Failover Rules Bar */}
      <div className="rounded-xl border border-slate-800 bg-[#0E1118] p-4 text-xs text-slate-300 flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <Clock className="w-4 h-4 text-[#00F5D4]" />
          <div>
            <span className="font-semibold text-slate-100">Vigía de Datos & Failover:</span>
            <span className="text-slate-400 ml-1">
              Última vela activa: <strong className="text-[#00F5D4] font-mono">{formatAgeLabel(staleState.secondsSinceLastData)}</strong>
              {derivSecondsSinceCandle !== null && (
                <span className="ml-2 text-slate-500">
                  (Deriv: {formatAgeLabel(derivSecondsSinceCandle)})
                </span>
              )}
            </span>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <label className="flex items-center gap-1.5">
            <span className="text-slate-400">Umbral stale:</span>
            <select
              value={staleConfig.maxStaleSeconds}
              onChange={(e) => onChangeStaleConfig({ maxStaleSeconds: Number(e.target.value) })}
              className="rounded-lg border border-slate-700 bg-[#07080D] px-2 py-1 text-xs font-mono text-slate-200 focus:outline-none focus:border-[#00F5D4]"
            >
              <option value="15">15s</option>
              <option value="30">30s (recomendado)</option>
              <option value="45">45s</option>
              <option value="60">60s</option>
            </select>
          </label>

          <label className="flex items-center gap-1.5">
            <span className="text-slate-400">Latencia failover:</span>
            <select
              value={latencyThresholdMs}
              onChange={(e) => onChangeStaleConfig({ latencyFailoverMs: Number(e.target.value) })}
              className="rounded-lg border border-slate-700 bg-[#07080D] px-2 py-1 text-xs font-mono text-slate-200 focus:outline-none focus:border-[#00F5D4]"
            >
              <option value="1500">1500 ms</option>
              <option value="2500">2500 ms</option>
              <option value="4000">4000 ms</option>
              <option value="6000">6000 ms</option>
            </select>
          </label>

          <label className="flex items-center gap-1.5 text-slate-200 cursor-pointer">
            <input
              type="checkbox"
              checked={autoFailoverEnabled}
              onChange={(e) => onChangeStaleConfig({ autoFailoverEnabled: e.target.checked })}
              className="accent-[#00F5D4]"
            />
            <span>Failover automático</span>
          </label>

          <label className="flex items-center gap-1.5 text-slate-300 cursor-pointer">
            <input
              type="checkbox"
              checked={staleConfig.autoPauseEntries}
              onChange={(e) => onChangeStaleConfig({ autoPauseEntries: e.target.checked })}
              className="accent-[#00F5D4]"
            />
            <span>Pausa preventiva solo si caen todos</span>
          </label>
        </div>
      </div>

      {/* Primary & Built-in Backup Row */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        {/* Deriv Official WS */}
        <div className="rounded-2xl border border-slate-800 bg-[#0E1118] p-4 flex flex-col justify-between gap-3">
          <div className="flex items-start justify-between gap-3">
            <div className="flex items-center gap-2.5">
              <span className="p-2 rounded-lg bg-red-500/10 text-red-400 border border-red-500/30">
                <Server className="w-4 h-4" />
              </span>
              <div>
                <h3 className="font-bold text-sm text-slate-100">Deriv Official WebSocket</h3>
                <p className="text-[11px] font-mono text-slate-400">
                  api.derivws.com · Ejecución & Primario ({activeDerivSymbol})
                </p>
              </div>
            </div>
            <span className={`px-2 py-0.5 rounded text-[10px] font-mono font-bold border ${derivBadge.className}`}>
              {derivBadge.label}
            </span>
          </div>

          <div className="grid grid-cols-3 gap-2 rounded-xl bg-[#07080D] border border-slate-800/80 p-2.5 font-mono text-[11px]">
            <div>
              <span className="block text-[10px] text-slate-500">Latencia</span>
              <span className="text-[#00F5D4]">
                {pingResults.deriv !== undefined && pingResults.deriv !== null
                  ? `${pingResults.deriv} ms`
                  : derivConnection?.latencyMs
                    ? `${derivConnection.latencyMs} ms`
                    : '—'}
              </span>
            </div>
            <div>
              <span className="block text-[10px] text-slate-500">Última vela</span>
              <span className="text-slate-200">{formatAgeLabel(derivSecondsSinceCandle)}</span>
            </div>
            <div>
              <span className="block text-[10px] text-slate-500">TFs</span>
              <span className="text-slate-300">M1, M3, M5</span>
            </div>
          </div>

          {feedTestFeedback.deriv && (
            <p className={`text-[11px] font-mono ${feedTestFeedback.deriv.ok ? 'text-emerald-300' : 'text-rose-300'}`}>
              {feedTestFeedback.deriv.detail} ({feedTestFeedback.deriv.checkedAt})
            </p>
          )}

          <div className="flex items-center justify-between pt-2 border-t border-slate-800/80">
            <span className="text-[11px] text-slate-400">Broker de ejecución activo</span>
            <div className="flex items-center gap-2">
              {failoverState.failoverActive && (
                <button
                  type="button"
                  onClick={onReturnToDeriv}
                  className="px-2.5 py-1 text-xs rounded border border-emerald-500/40 bg-emerald-500/10 hover:bg-emerald-500/20 text-emerald-200 cursor-pointer"
                >
                  Restaurar
                </button>
              )}
              <button
                type="button"
                onClick={() => void handleNativePing('deriv')}
                disabled={testingPing === 'deriv'}
                className="inline-flex items-center gap-1 px-2.5 py-1 text-xs rounded border border-slate-700 bg-slate-800 hover:bg-slate-700 text-slate-200 cursor-pointer"
              >
                {testingPing === 'deriv' ? <Loader2 className="w-3 h-3 animate-spin" /> : <RefreshCw className="w-3 h-3" />}
                <span>Probar conexión</span>
              </button>
            </div>
          </div>
        </div>

        {/* Binance Market Backup */}
        <div className="rounded-2xl border border-slate-800 bg-[#0E1118] p-4 flex flex-col justify-between gap-3">
          <div className="flex items-start justify-between gap-3">
            <div className="flex items-center gap-2.5">
              <span className="p-2 rounded-lg bg-amber-500/10 text-amber-400 border border-amber-500/30">
                <Globe className="w-4 h-4" />
              </span>
              <div>
                <h3 className="font-bold text-sm text-slate-100">Binance Market Feed</h3>
                <p className="text-[11px] font-mono text-slate-400">
                  api.binance.com · Respaldo integrado cripto (BTC/ETH)
                </p>
              </div>
            </div>
            <span className={`px-2 py-0.5 rounded text-[10px] font-mono font-bold border ${binanceBadge.className}`}>
              {binanceBadge.label}
            </span>
          </div>

          <div className="grid grid-cols-3 gap-2 rounded-xl bg-[#07080D] border border-slate-800/80 p-2.5 font-mono text-[11px]">
            <div>
              <span className="block text-[10px] text-slate-500">Latencia</span>
              <span className="text-[#00F5D4]">
                {pingResults.binance !== undefined && pingResults.binance !== null
                  ? `${pingResults.binance} ms`
                  : '—'}
              </span>
            </div>
            <div>
              <span className="block text-[10px] text-slate-500">Par actual</span>
              <span className={binanceSupportsPair ? 'text-emerald-300' : 'text-slate-500'}>
                {binanceSupportsPair ? 'Soportado' : 'No aplica'}
              </span>
            </div>
            <div>
              <span className="block text-[10px] text-slate-500">TFs</span>
              <span className="text-slate-300">M1, M3, M5+</span>
            </div>
          </div>

          {feedTestFeedback.binance && (
            <p className={`text-[11px] font-mono ${feedTestFeedback.binance.ok ? 'text-emerald-300' : 'text-rose-300'}`}>
              {feedTestFeedback.binance.detail} ({feedTestFeedback.binance.checkedAt})
            </p>
          )}

          <div className="flex items-center justify-between pt-2 border-t border-slate-800/80">
            <span className="text-[11px] text-slate-400">
              {binanceSupportsPair
                ? 'Failover automático cripto activo'
                : 'Para XAU/USD y EUR/USD configurá un feed secundario abajo'}
            </span>
            <button
              type="button"
              onClick={() => void handleNativePing('binance')}
              disabled={testingPing === 'binance'}
              className="inline-flex items-center gap-1 px-2.5 py-1 text-xs rounded border border-slate-700 bg-slate-800 hover:bg-slate-700 text-slate-200 cursor-pointer shrink-0"
            >
              {testingPing === 'binance' ? <Loader2 className="w-3 h-3 animate-spin" /> : <RefreshCw className="w-3 h-3" />}
              <span>Probar conexión</span>
            </button>
          </div>
        </div>
      </div>

      {/* Multi-Provider Secondary Feeds Section */}
      <section className="rounded-2xl border border-slate-800 bg-[#0E1118] overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-800/80 flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="text-sm font-bold text-slate-100 flex items-center gap-2">
              <Activity className="w-4 h-4 text-[#00F5D4]" />
              <span>Proveedores Secundarios en Paralelo (Failover M1/M5)</span>
            </h3>
            <p className="text-[11px] text-slate-400 mt-0.5">
              Agregá, editá, activá y priorizá APIs como Twelve Data, Finnhub, Polygon, Alpha Vantage o endpoints REST/WS personalizados para sostener {activePair} ({activeDerivSymbol}) cuando Deriv supere el umbral de {staleConfig.maxStaleSeconds}s.
            </p>
          </div>

          <button
            type="button"
            onClick={() => {
              if (!showAddForm) {
                handleSelectNewKind('twelvedata');
              }
              setShowAddForm((prev) => !prev);
            }}
            className="inline-flex items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-semibold btn-neon-primary cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>{showAddForm ? 'Cerrar formulario' : 'Agregar proveedor'}</span>
          </button>
        </div>

        {/* Add New Provider Form */}
        {showAddForm && (
          <form
            onSubmit={handleAddFeed}
            className="p-5 border-b border-slate-800/80 bg-[#07080D]/80 space-y-4 text-xs"
          >
            <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
              <label className="block space-y-1">
                <span className="text-[10px] uppercase tracking-wider text-slate-400">Tipo de proveedor</span>
                <select
                  value={newKind}
                  onChange={(e) => handleSelectNewKind(e.target.value as SecondaryFeedProviderKind)}
                  className="w-full rounded-lg border border-slate-700 bg-[#0E1118] px-2.5 py-2 text-slate-100 focus:outline-none focus:border-[#00F5D4]"
                >
                  {Object.values(SECONDARY_FEED_PRESETS).map((preset) => (
                    <option key={preset.kind} value={preset.kind}>
                      {preset.label} ({preset.protocol.toUpperCase()})
                    </option>
                  ))}
                </select>
              </label>

              <label className="block space-y-1">
                <span className="text-[10px] uppercase tracking-wider text-slate-400">Nombre visible</span>
                <input
                  type="text"
                  value={newName}
                  onChange={(e) => setNewName(e.target.value)}
                  placeholder={SECONDARY_FEED_PRESETS[newKind].label}
                  className="w-full rounded-lg border border-slate-700 bg-[#0E1118] px-2.5 py-2 text-slate-100 focus:outline-none focus:border-[#00F5D4]"
                />
              </label>

              <label className="block space-y-1">
                <span className="text-[10px] uppercase tracking-wider text-slate-400">
                  Símbolo ({activePair})
                </span>
                <input
                  type="text"
                  value={newSymbol}
                  onChange={(e) => setNewSymbol(e.target.value)}
                  placeholder={SECONDARY_FEED_PRESETS[newKind].defaultSymbols[activePair]}
                  className="w-full rounded-lg border border-slate-700 bg-[#0E1118] px-2.5 py-2 font-mono text-slate-100 focus:outline-none focus:border-[#00F5D4]"
                />
              </label>

              <label className="block space-y-1 md:col-span-2">
                <span className="text-[10px] uppercase tracking-wider text-slate-400">Base URL / Endpoint</span>
                <input
                  type="text"
                  value={newBaseUrl}
                  onChange={(e) => setNewBaseUrl(e.target.value)}
                  className="w-full rounded-lg border border-slate-700 bg-[#0E1118] px-2.5 py-2 font-mono text-slate-100 focus:outline-none focus:border-[#00F5D4]"
                />
                <span className="block text-[10px] text-slate-500">
                  {SECONDARY_FEED_PRESETS[newKind].docsHint}
                </span>
              </label>

              <label className="block space-y-1">
                <span className="text-[10px] uppercase tracking-wider text-slate-400">
                  API Key {SECONDARY_FEED_PRESETS[newKind].requiresKey ? '(Requerida)' : '(Opcional)'}
                </span>
                <input
                  type="password"
                  value={newApiKey}
                  onChange={(e) => setNewApiKey(e.target.value)}
                  placeholder="Pegar API Key…"
                  className="w-full rounded-lg border border-slate-700 bg-[#0E1118] px-2.5 py-2 font-mono text-slate-100 focus:outline-none focus:border-[#00F5D4]"
                />
              </label>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-[10px] uppercase tracking-wider text-slate-400">Temporalidades:</span>
                {ALL_TF_OPTIONS.map((tf) => {
                  const selected = newTimeframes.includes(tf);
                  return (
                    <button
                      key={tf}
                      type="button"
                      onClick={() => setNewTimeframes((prev) => toggleTimeframe(prev, tf))}
                      className={`rounded px-2 py-0.5 text-[10px] font-mono border cursor-pointer ${
                        selected
                          ? 'border-[#00F5D4]/60 bg-[#00F5D4]/15 text-[#00F5D4]'
                          : 'border-slate-700 bg-[#0E1118] text-slate-400'
                      }`}
                    >
                      {tf.toUpperCase()}
                    </button>
                  );
                })}
              </div>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setShowAddForm(false)}
                  className="px-3 py-1.5 rounded-lg border border-slate-700 text-slate-300 hover:bg-slate-800 cursor-pointer"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  className="px-4 py-1.5 rounded-lg font-semibold btn-neon-primary cursor-pointer"
                >
                  Guardar proveedor
                </button>
              </div>
            </div>
          </form>
        )}

        {/* Secondary Providers List */}
        <div className="divide-y divide-slate-800/80">
          {sortedFeeds.length === 0 ? (
            <div className="p-8 text-center text-xs text-slate-400">
              No hay proveedores secundarios cargados. Usá «Agregar proveedor» para añadir Twelve Data, Finnhub, Polygon, Alpha Vantage o tu endpoint REST/WS.
            </div>
          ) : (
            sortedFeeds.map((feed, idx) => {
              const isEditing = editingId === feed.id;
              const isActiveFeed = failoverState.activeFeedId === feed.id && failoverState.failoverActive;
              const ageSec = secondsSinceIso(feed.lastCandleTimeUtc);
              const role: FeedRuntimeRole = !feed.enabled
                ? 'disabled'
                : isActiveFeed
                  ? 'active'
                  : feed.status === 'error'
                    ? 'down'
                    : feed.status === 'connected'
                      ? 'backup'
                      : 'idle';
              const badge = roleBadgeStyle(role);
              const resolvedSymbol = resolveSymbolForFeedAndPair(feed, activePair);
              const feedback = feedTestFeedback[feed.id];
              const showKey = Boolean(showKeyMap[feed.id]);
              const meta = SECONDARY_FEED_PRESETS[feed.kind];

              return (
                <div key={feed.id} className="p-4 space-y-3 hover:bg-[#111521]/40 transition-colors">
                  <div className="flex flex-col xl:flex-row xl:items-center justify-between gap-3">
                    <div className="flex items-start sm:items-center gap-3 min-w-0">
                      {/* Priority controls */}
                      <div className="flex flex-col items-center gap-0.5 shrink-0">
                        <button
                          type="button"
                          onClick={() => handleMove(feed.id, 'up')}
                          disabled={idx === 0}
                          title="Subir prioridad"
                          className="p-0.5 rounded text-slate-400 hover:text-slate-100 disabled:opacity-30 cursor-pointer"
                        >
                          <ArrowUp className="w-3.5 h-3.5" />
                        </button>
                        <span className="text-[10px] font-mono font-bold text-slate-400">#{feed.priority}</span>
                        <button
                          type="button"
                          onClick={() => handleMove(feed.id, 'down')}
                          disabled={idx === sortedFeeds.length - 1}
                          title="Bajar prioridad"
                          className="p-0.5 rounded text-slate-400 hover:text-slate-100 disabled:opacity-30 cursor-pointer"
                        >
                          <ArrowDown className="w-3.5 h-3.5" />
                        </button>
                      </div>

                      <div className="min-w-0 space-y-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <h4 className="font-bold text-sm text-slate-100">{feed.name}</h4>
                          <span className={`px-2 py-0.5 rounded text-[10px] font-mono font-bold border ${badge.className}`}>
                            {badge.label}
                          </span>
                          <span className="rounded border border-slate-700 bg-[#07080D] px-1.5 py-0.5 text-[10px] font-mono text-slate-300">
                            {meta.label} · {feed.protocol.toUpperCase()}
                          </span>
                          <span className="rounded border border-slate-800 bg-[#07080D] px-1.5 py-0.5 text-[10px] font-mono text-cyan-300">
                            {resolvedSymbol}
                          </span>
                          {!feed.apiKey.trim() && meta.requiresKey && (
                            <span className="text-[10px] font-mono text-amber-300">
                              Sin API Key
                            </span>
                          )}
                        </div>
                        <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[11px] font-mono text-slate-400">
                          <span>
                            Latencia:{' '}
                            <strong className="text-[#00F5D4]">
                              {feed.lastPingMs !== null
                                ? `${feed.lastPingMs} ms`
                                : pingResults[feed.id] != null
                                  ? `${pingResults[feed.id]} ms`
                                  : '—'}
                            </strong>
                          </span>
                          <span>
                            Última vela:{' '}
                            <strong className={ageSec !== null && ageSec < staleConfig.maxStaleSeconds ? 'text-emerald-300' : 'text-slate-200'}>
                              {formatAgeLabel(ageSec)}
                            </strong>
                          </span>
                          {feed.lastPrice !== null && (
                            <span>
                              Precio: <strong className="text-slate-200">{feed.lastPrice}</strong>
                            </span>
                          )}
                          <span>
                            TFs: <strong className="text-slate-300">{feed.supportedTimeframes.map((t) => t.toUpperCase()).join(', ')}</strong>
                          </span>
                        </div>
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-2 shrink-0">
                      <label className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-[#07080D] px-2.5 py-1.5 text-[11px] font-mono cursor-pointer">
                        <input
                          type="checkbox"
                          checked={feed.enabled}
                          onChange={(e) => updateFeed(feed.id, { enabled: e.target.checked })}
                          className="accent-[#00F5D4]"
                        />
                        <span className={feed.enabled ? 'text-emerald-300 font-semibold' : 'text-slate-500'}>
                          {feed.enabled ? 'ON' : 'OFF'}
                        </span>
                      </label>

                      <button
                        type="button"
                        onClick={() => void handleTestSecondary(feed)}
                        disabled={testingPing === feed.id}
                        className="inline-flex items-center gap-1 rounded-lg border border-slate-700 bg-slate-800 hover:bg-slate-700 px-2.5 py-1.5 text-xs text-slate-100 cursor-pointer disabled:opacity-60"
                      >
                        {testingPing === feed.id ? (
                          <Loader2 className="w-3.5 h-3.5 animate-spin" />
                        ) : (
                          <RefreshCw className="w-3.5 h-3.5" />
                        )}
                        <span>Probar</span>
                      </button>

                      {feed.enabled && feed.protocol === 'rest' && !isActiveFeed && (
                        <button
                          type="button"
                          onClick={() => void handleManualFailover(feed.id)}
                          disabled={forcingFeedId === feed.id}
                          className="inline-flex items-center gap-1 rounded-lg border border-cyan-500/40 bg-cyan-500/10 hover:bg-cyan-500/20 px-2.5 py-1.5 text-xs text-cyan-200 cursor-pointer disabled:opacity-60"
                          title="Forzar failover hacia este feed para validar continuidad M1/M5"
                        >
                          {forcingFeedId === feed.id ? (
                            <Loader2 className="w-3.5 h-3.5 animate-spin" />
                          ) : (
                            <Zap className="w-3.5 h-3.5" />
                          )}
                          <span>Usar ahora</span>
                        </button>
                      )}

                      <button
                        type="button"
                        onClick={() => setEditingId(isEditing ? null : feed.id)}
                        className={`inline-flex items-center gap-1 rounded-lg border px-2.5 py-1.5 text-xs cursor-pointer ${
                          isEditing
                            ? 'border-[#00F5D4]/60 bg-[#00F5D4]/15 text-[#00F5D4]'
                            : 'border-slate-700 bg-[#07080D] hover:bg-slate-800 text-slate-300'
                        }`}
                      >
                        <Edit3 className="w-3.5 h-3.5" />
                        <span>{isEditing ? 'Listo' : 'Editar'}</span>
                      </button>

                      <button
                        type="button"
                        onClick={() => handleDeleteFeed(feed.id)}
                        title="Eliminar proveedor"
                        className="rounded-lg border border-slate-800 bg-[#07080D] hover:border-rose-500/50 hover:text-rose-300 p-1.5 text-slate-500 cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>

                  {/* Test / Runtime Error Message */}
                  {(feedback || feed.lastErrorMessage) && (
                    <div
                      className={`rounded-lg border px-3 py-2 text-[11px] font-mono flex items-center justify-between gap-2 ${
                        feedback?.ok
                          ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-200'
                          : 'border-rose-500/30 bg-rose-500/10 text-rose-200'
                      }`}
                    >
                      <span className="flex items-center gap-1.5 break-all">
                        {feedback?.ok ? (
                          <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                        ) : (
                          <AlertTriangle className="w-3.5 h-3.5 text-rose-400 shrink-0" />
                        )}
                        <span>{feedback?.detail || feed.lastErrorMessage}</span>
                      </span>
                      {feedback?.checkedAt && (
                        <span className="text-[10px] text-slate-400 shrink-0">{feedback.checkedAt}</span>
                      )}
                    </div>
                  )}

                  {/* Inline Edit Form */}
                  {isEditing && (
                    <div className="rounded-xl border border-slate-800 bg-[#07080D] p-4 grid grid-cols-1 md:grid-cols-3 gap-3 text-xs">
                      <label className="block space-y-1">
                        <span className="text-[10px] uppercase tracking-wider text-slate-400">Nombre</span>
                        <input
                          type="text"
                          value={feed.name}
                          onChange={(e) => updateFeed(feed.id, { name: e.target.value })}
                          className="w-full rounded-lg border border-slate-700 bg-[#0E1118] px-2.5 py-1.5 text-slate-100 focus:outline-none focus:border-[#00F5D4]"
                        />
                      </label>

                      <label className="block space-y-1">
                        <span className="text-[10px] uppercase tracking-wider text-slate-400">
                          Símbolo para {activePair}
                        </span>
                        <input
                          type="text"
                          value={resolvedSymbol}
                          onChange={(e) => {
                            const val = e.target.value;
                            updateFeed(feed.id, {
                              symbol: activePair === 'XAU/USD' ? val : feed.symbol,
                              symbolMap: {
                                ...(feed.symbolMap || {}),
                                [activePair]: val,
                              },
                            });
                          }}
                          className="w-full rounded-lg border border-slate-700 bg-[#0E1118] px-2.5 py-1.5 font-mono text-slate-100 focus:outline-none focus:border-[#00F5D4]"
                        />
                      </label>

                      <label className="block space-y-1">
                        <span className="text-[10px] uppercase tracking-wider text-slate-400">
                          API Key {meta.requiresKey ? '(Requerida)' : '(Opcional)'}
                        </span>
                        <div className="relative">
                          <input
                            type={showKey ? 'text' : 'password'}
                            value={feed.apiKey}
                            onChange={(e) => updateFeed(feed.id, { apiKey: e.target.value })}
                            placeholder="Pegar API Key…"
                            className="w-full rounded-lg border border-slate-700 bg-[#0E1118] px-2.5 py-1.5 pr-8 font-mono text-slate-100 focus:outline-none focus:border-[#00F5D4]"
                          />
                          <button
                            type="button"
                            onClick={() => setShowKeyMap((prev) => ({ ...prev, [feed.id]: !showKey }))}
                            className="absolute right-2 top-2 text-slate-400 hover:text-slate-200 cursor-pointer"
                          >
                            {showKey ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                          </button>
                        </div>
                      </label>

                      <label className="block space-y-1 md:col-span-2">
                        <span className="text-[10px] uppercase tracking-wider text-slate-400">Base URL / Endpoint</span>
                        <input
                          type="text"
                          value={feed.baseUrl}
                          onChange={(e) => updateFeed(feed.id, { baseUrl: e.target.value })}
                          className="w-full rounded-lg border border-slate-700 bg-[#0E1118] px-2.5 py-1.5 font-mono text-slate-100 focus:outline-none focus:border-[#00F5D4]"
                        />
                        <span className="block text-[10px] text-slate-500">{meta.docsHint}</span>
                      </label>

                      <div className="space-y-1">
                        <span className="block text-[10px] uppercase tracking-wider text-slate-400">Temporalidades</span>
                        <div className="flex flex-wrap gap-1.5 pt-1">
                          {ALL_TF_OPTIONS.map((tf) => {
                            const selected = feed.supportedTimeframes.includes(tf);
                            return (
                              <button
                                key={tf}
                                type="button"
                                onClick={() =>
                                  updateFeed(feed.id, {
                                    supportedTimeframes: toggleTimeframe(feed.supportedTimeframes, tf),
                                  })
                                }
                                className={`rounded px-2 py-0.5 text-[10px] font-mono border cursor-pointer ${
                                  selected
                                    ? 'border-[#00F5D4]/60 bg-[#00F5D4]/15 text-[#00F5D4]'
                                    : 'border-slate-700 bg-[#0E1118] text-slate-400'
                                }`}
                              >
                                {tf.toUpperCase()}
                              </button>
                            );
                          })}
                        </div>
                      </div>
                    </div>
                  )}
                </div>
              );
            })
          )}
        </div>
      </section>
    </div>
  );
};
