import { useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { CalendarCheck2, Edit3, Plus, Trash2 } from 'lucide-react'
import { api } from '../api/client'
import { LimitBar } from '../components/LimitBar'
import { ModalShell } from '../components/ModalShell'
import {
  formatDateBR,
  formatYearMonth,
  INSTITUTIONS,
  institutionLabel,
  parseBRLToCents,
} from '../utils/format'
import type { CardOverview } from '../types/api'

const INPUT_CLASS =
  'w-full rounded-lg border border-[#242830] bg-[#181B20] px-3 py-2 text-sm text-[#F4F5F7] placeholder-[#7C8492] hover:border-[#343A46] focus:border-[#10B981] focus:outline-none transition'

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
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-bold tracking-tight text-[#F4F5F7]">Meus Cartões</h1>
          <p className="text-xs sm:text-sm text-[#9CA3AF] mt-0.5">
            Configure fechamento, vencimento e limite real para alocação automática de faturas.
          </p>
        </div>

        <button
          type="button"
          onClick={openNew}
          className="inline-flex items-center gap-2 rounded-lg bg-[#10B981] px-4 py-2 text-xs font-semibold text-[#04130D] hover:bg-[#059669] transition cursor-pointer"
        >
          <Plus className="h-4 w-4 stroke-[2.5]" />
          Novo Cartão
        </button>
      </div>

      {isLoading ? (
        <div className="py-12 text-center text-sm text-[#9CA3AF]">Carregando cartões...</div>
      ) : cards.length === 0 ? (
        <div className="rounded-xl border border-dashed border-[#242830] bg-[#121417] p-10 text-center text-sm text-[#9CA3AF]">
          Nenhum cartão cadastrado ainda. Clique em <strong className="text-[#F4F5F7]">Novo Cartão</strong> para começar.
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          {cards.map((card) => (
            <div
              key={card.id}
              className="relative rounded-xl border border-[#242830] bg-[#121417] overflow-hidden pl-1"
            >
              <span
                className="absolute left-0 top-0 bottom-0 w-1"
                style={{ backgroundColor: card.color || '#10B981' }}
                aria-hidden="true"
              />

              <div className="px-5 py-4 border-b border-[#1E222A] flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <div className="flex items-center gap-2 text-[11px] uppercase tracking-wider text-[#9CA3AF]">
                    <span>{institutionLabel(card.institution)}</span>
                    <span aria-hidden="true">·</span>
                    <span>{card.brand.toUpperCase()}</span>
                  </div>
                  <div className="font-display text-lg font-bold text-[#F4F5F7] mt-0.5 truncate">
                    {card.name}
                  </div>
                  {card.last_four && (
                    <div className="text-xs font-mono text-[#9CA3AF] mt-1">•••• {card.last_four}</div>
                  )}
                </div>

                <div className="flex items-center gap-1.5 shrink-0">
                  <button
                    type="button"
                    aria-label={`Editar cartão ${card.name}`}
                    title="Editar cartão"
                    onClick={() => openEdit(card)}
                    className="h-9 w-9 inline-flex items-center justify-center rounded-lg border border-[#242830] bg-[#181B20] text-[#9CA3AF] hover:border-[#343A46] hover:text-[#F4F5F7] transition cursor-pointer"
                  >
                    <Edit3 className="h-4 w-4" />
                  </button>
                  <button
                    type="button"
                    aria-label={`Excluir cartão ${card.name}`}
                    title="Excluir cartão"
                    onClick={() => {
                      if (
                        window.confirm(
                          `Excluir o cartão "${card.name}"? Todos os lançamentos vinculados também serão removidos.`,
                        )
                      ) {
                        deleteMut.mutate(card.id)
                      }
                    }}
                    className="h-9 w-9 inline-flex items-center justify-center rounded-lg border border-[#242830] bg-[#181B20] text-[#9CA3AF] hover:border-rose-500/40 hover:bg-rose-500/12 hover:text-[#FB7185] transition cursor-pointer"
                  >
                    <Trash2 className="h-4 w-4" />
                  </button>
                </div>
              </div>

              <div className="p-5 space-y-4">
                <div className="grid grid-cols-3 gap-2.5 text-center">
                  <div className="rounded-lg border border-[#242830] bg-[#181B20] p-2.5">
                    <div className="text-[11px] text-[#9CA3AF]">Fechamento</div>
                    <div className="text-sm font-bold text-[#F4F5F7] mt-0.5 tabular-nums">
                      Dia {card.closing_day}
                    </div>
                  </div>
                  <div className="rounded-lg border border-[#242830] bg-[#181B20] p-2.5">
                    <div className="text-[11px] text-[#9CA3AF]">Vencimento</div>
                    <div className="text-sm font-bold text-[#F4F5F7] mt-0.5 tabular-nums">
                      Dia {card.due_day}
                    </div>
                  </div>
                  <div className="rounded-lg border border-emerald-500/30 bg-emerald-500/10 p-2.5">
                    <div className="text-[11px] text-[#34D399] flex items-center justify-center gap-1">
                      <CalendarCheck2 className="h-3 w-3 shrink-0" />
                      Melhor Dia
                    </div>
                    <div className="text-sm font-bold text-[#34D399] mt-0.5 tabular-nums">
                      Dia {card.best_purchase_day}
                    </div>
                  </div>
                </div>

                <LimitBar limit={card.limit} />

                <div className="text-xs text-[#9CA3AF] flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-[#1E222A]">
                  <span>
                    Fatura atual:{' '}
                    <strong className="text-[#F4F5F7]">{formatYearMonth(card.current_statement_month)}</strong>
                  </span>
                  <span>
                    Próximo melhor dia:{' '}
                    <strong className="text-[#F4F5F7] tabular-nums">
                      {formatDateBR(card.next_best_purchase_date)}
                    </strong>{' '}
                    ({card.days_until_due_if_bought_best}d prazo)
                  </span>
                </div>
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Modal Add/Edit Card */}
      <ModalShell
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        title={editing ? 'Editar Cartão' : 'Cadastrar Novo Cartão'}
        subtitle="Defina fechamento, vencimento e limite real para o cálculo de ciclo."
      >
        <form
          onSubmit={(e) => {
            e.preventDefault()
            saveMut.mutate()
          }}
          className="p-5 space-y-4"
        >
          {error && (
            <div
              role="alert"
              className="rounded-lg border border-rose-500/40 bg-rose-500/10 px-3 py-2 text-xs text-[#FB7185]"
            >
              {error}
            </div>
          )}

          <div>
            <label htmlFor="card-name" className="block text-xs text-[#9CA3AF] mb-1.5">
              Nome do cartão
            </label>
            <input
              id="card-name"
              type="text"
              required
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Ex: Bradesco Visa Infinite, Itaú Personalité Black"
              className={INPUT_CLASS}
            />
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label htmlFor="card-inst" className="block text-xs text-[#9CA3AF] mb-1.5">
                Banco / Instituição
              </label>
              <select
                id="card-inst"
                value={institution}
                onChange={(e) => handleInstitutionChange(e.target.value)}
                className={INPUT_CLASS}
              >
                {INSTITUTIONS.map((i) => (
                  <option key={i.value} value={i.value}>
                    {i.label}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label htmlFor="card-brand" className="block text-xs text-[#9CA3AF] mb-1.5">
                Bandeira
              </label>
              <select
                id="card-brand"
                value={brand}
                onChange={(e) => setBrand(e.target.value)}
                className={INPUT_CLASS}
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
              <label htmlFor="card-last4" className="block text-xs text-[#9CA3AF] mb-1.5">
                Final (4 díg.)
              </label>
              <input
                id="card-last4"
                type="text"
                maxLength={4}
                value={lastFour}
                onChange={(e) => setLastFour(e.target.value.replace(/\D/g, ''))}
                placeholder="4321"
                className={`${INPUT_CLASS} font-mono`}
              />
            </div>
            <div>
              <label htmlFor="card-close" className="block text-xs text-[#9CA3AF] mb-1.5">
                Fechamento
              </label>
              <input
                id="card-close"
                type="number"
                min={1}
                max={31}
                required
                value={closingDay}
                onChange={(e) => setClosingDay(Number(e.target.value))}
                className={`${INPUT_CLASS} tabular-nums`}
              />
            </div>
            <div>
              <label htmlFor="card-due" className="block text-xs text-[#9CA3AF] mb-1.5">
                Vencimento
              </label>
              <input
                id="card-due"
                type="number"
                min={1}
                max={31}
                required
                value={dueDay}
                onChange={(e) => setDueDay(Number(e.target.value))}
                className={`${INPUT_CLASS} tabular-nums`}
              />
            </div>
          </div>

          <div className="grid grid-cols-3 gap-3">
            <div className="col-span-2">
              <label htmlFor="card-limit" className="block text-xs text-[#9CA3AF] mb-1.5">
                Limite Total (R$)
              </label>
              <input
                id="card-limit"
                type="text"
                required
                value={limitInput}
                onChange={(e) => setLimitInput(e.target.value)}
                placeholder="10.000,00"
                className={`${INPUT_CLASS} tabular-nums`}
              />
            </div>
            <div>
              <label htmlFor="card-color" className="block text-xs text-[#9CA3AF] mb-1.5">
                Cor
              </label>
              <input
                id="card-color"
                type="color"
                value={color}
                onChange={(e) => setColor(e.target.value)}
                className="h-10 w-full rounded-lg border border-[#242830] bg-[#181B20] p-1 cursor-pointer"
              />
            </div>
          </div>

          <div className="flex justify-end gap-2 pt-3 border-t border-[#242830]">
            <button
              type="button"
              onClick={() => setModalOpen(false)}
              className="rounded-lg border border-[#242830] bg-[#181B20] px-4 py-2 text-sm text-[#9CA3AF] hover:text-[#F4F5F7] transition cursor-pointer"
            >
              Cancelar
            </button>
            <button
              type="submit"
              disabled={saveMut.isPending}
              className="rounded-lg bg-[#10B981] px-5 py-2 text-sm font-semibold text-[#04130D] hover:bg-[#059669] disabled:opacity-50 transition cursor-pointer"
            >
              {saveMut.isPending ? 'Salvando...' : 'Salvar Cartão'}
            </button>
          </div>
        </form>
      </ModalShell>
    </div>
  )
}
