import { useEffect, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useSearchParams } from 'react-router-dom'
import {
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Edit3,
  FastForward,
  RotateCcw,
  X,
  Zap,
} from 'lucide-react'
import { api } from '../api/client'
import { AnticipateModal } from '../components/AnticipateModal'
import { ModalShell } from '../components/ModalShell'
import {
  currentYearMonth,
  formatBRL,
  formatDateBR,
  formatYearMonth,
  parseBRLToCents,
  shiftYearMonth,
} from '../utils/format'
import type { Installment } from '../types/api'

export function StatementsPage() {
  const qc = useQueryClient()
  const [searchParams, setSearchParams] = useSearchParams()

  const initialMonth = searchParams.get('month') || currentYearMonth()
  const initialCard = Number(searchParams.get('card') || 0)

  const [month, setMonth] = useState(initialMonth)
  const [cardId, setCardId] = useState<number>(initialCard)
  const [anticipateTxId, setAnticipateTxId] = useState<number | null>(null)
  const [editingInst, setEditingInst] = useState<Installment | null>(null)
  const [editAmt, setEditAmt] = useState('')
  const [editStatus, setEditStatus] = useState<string>('open')
  const [editNotes, setEditNotes] = useState('')
  const [toast, setToast] = useState<string | null>(null)

  const { data: cards = [] } = useQuery({ queryKey: ['cards'], queryFn: () => api.listCards(false) })
  const { data: categories = [] } = useQuery({ queryKey: ['categories'], queryFn: api.listCategories })

  useEffect(() => {
    if (cards.length > 0 && !cards.some((c) => c.id === cardId)) {
      setCardId(cards[0].id)
    }
  }, [cards, cardId])

  useEffect(() => {
    if (cardId) {
      setSearchParams({ card: String(cardId), month }, { replace: true })
    }
  }, [cardId, month, setSearchParams])

  const { data: detail, isLoading } = useQuery({
    queryKey: ['statement-detail', cardId, month],
    queryFn: () => api.getStatementDetail(cardId, month),
    enabled: cardId > 0,
  })

  const statusMut = useMutation({
    mutationFn: (newStatus: 'open' | 'closed' | 'paid') =>
      api.updateStatementStatus(cardId, month, newStatus, detail?.statement.total_cents ?? 0),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['statement-detail'] })
      qc.invalidateQueries({ queryKey: ['summary'] })
      qc.invalidateQueries({ queryKey: ['cards'] })
    },
  })

  const catMut = useMutation({
    mutationFn: ({ txId, categoryId }: { txId: number; categoryId: number | null }) =>
      api.updateTransaction(txId, {
        category_id: categoryId,
        clear_category: categoryId === null,
      }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['statement-detail'] })
      qc.invalidateQueries({ queryKey: ['by-category'] })
      qc.invalidateQueries({ queryKey: ['transactions'] })
    },
  })

  const quickRuleMut = useMutation({
    mutationFn: ({ desc, categoryId }: { desc: string; categoryId: number }) =>
      api.createRule({
        name: `Regra: ${desc}`,
        pattern: desc,
        match_type: 'contains',
        category_id: categoryId,
        default_tags: [],
        priority: 50,
      }),
    onSuccess: (rule) => {
      qc.invalidateQueries({ queryKey: ['rules'] })
      setToast(`Regra automática criada para "${rule.pattern}".`)
      setTimeout(() => setToast(null), 3500)
    },
  })

  const instMut = useMutation({
    mutationFn: () =>
      api.updateInstallment(editingInst!.id, {
        amount_cents: parseBRLToCents(editAmt),
        status: editStatus,
        notes: editNotes,
      }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['statement-detail'] })
      qc.invalidateQueries({ queryKey: ['summary'] })
      qc.invalidateQueries({ queryKey: ['cards'] })
      qc.invalidateQueries({ queryKey: ['projection'] })
      setEditingInst(null)
    },
  })

  const openEditInstallment = (inst: Installment) => {
    setEditingInst(inst)
    setEditAmt((inst.amount_cents / 100).toFixed(2).replace('.', ','))
    setEditStatus(inst.status)
    setEditNotes(inst.notes || '')
  }

  return (
    <div className="space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-bold tracking-tight text-[#F4F5F7]">Faturas</h1>
          <p className="text-xs sm:text-sm text-[#9CA3AF] mt-0.5">
            Consulte cada ciclo, categorize inline, antecipe parcelas ou registre estornos.
          </p>
        </div>

        <div className="flex items-center gap-1.5 self-start sm:self-auto">
          <button
            type="button"
            aria-label="Mês anterior"
            onClick={() => setMonth((m) => shiftYearMonth(m, -1))}
            className="h-9 w-9 inline-flex items-center justify-center rounded-lg border border-[#242830] bg-[#121417] text-[#9CA3AF] hover:border-[#343A46] hover:text-[#F4F5F7] transition cursor-pointer"
          >
            <ChevronLeft className="h-4 w-4" />
          </button>
          <div className="min-w-[120px] text-center rounded-lg border border-[#242830] bg-[#121417] px-3.5 py-2 text-xs font-semibold text-[#F4F5F7]">
            {formatYearMonth(month)}
          </div>
          <button
            type="button"
            aria-label="Próximo mês"
            onClick={() => setMonth((m) => shiftYearMonth(m, 1))}
            className="h-9 w-9 inline-flex items-center justify-center rounded-lg border border-[#242830] bg-[#121417] text-[#9CA3AF] hover:border-[#343A46] hover:text-[#F4F5F7] transition cursor-pointer"
          >
            <ChevronRight className="h-4 w-4" />
          </button>
        </div>
      </div>

      {toast && (
        <div
          role="status"
          className="rounded-lg border border-emerald-500/35 bg-emerald-500/12 px-4 py-2.5 text-xs text-[#D1FAE5] flex items-center justify-between gap-2"
        >
          <span>{toast}</span>
          <button
            type="button"
            aria-label="Fechar aviso"
            onClick={() => setToast(null)}
            className="text-[#34D399] hover:text-white cursor-pointer"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      )}

      {/* Card selector */}
      {cards.length > 0 && (
        <div className="flex flex-wrap gap-2">
          {cards.map((c) => (
            <button
              key={c.id}
              type="button"
              onClick={() => setCardId(c.id)}
              className={`inline-flex items-center gap-2 rounded-lg border px-3.5 py-2 text-xs font-medium transition cursor-pointer ${
                cardId === c.id
                  ? 'border-[#10B981] bg-[#181B20] text-[#F4F5F7]'
                  : 'border-[#242830] bg-[#121417] text-[#9CA3AF] hover:border-[#343A46] hover:text-[#F4F5F7]'
              }`}
            >
              <span className="h-2 w-2 rounded-full shrink-0" style={{ backgroundColor: c.color }} />
              {c.name}
            </button>
          ))}
        </div>
      )}

      {cards.length === 0 ? (
        <div className="rounded-xl border border-[#242830] bg-[#121417] p-8 text-center text-sm text-[#9CA3AF]">
          Cadastre um cartão na aba <strong className="text-[#F4F5F7]">Cartões</strong> para visualizar suas faturas.
        </div>
      ) : isLoading || !detail ? (
        <div className="py-12 text-center text-sm text-[#9CA3AF]">Carregando fatura...</div>
      ) : (
        <>
          {/* Statement summary bar */}
          <div className="rounded-xl border border-[#242830] bg-[#121417] p-5 flex flex-col md:flex-row md:items-center justify-between gap-4">
            <div className="space-y-1">
              <div className="flex flex-wrap items-center gap-2.5">
                <h2 className="font-display text-lg font-bold text-[#F4F5F7]">
                  {detail.statement.card_name} · {formatYearMonth(detail.statement.statement_month)}
                </h2>
                <span
                  className={`rounded-md px-2 py-0.5 text-[11px] font-medium border ${
                    detail.statement.status === 'paid'
                      ? 'bg-emerald-500/12 text-[#34D399] border-emerald-500/30'
                      : detail.statement.status === 'closed'
                        ? 'bg-amber-500/12 text-[#FBBF24] border-amber-500/30'
                        : 'bg-[#181B20] text-[#D1D5DB] border-[#343A46]'
                  }`}
                >
                  {detail.statement.status === 'paid'
                    ? 'Paga'
                    : detail.statement.status === 'closed'
                      ? 'Fechada'
                      : 'Aberta'}
                </span>
              </div>
              <div className="text-xs text-[#9CA3AF]">
                Fechamento:{' '}
                <strong className="text-[#F4F5F7] tabular-nums">
                  {formatDateBR(detail.statement.closing_date)}
                </strong>{' '}
                · Vencimento:{' '}
                <strong className="text-[#F4F5F7] tabular-nums">
                  {formatDateBR(detail.statement.due_date)}
                </strong>{' '}
                · {detail.statement.item_count} lançamentos
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between md:justify-end gap-4 pt-3 md:pt-0 border-t md:border-t-0 border-[#242830]">
              <div className="md:text-right">
                <div className="text-[11px] uppercase tracking-wider text-[#7C8492]">Total da Fatura</div>
                <div className="font-display text-2xl font-bold text-[#F4F5F7] tabular-nums whitespace-nowrap">
                  {formatBRL(detail.statement.total_cents)}
                </div>
              </div>

              {detail.statement.status !== 'paid' ? (
                <button
                  type="button"
                  onClick={() => statusMut.mutate('paid')}
                  disabled={statusMut.isPending}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-[#10B981] px-4 py-2 text-xs font-semibold text-[#04130D] hover:bg-[#059669] disabled:opacity-50 transition cursor-pointer whitespace-nowrap shrink-0"
                >
                  <CheckCircle2 className="h-4 w-4" />
                  Marcar como Paga
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => statusMut.mutate('open')}
                  disabled={statusMut.isPending}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-[#242830] bg-[#181B20] px-4 py-2 text-xs font-medium text-[#D1D5DB] hover:border-[#343A46] hover:text-[#F4F5F7] transition cursor-pointer whitespace-nowrap shrink-0"
                >
                  <RotateCcw className="h-3.5 w-3.5" />
                  Reabrir Fatura
                </button>
              )}
            </div>
          </div>

          {/* Items container */}
          <div className="rounded-xl border border-[#242830] bg-[#121417] overflow-hidden">
            {detail.installments.length === 0 ? (
              <div className="p-10 text-center text-sm text-[#7C8492]">
                Nenhum lançamento nesta fatura. Use <strong className="text-[#D1D5DB]">Novo Lançamento</strong> ou{' '}
                <strong className="text-[#D1D5DB]">Importar Extrato</strong>.
              </div>
            ) : (
              <>
                {/* Mobile stacked ledger (< md) */}
                <div className="md:hidden divide-y divide-[#1E222A]">
                  {detail.installments.map((inst) => (
                    <div
                      key={inst.id}
                      className={`p-4 space-y-3 ${inst.status === 'refunded' ? 'opacity-50 line-through' : ''}`}
                    >
                      <div className="flex items-start justify-between gap-3">
                        <div className="min-w-0">
                          <div className="text-sm font-medium text-[#F4F5F7] truncate">
                            {inst.description}
                          </div>
                          <div className="mt-1 flex flex-wrap items-center gap-1.5 text-[11px] text-[#9CA3AF]">
                            <span className="tabular-nums">{formatDateBR(inst.purchase_date || '')}</span>
                            <span>·</span>
                            {inst.installment_total > 1 ? (
                              <span className="rounded-md bg-amber-500/12 border border-amber-500/25 px-1.5 py-0.5 text-[10px] font-medium text-[#FBBF24] tabular-nums">
                                {inst.installment_number}/{inst.installment_total}
                              </span>
                            ) : (
                              <span>À vista</span>
                            )}
                            {inst.status === 'anticipated' && (
                              <span className="rounded-md bg-amber-500/12 px-1.5 py-0.5 text-[10px] text-[#FBBF24]">
                                Antecipada
                              </span>
                            )}
                            {inst.status === 'refunded' && (
                              <span className="rounded-md bg-rose-500/12 px-1.5 py-0.5 text-[10px] text-[#FB7185]">
                                Estornada
                              </span>
                            )}
                          </div>
                        </div>
                        <div
                          className={`text-sm font-semibold tabular-nums whitespace-nowrap shrink-0 ${
                            inst.amount_cents < 0 ? 'text-[#34D399]' : 'text-[#F4F5F7]'
                          }`}
                        >
                          {formatBRL(inst.amount_cents)}
                        </div>
                      </div>

                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <select
                          aria-label={`Categoria de ${inst.description}`}
                          value={inst.category_id ?? ''}
                          onChange={(e) =>
                            catMut.mutate({
                              txId: inst.transaction_id,
                              categoryId: e.target.value ? Number(e.target.value) : null,
                            })
                          }
                          className="flex-1 min-w-[140px] rounded-lg border border-[#242830] bg-[#181B20] px-2.5 py-1.5 text-xs text-[#F4F5F7]"
                        >
                          <option value="">Sem categoria</option>
                          {categories.map((cat) => (
                            <option key={cat.id} value={cat.id}>
                              {cat.name}
                            </option>
                          ))}
                        </select>

                        <div className="flex items-center gap-1.5">
                          {inst.installment_total > 1 && inst.status !== 'refunded' && (
                            <button
                              type="button"
                              onClick={() => setAnticipateTxId(inst.transaction_id)}
                              className="h-8 rounded-lg border border-amber-500/30 bg-amber-500/10 px-2.5 text-xs font-medium text-[#FBBF24] hover:bg-amber-500/20 inline-flex items-center gap-1 cursor-pointer"
                            >
                              <FastForward className="h-3.5 w-3.5" />
                              Antecipar
                            </button>
                          )}
                          <button
                            type="button"
                            aria-label={`Editar parcela ${inst.description}`}
                            onClick={() => openEditInstallment(inst)}
                            className="h-8 w-8 inline-flex items-center justify-center rounded-lg border border-[#242830] bg-[#181B20] text-[#9CA3AF] hover:text-[#F4F5F7] cursor-pointer"
                          >
                            <Edit3 className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      </div>
                    </div>
                  ))}
                </div>

                {/* Desktop dense ledger table (md+) */}
                <div className="hidden md:block overflow-x-auto">
                  <table className="w-full text-left text-sm">
                    <thead className="border-b border-[#242830] bg-[#0E1013] text-[11px] uppercase tracking-wider text-[#7C8492]">
                      <tr>
                        <th className="px-4 py-3 font-semibold">Data</th>
                        <th className="px-4 py-3 font-semibold">Estabelecimento</th>
                        <th className="px-4 py-3 font-semibold">Parcela</th>
                        <th className="px-4 py-3 font-semibold">Categoria</th>
                        <th className="px-4 py-3 font-semibold text-right">Valor</th>
                        <th className="px-4 py-3 font-semibold text-right">Ações</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#1E222A]">
                      {detail.installments.map((inst) => (
                        <tr
                          key={inst.id}
                          className={`hover:bg-[#181B20]/70 transition ${
                            inst.status === 'refunded' ? 'opacity-50 line-through' : ''
                          }`}
                        >
                          <td className="px-4 py-3 text-xs text-[#9CA3AF] whitespace-nowrap tabular-nums">
                            {formatDateBR(inst.purchase_date || '')}
                          </td>
                          <td className="px-4 py-3">
                            <div className="font-medium text-[#F4F5F7] text-[13px]">{inst.description}</div>
                            {(inst.status === 'anticipated' ||
                              inst.status === 'refunded' ||
                              (inst.tags && inst.tags.length > 0)) && (
                              <div className="flex flex-wrap items-center gap-1.5 mt-1">
                                {inst.status === 'anticipated' && (
                                  <span className="rounded-md bg-amber-500/12 border border-amber-500/25 px-1.5 py-0.5 text-[10px] text-[#FBBF24]">
                                    Antecipada (orig. {formatYearMonth(inst.original_statement_month)})
                                  </span>
                                )}
                                {inst.status === 'refunded' && (
                                  <span className="rounded-md bg-rose-500/12 border border-rose-500/25 px-1.5 py-0.5 text-[10px] text-[#FB7185]">
                                    Estornada
                                  </span>
                                )}
                                {(inst.tags ?? []).map((tg) => (
                                  <span
                                    key={tg.id}
                                    className="rounded-md bg-[#181B20] border border-[#242830] px-1.5 py-0.5 text-[10px] text-[#9CA3AF]"
                                  >
                                    #{tg.name}
                                  </span>
                                ))}
                              </div>
                            )}
                          </td>
                          <td className="px-4 py-3 whitespace-nowrap">
                            {inst.installment_total > 1 ? (
                              <span className="rounded-md bg-amber-500/12 border border-amber-500/25 px-2 py-0.5 text-xs font-medium text-[#FBBF24] tabular-nums">
                                {inst.installment_number}/{inst.installment_total}
                              </span>
                            ) : (
                              <span className="text-xs text-[#7C8492]">À vista</span>
                            )}
                          </td>
                          <td className="px-4 py-3">
                            <div className="flex items-center gap-1.5">
                              <select
                                aria-label={`Categoria de ${inst.description}`}
                                value={inst.category_id ?? ''}
                                onChange={(e) =>
                                  catMut.mutate({
                                    txId: inst.transaction_id,
                                    categoryId: e.target.value ? Number(e.target.value) : null,
                                  })
                                }
                                className="w-40 rounded-lg border border-[#242830] bg-[#181B20] px-2.5 py-1.5 text-xs text-[#F4F5F7] hover:border-[#343A46] focus:border-[#10B981] focus:outline-none"
                              >
                                <option value="">Sem categoria</option>
                                {categories.map((cat) => (
                                  <option key={cat.id} value={cat.id}>
                                    {cat.name}
                                  </option>
                                ))}
                              </select>
                              {inst.category_id && inst.description && (
                                <button
                                  type="button"
                                  aria-label={`Criar regra automática para ${inst.description}`}
                                  title="Criar regra automática para este estabelecimento"
                                  onClick={() =>
                                    quickRuleMut.mutate({
                                      desc: inst.description!,
                                      categoryId: inst.category_id!,
                                    })
                                  }
                                  className="h-7 w-7 inline-flex items-center justify-center rounded-lg border border-[#242830] bg-[#181B20] text-[#9CA3AF] hover:border-[#10B981] hover:text-[#34D399] transition cursor-pointer"
                                >
                                  <Zap className="h-3.5 w-3.5" />
                                </button>
                              )}
                            </div>
                          </td>
                          <td
                            className={`px-4 py-3 text-right text-[13px] font-semibold whitespace-nowrap tabular-nums ${
                              inst.amount_cents < 0 ? 'text-[#34D399]' : 'text-[#F4F5F7]'
                            }`}
                          >
                            {formatBRL(inst.amount_cents)}
                          </td>
                          <td className="px-4 py-3 text-right whitespace-nowrap">
                            <div className="inline-flex items-center gap-1.5">
                              {inst.installment_total > 1 && inst.status !== 'refunded' && (
                                <button
                                  type="button"
                                  title="Antecipar parcelas futuras desta compra"
                                  onClick={() => setAnticipateTxId(inst.transaction_id)}
                                  className="h-7 rounded-lg border border-amber-500/30 bg-amber-500/10 px-2.5 text-xs font-medium text-[#FBBF24] hover:bg-amber-500/20 transition cursor-pointer inline-flex items-center gap-1"
                                >
                                  <FastForward className="h-3 w-3" />
                                  Antecipar
                                </button>
                              )}
                              <button
                                type="button"
                                aria-label={`Editar ou estornar ${inst.description}`}
                                title="Editar valor ou estornar esta parcela"
                                onClick={() => openEditInstallment(inst)}
                                className="h-7 w-7 inline-flex items-center justify-center rounded-lg border border-[#242830] bg-[#181B20] text-[#9CA3AF] hover:border-[#343A46] hover:text-[#F4F5F7] transition cursor-pointer"
                              >
                                <Edit3 className="h-3.5 w-3.5" />
                              </button>
                            </div>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </>
            )}
          </div>
        </>
      )}

      <AnticipateModal
        transactionId={anticipateTxId}
        defaultTargetMonth={month}
        onClose={() => setAnticipateTxId(null)}
      />

      {/* Edit / Refund installment modal */}
      <ModalShell
        open={Boolean(editingInst)}
        onClose={() => setEditingInst(null)}
        title="Editar / Estornar Parcela"
        subtitle={
          editingInst
            ? `${editingInst.description} · Parcela ${editingInst.installment_number}/${editingInst.installment_total}`
            : undefined
        }
        maxWidthClass="max-w-md"
      >
        <div className="p-5 space-y-4">
          <div className="space-y-3">
            <div>
              <label htmlFor="edit-inst-amt" className="block text-xs text-[#9CA3AF] mb-1.5">
                Valor da Parcela (R$)
              </label>
              <input
                id="edit-inst-amt"
                type="text"
                value={editAmt}
                onChange={(e) => setEditAmt(e.target.value)}
                className="w-full rounded-lg border border-[#242830] bg-[#181B20] px-3 py-2 text-sm text-[#F4F5F7] tabular-nums"
              />
            </div>
            <div>
              <label htmlFor="edit-inst-status" className="block text-xs text-[#9CA3AF] mb-1.5">
                Status
              </label>
              <select
                id="edit-inst-status"
                value={editStatus}
                onChange={(e) => setEditStatus(e.target.value)}
                className="w-full rounded-lg border border-[#242830] bg-[#181B20] px-3 py-2 text-sm text-[#F4F5F7]"
              >
                <option value="open">Em aberto</option>
                <option value="anticipated">Antecipada</option>
                <option value="paid">Paga</option>
                <option value="refunded">Estornada / Cancelada</option>
              </select>
            </div>
            <div>
              <label htmlFor="edit-inst-notes" className="block text-xs text-[#9CA3AF] mb-1.5">
                Observação
              </label>
              <input
                id="edit-inst-notes"
                type="text"
                value={editNotes}
                onChange={(e) => setEditNotes(e.target.value)}
                placeholder="Ex: Estorno parcial negociado"
                className="w-full rounded-lg border border-[#242830] bg-[#181B20] px-3 py-2 text-sm text-[#F4F5F7] placeholder-[#7C8492]"
              />
            </div>
          </div>

          <div className="flex justify-end gap-2 pt-3 border-t border-[#242830]">
            <button
              type="button"
              onClick={() => setEditingInst(null)}
              className="rounded-lg border border-[#242830] bg-[#181B20] px-4 py-2 text-sm text-[#9CA3AF] hover:text-[#F4F5F7] transition cursor-pointer"
            >
              Cancelar
            </button>
            <button
              type="button"
              onClick={() => instMut.mutate()}
              disabled={instMut.isPending}
              className="rounded-lg bg-[#10B981] px-4 py-2 text-sm font-semibold text-[#04130D] hover:bg-[#059669] disabled:opacity-50 transition cursor-pointer"
            >
              {instMut.isPending ? 'Salvando...' : 'Salvar Alteração'}
            </button>
          </div>
        </div>
      </ModalShell>
    </div>
  )
}
