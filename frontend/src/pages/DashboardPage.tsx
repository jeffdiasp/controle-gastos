import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Link } from 'react-router-dom'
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
import {
  ArrowRight,
  CalendarCheck2,
  CreditCard,
  Layers,
  ShieldCheck,
  TrendingUp,
} from 'lucide-react'
import { api } from '../api/client'
import { LimitBar } from '../components/LimitBar'
import {
  currentYearMonth,
  formatBRL,
  formatDateBR,
  formatYearMonth,
  institutionLabel,
} from '../utils/format'

export function DashboardPage() {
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

  if (isLoading || !summary) {
    return (
      <div className="py-16 text-center text-sm text-slate-400">
        Carregando painel do CardPulse...
      </div>
    )
  }

  const chartData = projection.map((p) => ({
    month: formatYearMonth(p.month),
    rawMonth: p.month,
    vista: Number((p.one_time_cents / 100).toFixed(2)),
    parcelado: Number((p.installment_cents / 100).toFixed(2)),
    total: Number((p.total_cents / 100).toFixed(2)),
  }))

  const positiveCategories = categories.filter((c) => c.amount_cents > 0)

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-white">Visão Geral</h1>
          <p className="text-sm text-slate-400">
            Limite real comprometido, faturas atuais e projeção dos próximos meses.
          </p>
        </div>

        <div className="flex items-center gap-2">
          <select
            value={selectedCardId}
            onChange={(e) => setSelectedCardId(Number(e.target.value))}
            className="rounded-xl border border-slate-800 bg-slate-900 px-3 py-2 text-xs text-slate-200 focus:border-indigo-500 focus:outline-none"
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

      {/* KPI Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        <div className="rounded-2xl border border-slate-800 bg-slate-900/80 p-5">
          <div className="flex items-center justify-between text-xs text-slate-400">
            <span>Limite Livre Real</span>
            <ShieldCheck className="h-4 w-4 text-emerald-400" />
          </div>
          <div className="mt-2 text-2xl font-bold text-emerald-400 tabular-nums">
            {formatBRL(summary.consolidated.available_cents)}
          </div>
          <div className="mt-1 text-[11px] text-slate-500 tabular-nums">
            de {formatBRL(summary.consolidated.credit_limit_cents)} totais (
            {summary.consolidated.utilization_percent.toFixed(1)}% usado)
          </div>
        </div>

        <div className="rounded-2xl border border-slate-800 bg-slate-900/80 p-5">
          <div className="flex items-center justify-between text-xs text-slate-400">
            <span>Faturas Abertas Atuais</span>
            <CreditCard className="h-4 w-4 text-indigo-400" />
          </div>
          <div className="mt-2 text-2xl font-bold text-white tabular-nums">
            {formatBRL(summary.consolidated.current_statement_cents)}
          </div>
          <div className="mt-1 text-[11px] text-slate-500">
            Ciclo aberto em andamento
          </div>
        </div>

        <div className="rounded-2xl border border-slate-800 bg-slate-900/80 p-5">
          <div className="flex items-center justify-between text-xs text-slate-400">
            <span>Parcelas Futuras Assumidas</span>
            <Layers className="h-4 w-4 text-amber-400" />
          </div>
          <div className="mt-2 text-2xl font-bold text-amber-300 tabular-nums">
            {formatBRL(summary.consolidated.future_installments_cents)}
          </div>
          <div className="mt-1 text-[11px] text-slate-500">
            Comprometido nos meses seguintes
          </div>
        </div>

        <div className="rounded-2xl border border-slate-800 bg-slate-900/80 p-5">
          <div className="flex items-center justify-between text-xs text-slate-400">
            <span>Comprometido Próximo Mês</span>
            <TrendingUp className="h-4 w-4 text-sky-400" />
          </div>
          <div className="mt-2 text-2xl font-bold text-sky-300 tabular-nums">
            {formatBRL(summary.next_month_total_cents)}
          </div>
          <div className="mt-1 text-[11px] text-slate-500">
            Piso já assumido antes do mês virar
          </div>
        </div>
      </div>

      {/* Empty state CTA if no cards */}
      {summary.cards.length === 0 && (
        <div className="rounded-2xl border border-dashed border-slate-700 bg-slate-900/50 p-8 text-center space-y-3">
          <div className="text-base font-semibold text-white">
            Comece cadastrando seus cartões (Bradesco, Itaú, Nubank...)
          </div>
          <p className="text-sm text-slate-400 max-w-md mx-auto">
            Informe o dia de fechamento, vencimento e limite para ativar o cálculo automático de faturas, melhor dia de compra e importação de extratos.
          </p>
          <Link
            to="/cards"
            className="inline-flex items-center gap-2 rounded-xl bg-indigo-600 px-5 py-2.5 text-sm font-medium text-white hover:bg-indigo-500"
          >
            Cadastrar Primeiro Cartão
            <ArrowRight className="h-4 w-4" />
          </Link>
        </div>
      )}

      {/* Cards Health & Best Purchase Day */}
      {summary.cards.length > 0 && (
        <div className="space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-semibold uppercase tracking-wider text-slate-400">
              Meus Cartões & Melhor Dia de Compra
            </h2>
            <Link to="/cards" className="text-xs text-indigo-400 hover:text-indigo-300">
              Gerenciar cartões →
            </Link>
          </div>
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            {summary.cards.map((card) => (
              <div
                key={card.id}
                className="rounded-2xl border border-slate-800 bg-slate-900/80 p-5 space-y-4"
              >
                <div className="flex items-start justify-between gap-3">
                  <div className="flex items-center gap-3">
                    <div
                      className="h-10 w-10 rounded-xl flex items-center justify-center text-white font-bold text-xs shadow-md"
                      style={{ backgroundColor: card.color }}
                    >
                      {card.last_four || 'CARD'}
                    </div>
                    <div>
                      <div className="font-semibold text-white">{card.name}</div>
                      <div className="text-xs text-slate-400">
                        {institutionLabel(card.institution)} · Fecha dia {card.closing_day} · Vence dia{' '}
                        {card.due_day}
                      </div>
                    </div>
                  </div>

                  {card.is_best_window_today ? (
                    <span className="inline-flex items-center gap-1 rounded-full border border-emerald-500/40 bg-emerald-500/15 px-2.5 py-1 text-[11px] font-medium text-emerald-300">
                      <CalendarCheck2 className="h-3.5 w-3.5" />
                      Melhor janela hoje!
                    </span>
                  ) : (
                    <span className="inline-flex items-center gap-1 rounded-full border border-slate-700 bg-slate-800/80 px-2.5 py-1 text-[11px] text-slate-300">
                      Melhor dia: {card.best_purchase_day} ({formatDateBR(card.next_best_purchase_date)})
                    </span>
                  )}
                </div>

                <LimitBar limit={card.limit} />

                <div className="flex items-center justify-between pt-2 border-t border-slate-800/80 text-xs">
                  <span className="text-slate-400">
                    Fatura aberta: <strong className="text-slate-200">{formatYearMonth(card.current_statement_month)}</strong>{' '}
                    · Prazo máx: {card.days_until_due_if_bought_best} dias
                  </span>
                  <Link
                    to={`/statements?card=${card.id}&month=${card.current_statement_month}`}
                    className="text-indigo-400 hover:text-indigo-300 font-medium"
                  >
                    Ver fatura →
                  </Link>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Charts Row: Future Projection + Categories */}
      <div className="grid grid-cols-1 xl:grid-cols-3 gap-6">
        <div className="xl:col-span-2 rounded-2xl border border-slate-800 bg-slate-900/80 p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-base font-semibold text-white">Projeção de Faturas Futuras</h2>
              <p className="text-xs text-slate-400">
                Quanto da sua renda já está comprometida nos próximos meses (à vista vs. parcelado).
              </p>
            </div>
            <div className="inline-flex rounded-xl border border-slate-800 bg-slate-950 p-1 text-xs">
              {([3, 6, 12] as const).map((m) => (
                <button
                  key={m}
                  onClick={() => setProjMonths(m)}
                  className={`rounded-lg px-3 py-1 font-medium transition cursor-pointer ${
                    projMonths === m
                      ? 'bg-indigo-600 text-white'
                      : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  {m} meses
                </button>
              ))}
            </div>
          </div>

          <div className="h-72 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={chartData} margin={{ top: 10, right: 12, left: 0, bottom: 0 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="#1e293b" vertical={false} />
                <XAxis dataKey="month" stroke="#94a3b8" fontSize={12} tickLine={false} axisLine={false} />
                <YAxis
                  stroke="#94a3b8"
                  fontSize={12}
                  tickLine={false}
                  axisLine={false}
                  tickFormatter={(v) => `R$${v}`}
                />
                <Tooltip
                  contentStyle={{
                    backgroundColor: '#0f172a',
                    borderColor: '#334155',
                    borderRadius: '12px',
                    fontSize: '12px',
                  }}
                  formatter={(value: number, name: string) => [
                    formatBRL(Math.round(value * 100)),
                    name === 'parcelado' ? 'Parcelado' : 'À vista',
                  ]}
                />
                <Bar dataKey="parcelado" stackId="a" fill="#f59e0b" radius={[0, 0, 4, 4]} />
                <Bar dataKey="vista" stackId="a" fill="#6366f1" radius={[6, 6, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>

        <div className="rounded-2xl border border-slate-800 bg-slate-900/80 p-5 space-y-4">
          <div className="flex items-center justify-between gap-2">
            <div>
              <h2 className="text-base font-semibold text-white">Por Categoria</h2>
              <p className="text-xs text-slate-400">Distribuição na fatura</p>
            </div>
            <input
              type="month"
              value={categoryMonth}
              onChange={(e) => setCategoryMonth(e.target.value)}
              className="rounded-lg border border-slate-800 bg-slate-950 px-2.5 py-1 text-xs text-slate-200"
            />
          </div>

          {positiveCategories.length === 0 ? (
            <div className="py-16 text-center text-xs text-slate-500">
              Sem lançamentos nesta competência ({formatYearMonth(categoryMonth)}).
            </div>
          ) : (
            <>
              <div className="h-44 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <PieChart>
                    <Pie
                      data={positiveCategories}
                      dataKey="amount_cents"
                      nameKey="category_name"
                      innerRadius={45}
                      outerRadius={72}
                      paddingAngle={2}
                    >
                      {positiveCategories.map((entry, idx) => (
                        <Cell key={idx} fill={entry.color} />
                      ))}
                    </Pie>
                    <Tooltip
                      contentStyle={{
                        backgroundColor: '#0f172a',
                        borderColor: '#334155',
                        borderRadius: '12px',
                        fontSize: '12px',
                      }}
                      formatter={(val: number) => formatBRL(val)}
                    />
                  </PieChart>
                </ResponsiveContainer>
              </div>

              <div className="space-y-2 max-h-40 overflow-y-auto pr-1">
                {positiveCategories.map((c, idx) => (
                  <div key={idx} className="flex items-center justify-between text-xs">
                    <span className="flex items-center gap-2 text-slate-300 truncate">
                      <span
                        className="h-2.5 w-2.5 rounded-full shrink-0"
                        style={{ backgroundColor: c.color }}
                      />
                      <span className="truncate">{c.category_name}</span>
                    </span>
                    <span className="text-slate-200 font-medium tabular-nums shrink-0 ml-2">
                      {formatBRL(c.amount_cents)}{' '}
                      <span className="text-slate-500">({c.percent.toFixed(0)}%)</span>
                    </span>
                  </div>
                ))}
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  )
}
