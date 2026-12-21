import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Link, useNavigate } from 'react-router-dom'
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts'
import { ArrowRight, ChevronRight, CreditCard } from 'lucide-react'
import { api } from '../api/client'
import { LimitBar } from '../components/LimitBar'
import type { CategoryBreakdown } from '../types/api'
import {
  currentYearMonth,
  formatBRL,
  formatDateBR,
  formatYearMonth,
  shiftYearMonth,
} from '../utils/format'

export function DashboardPage() {
  const navigate = useNavigate()
  const [projMonths, setProjMonths] = useState<3 | 6 | 12>(6)
  const [selectedCardId, setSelectedCardId] = useState<number>(0)
  const [categoryMonth, setCategoryMonth] = useState<string>(currentYearMonth())

  const { data: summary, isLoading } = useQuery({
    queryKey: ['summary'],
    queryFn: api.getSummary,
  })

  const { data: projection = [] } = useQuery({
    queryKey: ['projection', projMonths, selectedCardId],
    queryFn: () => api.getProjection(projMonths, selectedCardId || undefined),
  })

  const { data: categories = [] } = useQuery({
    queryKey: ['by-category', categoryMonth, selectedCardId],
    queryFn: () => api.getByCategory(categoryMonth, selectedCardId || undefined),
  })

  const openCategoryTransactions = (cat: CategoryBreakdown) => {
    const params = new URLSearchParams()
    params.set('category_id', cat.category_id === null ? 'uncategorized' : String(cat.category_id))
    if (categoryMonth) params.set('month', categoryMonth)
    if (selectedCardId > 0) params.set('card_id', String(selectedCardId))
    navigate(`/transactions?${params.toString()}`)
  }

  if (isLoading || !summary) {
    return (
      <div className="space-y-5 animate-pulse">
        <div className="h-8 w-44 rounded-lg bg-[#181B20]" />
        <div className="grid grid-cols-1 xl:grid-cols-12 gap-4">
          <div className="xl:col-span-7 h-44 rounded-xl border border-[#242830] bg-[#121417]" />
          <div className="xl:col-span-5 h-44 rounded-xl border border-[#242830] bg-[#121417]" />
        </div>
        <div className="grid grid-cols-1 xl:grid-cols-12 gap-4">
          <div className="xl:col-span-7 h-72 rounded-xl border border-[#242830] bg-[#121417]" />
          <div className="xl:col-span-5 h-72 rounded-xl border border-[#242830] bg-[#121417]" />
        </div>
      </div>
    )
  }

  const activeCard = selectedCardId ? summary.cards.find((c) => c.id === selectedCardId) ?? null : null
  const heroLimit = activeCard ? activeCard.limit : summary.consolidated
  const isOverLimit = heroLimit.available_cents < 0

  const currentCycleMonth = activeCard
    ? activeCard.current_statement_month
    : summary.cards[0]?.current_statement_month || summary.reference_month
  const nextMonth = shiftYearMonth(summary.reference_month, 1)
  const nextMonthProjection = projection.find((p) => p.month === nextMonth)
  const nextMonthCents = activeCard
    ? nextMonthProjection?.total_cents ?? 0
    : summary.next_month_total_cents

  const visibleCards = activeCard ? [activeCard] : summary.cards

  const chartData = projection.map((p) => {
    const shortLabel = formatYearMonth(p.month).replace('/20', '/')
    return {
      month: shortLabel,
      fullMonth: formatYearMonth(p.month),
      rawMonth: p.month,
      vista: Number((p.one_time_cents / 100).toFixed(2)),
      parcelado: Number((p.installment_cents / 100).toFixed(2)),
      total: Number((p.total_cents / 100).toFixed(2)),
    }
  })

  const positiveCategories = categories.filter((c) => c.amount_cents > 0)

  const formatYAxis = (v: number) => {
    if (v === 0) return 'R$ 0'
    if (v >= 1000) {
      const k = v / 1000
      return `R$ ${Number.isInteger(k) ? k : k.toFixed(1).replace('.', ',')}k`
    }
    return `R$ ${v}`
  }

  return (
    <div className="space-y-5">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 className="font-display text-2xl font-bold tracking-tight text-[#F4F5F7]">
            Visão Geral
          </h1>
          <p className="text-xs sm:text-sm text-[#9CA3AF] mt-0.5">
            Limite real comprometido, ciclo atual e projeção dos próximos meses.
          </p>
        </div>

        <div className="flex items-center gap-2">
          <select
            aria-label="Filtrar visão geral por cartão"
            value={selectedCardId}
            onChange={(e) => setSelectedCardId(Number(e.target.value))}
            className="rounded-lg border border-[#242830] bg-[#121417] px-3 py-2 text-xs font-medium text-[#F4F5F7] hover:border-[#343A46] focus:border-[#10B981] focus:outline-none transition cursor-pointer"
          >
            <option value={0}>Todos os cartões</option>
            {summary.cards.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </select>
        </div>
      </div>

      {/* Row 1: Asymmetric 7/5 Hero Ledger */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-4">
        {/* Primary Liquidity Card (7 cols) */}
        <section
          aria-label="Limite livre real"
          className="xl:col-span-7 rounded-xl border border-[#242830] bg-[#121417] p-5 flex flex-col justify-between gap-4"
        >
          <div className="space-y-2">
            <div className="flex items-center justify-between gap-2">
              <div className="text-[11px] font-semibold uppercase tracking-[0.06em] text-[#9CA3AF]">
                Limite Livre Real
              </div>
              <span
                className={`shrink-0 rounded-md px-2.5 py-1 text-[11px] font-medium tabular-nums whitespace-nowrap ${
                  isOverLimit
                    ? 'bg-rose-500/12 text-[#FB7185] border border-rose-500/25'
                    : 'bg-emerald-500/12 text-[#34D399] border border-emerald-500/25'
                }`}
              >
                {heroLimit.utilization_percent.toFixed(1).replace('.', ',')}% comprometido
              </span>
            </div>
            <div
              className={`font-display text-3xl sm:text-[36px] font-bold tracking-[-0.03em] leading-none tabular-nums whitespace-nowrap ${
                isOverLimit ? 'text-[#FB7185]' : 'text-[#34D399]'
              }`}
            >
              {formatBRL(heroLimit.available_cents)}
            </div>
            <div className="text-xs text-[#9CA3AF] tabular-nums">
              de {formatBRL(heroLimit.credit_limit_cents)} de limite total{' '}
              {activeCard ? `(${activeCard.name})` : 'consolidado'}
            </div>
          </div>

          <LimitBar limit={heroLimit} hideTopRow />
        </section>

        {/* Stacked Operational Ledger Card (5 cols) */}
        <section
          aria-label="Resumo operacional"
          className="xl:col-span-5 rounded-xl border border-[#242830] bg-[#121417] divide-y divide-[#242830] flex flex-col justify-center overflow-hidden"
        >
          <button
            type="button"
            onClick={() =>
              navigate(
                activeCard
                  ? `/statements?card=${activeCard.id}&month=${currentCycleMonth}`
                  : `/statements?month=${currentCycleMonth}`,
              )
            }
            className="w-full px-5 py-3.5 flex items-center justify-between gap-3 hover:bg-[#181B20] transition cursor-pointer group text-left"
          >
            <div className="min-w-0">
              <div className="text-[13px] font-medium text-[#F4F5F7]">Fatura Aberta Atual</div>
              <div className="text-[11px] text-[#7C8492] mt-0.5">
                Ciclo {formatYearMonth(currentCycleMonth)}
              </div>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <span className="text-[15px] font-semibold text-[#F4F5F7] tabular-nums whitespace-nowrap">
                {formatBRL(heroLimit.current_statement_cents)}
              </span>
              <ChevronRight className="h-4 w-4 text-[#7C8492] group-hover:text-[#F4F5F7] transition" />
            </div>
          </button>

          <button
            type="button"
            onClick={() => {
              const p = new URLSearchParams({ only_installments: 'true' })
              if (selectedCardId > 0) p.set('card_id', String(selectedCardId))
              navigate(`/transactions?${p.toString()}`)
            }}
            className="w-full px-5 py-3.5 flex items-center justify-between gap-3 hover:bg-[#181B20] transition cursor-pointer group text-left"
          >
            <div className="min-w-0">
              <div className="text-[13px] font-medium text-[#F4F5F7]">Parcelas Futuras Assumidas</div>
              <div className="text-[11px] text-[#7C8492] mt-0.5">Meses seguintes</div>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <span className="text-[15px] font-semibold text-[#FBBF24] tabular-nums whitespace-nowrap">
                {formatBRL(heroLimit.future_installments_cents)}
              </span>
              <ChevronRight className="h-4 w-4 text-[#7C8492] group-hover:text-[#F4F5F7] transition" />
            </div>
          </button>

          <button
            type="button"
            onClick={() =>
              navigate(
                activeCard
                  ? `/statements?card=${activeCard.id}&month=${nextMonth}`
                  : `/statements?month=${nextMonth}`,
              )
            }
            className="w-full px-5 py-3.5 flex items-center justify-between gap-3 hover:bg-[#181B20] transition cursor-pointer group text-left"
          >
            <div className="min-w-0">
              <div className="text-[13px] font-medium text-[#F4F5F7]">Piso do Próximo Mês</div>
              <div className="text-[11px] text-[#7C8492] mt-0.5">
                Já assumido em {formatYearMonth(nextMonth)}
              </div>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <span className="text-[15px] font-semibold text-[#F4F5F7] tabular-nums whitespace-nowrap">
                {formatBRL(nextMonthCents)}
              </span>
              <ChevronRight className="h-4 w-4 text-[#7C8492] group-hover:text-[#F4F5F7] transition" />
            </div>
          </button>
        </section>
      </div>

      {/* Empty state CTA if no cards */}
      {summary.cards.length === 0 && (
        <div className="rounded-xl border border-dashed border-[#242830] bg-[#121417] p-8 text-center space-y-3">
          <div className="text-base font-semibold text-[#F4F5F7]">
            Comece cadastrando seus cartões (Bradesco, Itaú, Nubank...)
          </div>
          <p className="text-xs sm:text-sm text-[#9CA3AF] max-w-md mx-auto">
            Informe fechamento, vencimento e limite para ativar o cálculo de faturas, melhor dia de compra e importação de extratos.
          </p>
          <Link
            to="/cards"
            className="inline-flex items-center gap-2 rounded-lg bg-[#10B981] px-4 py-2.5 text-sm font-semibold text-[#04130D] hover:bg-[#059669] transition"
          >
            Cadastrar Primeiro Cartão
            <ArrowRight className="h-4 w-4" />
          </Link>
        </div>
      )}

      {/* Row 2: Compact Card Health Strip */}
      {visibleCards.length > 0 && (
        <section className="space-y-2.5">
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-[11px] font-semibold uppercase tracking-[0.06em] text-[#9CA3AF]">
              Meus Cartões & Melhor Janela
            </h2>
            <Link
              to="/cards"
              className="inline-flex items-center gap-1 text-xs font-medium text-[#34D399] hover:text-emerald-300 transition whitespace-nowrap"
            >
              Gerenciar cartões
              <ArrowRight className="h-3.5 w-3.5" />
            </Link>
          </div>

          <div
            className={`grid grid-cols-1 ${visibleCards.length > 1 ? 'lg:grid-cols-2' : ''} gap-4`}
          >
            {visibleCards.map((card) => {
              const cardOver = card.limit.available_cents < 0
              const pctUsed = Math.min(100, Math.max(0, card.limit.utilization_percent))
              const shortBestDate = formatDateBR(card.next_best_purchase_date).slice(0, 5)
              return (
                <div
                  key={card.id}
                  className="relative rounded-xl border border-[#242830] bg-[#121417] pl-5 pr-4 py-4 overflow-hidden space-y-3.5"
                >
                  <span
                    className="absolute left-0 top-0 bottom-0 w-[3px]"
                    style={{ backgroundColor: card.color || '#10B981' }}
                    aria-hidden="true"
                  />

                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <div className="text-sm font-semibold text-[#F4F5F7] truncate">{card.name}</div>
                      <div className="text-xs text-[#9CA3AF] mt-0.5 flex flex-wrap items-center gap-x-1.5 gap-y-0.5">
                        {card.last_four && (
                          <span className="font-mono text-[#D1D5DB]">•••• {card.last_four}</span>
                        )}
                        {card.last_four && <span aria-hidden="true">·</span>}
                        <span>Fecha dia {card.closing_day}</span>
                        <span aria-hidden="true">·</span>
                        <span>Vence dia {card.due_day}</span>
                      </div>
                    </div>

                    {card.is_best_window_today ? (
                      <span className="shrink-0 rounded-md border border-emerald-500/30 bg-emerald-500/12 px-2.5 py-1 text-[11px] font-medium text-[#34D399] whitespace-nowrap">
                        Melhor janela hoje
                      </span>
                    ) : (
                      <span className="shrink-0 rounded-md border border-[#242830] bg-[#181B20] px-2.5 py-1 text-[11px] text-[#9CA3AF] whitespace-nowrap">
                        Melhor dia: {card.best_purchase_day} ({shortBestDate})
                      </span>
                    )}
                  </div>

                  <div className="flex flex-wrap sm:flex-nowrap items-center gap-3">
                    <CreditCard className="h-4 w-4 text-[#7C8492] shrink-0 hidden sm:block" />
                    <div className="flex-1 min-w-[120px] h-1.5 rounded-full bg-[#1E222A] overflow-hidden">
                      <div
                        className={`h-full rounded-full transition-all ${
                          cardOver ? 'bg-[#F43F5E]' : 'bg-[#10B981]'
                        }`}
                        style={{ width: `${pctUsed}%` }}
                      />
                    </div>
                    <span
                      className={`text-xs tabular-nums whitespace-nowrap ${
                        cardOver ? 'text-[#FB7185] font-medium' : 'text-[#9CA3AF]'
                      }`}
                    >
                      {card.limit.utilization_percent.toFixed(0)}% usado
                    </span>
                    <Link
                      to={`/statements?card=${card.id}&month=${card.current_statement_month}`}
                      className="inline-flex items-center gap-1 text-xs font-medium text-[#D1D5DB] hover:text-[#34D399] transition whitespace-nowrap ml-auto sm:ml-2"
                    >
                      Ver fatura
                      <ArrowRight className="h-3.5 w-3.5" />
                    </Link>
                  </div>
                </div>
              )
            })}
          </div>
        </section>
      )}

      {/* Row 3: 7/5 Analytical Split (Future Projection + Categories) */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-4">
        {/* Future Projection (7 cols) */}
        <section className="xl:col-span-7 rounded-xl border border-[#242830] bg-[#121417] p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="font-display text-[15px] font-semibold text-[#F4F5F7]">
                Projeção de Faturas Futuras
              </h2>
              <div className="mt-1.5 flex items-center gap-4 text-[11px] text-[#9CA3AF]">
                <span className="inline-flex items-center gap-1.5">
                  <span className="h-2 w-2 rounded-full bg-[#F59E0B]" />
                  Parcelado
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span className="h-2 w-2 rounded-full bg-[#E2E8F0]" />
                  À vista
                </span>
              </div>
            </div>

            <div
              role="group"
              aria-label="Período da projeção"
              className="inline-flex rounded-lg border border-[#242830] bg-[#0E1013] p-0.5 text-xs"
            >
              {([3, 6, 12] as const).map((m) => (
                <button
                  key={m}
                  type="button"
                  onClick={() => setProjMonths(m)}
                  className={`rounded-md px-2.5 py-1 font-medium transition cursor-pointer ${
                    projMonths === m
                      ? 'bg-[#1D2128] text-[#F4F5F7]'
                      : 'text-[#7C8492] hover:text-[#D1D5DB]'
                  }`}
                >
                  {m}M
                </button>
              ))}
            </div>
          </div>

          <div className="h-64 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={chartData} margin={{ top: 8, right: 16, left: 0, bottom: 0 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="#1E222A" vertical={false} />
                <XAxis
                  dataKey="month"
                  stroke="#7C8492"
                  fontSize={11}
                  tickLine={false}
                  axisLine={false}
                  dy={6}
                />
                <YAxis
                  stroke="#7C8492"
                  fontSize={11}
                  tickLine={false}
                  axisLine={false}
                  tickFormatter={formatYAxis}
                  width={68}
                />
                <Tooltip
                  cursor={{ fill: 'rgba(255,255,255,0.03)' }}
                  contentStyle={{
                    backgroundColor: '#121417',
                    borderColor: '#242830',
                    borderRadius: '8px',
                    fontSize: '12px',
                    color: '#F4F5F7',
                  }}
                  labelStyle={{ color: '#9CA3AF', marginBottom: '4px' }}
                  formatter={(value: number, name: string) => [
                    formatBRL(Math.round(value * 100)),
                    name === 'parcelado' ? 'Parcelado' : 'À vista',
                  ]}
                />
                <Bar dataKey="parcelado" stackId="a" fill="#F59E0B" radius={[0, 0, 4, 4]} maxBarSize={56} />
                <Bar dataKey="vista" stackId="a" fill="#E2E8F0" radius={[4, 4, 0, 0]} maxBarSize={56} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </section>

        {/* Categories Breakdown (5 cols) */}
        <section className="xl:col-span-5 rounded-xl border border-[#242830] bg-[#121417] p-5 flex flex-col gap-4">
          <div className="flex items-center justify-between gap-2">
            <div>
              <h2 className="font-display text-[15px] font-semibold text-[#F4F5F7]">
                Por Categoria
              </h2>
              <p className="text-[11px] text-[#7C8492] mt-0.5">Clique para abrir lançamentos</p>
            </div>
            <input
              type="month"
              aria-label="Competência da distribuição por categoria"
              value={categoryMonth}
              onChange={(e) => setCategoryMonth(e.target.value)}
              className="rounded-lg border border-[#242830] bg-[#181B20] px-2.5 py-1.5 text-xs text-[#F4F5F7] hover:border-[#343A46] focus:border-[#10B981] focus:outline-none"
            />
          </div>

          {positiveCategories.length === 0 ? (
            <div className="py-16 text-center text-xs text-[#7C8492]">
              Sem lançamentos nesta competência ({formatYearMonth(categoryMonth)}).
            </div>
          ) : (
            <>
              <div className="h-36 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <PieChart>
                    <Pie
                      data={positiveCategories}
                      dataKey="amount_cents"
                      nameKey="category_name"
                      innerRadius={42}
                      outerRadius={66}
                      paddingAngle={2}
                      stroke="#121417"
                      strokeWidth={2}
                      className="cursor-pointer focus:outline-none"
                      onClick={(_, idx) => {
                        const entry = positiveCategories[idx]
                        if (entry) openCategoryTransactions(entry)
                      }}
                    >
                      {positiveCategories.map((entry, idx) => (
                        <Cell key={idx} fill={entry.color} cursor="pointer" />
                      ))}
                    </Pie>
                    <Tooltip
                      contentStyle={{
                        backgroundColor: '#121417',
                        borderColor: '#242830',
                        borderRadius: '8px',
                        fontSize: '12px',
                        color: '#F4F5F7',
                      }}
                      formatter={(val: number) => formatBRL(val)}
                    />
                  </PieChart>
                </ResponsiveContainer>
              </div>

              <div className="divide-y divide-[#1E222A] max-h-48 overflow-y-auto pr-1">
                {positiveCategories.map((c, idx) => (
                  <button
                    key={c.category_id ?? `uncat-${idx}`}
                    type="button"
                    onClick={() => openCategoryTransactions(c)}
                    title={`Ver lançamentos de ${c.category_name} em ${formatYearMonth(categoryMonth)}`}
                    className="w-full flex items-center justify-between text-xs px-1.5 py-2 hover:bg-[#181B20] rounded-md transition cursor-pointer group text-left"
                  >
                    <span className="flex items-center gap-2 text-[#D1D5DB] group-hover:text-[#F4F5F7] truncate">
                      <span
                        className="h-2 w-2 rounded-full shrink-0"
                        style={{ backgroundColor: c.color }}
                      />
                      <span className="truncate">{c.category_name}</span>
                    </span>
                    <span className="inline-flex items-center gap-1.5 font-medium tabular-nums shrink-0 ml-2">
                      <span className="text-[#F4F5F7]">{formatBRL(c.amount_cents)}</span>
                      <span className="text-[#7C8492] text-[11px]">
                        · {c.percent.toFixed(1).replace('.', ',')}%
                      </span>
                      <ChevronRight className="h-3.5 w-3.5 text-[#7C8492] group-hover:text-[#34D399] transition" />
                    </span>
                  </button>
                ))}
              </div>
            </>
          )}
        </section>
      </div>
    </div>
  )
}
