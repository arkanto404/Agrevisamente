import React from 'react';
import {
  AlertTriangle,
  ArrowRightLeft,
  CheckCircle2,
  DollarSign,
  HelpCircle,
  Percent,
  ShieldAlert,
  Sparkles,
  TrendingDown,
  TrendingUp,
  X,
} from 'lucide-react';
import type { InversePatternAnalysis } from '../types/market';

interface InversePatternModalProps {
  analysis: InversePatternAnalysis | null;
  isOpen: boolean;
  onClose: () => void;
  onConfirmInversion: (analysisId: string, patternSignature: string) => void;
  onDismissInversion: (analysisId: string) => void;
}

export const InversePatternModal: React.FC<InversePatternModalProps> = ({
  analysis,
  isOpen,
  onClose,
  onConfirmInversion,
  onDismissInversion,
}) => {
  if (!isOpen || !analysis) return null;

  const isViable = analysis.hasPositiveExpectancyAfterFriction;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="inverse-modal-title"
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/75 backdrop-blur-sm animate-in fade-in duration-200"
    >
      <div
        className="w-full max-w-2xl rounded-2xl border border-slate-800 bg-[#0E1118] shadow-2xl p-6 text-slate-100 flex flex-col gap-5 max-h-[90vh] overflow-y-auto"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-start justify-between gap-4 border-b border-slate-800/80 pb-4">
          <div className="space-y-1">
            <div className="flex items-center gap-2">
              <span className="p-1.5 rounded-lg bg-amber-500/10 text-amber-400 border border-amber-500/30">
                <ArrowRightLeft className="w-5 h-5" />
              </span>
              <h2 id="inverse-modal-title" className="text-base font-bold text-slate-100">
                Análisis Inverso Automatizado (Post-10 Trades)
              </h2>
            </div>
            <p className="text-xs text-slate-400">
              Evaluación institucional con filtro anti-sesgo y descuento de spread y comisiones.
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

        {/* Pattern Card */}
        <div className="rounded-xl border border-slate-800 bg-[#12151D] p-4 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <span className="text-[10px] font-mono text-slate-400 uppercase tracking-wider block">
                Patrón analizado:
              </span>
              <span className="font-mono text-sm font-bold text-[#00F5D4]">
                {analysis.patternSignature}
              </span>
            </div>
            <div className="flex items-center gap-2">
              <span className="px-2.5 py-0.5 rounded text-[11px] font-mono font-bold bg-rose-500/15 text-rose-300 border border-rose-500/30">
                {analysis.lossesCount} SL en {analysis.totalTrades} ops ({analysis.slRatePct}% fallos)
              </span>
            </div>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 pt-2 border-t border-slate-800/80 text-[11px] font-mono">
            <div className="rounded-lg bg-[#07080D] p-2 border border-slate-800/60">
              <span className="text-slate-400 block text-[10px]">Dirección original:</span>
              <span className="font-bold uppercase text-slate-200">{analysis.currentDirection}</span>
            </div>
            <div className="rounded-lg bg-[#07080D] p-2 border border-slate-800/60">
              <span className="text-slate-400 block text-[10px]">Inversión propuesta:</span>
              <span className="font-bold uppercase text-amber-300">{analysis.recommendedInvertedDirection}</span>
            </div>
            <div className="rounded-lg bg-[#07080D] p-2 border border-slate-800/60">
              <span className="text-slate-400 block text-[10px]">Tasa bruta inversa:</span>
              <span className="font-bold text-slate-200">{analysis.rawInvertedWinRatePct}%</span>
            </div>
            <div className="rounded-lg bg-[#07080D] p-2 border border-slate-800/60">
              <span className="text-slate-400 block text-[10px]">Fricción spread/comisión:</span>
              <span className="font-bold text-rose-400">-{analysis.frictionCostTotalR}R</span>
            </div>
          </div>
        </div>

        {/* Anti-Bias Metric Breakdown */}
        <div className="rounded-xl border border-slate-800 bg-[#07080D] p-4 space-y-3">
          <div className="flex items-center justify-between">
            <h3 className="text-xs font-bold text-slate-200 flex items-center gap-1.5">
              <Percent className="w-3.5 h-3.5 text-[#00F5D4]" />
              <span>Desglose Cuantitativo Anti-Sesgo</span>
            </h3>
            <span
              className={`px-2 py-0.5 rounded text-[10px] font-mono font-bold border ${
                isViable
                  ? 'border-emerald-500/50 bg-emerald-500/15 text-emerald-300'
                  : 'border-rose-500/50 bg-rose-500/15 text-rose-300'
              }`}
            >
              {analysis.antiBiasVerdict === 'VIABLE_CON_VENTAJA'
                ? 'VENTAJA MATEMÁTICA CONFIRMADA'
                : 'FALSO POSITIVO EVITADO'}
            </span>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
            <div className="rounded-lg border border-slate-800/90 bg-[#0E1118] p-3 space-y-1">
              <span className="text-slate-400 text-[11px] block">R:R Teórico Neto:</span>
              <span className="font-mono text-base font-bold text-slate-100">
                {analysis.netTheoreticalRr}R
              </span>
              <span className="text-[10px] text-slate-500 block">
                (Bruto 1.85R - {analysis.frictionCostTotalR}R fricción)
              </span>
            </div>

            <div className="rounded-lg border border-slate-800/90 bg-[#0E1118] p-3 space-y-1">
              <span className="text-slate-400 text-[11px] block">Esperanza Matemática (EV):</span>
              <span
                className={`font-mono text-base font-bold ${
                  analysis.netExpectedValueR > 0 ? 'text-emerald-400' : 'text-rose-400'
                }`}
              >
                {analysis.netExpectedValueR > 0 ? `+${analysis.netExpectedValueR}` : analysis.netExpectedValueR}R
              </span>
              <span className="text-[10px] text-slate-500 block">ganancia esperada por trade</span>
            </div>

            <div className="rounded-lg border border-slate-800/90 bg-[#0E1118] p-3 space-y-1">
              <span className="text-slate-400 text-[11px] block">Spread estimado:</span>
              <span className="font-mono text-base font-bold text-amber-300">
                {analysis.estimatedSpreadPipsOrBps} bps
              </span>
              <span className="text-[10px] text-slate-500 block">deducido en cada ejecución</span>
            </div>
          </div>

          <p className="text-[11px] text-slate-400 leading-relaxed pt-1">
            {analysis.hasPositiveExpectancyAfterFriction
              ? '✅ El cálculo descuenta el cruce de spread y costos del broker. La ventaja matemática se mantiene positiva (+EV), sugiriendo que el fallo sistemático es explotable en sentido inverso.'
              : '⚠️ ALERTA DE FALSO POSITIVO: Al restar el spread y comisiones, la esperanza matemática cae o queda neutra. Se recomienda mantener el patrón BLOQUEADO en lugar de invertirlo.'}
          </p>
        </div>

        {/* AI Institutional Diagnosis */}
        <div className="rounded-xl border border-slate-800 bg-[#12151D] p-4 space-y-2">
          <div className="flex items-center justify-between text-xs">
            <span className="font-semibold text-slate-200 flex items-center gap-1.5">
              <Sparkles className="w-3.5 h-3.5 text-[#00F5D4]" />
              <span>Diagnóstico Institucional ({analysis.providerUsed}):</span>
            </span>
            <span className="text-[10px] font-mono text-slate-500">{analysis.model}</span>
          </div>
          <p className="text-xs text-slate-300 leading-relaxed font-sans">
            {analysis.failureRootCause}
          </p>
          <div className="rounded-lg bg-[#07080D] p-2.5 text-[11px] text-slate-300 font-mono border border-slate-800/80">
            {analysis.aiReport}
          </div>
        </div>

        {/* Operator Confirmation Gate Notice */}
        <div className="rounded-xl border border-amber-500/25 bg-amber-500/5 p-3 flex items-start gap-3 text-xs text-amber-200/90">
          <ShieldAlert className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
          <p className="leading-relaxed">
            <strong>Protección Anti-Automatización Ciega:</strong> El motor nunca auto-invierte
            posiciones en vivo sin confirmación explícita del operador humano. Activá la inversión
            únicamente si la tesis de trampa de liquidez está validada.
          </p>
        </div>

        {/* Footer Actions */}
        <div className="flex flex-col sm:flex-row items-center justify-end gap-3 pt-2 border-t border-slate-800/80">
          <button
            type="button"
            onClick={() => {
              onDismissInversion(analysis.id);
              onClose();
            }}
            className="w-full sm:w-auto px-4 py-2 rounded-xl text-xs font-semibold border border-slate-700 bg-slate-800 hover:bg-slate-700 text-slate-200 cursor-pointer transition-colors"
          >
            Mantener Bloqueado / Descartar
          </button>

          <button
            type="button"
            onClick={() => {
              onConfirmInversion(analysis.id, analysis.patternSignature);
              onClose();
            }}
            disabled={!isViable}
            className={`w-full sm:w-auto inline-flex items-center justify-center gap-2 px-5 py-2 rounded-xl text-xs font-bold transition-all cursor-pointer ${
              isViable
                ? 'bg-amber-400 hover:bg-amber-300 text-slate-950 shadow-[0_0_18px_rgba(251,191,36,0.35)]'
                : 'bg-slate-800 text-slate-500 cursor-not-allowed border border-slate-700'
            }`}
          >
            <CheckCircle2 className="w-4 h-4" />
            <span>Confirmar y Activar Modo Inverso</span>
          </button>
        </div>
      </div>
    </div>
  );
};
