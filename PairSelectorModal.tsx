import React from 'react';
import {
  Check,
  Coins,
  Globe,
  Layers,
  ShieldAlert,
  Sparkles,
  TrendingUp,
  X,
} from 'lucide-react';
import type { DerivAccountMode, SupportedTradingPairId } from '../types/market';
import {
  SUPPORTED_TRADING_PAIRS,
  type IsolatedPairModeState,
} from '../lib/isolatedPairState';

interface PairSelectorModalProps {
  isOpen: boolean;
  onClose: () => void;
  activePair: SupportedTradingPairId;
  accountMode: DerivAccountMode;
  onSelectPair: (pairId: SupportedTradingPairId) => void;
  pairStates: Record<string, IsolatedPairModeState>;
  currentPrices?: Partial<Record<SupportedTradingPairId, number>>;
}

export const PairSelectorModal: React.FC<PairSelectorModalProps> = ({
  isOpen,
  onClose,
  activePair,
  accountMode,
  onSelectPair,
  pairStates,
  currentPrices = {},
}) => {
  if (!isOpen) return null;

  const pairsList: SupportedTradingPairId[] = ['BTC/USD', 'EUR/USD', 'XAU/USD'];

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="pair-selector-title"
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/75 backdrop-blur-sm animate-in fade-in duration-200"
    >
      <div
        className="w-full max-w-2xl rounded-2xl border border-slate-800/90 bg-[#0E1118] shadow-2xl p-6 text-slate-100 flex flex-col gap-5 max-h-[90vh] overflow-y-auto"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-start justify-between gap-4 border-b border-slate-800/80 pb-4">
          <div className="space-y-1">
            <div className="flex items-center gap-2">
              <span className="inline-flex p-1.5 rounded-lg bg-[#00F5D4]/10 text-[#00F5D4] border border-[#00F5D4]/30">
                <Layers className="w-4 h-4" />
              </span>
              <h2 id="pair-selector-title" className="text-lg font-bold text-slate-100">
                Selector de Par Único
              </h2>
              <span className="px-2 py-0.5 rounded text-[10px] font-mono font-bold uppercase tracking-wider bg-slate-800 text-slate-300 border border-slate-700">
                Modo: {accountMode.toUpperCase()}
              </span>
            </div>
            <p className="text-xs text-slate-400">
              Operación institucional de un solo activo a la vez. Cada par mantiene su estado,
              auditoría de 10 trades, métricas y bloqueos completamente aislados bajo la clave{' '}
              <code className="text-[#00F5D4] font-mono font-bold">(par, modo)</code>.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg text-slate-400 hover:text-slate-200 hover:bg-slate-800/80 transition-colors cursor-pointer"
            aria-label="Cerrar modal"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Pair Grid */}
        <div className="grid grid-cols-1 md:grid-cols-3 gap-3.5">
          {pairsList.map((pairId) => {
            const info = SUPPORTED_TRADING_PAIRS[pairId];
            const isSelected = activePair === pairId;
            const partitionKey = `${pairId}:${accountMode}`;
            const state = pairStates[partitionKey];
            const livePrice = currentPrices[pairId];
            const tradeCount = state?.metrics?.closedTrades ?? 0;
            const winRate = state?.metrics?.winRatePct ?? 0;
            const netR = state?.metrics?.netR ?? 0;

            const categoryColor =
              info.category === 'Cripto'
                ? 'text-[#00F5D4] bg-[#00F5D4]/10 border-[#00F5D4]/30'
                : info.category === 'Forex'
                  ? 'text-blue-400 bg-blue-500/10 border-blue-500/30'
                  : 'text-amber-300 bg-amber-500/10 border-amber-500/30';

            return (
              <div
                key={pairId}
                onClick={() => {
                  onSelectPair(pairId);
                  onClose();
                }}
                className={`relative flex flex-col justify-between p-4 rounded-xl border transition-all cursor-pointer ${
                  isSelected
                    ? 'border-[#00F5D4] bg-[#151924] shadow-[0_0_24px_rgba(0,245,212,0.18)] ring-1 ring-[#00F5D4]/50'
                    : 'border-slate-800 bg-[#12151D] hover:border-slate-700 hover:bg-[#161A24]'
                }`}
              >
                {isSelected && (
                  <div className="absolute top-3 right-3 flex items-center gap-1 px-2 py-0.5 rounded-full bg-[#00F5D4] text-[#05070B] text-[10px] font-bold shadow-[0_0_12px_rgba(0,245,212,0.5)]">
                    <Check className="w-3 h-3 stroke-[3]" />
                    <span>ACTIVO</span>
                  </div>
                )}

                <div className="space-y-2.5">
                  <div className="flex items-center gap-2">
                    <span className="text-xl font-bold font-mono">{info.iconText}</span>
                    <div>
                      <h3 className="font-bold text-sm text-slate-100">{info.id}</h3>
                      <span className={`inline-block px-1.5 py-0.5 rounded text-[10px] font-medium border ${categoryColor}`}>
                        {info.category}
                      </span>
                    </div>
                  </div>

                  <p className="text-[11px] text-slate-400 line-clamp-2 leading-relaxed">
                    {info.description}
                  </p>

                  <div className="rounded-lg bg-[#07080D] border border-slate-800/80 p-2.5 space-y-1.5 font-mono text-[11px]">
                    <div className="flex items-center justify-between text-slate-400">
                      <span>Símbolo Deriv:</span>
                      <span className="text-slate-200 font-semibold">{info.derivSymbol}</span>
                    </div>
                    {livePrice !== undefined && (
                      <div className="flex items-center justify-between text-slate-400">
                        <span>Precio actual:</span>
                        <span className="text-[#00F5D4] font-bold">
                          ${livePrice.toFixed(info.priceDecimals)}
                        </span>
                      </div>
                    )}
                    <div className="flex items-center justify-between text-slate-400">
                      <span>Spread est.:</span>
                      <span className="text-slate-300">{info.defaultSpreadBps} bps</span>
                    </div>
                  </div>
                </div>

                {/* Isolated State Summary */}
                <div className="mt-3 pt-3 border-t border-slate-800/80 space-y-1 text-[11px]">
                  <div className="flex items-center justify-between text-slate-400">
                    <span>Ops cerradas:</span>
                    <span className="font-mono text-slate-200 font-bold">{tradeCount}</span>
                  </div>
                  {tradeCount > 0 ? (
                    <>
                      <div className="flex items-center justify-between text-slate-400">
                        <span>Win Rate:</span>
                        <span className={`font-mono font-bold ${winRate >= 50 ? 'text-emerald-400' : 'text-rose-400'}`}>
                          {winRate.toFixed(1)}%
                        </span>
                      </div>
                      <div className="flex items-center justify-between text-slate-400">
                        <span>Net R:</span>
                        <span className={`font-mono font-bold ${netR >= 0 ? 'text-emerald-400' : 'text-rose-400'}`}>
                          {netR > 0 ? `+${netR.toFixed(1)}` : netR.toFixed(1)}R
                        </span>
                      </div>
                    </>
                  ) : (
                    <span className="text-slate-500 italic text-[10px]">Sin historial previo en {accountMode}</span>
                  )}
                </div>

                <div className="mt-3">
                  <button
                    type="button"
                    className={`w-full py-1.5 px-3 rounded-lg text-xs font-bold transition-all cursor-pointer ${
                      isSelected
                        ? 'bg-[#00F5D4] text-[#05070B] shadow-[0_0_14px_rgba(0,245,212,0.3)]'
                        : 'bg-slate-800 hover:bg-slate-700 text-slate-200'
                    }`}
                  >
                    {isSelected ? 'Operando este par' : 'Seleccionar par'}
                  </button>
                </div>
              </div>
            );
          })}
        </div>

        {/* Isolation Guarantee Footnote */}
        <div className="rounded-xl border border-cyan-500/20 bg-cyan-500/5 p-3 flex items-start gap-3 text-xs text-cyan-200/90">
          <ShieldAlert className="w-4 h-4 text-cyan-400 shrink-0 mt-0.5" />
          <p className="leading-relaxed">
            <strong>Garantía de Aislamiento:</strong> Al cambiar entre BTC/USD, EUR/USD o XAU/USD,
            el motor resguarda automáticamente el lote de 10 trades, los cooldowns y los indicadores
            en su partición propia. El historial de un activo nunca contaminará el análisis ni los
            bloqueos de otro.
          </p>
        </div>
      </div>
    </div>
  );
};
