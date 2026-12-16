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
  Sparkles,
  X,
} from 'lucide-react'
import { api } from '../api/client'
import { AnticipateModal } from '../components/AnticipateModal'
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
      setToast(`Regra automática criada para "${rule.pattern}"!`)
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
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-white">Faturas</h1>
          <p className="text-sm text-slate-400">
            Consulte cada ciclo, categorize inline, antecipe parcelas ou registre estornos.
          </p>
        </div>

        <div className="flex items-center gap-2">
          <button
            onClick={() => setMonth((m) => shiftYearMonth(m, -1))}
            className="rounded-xl border border-slate-800 bg-slate-900 p-2 text-slate-300 hover:bg-slate-800 cursor-pointer"
          >
            <ChevronLeft className="h-4 w-4" />
          </button>
          <div className="min-w-32 text-center rounded-xl border border-slate-800 bg-slate-900 px-4 py-2 text-sm font-semibold text-white">
            {formatYearMonth(month)}
          </div>
          <button
            onClick={() => setMonth((m) => shiftYearMonth(m, 1))}
            className="rounded-xl border border-slate-800 bg-slate-900 p-2 text-slate-300 hover:bg-slate-800 cursor-pointer"
          >
            <ChevronRight className="h-4 w-4" />
          </button>
        </div>
      </div>

      {toast && (
        <div className="rounded-xl border border-emerald-500/40 bg-emerald-500/15 px-4 py-2.5 text-sm text-emerald-200 flex items-center justify-between">
          <span>{toast}</span>
          <button onClick={() => setToast(null)}>
            <X className="h-4 w-4" />
          </button>
        </div>
      )}

      {/* Card tabs */}
      {cards.length > 0 && (
        <div className="flex flex-wrap gap-2">
          {cards.map((c) => (
            <button
              key={c.id}
              onClick={() => setCardId(c.id)}
              className={`flex items-center gap-2 rounded-xl border px-4 py-2 text-sm font-medium transition cursor-pointer ${
                cardId === c.id
                  ? 'border-indigo-500 bg-indigo-500/15 text-white'
                  : 'border-slate-800 bg-slate-900 text-slate-400 hover:text-slate-200'
              }`}
            >
              <span className="h-2.5 w-2.5 rounded-full" style={{ backgroundColor: c.color }} />
              {c.name}
            </button>
          ))}
        </div>
      )}

      {cards.length === 0 ? (
        <div className="rounded-2xl border border-slate-800 bg-slate-900/60 p-8 text-center text-sm text-slate-400">
          Cadastre um cartão na aba <strong>Cartões</strong> para visualizar suas faturas.
        </div>
      ) : isLoading || !detail ? (
        <div className="py-12 text-center text-sm text-slate-400">Carregando fatura...</div>
      ) : (
        <>
          {/* Statement summary bar */}
          <div className="rounded-2xl border border-slate-800 bg-slate-900/80 p-5 flex flex-col md:flex-row md:items-center justify-between gap-4">
            <div className="space-y-1">
              <div className="flex items-center gap-2.5">
                <h2 className="text-lg font-bold text-white">
                  {detail.statement.card_name} · {formatYearMonth(detail.statement.statement_month)}
                </h2>
                <span
                  className={`rounded-full px-2.5 py-0.5 text-xs font-medium ${
                    detail.statement.status === 'paid'
                      ? 'bg-emerald-500/15 text-emerald-300 border border-emerald-500/30'
                      : detail.statement.status === 'closed'
                        ? 'bg-amber-500/15 text-amber-300 border border-amber-500/30'
                        : 'bg-indigo-500/15 text-indigo-300 border border-indigo-500/30'
                  }`}
                >
                  {detail.statement.status === 'paid'
                    ? 'Paga'
                    : detail.statement.status === 'closed'
                      ? 'Fechada'
                      : 'Aberta'}
                </span>
              </div>
              <div className="text-xs text-slate-400">
                Fechamento: <strong className="text-slate-200">{formatDateBR(detail.statement.closing_date)}</strong> ·
                Vencimento: <strong className="text-slate-200">{formatDateBR(detail.statement.due_date)}</strong> ·{' '}
                {detail.statement.item_count} lançamentos
              </div>
            </div>

            <div className="flex items-center gap-4">
              <div className="text-right">
                <div className="text-xs text-slate-400">Total da Fatura</div>
                <div className="text-2xl font-bold text-white tabular-nums">
                  {formatBRL(detail.statement.total_cents)}
                </div>
              </div>

              {detail.statement.status !== 'paid' ? (
                <button
                  onClick={() => statusMut.mutate('paid')}
                  disabled={statusMut.isPending}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-4 py-2 text-xs font-semibold text-white hover:bg-emerald-500 cursor-pointer"
                >
                  <CheckCircle2 className="h-4 w-4" />
                  Marcar como Paga
                </button>
              ) : (
                <button
                  onClick={() => statusMut.mutate('open')}
                  disabled={statusMut.isPending}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-slate-700 bg-slate-800 px-4 py-2 text-xs font-medium text-slate-200 hover:bg-slate-700 cursor-pointer"
                >
                  <RotateCcw className="h-3.5 w-3.5" />
                  Reabrir Fatura
                </button>
              )}
            </div>
          </div>

          {/* Items table */}
          <div className="rounded-2xl border border-slate-800 bg-slate-900/80 overflow-hidden">
            {detail.installments.length === 0 ? (
              <div className="p-10 text-center text-sm text-slate-500">
                Nenhum lançamento nesta fatura. Use <strong>Novo Lançamento</strong> ou{' '}
                <strong>Importar Extrato</strong>.
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-sm">
                  <thead className="border-b border-slate-800 bg-slate-950/60 text-xs uppercase text-slate-400">
                    <tr>
                      <th className="px-4 py-3">Data</th>
                      <th className="px-4 py-3">Estabelecimento</th>
                      <th className="px-4 py-3">Parcela</th>
                      <th className="px-4 py-3">Categoria</th>
                      <th className="px-4 py-3 text-right">Valor</th>
                      <th className="px-4 py-3 text-right">Ações</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-800/70">
                    {detail.installments.map((inst) => (
                      <tr
                        key={inst.id}
                        className={`hover:bg-slate-800/30 transition ${
                          inst.status === 'refunded' ? 'opacity-50 line-through' : ''
                        }`}
                      >
                        <td className="px-4 py-3 text-xs text-slate-400 whitespace-nowrap tabular-nums">
                          {formatDateBR(inst.purchase_date || '')}
                        </td>
                        <td className="px-4 py-3">
                          <div className="font-medium text-slate-100">{inst.description}</div>
                          <div className="flex flex-wrap items-center gap-1.5 mt-1">
                            {inst.status === 'anticipated' && (
                              <span className="rounded bg-amber-500/15 border border-amber-500/30 px-1.5 py-0.5 text-[10px] text-amber-300">
                                Antecipada (orig. {formatYearMonth(inst.original_statement_month)})
                              </span>
                            )}
                            {inst.status === 'refunded' && (
                              <span className="rounded bg-rose-500/15 border border-rose-500/30 px-1.5 py-0.5 text-[10px] text-rose-300">
                                Estornada
                              </span>
                            )}
                            {(inst.tags ?? []).map((tg) => (
                              <span
                                key={tg.id}
                                className="rounded-md bg-slate-800 px-1.5 py-0.5 text-[10px] text-slate-300"
                              >
                                #{tg.name}
                              </span>
                            ))}
                          </div>
                        </td>
                        <td className="px-4 py-3 whitespace-nowrap">
                          {inst.installment_total > 1 ? (
                            <span className="rounded-lg bg-amber-500/10 border border-amber-500/25 px-2 py-0.5 text-xs font-medium text-amber-300 tabular-nums">
                              {inst.installment_number}/{inst.installment_total}
                            </span>
                          ) : (
                            <span className="text-xs text-slate-500">À vista</span>
                          )}
                        </td>
                        <td className="px-4 py-3">
                          <div className="flex items-center gap-1.5">
                            <select
                              value={inst.category_id ?? ''}
                              onChange={(e) =>
                                catMut.mutate({
                                  txId: inst.transaction_id,
                                  categoryId: e.target.value ? Number(e.target.value) : null,
                                })
                              }
                              className="rounded-lg border border-slate-700 bg-slate-950 px-2 py-1 text-xs text-slate-200 focus:border-indigo-500 focus:outline-none"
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
                                title="Criar regra automática para este estabelecimento"
                                onClick={() =>
                                  quickRuleMut.mutate({
                                    desc: inst.description!,
                                    categoryId: inst.category_id!,
                                  })
                                }
                                className="rounded-lg border border-slate-700 p-1 text-slate-400 hover:border-indigo-500 hover:text-indigo-300 cursor-pointer"
                              >
                                <Sparkles className="h-3.5 w-3.5" />
                              </button>
                            )}
                          </div>
                        </td>
                        <td
                          className={`px-4 py-3 text-right font-semibold whitespace-nowrap tabular-nums ${
                            inst.amount_cents < 0 ? 'text-emerald-400' : 'text-slate-100'
                          }`}
                        >
                          {formatBRL(inst.amount_cents)}
                        </td>
                        <td className="px-4 py-3 text-right whitespace-nowrap">
                          <div className="inline-flex items-center gap-1.5">
                            {inst.installment_total > 1 && inst.status !== 'refunded' && (
                              <button
                                title="Antecipar parcelas futuras desta compra"
                                onClick={() => setAnticipateTxId(inst.transaction_id)}
                                className="rounded-lg border border-amber-500/30 bg-amber-500/10 px-2 py-1 text-xs text-amber-300 hover:bg-amber-500/20 cursor-pointer inline-flex items-center gap-1"
                              >
                                <FastForward className="h-3 w-3" />
                                Antecipar
                              </button>
                            )}
                            <button
                              title="Editar valor ou estornar esta parcela"
                              onClick={() => openEditInstallment(inst)}
                              className="rounded-lg border border-slate-700 p-1.5 text-slate-400 hover:bg-slate-800 hover:text-white cursor-pointer"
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
      {editingInst && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 backdrop-blur-sm p-4">
          <div className="w-full max-w-md rounded-2xl border border-slate-800 bg-slate-900 p-6 space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="text-base font-semibold text-white">Editar / Estornar Parcela</h3>
              <button onClick={() => setEditingInst(null)} className="text-slate-400 hover:text-white">
                <X className="h-5 w-5" />
              </button>
            </div>
            <div className="text-xs text-slate-400">
              {editingInst.description} · Parcela {editingInst.installment_number}/
              {editingInst.installment_total}
            </div>
            <div className="space-y-3">
              <div>
                <label className="block text-xs text-slate-400 mb-1">Valor da Parcela (R$)</label>
                <input
                  type="text"
                  value={editAmt}
                  onChange={(e) => setEditAmt(e.target.value)}
                  className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white tabular-nums"
                />
              </div>
              <div>
                <label className="block text-xs text-slate-400 mb-1">Status</label>
                <select
                  value={editStatus}
                  onChange={(e) => setEditStatus(e.target.value)}
                  className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white"
                >
                  <option value="open">Em aberto</option>
                  <option value="anticipated">Antecipada</option>
                  <option value="paid">Paga</option>
                  <option value="refunded">Estornada / Cancelada</option>
                </select>
              </div>
              <div>
                <label className="block text-xs text-slate-400 mb-1">Observação</label>
                <input
                  type="text"
                  value={editNotes}
                  onChange={(e) => setEditNotes(e.target.value)}
                  placeholder="Ex: Estorno parcial negociado"
                  className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white"
                />
              </div>
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button
                onClick={() => setEditingInst(null)}
                className="rounded-xl border border-slate-700 px-4 py-2 text-sm text-slate-300"
              >
                Cancelar
              </button>
              <button
                onClick={() => instMut.mutate()}
                disabled={instMut.isPending}
                className="rounded-xl bg-indigo-600 px-4 py-2 text-sm font-medium text-white hover:bg-indigo-500"
              >
                Salvar Alteração
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
