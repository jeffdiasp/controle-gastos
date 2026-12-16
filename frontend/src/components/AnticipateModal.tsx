import { useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { FastForward, X } from 'lucide-react'
import { api } from '../api/client'
import { formatBRL, formatYearMonth, parseBRLToCents } from '../utils/format'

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

  if (transactionId === null || !tx) return null

  const eligible = (tx.installments ?? []).filter(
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
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 backdrop-blur-sm p-4">
      <div className="w-full max-w-lg rounded-2xl border border-slate-800 bg-slate-900 shadow-2xl overflow-hidden">
        <div className="flex items-center justify-between border-b border-slate-800 px-6 py-4">
          <div className="flex items-center gap-2">
            <FastForward className="h-5 w-5 text-amber-400" />
            <h2 className="text-base font-semibold text-slate-100">Antecipar Parcelas</h2>
          </div>
          <button onClick={onClose} className="rounded-lg p-1 text-slate-400 hover:bg-slate-800">
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="p-6 space-y-4">
          <div>
            <div className="text-sm font-medium text-slate-100">{tx.description}</div>
            <div className="text-xs text-slate-400">
              {tx.installment_count}x · Total original {formatBRL(tx.total_amount_cents)}
            </div>
          </div>

          {error && (
            <div className="rounded-xl border border-rose-500/40 bg-rose-500/10 px-3 py-2 text-xs text-rose-300">
              {error}
            </div>
          )}

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs text-slate-400 mb-1">Trazer para fatura</label>
              <input
                type="month"
                value={targetMonth}
                onChange={(e) => {
                  setTargetMonth(e.target.value)
                  setSelectedIds([])
                }}
                className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-slate-100"
              />
            </div>
            <div>
              <label className="block text-xs text-slate-400 mb-1">Desconto obtido (R$)</label>
              <input
                type="text"
                value={discountInput}
                onChange={(e) => setDiscountInput(e.target.value)}
                placeholder="0,00"
                className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-slate-100 tabular-nums"
              />
            </div>
          </div>

          <div className="space-y-2">
            <div className="flex items-center justify-between text-xs">
              <span className="text-slate-400">Parcelas futuras disponíveis ({eligible.length})</span>
              {eligible.length > 0 && (
                <button
                  type="button"
                  onClick={selectAll}
                  className="text-indigo-400 hover:text-indigo-300 font-medium"
                >
                  Selecionar todas
                </button>
              )}
            </div>

            {eligible.length === 0 ? (
              <div className="rounded-xl border border-slate-800 bg-slate-950/60 p-4 text-center text-xs text-slate-500">
                Nenhuma parcela futura em aberto após {formatYearMonth(targetMonth)}.
              </div>
            ) : (
              <div className="max-h-48 overflow-y-auto space-y-1.5 pr-1">
                {eligible.map((inst) => {
                  const checked = selectedIds.includes(inst.id)
                  return (
                    <label
                      key={inst.id}
                      className={`flex items-center justify-between rounded-xl border px-3 py-2 text-xs cursor-pointer transition ${
                        checked
                          ? 'border-amber-500/60 bg-amber-500/10 text-amber-100'
                          : 'border-slate-800 bg-slate-950/70 text-slate-300 hover:border-slate-700'
                      }`}
                    >
                      <span className="flex items-center gap-2.5">
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() => toggle(inst.id)}
                          className="rounded border-slate-600 bg-slate-900 text-amber-500"
                        />
                        <span>
                          Parcela {inst.installment_number}/{inst.installment_total} ·{' '}
                          <span className="text-slate-400">{formatYearMonth(inst.statement_month)}</span>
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
            <div className="rounded-xl border border-slate-800 bg-slate-950 p-3 text-xs space-y-1">
              <div className="flex justify-between text-slate-400">
                <span>Subtotal selecionado ({selectedIds.length} parcelas)</span>
                <span className="tabular-nums">{formatBRL(selectedSum)}</span>
              </div>
              {discountCents > 0 && (
                <div className="flex justify-between text-emerald-400">
                  <span>Desconto de antecipação</span>
                  <span className="tabular-nums">- {formatBRL(discountCents)}</span>
                </div>
              )}
              <div className="flex justify-between font-semibold text-slate-100 pt-1 border-t border-slate-800">
                <span>Total em {formatYearMonth(targetMonth)}</span>
                <span className="tabular-nums">{formatBRL(finalCents)}</span>
              </div>
            </div>
          )}

          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={onClose}
              className="rounded-xl border border-slate-700 px-4 py-2 text-sm text-slate-300 hover:bg-slate-800"
            >
              Cancelar
            </button>
            <button
              type="button"
              disabled={selectedIds.length === 0 || mut.isPending}
              onClick={() => mut.mutate()}
              className="rounded-xl bg-amber-500 px-4 py-2 text-sm font-semibold text-slate-950 hover:bg-amber-400 disabled:opacity-40"
            >
              {mut.isPending ? 'Antecipando...' : 'Confirmar Antecipação'}
            </button>
          </div>
        </div>
      </div>
    </div>
  )
}
