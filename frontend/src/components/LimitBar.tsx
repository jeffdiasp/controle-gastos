import { formatBRL } from '../utils/format'
import type { LimitSummary } from '../types/api'

interface LimitBarProps {
  limit: LimitSummary
  compact?: boolean
  hideTopRow?: boolean
}

export function LimitBar({ limit, compact = false, hideTopRow = false }: LimitBarProps) {
  const total = Math.max(limit.credit_limit_cents, 1)
  const isOverLimit = limit.available_cents < 0

  // Se o comprometido ultrapassa 100%, normaliza os segmentos dentro de 100% para preservar proporções visíveis.
  const denom = Math.max(total, limit.past_unpaid_cents + limit.current_statement_cents + limit.future_installments_cents, 1)
  const pastPct = Math.min(100, Math.max(0, (limit.past_unpaid_cents / denom) * 100))
  const currentPct = Math.min(100 - pastPct, Math.max(0, (limit.current_statement_cents / denom) * 100))
  const futurePct = Math.min(100 - pastPct - currentPct, Math.max(0, (limit.future_installments_cents / denom) * 100))

  return (
    <div className="space-y-2">
      {!hideTopRow && (
        <div className="flex flex-wrap items-baseline justify-between gap-2 text-xs">
          <span className="text-[#9CA3AF]">
            Comprometido:{' '}
            <strong className="text-[#F4F5F7] tabular-nums whitespace-nowrap">
              {formatBRL(limit.committed_cents)}
            </strong>{' '}
            <span className={isOverLimit ? 'text-[#FB7185] font-medium' : 'text-[#7C8492]'}>
              ({limit.utilization_percent.toFixed(1)}%)
            </span>
          </span>
          <span
            className={`font-medium tabular-nums whitespace-nowrap ${
              isOverLimit ? 'text-[#FB7185]' : 'text-[#34D399]'
            }`}
          >
            {isOverLimit ? 'Excedido: ' : 'Livre: '}
            {formatBRL(limit.available_cents)}
          </span>
        </div>
      )}

      <div
        className="h-2 w-full overflow-hidden rounded-full bg-[#1E222A] flex"
        role="progressbar"
        aria-valuenow={Math.round(limit.utilization_percent)}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-label="Utilização do limite do cartão"
      >
        {pastPct > 0 && (
          <div
            style={{ width: `${pastPct}%` }}
            className="bg-[#F43F5E] h-full transition-all"
            title={`Fatura fechada não paga: ${formatBRL(limit.past_unpaid_cents)}`}
          />
        )}
        {currentPct > 0 && (
          <div
            style={{ width: `${currentPct}%` }}
            className="bg-[#E2E8F0] h-full transition-all"
            title={`Fatura atual: ${formatBRL(limit.current_statement_cents)}`}
          />
        )}
        {futurePct > 0 && (
          <div
            style={{ width: `${futurePct}%` }}
            className="bg-[#F59E0B] h-full transition-all"
            title={`Parcelas futuras: ${formatBRL(limit.future_installments_cents)}`}
          />
        )}
      </div>

      {!compact && (
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[11px] text-[#9CA3AF]">
          <span className="inline-flex items-center gap-1.5 whitespace-nowrap">
            <span className="h-2 w-2 rounded-full bg-[#E2E8F0]" />
            Atual:{' '}
            <strong className="text-[#F4F5F7] tabular-nums">
              {formatBRL(limit.current_statement_cents)}
            </strong>
          </span>
          <span className="inline-flex items-center gap-1.5 whitespace-nowrap">
            <span className="h-2 w-2 rounded-full bg-[#F59E0B]" />
            Parcelas futuras:{' '}
            <strong className="text-[#F4F5F7] tabular-nums">
              {formatBRL(limit.future_installments_cents)}
            </strong>
          </span>
          {limit.past_unpaid_cents > 0 && (
            <span className="inline-flex items-center gap-1.5 whitespace-nowrap">
              <span className="h-2 w-2 rounded-full bg-[#F43F5E]" />
              Fechada não paga:{' '}
              <strong className="text-[#FB7185] tabular-nums">
                {formatBRL(limit.past_unpaid_cents)}
              </strong>
            </span>
          )}
          <span className="sm:ml-auto text-[#7C8492] tabular-nums whitespace-nowrap">
            Limite: {formatBRL(limit.credit_limit_cents)}
          </span>
        </div>
      )}
    </div>
  )
}
