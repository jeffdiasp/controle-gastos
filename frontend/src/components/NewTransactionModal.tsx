import { useEffect, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { CalendarClock, Check } from 'lucide-react'
import { api } from '../api/client'
import { formatBRL, formatYearMonth, parseBRLToCents, todayISO } from '../utils/format'
import type { TransactionPreviewOutput } from '../types/api'
import { ModalShell } from './ModalShell'

interface NewTransactionModalProps {
  open: boolean
  onClose: () => void
  defaultCardId?: number
}

const INPUT_CLASS =
  'w-full rounded-lg border border-[#242830] bg-[#181B20] px-3 py-2 text-sm text-[#F4F5F7] placeholder-[#7C8492] hover:border-[#343A46] focus:border-[#10B981] focus:outline-none transition'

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
      setError(null)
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
    <ModalShell
      open={open}
      onClose={onClose}
      title="Novo Lançamento no Cartão"
      subtitle="Alocação automática na fatura pelo dia de fechamento."
      maxWidthClass="max-w-2xl"
    >
      <form onSubmit={handleSubmit} className="p-5 space-y-4 max-h-[82vh] overflow-y-auto">
        {error && (
          <div
            role="alert"
            className="rounded-lg border border-rose-500/40 bg-rose-500/10 px-3.5 py-2.5 text-xs text-[#FB7185]"
          >
            {error}
          </div>
        )}

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div>
            <label htmlFor="ntx-card" className="block text-xs font-medium text-[#9CA3AF] mb-1.5">
              Cartão
            </label>
            <select
              id="ntx-card"
              value={cardId}
              onChange={(e) => setCardId(Number(e.target.value))}
              className={INPUT_CLASS}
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
            <span className="block text-xs font-medium text-[#9CA3AF] mb-1.5">Tipo</span>
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => setKind('purchase')}
                className={`rounded-lg border px-3 py-2 text-sm font-medium transition cursor-pointer ${
                  kind === 'purchase'
                    ? 'border-[#10B981] bg-emerald-500/12 text-[#34D399]'
                    : 'border-[#242830] bg-[#181B20] text-[#9CA3AF] hover:text-[#F4F5F7]'
                }`}
              >
                Compra
              </button>
              <button
                type="button"
                onClick={() => setKind('refund')}
                className={`rounded-lg border px-3 py-2 text-sm font-medium transition cursor-pointer ${
                  kind === 'refund'
                    ? 'border-[#10B981] bg-emerald-500/12 text-[#34D399]'
                    : 'border-[#242830] bg-[#181B20] text-[#9CA3AF] hover:text-[#F4F5F7]'
                }`}
              >
                Estorno / Crédito
              </button>
            </div>
          </div>
        </div>

        <div>
          <label htmlFor="ntx-desc" className="block text-xs font-medium text-[#9CA3AF] mb-1.5">
            Estabelecimento / Descrição
          </label>
          <input
            id="ntx-desc"
            type="text"
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            placeholder="Ex: Amazon Brasil, iFood, Supermercado..."
            className={INPUT_CLASS}
          />
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
          <div>
            <label htmlFor="ntx-date" className="block text-xs font-medium text-[#9CA3AF] mb-1.5">
              Data da Compra
            </label>
            <input
              id="ntx-date"
              type="date"
              value={purchaseDate}
              onChange={(e) => setPurchaseDate(e.target.value)}
              className={INPUT_CLASS}
            />
          </div>

          <div>
            <label htmlFor="ntx-amount" className="block text-xs font-medium text-[#9CA3AF] mb-1.5">
              Valor Total (R$)
            </label>
            <input
              id="ntx-amount"
              type="text"
              value={amountInput}
              onChange={(e) => setAmountInput(e.target.value)}
              placeholder="1.200,00"
              className={`${INPUT_CLASS} tabular-nums`}
            />
          </div>

          <div>
            <label htmlFor="ntx-inst" className="block text-xs font-medium text-[#9CA3AF] mb-1.5">
              Parcelas
            </label>
            <select
              id="ntx-inst"
              value={installments}
              onChange={(e) => setInstallments(Number(e.target.value))}
              className={INPUT_CLASS}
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
            <label htmlFor="ntx-cat" className="block text-xs font-medium text-[#9CA3AF] mb-1.5">
              Categoria
            </label>
            <select
              id="ntx-cat"
              value={categoryId}
              onChange={(e) => setCategoryId(e.target.value)}
              className={INPUT_CLASS}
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
            <label htmlFor="ntx-tags" className="block text-xs font-medium text-[#9CA3AF] mb-1.5">
              Tags livres
            </label>
            <input
              id="ntx-tags"
              type="text"
              value={tagsInput}
              onChange={(e) => setTagsInput(e.target.value)}
              placeholder="#viagem-sp, #reembolsavel"
              className={INPUT_CLASS}
            />
          </div>
        </div>

        <div>
          <label htmlFor="ntx-notes" className="block text-xs font-medium text-[#9CA3AF] mb-1.5">
            Observações (opcional)
          </label>
          <input
            id="ntx-notes"
            type="text"
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            placeholder="Detalhes adicionais..."
            className={INPUT_CLASS}
          />
        </div>

        {preview && (
          <div className="rounded-lg border border-emerald-500/30 bg-emerald-500/8 p-3.5 space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
              <span className="inline-flex items-center gap-1.5 font-medium text-[#D1FAE5]">
                <CalendarClock className="h-4 w-4 text-[#34D399]" />
                1ª parcela entra automaticamente na fatura de{' '}
                <strong className="text-[#F4F5F7]">{formatYearMonth(preview.first_statement_month)}</strong>
              </span>
              {preview.suggested_category_id && (
                <span className="inline-flex items-center gap-1 text-[#34D399] font-medium">
                  <Check className="h-3.5 w-3.5" />
                  Regra aplicada
                </span>
              )}
            </div>
            {preview.installments.length > 1 && (
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5 pt-1 max-h-28 overflow-y-auto">
                {preview.installments.map((sp) => (
                  <div
                    key={sp.Number}
                    className="rounded-md bg-[#121417] border border-[#242830] px-2.5 py-1.5 text-[11px] flex items-center justify-between gap-2"
                  >
                    <span className="text-[#9CA3AF] whitespace-nowrap">
                      {sp.Number}/{sp.Total} · {formatYearMonth(sp.StatementMonth)}
                    </span>
                    <span className="font-medium text-[#F4F5F7] tabular-nums whitespace-nowrap">
                      {formatBRL(sp.AmountCents)}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        <div className="flex items-center justify-end gap-2.5 pt-3 border-t border-[#242830]">
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg border border-[#242830] bg-[#181B20] px-4 py-2 text-sm text-[#9CA3AF] hover:border-[#343A46] hover:text-[#F4F5F7] transition cursor-pointer"
          >
            Cancelar
          </button>
          <button
            type="submit"
            disabled={createMut.isPending}
            className="rounded-lg bg-[#10B981] px-5 py-2 text-sm font-semibold text-[#04130D] hover:bg-[#059669] disabled:opacity-50 transition cursor-pointer"
          >
            {createMut.isPending ? 'Salvando...' : 'Salvar Lançamento'}
          </button>
        </div>
      </form>
    </ModalShell>
  )
}
