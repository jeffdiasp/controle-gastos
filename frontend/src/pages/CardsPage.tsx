import { useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { CalendarCheck2, Plus, Trash2, Edit3, X } from 'lucide-react'
import { api } from '../api/client'
import { LimitBar } from '../components/LimitBar'
import {
  formatDateBR,
  formatYearMonth,
  INSTITUTIONS,
  institutionLabel,
  parseBRLToCents,
} from '../utils/format'
import type { CardOverview } from '../types/api'

export function CardsPage() {
  const qc = useQueryClient()
  const { data: cards = [], isLoading } = useQuery({
    queryKey: ['cards'],
    queryFn: () => api.listCards(false),
  })

  const [modalOpen, setModalOpen] = useState(false)
  const [editing, setEditing] = useState<CardOverview | null>(null)

  const [name, setName] = useState('')
  const [institution, setInstitution] = useState('bradesco')
  const [lastFour, setLastFour] = useState('')
  const [brand, setBrand] = useState('visa')
  const [limitInput, setLimitInput] = useState('5.000,00')
  const [closingDay, setClosingDay] = useState(25)
  const [dueDay, setDueDay] = useState(5)
  const [color, setColor] = useState('#dc2626')
  const [error, setError] = useState<string | null>(null)

  const openNew = () => {
    setEditing(null)
    setName('')
    setInstitution('bradesco')
    setLastFour('')
    setBrand('visa')
    setLimitInput('5.000,00')
    setClosingDay(25)
    setDueDay(5)
    setColor('#dc2626')
    setError(null)
    setModalOpen(true)
  }

  const openEdit = (c: CardOverview) => {
    setEditing(c)
    setName(c.name)
    setInstitution(c.institution)
    setLastFour(c.last_four)
    setBrand(c.brand || 'visa')
    setLimitInput((c.credit_limit_cents / 100).toFixed(2).replace('.', ','))
    setClosingDay(c.closing_day)
    setDueDay(c.due_day)
    setColor(c.color)
    setError(null)
    setModalOpen(true)
  }

  const saveMut = useMutation({
    mutationFn: () => {
      const payload = {
        name: name.trim(),
        institution,
        last_four: lastFour.trim().slice(0, 4),
        brand,
        credit_limit_cents: parseBRLToCents(limitInput),
        closing_day: Number(closingDay),
        due_day: Number(dueDay),
        color,
        is_active: true,
      }
      if (editing) return api.updateCard(editing.id, payload)
      return api.createCard(payload)
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['cards'] })
      qc.invalidateQueries({ queryKey: ['summary'] })
      setModalOpen(false)
    },
    onError: (err: Error) => setError(err.message),
  })

  const deleteMut = useMutation({
    mutationFn: api.deleteCard,
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['cards'] })
      qc.invalidateQueries({ queryKey: ['summary'] })
    },
  })

  const handleInstitutionChange = (val: string) => {
    setInstitution(val)
    const found = INSTITUTIONS.find((i) => i.value === val)
    if (found && !editing) setColor(found.color)
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-white">Meus Cartões</h1>
          <p className="text-sm text-slate-400">
            Configure fechamento, vencimento e limite real para alocação automática de faturas.
          </p>
        </div>

        <button
          onClick={openNew}
          className="inline-flex items-center gap-2 rounded-xl bg-indigo-600 px-4 py-2.5 text-sm font-medium text-white hover:bg-indigo-500 cursor-pointer"
        >
          <Plus className="h-4 w-4" />
          Novo Cartão
        </button>
      </div>

      {isLoading ? (
        <div className="py-12 text-center text-sm text-slate-400">Carregando cartões...</div>
      ) : cards.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-slate-700 bg-slate-900/50 p-10 text-center text-sm text-slate-400">
          Nenhum cartão cadastrado ainda. Clique em <strong>Novo Cartão</strong> para começar.
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
          {cards.map((card) => (
            <div
              key={card.id}
              className="rounded-2xl border border-slate-800 bg-slate-900/80 overflow-hidden"
            >
              <div
                className="p-5 text-white flex items-start justify-between"
                style={{
                  background: `linear-gradient(135deg, ${card.color} 0%, #0f172a 120%)`,
                }}
              >
                <div>
                  <div className="text-xs uppercase tracking-wider text-white/80">
                    {institutionLabel(card.institution)} · {card.brand.toUpperCase()}
                  </div>
                  <div className="text-lg font-bold mt-0.5">{card.name}</div>
                  {card.last_four && (
                    <div className="text-xs font-mono text-white/80 mt-1">•••• {card.last_four}</div>
                  )}
                </div>

                <div className="flex items-center gap-1.5">
                  <button
                    onClick={() => openEdit(card)}
                    className="rounded-lg bg-black/25 p-1.5 hover:bg-black/45 cursor-pointer"
                  >
                    <Edit3 className="h-4 w-4" />
                  </button>
                  <button
                    onClick={() => {
                      if (
                        window.confirm(
                          `Excluir o cartão "${card.name}"? Todos os lançamentos vinculados também serão removidos.`,
                        )
                      ) {
                        deleteMut.mutate(card.id)
                      }
                    }}
                    className="rounded-lg bg-black/25 p-1.5 hover:bg-rose-600/80 cursor-pointer"
                  >
                    <Trash2 className="h-4 w-4" />
                  </button>
                </div>
              </div>

              <div className="p-5 space-y-4">
                <div className="grid grid-cols-3 gap-3 text-center">
                  <div className="rounded-xl border border-slate-800 bg-slate-950/70 p-2.5">
                    <div className="text-[11px] text-slate-400">Fechamento</div>
                    <div className="text-base font-bold text-white">Dia {card.closing_day}</div>
                  </div>
                  <div className="rounded-xl border border-slate-800 bg-slate-950/70 p-2.5">
                    <div className="text-[11px] text-slate-400">Vencimento</div>
                    <div className="text-base font-bold text-white">Dia {card.due_day}</div>
                  </div>
                  <div className="rounded-xl border border-emerald-500/30 bg-emerald-500/10 p-2.5">
                    <div className="text-[11px] text-emerald-300 flex items-center justify-center gap-1">
                      <CalendarCheck2 className="h-3 w-3" />
                      Melhor Dia
                    </div>
                    <div className="text-base font-bold text-emerald-300">Dia {card.best_purchase_day}</div>
                  </div>
                </div>

                <LimitBar limit={card.limit} />

                <div className="text-xs text-slate-400 flex items-center justify-between pt-1">
                  <span>
                    Fatura atual: <strong className="text-slate-200">{formatYearMonth(card.current_statement_month)}</strong>
                  </span>
                  <span>
                    Próximo melhor dia: <strong className="text-slate-200">{formatDateBR(card.next_best_purchase_date)}</strong> ({card.days_until_due_if_bought_best}d prazo)
                  </span>
                </div>
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Modal Add/Edit Card */}
      {modalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 backdrop-blur-sm p-4">
          <div className="w-full max-w-lg rounded-2xl border border-slate-800 bg-slate-900 overflow-hidden shadow-2xl">
            <div className="flex items-center justify-between border-b border-slate-800 px-6 py-4">
              <h2 className="text-base font-semibold text-white">
                {editing ? 'Editar Cartão' : 'Cadastrar Novo Cartão'}
              </h2>
              <button onClick={() => setModalOpen(false)} className="text-slate-400 hover:text-white">
                <X className="h-5 w-5" />
              </button>
            </div>

            <form
              onSubmit={(e) => {
                e.preventDefault()
                saveMut.mutate()
              }}
              className="p-6 space-y-4"
            >
              {error && (
                <div className="rounded-xl border border-rose-500/40 bg-rose-500/10 px-3 py-2 text-xs text-rose-300">
                  {error}
                </div>
              )}

              <div>
                <label className="block text-xs text-slate-400 mb-1">Nome do cartão</label>
                <input
                  type="text"
                  required
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="Ex: Bradesco Visa Infinite, Itaú Personalité Black"
                  className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs text-slate-400 mb-1">Banco / Instituição</label>
                  <select
                    value={institution}
                    onChange={(e) => handleInstitutionChange(e.target.value)}
                    className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white"
                  >
                    {INSTITUTIONS.map((i) => (
                      <option key={i.value} value={i.value}>
                        {i.label}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-xs text-slate-400 mb-1">Bandeira</label>
                  <select
                    value={brand}
                    onChange={(e) => setBrand(e.target.value)}
                    className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white"
                  >
                    <option value="visa">Visa</option>
                    <option value="mastercard">Mastercard</option>
                    <option value="elo">Elo</option>
                    <option value="amex">American Express</option>
                    <option value="other">Outra</option>
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-3 gap-3">
                <div>
                  <label className="block text-xs text-slate-400 mb-1">Final (4 díg.)</label>
                  <input
                    type="text"
                    maxLength={4}
                    value={lastFour}
                    onChange={(e) => setLastFour(e.target.value.replace(/\D/g, ''))}
                    placeholder="4321"
                    className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white font-mono"
                  />
                </div>
                <div>
                  <label className="block text-xs text-slate-400 mb-1">Dia Fechamento</label>
                  <input
                    type="number"
                    min={1}
                    max={31}
                    required
                    value={closingDay}
                    onChange={(e) => setClosingDay(Number(e.target.value))}
                    className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white"
                  />
                </div>
                <div>
                  <label className="block text-xs text-slate-400 mb-1">Dia Vencimento</label>
                  <input
                    type="number"
                    min={1}
                    max={31}
                    required
                    value={dueDay}
                    onChange={(e) => setDueDay(Number(e.target.value))}
                    className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white"
                  />
                </div>
              </div>

              <div className="grid grid-cols-3 gap-3">
                <div className="col-span-2">
                  <label className="block text-xs text-slate-400 mb-1">Limite Total (R$)</label>
                  <input
                    type="text"
                    required
                    value={limitInput}
                    onChange={(e) => setLimitInput(e.target.value)}
                    placeholder="10.000,00"
                    className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white tabular-nums"
                  />
                </div>
                <div>
                  <label className="block text-xs text-slate-400 mb-1">Cor</label>
                  <input
                    type="color"
                    value={color}
                    onChange={(e) => setColor(e.target.value)}
                    className="h-10 w-full rounded-xl border border-slate-700 bg-slate-950 p-1 cursor-pointer"
                  />
                </div>
              </div>

              <div className="flex justify-end gap-2 pt-3 border-t border-slate-800">
                <button
                  type="button"
                  onClick={() => setModalOpen(false)}
                  className="rounded-xl border border-slate-700 px-4 py-2 text-sm text-slate-300"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={saveMut.isPending}
                  className="rounded-xl bg-indigo-600 px-5 py-2 text-sm font-medium text-white hover:bg-indigo-500"
                >
                  {saveMut.isPending ? 'Salvando...' : 'Salvar Cartão'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  )
}
