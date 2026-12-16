import { useState, type FormEvent } from 'react';
import {
  computeUpdatedPaperBalance,
  PAPER_BALANCE_PRESETS,
  type PaperBalanceAdjustmentMode,
} from '../utils/riskMath';

interface PaperFundsControlProps {
  currentBalance: number;
  usedMargin: number;
  unrealizedPnl: number;
  onApply: (mode: PaperBalanceAdjustmentMode, amount: number) => string | null;
  onCancel?: () => void;
  testIdPrefix?: string;
}

const DELTA_PRESETS = [50, 100, 500, 1000, 5000, 10000] as const;

function formatPresetLabel(
  amount: number,
  mode: PaperBalanceAdjustmentMode
): string {
  const short =
    amount >= 1000 ? `$${(amount / 1000).toFixed(0)}k` : `$${amount}`;
  if (mode === 'deposit') return `+${short}`;
  if (mode === 'withdraw') return `-${short}`;
  return short;
}

export function PaperFundsControl({
  currentBalance,
  usedMargin,
  unrealizedPnl,
  onApply,
  onCancel,
  testIdPrefix = 'paper-funds',
}: PaperFundsControlProps) {
  const [mode, setMode] = useState<PaperBalanceAdjustmentMode>('set');
  const [amountStr, setAmountStr] = useState(() =>
    currentBalance > 0 ? String(Number(currentBalance.toFixed(2))) : '1000'
  );
  const [error, setError] = useState<string | null>(null);

  const presets = mode === 'set' ? PAPER_BALANCE_PRESETS : DELTA_PRESETS;
  const parsedAmount = Number(amountStr);
  const previewResult =
    amountStr.trim() !== '' && Number.isFinite(parsedAmount)
      ? computeUpdatedPaperBalance({
          currentBalance,
          mode,
          amount: parsedAmount,
          usedMargin,
          unrealizedPnl,
        })
      : null;

  const handleModeChange = (nextMode: PaperBalanceAdjustmentMode) => {
    setMode(nextMode);
    setError(null);
    if (nextMode === 'set') {
      setAmountStr(String(Number(currentBalance.toFixed(2))));
    } else {
      setAmountStr('500');
    }
  };

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    const numeric = Number(amountStr);
    if (!amountStr.trim() || !Number.isFinite(numeric)) {
      setError('Enter a valid dollar amount.');
      return;
    }
    const err = onApply(mode, numeric);
    if (err) {
      setError(err);
      return;
    }
    setError(null);
    onCancel?.();
  };

  return (
    <form onSubmit={handleSubmit} className="space-y-2.5">
      <div
        role="group"
        aria-label="Paper balance action"
        className="grid grid-cols-3 gap-1 rounded-lg bg-[#0B0F17] p-0.5 border border-slate-800"
      >
        {(
          [
            { id: 'set', label: 'Set' },
            { id: 'deposit', label: 'Deposit' },
            { id: 'withdraw', label: 'Withdraw' },
          ] as const
        ).map((tab) => {
          const active = mode === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => handleModeChange(tab.id)}
              aria-pressed={active}
              data-testid={`${testIdPrefix}-mode-${tab.id}`}
              className={`py-1 text-[11px] font-medium rounded-md transition-colors whitespace-nowrap cursor-pointer ${
                active
                  ? 'bg-slate-800 text-slate-50'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              {tab.label}
            </button>
          );
        })}
      </div>

      <div className="flex items-center justify-between text-[11px] text-slate-400">
        <span>Cash Balance</span>
        <span className="font-mono tabular-nums text-slate-200">
          ${currentBalance.toLocaleString('en-US', {
            minimumFractionDigits: 2,
            maximumFractionDigits: 2,
          })}
        </span>
      </div>

      <div className="relative">
        <span
          aria-hidden="true"
          className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 font-mono text-xs text-slate-400"
        >
          $
        </span>
        <input
          type="number"
          step="any"
          value={amountStr}
          onChange={(e) => {
            setAmountStr(e.target.value);
            if (error) setError(null);
          }}
          placeholder="0.00"
          aria-label="Paper funds amount"
          data-testid={`${testIdPrefix}-input`}
          className="w-full rounded-lg border border-slate-700 bg-[#0B0F17] pl-6 pr-2.5 py-1.5 font-mono text-xs text-slate-100 tabular-nums placeholder:text-slate-500 focus:border-blue-500 focus:outline-none"
        />
      </div>

      <div className="grid grid-cols-3 gap-1">
        {presets.map((preset) => (
          <button
            key={preset}
            type="button"
            onClick={() => {
              setAmountStr(String(preset));
              setError(null);
            }}
            data-testid={`${testIdPrefix}-preset-${preset}`}
            className="rounded-md border border-slate-800 bg-[#0B0F17] py-1 text-[11px] font-mono text-slate-300 hover:border-blue-500/50 hover:text-white transition-colors tabular-nums cursor-pointer"
          >
            {formatPresetLabel(preset, mode)}
          </button>
        ))}
      </div>

      {previewResult?.ok && (
        <div className="flex items-center justify-between text-[11px] text-slate-400">
          <span>New Balance</span>
          <span
            data-testid={`${testIdPrefix}-preview`}
            className="font-mono font-medium text-emerald-400 tabular-nums"
          >
            ${previewResult.nextBalance.toLocaleString('en-US', {
              minimumFractionDigits: 2,
              maximumFractionDigits: 2,
            })}
          </span>
        </div>
      )}

      {error && (
        <p
          role="alert"
          data-testid={`${testIdPrefix}-error`}
          className="text-[11px] leading-snug text-rose-400"
        >
          {error}
        </p>
      )}

      <div className="grid grid-cols-2 gap-1.5 pt-0.5">
        <button
          type="submit"
          data-testid={`apply-${testIdPrefix}-btn`}
          className="rounded-lg bg-blue-600 px-2.5 py-1.5 text-xs font-semibold text-white hover:bg-blue-500 transition-colors whitespace-nowrap cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-400"
        >
          {mode === 'set'
            ? 'Set Balance'
            : mode === 'deposit'
              ? 'Add Funds'
              : 'Withdraw'}
        </button>
        {onCancel && (
          <button
            type="button"
            onClick={onCancel}
            className="rounded-lg border border-slate-700 bg-[#0B0F17] px-2.5 py-1.5 text-xs font-medium text-slate-300 hover:bg-slate-800 transition-colors whitespace-nowrap cursor-pointer"
          >
            Cancel
          </button>
        )}
      </div>
    </form>
  );
}
