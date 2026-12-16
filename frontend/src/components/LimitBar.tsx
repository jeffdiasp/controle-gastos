import { formatBRL } from '../utils/format'
import type { LimitSummary } from '../types/api'

interface LimitBarProps {
  limit: LimitSummary
  compact?: boolean
}

export function LimitBar({ limit, compact = false }: LimitBarProps) {
  const total = Math.max(limit.credit_limit_cents, 1)
  const pastPct = Math.min(100, Math.max(0, (limit.past_unpaid_cents / total) * 100))
  const currentPct = Math.min(100 - pastPct, Math.max(0, (limit.current_statement_cents / total) * 100))
  const futurePct = Math.min(100 - pastPct - currentPct, Math.max(0, (limit.future_installments_cents / total) * 100))

  return (
    <div className="space-y-2">
      <div className="flex items-baseline justify-between text-xs">
        <span className="text-slate-400">
          Comprometido:{' '}
          <strong className="text-slate-100 tabular-nums">{formatBRL(limit.committed_cents)}</strong>{' '}
          <span className="text-slate-500">({limit.utilization_percent.toFixed(1)}%)</span>
        </span>
        <span className="text-emerald-400 font-medium tabular-nums">
          Livre: {formatBRL(limit.available_cents)}
        </span>
      </div>

      <div className="h-2.5 w-full overflow-hidden rounded-full bg-slate-800 flex">
        {pastPct > 0 && (
          <div
            style={{ width: `${pastPct}%` }}
            className="bg-rose-500 h-full transition-all"
            title={`Faturas anteriores em aberto: ${formatBRL(limit.past_unpaid_cents)}`}
          />
        )}
        {currentPct > 0 && (
          <div
            style={{ width: `${currentPct}%` }}
            className="bg-indigo-500 h-full transition-all"
            title={`Fatura atual: ${formatBRL(limit.current_statement_cents)}`}
          />
        )}
        {futurePct > 0 && (
          <div
            style={{ width: `${futurePct}%` }}
            className="bg-amber-400 h-full transition-all"
            title={`Parcelas futuras: ${formatBRL(limit.future_installments_cents)}`}
          />
        )}
      </div>

      {!compact && (
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[11px] text-slate-400">
          <span className="inline-flex items-center gap-1.5">
            <span className="h-2 w-2 rounded-full bg-indigo-500" />
            Atual: <strong className="text-slate-200 tabular-nums">{formatBRL(limit.current_statement_cents)}</strong>
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="h-2 w-2 rounded-full bg-amber-400" />
            Parcelas futuras:{' '}
            <strong className="text-slate-200 tabular-nums">{formatBRL(limit.future_installments_cents)}</strong>
          </span>
          {limit.past_unpaid_cents > 0 && (
            <span className="inline-flex items-center gap-1.5">
              <span className="h-2 w-2 rounded-full bg-rose-500" />
              Fechada não paga:{' '}
              <strong className="text-rose-300 tabular-nums">{formatBRL(limit.past_unpaid_cents)}</strong>
            </span>
          )}
          <span className="ml-auto text-slate-500 tabular-nums">
            Limite: {formatBRL(limit.credit_limit_cents)}
          </span>
        </div>
      )}
    </div>
  )
}
