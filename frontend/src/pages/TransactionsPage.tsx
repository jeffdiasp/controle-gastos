import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useSearchParams } from 'react-router-dom'
import { Search, Trash2, Tag as TagIcon, X } from 'lucide-react'
import { api } from '../api/client'
import { formatBRL, formatDateBR, formatYearMonth } from '../utils/format'

const CONTROL_CLASS =
  'rounded-lg border border-[#242830] bg-[#181B20] px-3 py-2 text-xs text-[#F4F5F7] hover:border-[#343A46] focus:border-[#10B981] focus:outline-none transition'

export function TransactionsPage() {
  const qc = useQueryClient()
  const [searchParams, setSearchParams] = useSearchParams()

  const search = searchParams.get('search') ?? ''
  const cardId = Number(searchParams.get('card_id') ?? '0') || 0
  const month = searchParams.get('month') ?? ''
  const categoryId = searchParams.get('category_id') ?? ''
  const tag = searchParams.get('tag') ?? ''
  const onlyInstallments = searchParams.get('only_installments') === 'true'

  const setFilter = (key: string, value: string) => {
    const next = new URLSearchParams(searchParams)
    if (!value || value === '0' || value === 'false') {
      next.delete(key)
    } else {
      next.set(key, value)
    }
    setSearchParams(next, { replace: true })
  }

  const hasActiveFilters = Boolean(search || cardId || month || categoryId || tag || onlyInstallments)

  const clearAllFilters = () => {
    setSearchParams({}, { replace: true })
  }

  const { data: cards = [] } = useQuery({ queryKey: ['cards'], queryFn: () => api.listCards(false) })
  const { data: categories = [] } = useQuery({ queryKey: ['categories'], queryFn: api.listCategories })
  const { data: tags = [] } = useQuery({ queryKey: ['tags'], queryFn: api.listTags })

  const { data: txs = [], isLoading } = useQuery({
    queryKey: ['transactions', cardId, month, categoryId, tag, search, onlyInstallments],
    queryFn: () =>
      api.listTransactions({
        card_id: cardId || undefined,
        month: month || undefined,
        category_id: categoryId || undefined,
        tag: tag || undefined,
        search: search || undefined,
        only_installments: onlyInstallments,
      }),
  })

  const deleteMut = useMutation({
    mutationFn: api.deleteTransaction,
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['transactions'] })
      qc.invalidateQueries({ queryKey: ['summary'] })
      qc.invalidateQueries({ queryKey: ['cards'] })
      qc.invalidateQueries({ queryKey: ['projection'] })
      qc.invalidateQueries({ queryKey: ['statement-detail'] })
      qc.invalidateQueries({ queryKey: ['by-category'] })
    },
  })

  const catMut = useMutation({
    mutationFn: ({ id, catId }: { id: number; catId: number | null }) =>
      api.updateTransaction(id, { category_id: catId, clear_category: catId === null }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['transactions'] })
      qc.invalidateQueries({ queryKey: ['by-category'] })
    },
  })

  const totalFiltered = txs.reduce(
    (acc, t) =>
      acc +
      (month && t.statement_month_amount_cents !== undefined
        ? t.statement_month_amount_cents
        : t.total_amount_cents),
    0,
  )

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="font-display text-2xl font-bold tracking-tight text-[#F4F5F7]">Lançamentos</h1>
          <p className="text-xs sm:text-sm text-[#9CA3AF] mt-0.5">
            Busque e cruze compras por cartão, competência, categoria, tag livre ou parcelamentos ativos.
          </p>
        </div>

        {hasActiveFilters && (
          <button
            type="button"
            onClick={clearAllFilters}
            className="inline-flex items-center gap-1.5 rounded-lg border border-[#242830] bg-[#121417] px-3 py-2 text-xs font-medium text-[#D1D5DB] hover:border-[#343A46] hover:text-[#F4F5F7] transition cursor-pointer"
          >
            <X className="h-3.5 w-3.5" />
            Limpar filtros
          </button>
        )}
      </div>

      {/* Filters bar */}
      <div className="rounded-xl border border-[#242830] bg-[#121417] p-4 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-3">
        <div className="relative lg:col-span-2">
          <Search className="h-4 w-4 text-[#7C8492] absolute left-3 top-2.5 pointer-events-none" />
          <input
            type="text"
            aria-label="Buscar estabelecimento ou observação"
            value={search}
            onChange={(e) => setFilter('search', e.target.value)}
            placeholder="Buscar estabelecimento ou observação..."
            className="w-full rounded-lg border border-[#242830] bg-[#181B20] pl-9 pr-3 py-2 text-xs text-[#F4F5F7] placeholder-[#7C8492] hover:border-[#343A46] focus:border-[#10B981] focus:outline-none transition"
          />
        </div>

        <input
          type="month"
          aria-label="Filtrar por competência da fatura"
          value={month}
          onChange={(e) => setFilter('month', e.target.value)}
          title="Filtrar por mês da fatura (competência)"
          className={CONTROL_CLASS}
        />

        <select
          aria-label="Filtrar por cartão"
          value={cardId}
          onChange={(e) => setFilter('card_id', e.target.value)}
          className={CONTROL_CLASS}
        >
          <option value={0}>Todos os cartões</option>
          {cards.map((c) => (
            <option key={c.id} value={c.id}>
              {c.name}
            </option>
          ))}
        </select>

        <select
          aria-label="Filtrar por categoria"
          value={categoryId}
          onChange={(e) => setFilter('category_id', e.target.value)}
          className={CONTROL_CLASS}
        >
          <option value="">Todas as categorias</option>
          <option value="uncategorized">Sem categoria</option>
          {categories.map((c) => (
            <option key={c.id} value={c.id}>
              {c.name}
            </option>
          ))}
        </select>

        <select
          aria-label="Filtrar por tag"
          value={tag}
          onChange={(e) => setFilter('tag', e.target.value)}
          className={CONTROL_CLASS}
        >
          <option value="">Todas as tags</option>
          {tags.map((tg) => (
            <option key={tg.id} value={tg.name}>
              #{tg.name}
            </option>
          ))}
        </select>

        <div className="sm:col-span-2 lg:col-span-6 flex flex-wrap items-center justify-between gap-2 pt-2.5 border-t border-[#1E222A] text-xs">
          <label className="inline-flex items-center gap-2 text-[#D1D5DB] cursor-pointer">
            <input
              type="checkbox"
              checked={onlyInstallments}
              onChange={(e) => setFilter('only_installments', e.target.checked ? 'true' : '')}
              className="rounded border-[#343A46] bg-[#181B20]"
            />
            Mostrar apenas compras parceladas (2x+)
          </label>

          <span className="text-[#9CA3AF]">
            {txs.length} {txs.length === 1 ? 'lançamento' : 'lançamentos'} ·{' '}
            {month ? `Soma na fatura ${formatYearMonth(month)}:` : 'Soma total:'}{' '}
            <strong className="text-[#F4F5F7] tabular-nums whitespace-nowrap">
              {formatBRL(totalFiltered)}
            </strong>
          </span>
        </div>
      </div>

      {/* Results */}
      <div className="rounded-xl border border-[#242830] bg-[#121417] overflow-hidden">
        {isLoading ? (
          <div className="p-10 text-center text-sm text-[#9CA3AF]">Carregando lançamentos...</div>
        ) : txs.length === 0 ? (
          <div className="p-10 text-center text-sm text-[#7C8492]">
            Nenhum lançamento encontrado para os filtros aplicados.
          </div>
        ) : (
          <>
            {/* Mobile stacked view (< md) */}
            <div className="md:hidden divide-y divide-[#1E222A]">
              {txs.map((tx) => {
                const displayAmount =
                  month && tx.statement_month_amount_cents !== undefined
                    ? tx.statement_month_amount_cents
                    : tx.total_amount_cents
                return (
                  <div key={tx.id} className="p-4 space-y-2.5">
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0">
                        <div className="text-sm font-medium text-[#F4F5F7] truncate">{tx.description}</div>
                        <div className="mt-1 flex flex-wrap items-center gap-1.5 text-[11px] text-[#9CA3AF]">
                          <span className="tabular-nums">{formatDateBR(tx.purchase_date)}</span>
                          <span>·</span>
                          <span className="inline-flex items-center gap-1">
                            <span
                              className="h-1.5 w-1.5 rounded-full"
                              style={{ backgroundColor: tx.card_color || '#10B981' }}
                            />
                            {tx.card_name}
                          </span>
                          {tx.installment_count > 1 && (
                            <span className="rounded-md bg-amber-500/12 border border-amber-500/25 px-1.5 py-0.5 text-[10px] font-medium text-[#FBBF24] tabular-nums">
                              {month && tx.statement_installment_label
                                ? tx.statement_installment_label
                                : `${tx.installment_count}x`}
                            </span>
                          )}
                        </div>
                      </div>
                      <div className="text-right shrink-0 tabular-nums">
                        <div
                          className={`text-sm font-semibold whitespace-nowrap ${
                            displayAmount < 0 ? 'text-[#34D399]' : 'text-[#F4F5F7]'
                          }`}
                        >
                          {formatBRL(displayAmount)}
                        </div>
                        {month &&
                          tx.installment_count > 1 &&
                          tx.statement_month_amount_cents !== undefined &&
                          tx.total_amount_cents !== tx.statement_month_amount_cents && (
                            <div className="text-[10px] text-[#7C8492]">
                              Total {formatBRL(tx.total_amount_cents)}
                            </div>
                          )}
                      </div>
                    </div>

                    <div className="flex items-center justify-between gap-2">
                      <select
                        aria-label={`Categoria de ${tx.description}`}
                        value={tx.category_id ?? ''}
                        onChange={(e) =>
                          catMut.mutate({
                            id: tx.id,
                            catId: e.target.value ? Number(e.target.value) : null,
                          })
                        }
                        className="flex-1 rounded-lg border border-[#242830] bg-[#181B20] px-2.5 py-1.5 text-xs text-[#F4F5F7]"
                      >
                        <option value="">Sem categoria</option>
                        {categories.map((cat) => (
                          <option key={cat.id} value={cat.id}>
                            {cat.name}
                          </option>
                        ))}
                      </select>
                      <button
                        type="button"
                        aria-label={`Excluir ${tx.description}`}
                        onClick={() => {
                          if (window.confirm(`Excluir "${tx.description}" e todas as suas parcelas?`)) {
                            deleteMut.mutate(tx.id)
                          }
                        }}
                        className="h-8 w-8 inline-flex items-center justify-center rounded-lg border border-[#242830] bg-[#181B20] text-[#9CA3AF] hover:border-rose-500/40 hover:text-[#FB7185] transition cursor-pointer"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>
                )
              })}
            </div>

            {/* Desktop table (md+) */}
            <div className="hidden md:block overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead className="border-b border-[#242830] bg-[#0E1013] text-[11px] uppercase tracking-wider text-[#7C8492]">
                  <tr>
                    <th className="px-4 py-3 font-semibold">Compra</th>
                    <th className="px-4 py-3 font-semibold">Cartão</th>
                    <th className="px-4 py-3 font-semibold">Estabelecimento & Tags</th>
                    <th className="px-4 py-3 font-semibold">Categoria</th>
                    <th className="px-4 py-3 font-semibold">Parcelas</th>
                    <th className="px-4 py-3 font-semibold text-right">
                      {month ? `Valor (${formatYearMonth(month)})` : 'Valor Total'}
                    </th>
                    <th className="px-4 py-3 font-semibold text-right">Ações</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#1E222A]">
                  {txs.map((tx) => {
                    const displayAmount =
                      month && tx.statement_month_amount_cents !== undefined
                        ? tx.statement_month_amount_cents
                        : tx.total_amount_cents
                    return (
                      <tr key={tx.id} className="hover:bg-[#181B20]/70 transition">
                        <td className="px-4 py-3 text-xs text-[#9CA3AF] whitespace-nowrap tabular-nums">
                          {formatDateBR(tx.purchase_date)}
                        </td>
                        <td className="px-4 py-3 whitespace-nowrap">
                          <span className="inline-flex items-center gap-1.5 text-xs text-[#D1D5DB]">
                            <span
                              className="h-2 w-2 rounded-full shrink-0"
                              style={{ backgroundColor: tx.card_color || '#10B981' }}
                            />
                            {tx.card_name}
                          </span>
                        </td>
                        <td className="px-4 py-3">
                          <div className="font-medium text-[#F4F5F7] text-[13px]">{tx.description}</div>
                          {tx.tags.length > 0 && (
                            <div className="flex flex-wrap gap-1 mt-1">
                              {tx.tags.map((tg) => (
                                <button
                                  key={tg.id}
                                  type="button"
                                  onClick={() => setFilter('tag', tg.name)}
                                  className="inline-flex items-center gap-0.5 rounded-md bg-[#181B20] border border-[#242830] px-1.5 py-0.5 text-[10px] text-[#34D399] cursor-pointer hover:border-[#343A46]"
                                >
                                  <TagIcon className="h-2.5 w-2.5" />
                                  {tg.name}
                                </button>
                              ))}
                            </div>
                          )}
                        </td>
                        <td className="px-4 py-3">
                          <select
                            aria-label={`Categoria de ${tx.description}`}
                            value={tx.category_id ?? ''}
                            onChange={(e) =>
                              catMut.mutate({
                                id: tx.id,
                                catId: e.target.value ? Number(e.target.value) : null,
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
                        </td>
                        <td className="px-4 py-3 whitespace-nowrap text-xs">
                          {tx.installment_count > 1 ? (
                            <span className="rounded-md bg-amber-500/12 border border-amber-500/25 px-2 py-0.5 font-medium text-[#FBBF24] tabular-nums">
                              {month && tx.statement_installment_label
                                ? tx.statement_installment_label
                                : `${tx.installment_count}x`}
                            </span>
                          ) : (
                            <span className="text-[#7C8492]">1x</span>
                          )}
                        </td>
                        <td className="px-4 py-3 text-right whitespace-nowrap tabular-nums">
                          <div
                            className={`text-[13px] font-semibold ${
                              displayAmount < 0 ? 'text-[#34D399]' : 'text-[#F4F5F7]'
                            }`}
                          >
                            {formatBRL(displayAmount)}
                          </div>
                          {month &&
                            tx.installment_count > 1 &&
                            tx.statement_month_amount_cents !== undefined &&
                            tx.total_amount_cents !== tx.statement_month_amount_cents && (
                              <div className="text-[10px] text-[#7C8492]">
                                Total {formatBRL(tx.total_amount_cents)}
                              </div>
                            )}
                        </td>
                        <td className="px-4 py-3 text-right">
                          <button
                            type="button"
                            aria-label={`Excluir ${tx.description}`}
                            title="Excluir lançamento e todas as parcelas"
                            onClick={() => {
                              if (window.confirm(`Excluir "${tx.description}" e todas as suas parcelas?`)) {
                                deleteMut.mutate(tx.id)
                              }
                            }}
                            className="h-7 w-7 inline-flex items-center justify-center rounded-lg text-[#7C8492] hover:bg-rose-500/12 hover:text-[#FB7185] transition cursor-pointer"
                          >
                            <Trash2 className="h-4 w-4" />
                          </button>
                        </td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            </div>
          </>
        )}
      </div>
    </div>
  )
}
