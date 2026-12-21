import { useEffect, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { FastForward } from 'lucide-react'
import { api } from '../api/client'
import { formatBRL, formatYearMonth, parseBRLToCents } from '../utils/format'
import { ModalShell } from './ModalShell'

interface AnticipateModalProps {
  transactionId: number | null
  defaultTargetMonth: string
  onClose: () => void
}

export function AnticipateModal({ transactionId, defaultTargetMonth, onClose }: AnticipateModalProps) {
  const qc = useQueryClient()
  const { data: tx } = useQuery({
    queryKey: ['transaction', transactionId],
    queryFn: () => api.getTransaction(transactionId!),
    enabled: transactionId !== null,
  })

  const [selectedIds, setSelectedIds] = useState<number[]>([])
  const [targetMonth, setTargetMonth] = useState(defaultTargetMonth)
  const [discountInput, setDiscountInput] = useState('')
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    setTargetMonth(defaultTargetMonth)
    setSelectedIds([])
    setError(null)
  }, [defaultTargetMonth, transactionId])

  const mut = useMutation({
    mutationFn: () =>
      api.anticipateInstallments(transactionId!, {
        installment_ids: selectedIds,
        target_month: targetMonth,
        discount_cents: parseBRLToCents(discountInput),
      }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['statement-detail'] })
      qc.invalidateQueries({ queryKey: ['statements'] })
      qc.invalidateQueries({ queryKey: ['transactions'] })
      qc.invalidateQueries({ queryKey: ['projection'] })
      qc.invalidateQueries({ queryKey: ['summary'] })
      qc.invalidateQueries({ queryKey: ['cards'] })
      setSelectedIds([])
      setDiscountInput('')
      onClose()
    },
    onError: (err: Error) => setError(err.message),
  })

  const open = transactionId !== null && Boolean(tx)
  const eligible = (tx?.installments ?? []).filter(
    (inst) => inst.status === 'open' && inst.statement_month > targetMonth,
  )

  const toggle = (id: number) => {
    setSelectedIds((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]))
  }

  const selectAll = () => setSelectedIds(eligible.map((e) => e.id))

  const selectedSum = eligible
    .filter((e) => selectedIds.includes(e.id))
    .reduce((acc, e) => acc + e.amount_cents, 0)
  const discountCents = parseBRLToCents(discountInput)
  const finalCents = Math.max(0, selectedSum - discountCents)

  return (
    <ModalShell
      open={open}
      onClose={onClose}
      title="Antecipar Parcelas"
      subtitle={tx ? `${tx.description} · ${tx.installment_count}x (${formatBRL(tx.total_amount_cents)})` : undefined}
      icon={<FastForward className="h-4 w-4 text-[#FBBF24] shrink-0" />}
    >
      <div className="p-5 space-y-4">
        {error && (
          <div
            role="alert"
            className="rounded-lg border border-rose-500/40 bg-rose-500/10 px-3 py-2 text-xs text-[#FB7185]"
          >
            {error}
          </div>
        )}

        <div className="grid grid-cols-2 gap-3">
          <div>
            <label htmlFor="ant-month" className="block text-xs text-[#9CA3AF] mb-1.5">
              Trazer para fatura
            </label>
            <input
              id="ant-month"
              type="month"
              value={targetMonth}
              onChange={(e) => {
                setTargetMonth(e.target.value)
                setSelectedIds([])
              }}
              className="w-full rounded-lg border border-[#242830] bg-[#181B20] px-3 py-2 text-sm text-[#F4F5F7]"
            />
          </div>
          <div>
            <label htmlFor="ant-disc" className="block text-xs text-[#9CA3AF] mb-1.5">
              Desconto obtido (R$)
            </label>
            <input
              id="ant-disc"
              type="text"
              value={discountInput}
              onChange={(e) => setDiscountInput(e.target.value)}
              placeholder="0,00"
              className="w-full rounded-lg border border-[#242830] bg-[#181B20] px-3 py-2 text-sm text-[#F4F5F7] placeholder-[#7C8492] tabular-nums"
            />
          </div>
        </div>

        <div className="space-y-2">
          <div className="flex items-center justify-between text-xs">
            <span className="text-[#9CA3AF]">Parcelas futuras disponíveis ({eligible.length})</span>
            {eligible.length > 0 && (
              <button
                type="button"
                onClick={selectAll}
                className="text-[#34D399] hover:text-emerald-300 font-medium cursor-pointer"
              >
                Selecionar todas
              </button>
            )}
          </div>

          {eligible.length === 0 ? (
            <div className="rounded-lg border border-[#242830] bg-[#181B20] p-4 text-center text-xs text-[#7C8492]">
              Nenhuma parcela futura em aberto após {formatYearMonth(targetMonth)}.
            </div>
          ) : (
            <div className="max-h-48 overflow-y-auto space-y-1.5 pr-1">
              {eligible.map((inst) => {
                const checked = selectedIds.includes(inst.id)
                return (
                  <label
                    key={inst.id}
                    className={`flex items-center justify-between rounded-lg border px-3 py-2 text-xs cursor-pointer transition ${
                      checked
                        ? 'border-amber-500/50 bg-amber-500/10 text-amber-100'
                        : 'border-[#242830] bg-[#181B20] text-[#D1D5DB] hover:border-[#343A46]'
                    }`}
                  >
                    <span className="flex items-center gap-2.5">
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={() => toggle(inst.id)}
                        className="rounded border-[#343A46] bg-[#121417]"
                      />
                      <span>
                        Parcela {inst.installment_number}/{inst.installment_total} ·{' '}
                        <span className="text-[#9CA3AF]">{formatYearMonth(inst.statement_month)}</span>
                      </span>
                    </span>
                    <span className="font-semibold tabular-nums">{formatBRL(inst.amount_cents)}</span>
                  </label>
                )
              })}
            </div>
          )}
        </div>

        {selectedIds.length > 0 && (
          <div className="rounded-lg border border-[#242830] bg-[#181B20] p-3 text-xs space-y-1">
            <div className="flex justify-between text-[#9CA3AF]">
              <span>Subtotal selecionado ({selectedIds.length} parcelas)</span>
              <span className="tabular-nums">{formatBRL(selectedSum)}</span>
            </div>
            {discountCents > 0 && (
              <div className="flex justify-between text-[#34D399]">
                <span>Desconto de antecipação</span>
                <span className="tabular-nums">- {formatBRL(discountCents)}</span>
              </div>
            )}
            <div className="flex justify-between font-semibold text-[#F4F5F7] pt-1.5 border-t border-[#242830]">
              <span>Total em {formatYearMonth(targetMonth)}</span>
              <span className="tabular-nums">{formatBRL(finalCents)}</span>
            </div>
          </div>
        )}

        <div className="flex justify-end gap-2 pt-3 border-t border-[#242830]">
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg border border-[#242830] bg-[#181B20] px-4 py-2 text-sm text-[#9CA3AF] hover:text-[#F4F5F7] transition cursor-pointer"
          >
            Cancelar
          </button>
          <button
            type="button"
            disabled={selectedIds.length === 0 || mut.isPending}
            onClick={() => mut.mutate()}
            className="rounded-lg bg-[#F59E0B] px-4 py-2 text-sm font-semibold text-[#111317] hover:bg-amber-400 disabled:opacity-40 transition cursor-pointer"
          >
            {mut.isPending ? 'Antecipando...' : 'Confirmar Antecipação'}
          </button>
        </div>
      </div>
    </ModalShell>
  )
}
