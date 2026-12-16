import { useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Search, Trash2, Tag as TagIcon } from 'lucide-react'
import { api } from '../api/client'
import { formatBRL, formatDateBR } from '../utils/format'

export function TransactionsPage() {
  const qc = useQueryClient()
  const [search, setSearch] = useState('')
  const [cardId, setCardId] = useState<number>(0)
  const [categoryId, setCategoryId] = useState('')
  const [tag, setTag] = useState('')
  const [onlyInstallments, setOnlyInstallments] = useState(false)

  const { data: cards = [] } = useQuery({ queryKey: ['cards'], queryFn: () => api.listCards(false) })
  const { data: categories = [] } = useQuery({ queryKey: ['categories'], queryFn: api.listCategories })
  const { data: tags = [] } = useQuery({ queryKey: ['tags'], queryFn: api.listTags })

  const { data: txs = [], isLoading } = useQuery({
    queryKey: ['transactions', cardId, categoryId, tag, search, onlyInstallments],
    queryFn: () =>
      api.listTransactions({
        card_id: cardId || undefined,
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

  const totalFiltered = txs.reduce((acc, t) => acc + t.total_amount_cents, 0)

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight text-white">Lançamentos</h1>
        <p className="text-sm text-slate-400">
          Busque e cruze compras por cartão, categoria, tag livre ou parcelamentos ativos.
        </p>
      </div>

      {/* Filters bar */}
      <div className="rounded-2xl border border-slate-800 bg-slate-900/80 p-4 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
        <div className="relative lg:col-span-2">
          <Search className="h-4 w-4 text-slate-500 absolute left-3 top-2.5" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Buscar estabelecimento ou observação..."
            className="w-full rounded-xl border border-slate-700 bg-slate-950 pl-9 pr-3 py-2 text-xs text-slate-100 placeholder-slate-500 focus:border-indigo-500 focus:outline-none"
          />
        </div>

        <select
          value={cardId}
          onChange={(e) => setCardId(Number(e.target.value))}
          className="rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-slate-200"
        >
          <option value={0}>Todos os cartões</option>
          {cards.map((c) => (
            <option key={c.id} value={c.id}>
              {c.name}
            </option>
          ))}
        </select>

        <select
          value={categoryId}
          onChange={(e) => setCategoryId(e.target.value)}
          className="rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-slate-200"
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
          value={tag}
          onChange={(e) => setTag(e.target.value)}
          className="rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-slate-200"
        >
          <option value="">Todas as tags</option>
          {tags.map((tg) => (
            <option key={tg.id} value={tg.name}>
              #{tg.name}
            </option>
          ))}
        </select>

        <div className="sm:col-span-2 lg:col-span-5 flex flex-wrap items-center justify-between gap-2 pt-1 border-t border-slate-800/70 text-xs">
          <label className="inline-flex items-center gap-2 text-slate-300 cursor-pointer">
            <input
              type="checkbox"
              checked={onlyInstallments}
              onChange={(e) => setOnlyInstallments(e.target.checked)}
              className="rounded border-slate-600 bg-slate-900 text-indigo-500"
            />
            Mostrar apenas compras parceladas (2x+)
          </label>

          <span className="text-slate-400">
            {txs.length} lançamentos · Soma total:{' '}
            <strong className="text-white tabular-nums">{formatBRL(totalFiltered)}</strong>
          </span>
        </div>
      </div>

      {/* Table */}
      <div className="rounded-2xl border border-slate-800 bg-slate-900/80 overflow-hidden">
        {isLoading ? (
          <div className="p-10 text-center text-sm text-slate-400">Carregando lançamentos...</div>
        ) : txs.length === 0 ? (
          <div className="p-10 text-center text-sm text-slate-500">
            Nenhum lançamento encontrado para os filtros aplicados.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-slate-800 bg-slate-950/60 text-xs uppercase text-slate-400">
                <tr>
                  <th className="px-4 py-3">Compra</th>
                  <th className="px-4 py-3">Cartão</th>
                  <th className="px-4 py-3">Estabelecimento & Tags</th>
                  <th className="px-4 py-3">Categoria</th>
                  <th className="px-4 py-3">Parcelas</th>
                  <th className="px-4 py-3 text-right">Valor Total</th>
                  <th className="px-4 py-3 text-right">Ações</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/70">
                {txs.map((tx) => (
                  <tr key={tx.id} className="hover:bg-slate-800/30 transition">
                    <td className="px-4 py-3 text-xs text-slate-400 whitespace-nowrap tabular-nums">
                      {formatDateBR(tx.purchase_date)}
                    </td>
                    <td className="px-4 py-3 whitespace-nowrap">
                      <span className="inline-flex items-center gap-1.5 text-xs text-slate-200">
                        <span
                          className="h-2 w-2 rounded-full"
                          style={{ backgroundColor: tx.card_color || '#6366f1' }}
                        />
                        {tx.card_name}
                      </span>
                    </td>
                    <td className="px-4 py-3">
                      <div className="font-medium text-slate-100">{tx.description}</div>
                      {tx.tags.length > 0 && (
                        <div className="flex flex-wrap gap-1 mt-1">
                          {tx.tags.map((tg) => (
                            <span
                              key={tg.id}
                              onClick={() => setTag(tg.name)}
                              className="inline-flex items-center gap-0.5 rounded bg-slate-800 px-1.5 py-0.5 text-[10px] text-indigo-300 cursor-pointer hover:bg-slate-700"
                            >
                              <TagIcon className="h-2.5 w-2.5" />
                              {tg.name}
                            </span>
                          ))}
                        </div>
                      )}
                    </td>
                    <td className="px-4 py-3">
                      <select
                        value={tx.category_id ?? ''}
                        onChange={(e) =>
                          catMut.mutate({
                            id: tx.id,
                            catId: e.target.value ? Number(e.target.value) : null,
                          })
                        }
                        className="rounded-lg border border-slate-700 bg-slate-950 px-2 py-1 text-xs text-slate-200"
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
                        <span className="rounded-lg bg-amber-500/10 border border-amber-500/25 px-2 py-0.5 font-medium text-amber-300">
                          {tx.installment_count}x
                        </span>
                      ) : (
                        <span className="text-slate-500">1x</span>
                      )}
                    </td>
                    <td
                      className={`px-4 py-3 text-right font-semibold whitespace-nowrap tabular-nums ${
                        tx.total_amount_cents < 0 ? 'text-emerald-400' : 'text-slate-100'
                      }`}
                    >
                      {formatBRL(tx.total_amount_cents)}
                    </td>
                    <td className="px-4 py-3 text-right">
                      <button
                        title="Excluir lançamento e todas as parcelas"
                        onClick={() => {
                          if (window.confirm(`Excluir "${tx.description}" e todas as suas parcelas?`)) {
                            deleteMut.mutate(tx.id)
                          }
                        }}
                        className="rounded-lg p-1.5 text-slate-500 hover:bg-rose-500/15 hover:text-rose-400 cursor-pointer"
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  )
}
