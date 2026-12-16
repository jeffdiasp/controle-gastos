import { useEffect, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { X, CalendarClock, Sparkles } from 'lucide-react'
import { api } from '../api/client'
import { formatBRL, formatYearMonth, parseBRLToCents, todayISO } from '../utils/format'
import type { TransactionPreviewOutput } from '../types/api'

interface NewTransactionModalProps {
  open: boolean
  onClose: () => void
  defaultCardId?: number
}

export function NewTransactionModal({ open, onClose, defaultCardId }: NewTransactionModalProps) {
  const qc = useQueryClient()
  const { data: cards = [] } = useQuery({ queryKey: ['cards'], queryFn: () => api.listCards(false) })
  const { data: categories = [] } = useQuery({ queryKey: ['categories'], queryFn: api.listCategories })

  const [cardId, setCardId] = useState<number>(defaultCardId ?? 0)
  const [description, setDescription] = useState('')
  const [purchaseDate, setPurchaseDate] = useState(todayISO())
  const [amountInput, setAmountInput] = useState('')
  const [installments, setInstallments] = useState(1)
  const [kind, setKind] = useState<'purchase' | 'refund'>('purchase')
  const [categoryId, setCategoryId] = useState<string>('')
  const [tagsInput, setTagsInput] = useState('')
  const [notes, setNotes] = useState('')
  const [preview, setPreview] = useState<TransactionPreviewOutput | null>(null)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    if (open) {
      if (defaultCardId) setCardId(defaultCardId)
      else if (cards.length > 0 && cardId === 0) setCardId(cards[0].id)
    }
  }, [open, cards, defaultCardId, cardId])

  useEffect(() => {
    if (!open || !cardId || !purchaseDate) return
    const cents = parseBRLToCents(amountInput)
    if (cents <= 0) {
      setPreview(null)
      return
    }
    const timer = setTimeout(() => {
      api
        .previewTransaction({
          card_id: cardId,
          description,
          purchase_date: purchaseDate,
          total_amount_cents: kind === 'refund' ? -cents : cents,
          installment_count: installments,
          kind,
        })
        .then((res) => {
          setPreview(res)
          if (!categoryId && res.suggested_category_id) {
            setCategoryId(String(res.suggested_category_id))
          }
        })
        .catch(() => setPreview(null))
    }, 220)
    return () => clearTimeout(timer)
  }, [open, cardId, purchaseDate, amountInput, installments, kind, description, categoryId])

  const createMut = useMutation({
    mutationFn: api.createTransaction,
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['transactions'] })
      qc.invalidateQueries({ queryKey: ['summary'] })
      qc.invalidateQueries({ queryKey: ['cards'] })
      qc.invalidateQueries({ queryKey: ['statements'] })
      qc.invalidateQueries({ queryKey: ['statement-detail'] })
      qc.invalidateQueries({ queryKey: ['projection'] })
      qc.invalidateQueries({ queryKey: ['by-category'] })
      setDescription('')
      setAmountInput('')
      setInstallments(1)
      setTagsInput('')
      setNotes('')
      setError(null)
      onClose()
    },
    onError: (err: Error) => setError(err.message),
  })

  if (!open) return null

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault()
    setError(null)
    const cents = parseBRLToCents(amountInput)
    if (!cardId) return setError('Cadastre e selecione um cartão primeiro.')
    if (!description.trim()) return setError('Informe o estabelecimento ou descrição.')
    if (cents <= 0) return setError('Informe um valor maior que zero.')

    const tags = tagsInput
      .split(/[,\s]+/)
      .map((t) => t.replace(/^#/, '').trim())
      .filter(Boolean)

    createMut.mutate({
      card_id: cardId,
      description: description.trim(),
      purchase_date: purchaseDate,
      total_amount_cents: kind === 'refund' ? -cents : cents,
      installment_count: installments,
      kind,
      category_id: categoryId ? Number(categoryId) : null,
      tags,
      notes: notes.trim(),
    })
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 backdrop-blur-sm p-4">
      <div className="w-full max-w-2xl rounded-2xl border border-slate-800 bg-slate-900 shadow-2xl overflow-hidden">
        <div className="flex items-center justify-between border-b border-slate-800 px-6 py-4">
          <h2 className="text-lg font-semibold text-slate-100">Novo Lançamento no Cartão</h2>
          <button
            onClick={onClose}
            className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-800 hover:text-slate-100"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-6 space-y-4 max-h-[82vh] overflow-y-auto">
          {error && (
            <div className="rounded-xl border border-rose-500/40 bg-rose-500/10 px-4 py-2.5 text-sm text-rose-300">
              {error}
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-medium text-slate-400 mb-1.5">Cartão</label>
              <select
                value={cardId}
                onChange={(e) => setCardId(Number(e.target.value))}
                className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-slate-100 focus:border-indigo-500 focus:outline-none"
              >
                {cards.length === 0 && <option value={0}>Nenhum cartão cadastrado</option>}
                {cards.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name} (fecha dia {c.closing_day})
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-400 mb-1.5">Tipo</label>
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => setKind('purchase')}
                  className={`rounded-xl border px-3 py-2 text-sm font-medium transition ${
                    kind === 'purchase'
                      ? 'border-indigo-500 bg-indigo-500/20 text-indigo-200'
                      : 'border-slate-700 bg-slate-950 text-slate-400 hover:text-slate-200'
                  }`}
                >
                  Compra
                </button>
                <button
                  type="button"
                  onClick={() => setKind('refund')}
                  className={`rounded-xl border px-3 py-2 text-sm font-medium transition ${
                    kind === 'refund'
                      ? 'border-emerald-500 bg-emerald-500/20 text-emerald-200'
                      : 'border-slate-700 bg-slate-950 text-slate-400 hover:text-slate-200'
                  }`}
                >
                  Estorno / Crédito
                </button>
              </div>
            </div>
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-400 mb-1.5">Estabelecimento / Descrição</label>
            <input
              type="text"
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Ex: Amazon Brasil, iFood, Supermercado..."
              className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3.5 py-2 text-sm text-slate-100 placeholder-slate-500 focus:border-indigo-500 focus:outline-none"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div>
              <label className="block text-xs font-medium text-slate-400 mb-1.5">Data da Compra</label>
              <input
                type="date"
                value={purchaseDate}
                onChange={(e) => setPurchaseDate(e.target.value)}
                className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-slate-100 focus:border-indigo-500 focus:outline-none"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-400 mb-1.5">Valor Total (R$)</label>
              <input
                type="text"
                value={amountInput}
                onChange={(e) => setAmountInput(e.target.value)}
                placeholder="1.200,00"
                className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-slate-100 tabular-nums placeholder-slate-500 focus:border-indigo-500 focus:outline-none"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-400 mb-1.5">Parcelas</label>
              <select
                value={installments}
                onChange={(e) => setInstallments(Number(e.target.value))}
                className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-slate-100 focus:border-indigo-500 focus:outline-none"
              >
                {Array.from({ length: 24 }, (_, i) => i + 1).map((n) => (
                  <option key={n} value={n}>
                    {n === 1 ? 'À vista (1x)' : `${n}x`}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-medium text-slate-400 mb-1.5">Categoria</label>
              <select
                value={categoryId}
                onChange={(e) => setCategoryId(e.target.value)}
                className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-slate-100 focus:border-indigo-500 focus:outline-none"
              >
                <option value="">Automática / Sem categoria</option>
                {categories.map((cat) => (
                  <option key={cat.id} value={cat.id}>
                    {cat.name}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-400 mb-1.5">Tags livres</label>
              <input
                type="text"
                value={tagsInput}
                onChange={(e) => setTagsInput(e.target.value)}
                placeholder="#viagem-sp, #reembolsavel"
                className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-slate-100 placeholder-slate-500 focus:border-indigo-500 focus:outline-none"
              />
            </div>
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-400 mb-1.5">Observações (opcional)</label>
            <input
              type="text"
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="Detalhes adicionais..."
              className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-slate-100 placeholder-slate-500 focus:border-indigo-500 focus:outline-none"
            />
          </div>

          {preview && (
            <div className="rounded-xl border border-indigo-500/30 bg-indigo-500/10 p-4 space-y-2.5">
              <div className="flex items-center justify-between text-xs">
                <span className="inline-flex items-center gap-1.5 font-medium text-indigo-200">
                  <CalendarClock className="h-4 w-4 text-indigo-400" />
                  1ª parcela entra automaticamente na fatura de{' '}
                  <strong className="text-white">{formatYearMonth(preview.first_statement_month)}</strong>
                </span>
                {preview.suggested_category_id && (
                  <span className="inline-flex items-center gap-1 text-emerald-300">
                    <Sparkles className="h-3.5 w-3.5" />
                    Regra aplicada
                  </span>
                )}
              </div>
              {preview.installments.length > 1 && (
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5 pt-1 max-h-28 overflow-y-auto">
                  {preview.installments.map((sp) => (
                    <div
                      key={sp.Number}
                      className="rounded-lg bg-slate-950/70 border border-slate-800 px-2.5 py-1.5 text-[11px] flex items-center justify-between"
                    >
                      <span className="text-slate-400">
                        {sp.Number}/{sp.Total} · {formatYearMonth(sp.StatementMonth)}
                      </span>
                      <span className="font-medium text-slate-100 tabular-nums">
                        {formatBRL(sp.AmountCents)}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          <div className="flex items-center justify-end gap-3 pt-2 border-t border-slate-800">
            <button
              type="button"
              onClick={onClose}
              className="rounded-xl border border-slate-700 px-4 py-2 text-sm text-slate-300 hover:bg-slate-800"
            >
              Cancelar
            </button>
            <button
              type="submit"
              disabled={createMut.isPending}
              className="rounded-xl bg-indigo-600 px-5 py-2 text-sm font-medium text-white hover:bg-indigo-500 disabled:opacity-50"
            >
              {createMut.isPending ? 'Salvando...' : 'Salvar Lançamento'}
            </button>
          </div>
        </form>
      </div>
    </div>
  )
}
