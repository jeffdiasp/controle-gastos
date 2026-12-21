import { useEffect, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  FileUp,
  History,
  RotateCcw,
  Upload,
} from 'lucide-react'
import { api } from '../api/client'
import { formatBRL, formatDateBR, formatYearMonth, institutionLabel } from '../utils/format'
import type { ImportPreviewItem, ImportPreviewResponse } from '../types/api'

interface EditablePreviewItem extends ImportPreviewItem {
  category_id: number | null
  tags_text: string
}

const INPUT_CLASS =
  'w-full rounded-lg border border-[#242830] bg-[#181B20] px-3 py-2 text-xs text-[#F4F5F7] placeholder-[#7C8492] hover:border-[#343A46] focus:border-[#10B981] focus:outline-none transition'

export function ImportPage() {
  const qc = useQueryClient()
  const { data: cards = [] } = useQuery({ queryKey: ['cards'], queryFn: () => api.listCards(false) })
  const { data: categories = [] } = useQuery({ queryKey: ['categories'], queryFn: api.listCategories })
  const { data: batches = [] } = useQuery({ queryKey: ['imports'], queryFn: api.listImports })

  const [cardId, setCardId] = useState<number>(0)
  const [bankHint, setBankHint] = useState('auto')
  const [stmtOverride, setStmtOverride] = useState('')
  const [pdfPassword, setPdfPassword] = useState('')
  const [invertSign, setInvertSign] = useState(false)
  const [skipPayments, setSkipPayments] = useState(true)
  const [file, setFile] = useState<File | null>(null)
  const [preview, setPreview] = useState<ImportPreviewResponse | null>(null)
  const [items, setItems] = useState<EditablePreviewItem[]>([])
  const [error, setError] = useState<string | null>(null)
  const [successMsg, setSuccessMsg] = useState<string | null>(null)

  useEffect(() => {
    if (cards.length > 0 && cardId === 0) {
      setCardId(cards[0].id)
    }
  }, [cards, cardId])

  const previewMut = useMutation({
    mutationFn: () => {
      if (!file) throw new Error('Selecione um arquivo primeiro.')
      if (!cardId) throw new Error('Selecione um cartão primeiro.')
      const fd = new FormData()
      fd.append('file', file)
      fd.append('card_id', String(cardId))
      fd.append('bank_hint', bankHint)
      if (stmtOverride) fd.append('statement_month', stmtOverride)
      if (pdfPassword) fd.append('pdf_password', pdfPassword)
      fd.append('invert_sign', String(invertSign))
      fd.append('skip_payments', String(skipPayments))
      return api.previewImport(fd)
    },
    onSuccess: (res) => {
      setError(null)
      setSuccessMsg(null)
      setPreview(res)
      setItems(
        res.items.map((it) => ({
          ...it,
          category_id: it.suggested_category_id ?? null,
          tags_text: (it.suggested_tags ?? []).join(', '),
        })),
      )
    },
    onError: (err: Error) => {
      setError(err.message)
      setPreview(null)
      setItems([])
    },
  })

  const commitMut = useMutation({
    mutationFn: () => {
      if (!preview) throw new Error('Nenhum preview ativo')
      const selected = items.filter((it) => it.selected)
      if (selected.length === 0) throw new Error('Selecione pelo menos um item para importar.')

      return api.commitImport({
        card_id: preview.card_id,
        filename: preview.filename,
        file_format: preview.file_format,
        bank_profile: preview.bank_profile,
        statement_month: preview.statement_month,
        total_rows: preview.total_rows,
        skipped_duplicates: items.length - selected.length,
        items: selected.map((it) => ({
          purchase_date: it.purchase_date,
          statement_month: it.statement_month,
          description: it.description,
          raw_description: it.raw_description,
          amount_cents: it.amount_cents,
          installment_current: it.installment_current,
          installment_total: it.installment_total,
          project_future_installments: it.project_future_installments,
          kind: it.kind,
          category_id: it.category_id,
          tags: it.tags_text
            .split(/[,\s]+/)
            .map((t) => t.replace(/^#/, '').trim())
            .filter(Boolean),
          fingerprint: it.fingerprint,
        })),
      })
    },
    onSuccess: (batch) => {
      qc.invalidateQueries({ queryKey: ['imports'] })
      qc.invalidateQueries({ queryKey: ['transactions'] })
      qc.invalidateQueries({ queryKey: ['summary'] })
      qc.invalidateQueries({ queryKey: ['cards'] })
      qc.invalidateQueries({ queryKey: ['statements'] })
      qc.invalidateQueries({ queryKey: ['statement-detail'] })
      qc.invalidateQueries({ queryKey: ['projection'] })
      qc.invalidateQueries({ queryKey: ['by-category'] })
      setSuccessMsg(
        `Importação concluída! ${batch.imported_rows} lançamentos salvos (${batch.skipped_duplicates} ignorados/duplicados).`,
      )
      setPreview(null)
      setItems([])
      setFile(null)
    },
    onError: (err: Error) => setError(err.message),
  })

  const undoMut = useMutation({
    mutationFn: api.undoImport,
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['imports'] })
      qc.invalidateQueries({ queryKey: ['transactions'] })
      qc.invalidateQueries({ queryKey: ['summary'] })
      qc.invalidateQueries({ queryKey: ['cards'] })
      qc.invalidateQueries({ queryKey: ['projection'] })
      qc.invalidateQueries({ queryKey: ['statement-detail'] })
      qc.invalidateQueries({ queryKey: ['by-category'] })
    },
  })

  const updateItem = (idx: number, patch: Partial<EditablePreviewItem>) => {
    setItems((prev) => prev.map((it, i) => (i === idx ? { ...it, ...patch } : it)))
  }

  const selectedItems = items.filter((it) => it.selected)
  const selectedTotal = selectedItems.reduce((acc, it) => acc + it.amount_cents, 0)

  return (
    <div className="space-y-5">
      <div>
        <h1 className="font-display text-2xl font-bold tracking-tight text-[#F4F5F7]">
          Importar Extrato / Fatura
        </h1>
        <p className="text-xs sm:text-sm text-[#9CA3AF] mt-0.5">
          Suporte nativo a <strong className="text-[#D1D5DB]">CSV</strong>,{' '}
          <strong className="text-[#D1D5DB]">OFX</strong>,{' '}
          <strong className="text-[#D1D5DB]">PDF</strong> (com senha) e{' '}
          <strong className="text-[#D1D5DB]">XLS/XLSX</strong> do Bradesco, Itaú, Nubank e Inter — com deduplicação e projeção de parcelas.
        </p>
      </div>

      {error && (
        <div
          role="alert"
          className="rounded-lg border border-rose-500/40 bg-rose-500/10 px-4 py-3 text-xs text-[#FB7185]"
        >
          {error}
        </div>
      )}

      {successMsg && (
        <div
          role="status"
          className="rounded-lg border border-emerald-500/35 bg-emerald-500/12 px-4 py-3 text-xs text-[#D1FAE5] flex items-center gap-2"
        >
          <CheckCircle2 className="h-4 w-4 text-[#34D399] shrink-0" />
          {successMsg}
        </div>
      )}

      {/* Step 1: Upload Form */}
      <div className="rounded-xl border border-[#242830] bg-[#121417] p-5 space-y-5">
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          <div>
            <label htmlFor="imp-card" className="block text-xs text-[#9CA3AF] mb-1.5">
              Cartão de destino
            </label>
            <select
              id="imp-card"
              value={cardId}
              onChange={(e) => setCardId(Number(e.target.value))}
              className={INPUT_CLASS}
            >
              {cards.length === 0 && <option value={0}>Cadastre um cartão primeiro</option>}
              {cards.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label htmlFor="imp-bank" className="block text-xs text-[#9CA3AF] mb-1.5">
              Banco / Perfil
            </label>
            <select
              id="imp-bank"
              value={bankHint}
              onChange={(e) => setBankHint(e.target.value)}
              className={INPUT_CLASS}
            >
              <option value="auto">Auto-detectar</option>
              <option value="bradesco">Bradesco</option>
              <option value="itau">Itaú / Itaucard</option>
              <option value="nubank">Nubank</option>
              <option value="inter">Banco Inter</option>
              <option value="generic">Genérico</option>
            </select>
          </div>

          <div>
            <label htmlFor="imp-month" className="block text-xs text-[#9CA3AF] mb-1.5">
              Fatura alvo (opcional)
            </label>
            <input
              id="imp-month"
              type="month"
              value={stmtOverride}
              onChange={(e) => setStmtOverride(e.target.value)}
              className={INPUT_CLASS}
            />
          </div>

          <div>
            <label htmlFor="imp-pwd" className="block text-xs text-[#9CA3AF] mb-1.5">
              Senha PDF (se protegido)
            </label>
            <input
              id="imp-pwd"
              type="password"
              value={pdfPassword}
              onChange={(e) => setPdfPassword(e.target.value)}
              placeholder="Ex: 6 dígitos do CPF"
              className={INPUT_CLASS}
            />
          </div>
        </div>

        <label
          className={`flex flex-col items-center justify-center rounded-xl border border-dashed p-7 cursor-pointer transition ${
            file
              ? 'border-[#10B981]/60 bg-emerald-500/6'
              : 'border-[#343A46] bg-[#181B20]/60 hover:border-[#10B981]/60 hover:bg-[#181B20]'
          }`}
        >
          <FileUp className={`h-7 w-7 mb-2 ${file ? 'text-[#34D399]' : 'text-[#9CA3AF]'}`} />
          <div className="text-sm font-medium text-[#F4F5F7] text-center break-all">
            {file ? file.name : 'Clique para selecionar a fatura (.csv, .ofx, .pdf, .xls, .xlsx)'}
          </div>
          <div className="text-xs text-[#7C8492] mt-1 text-center">
            Nada é gravado no banco antes da sua revisão no preview abaixo.
          </div>
          <input
            type="file"
            accept=".csv,.ofx,.pdf,.xls,.xlsx,.txt"
            onChange={(e) => setFile(e.target.files?.[0] ?? null)}
            className="hidden"
          />
        </label>

        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="flex flex-wrap items-center gap-5 text-xs text-[#D1D5DB]">
            <label className="inline-flex items-center gap-2 cursor-pointer">
              <input
                type="checkbox"
                checked={skipPayments}
                onChange={(e) => setSkipPayments(e.target.checked)}
                className="rounded border-[#343A46] bg-[#181B20]"
              />
              Ignorar linhas de "Pagamento Efetuado"
            </label>
            <label className="inline-flex items-center gap-2 cursor-pointer">
              <input
                type="checkbox"
                checked={invertSign}
                onChange={(e) => setInvertSign(e.target.checked)}
                className="rounded border-[#343A46] bg-[#181B20]"
              />
              Inverter sinal dos valores (+/-)
            </label>
          </div>

          <button
            type="button"
            onClick={() => previewMut.mutate()}
            disabled={!file || !cardId || previewMut.isPending}
            className="inline-flex items-center gap-2 rounded-lg bg-[#10B981] px-4 py-2 text-xs font-semibold text-[#04130D] hover:bg-[#059669] disabled:opacity-40 transition cursor-pointer"
          >
            <Upload className="h-4 w-4" />
            {previewMut.isPending ? 'Analisando arquivo...' : 'Analisar e Pré-visualizar'}
          </button>
        </div>
      </div>

      {/* Step 2: Interactive Preview */}
      {preview && (
        <div className="rounded-xl border border-[#242830] bg-[#121417] overflow-hidden space-y-4">
          <div className="p-5 border-b border-[#242830] flex flex-wrap items-center justify-between gap-4">
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="font-display text-base font-bold text-[#F4F5F7]">
                  Preview da Importação
                </h2>
                <span className="rounded-md bg-[#181B20] border border-[#242830] px-2 py-0.5 text-[11px] uppercase text-[#34D399] font-semibold">
                  {preview.file_format} · {institutionLabel(preview.bank_profile)}
                </span>
              </div>
              <div className="text-xs text-[#9CA3AF] mt-1">
                {preview.new_rows} novos · {preview.duplicate_rows} duplicados/conciliados ·{' '}
                {preview.possible_match_rows} possíveis conciliações manuais
              </div>
            </div>

            <div className="flex items-center gap-4">
              <div className="text-right">
                <div className="text-[11px] text-[#9CA3AF]">
                  Selecionados ({selectedItems.length}/{items.length})
                </div>
                <div className="font-display text-lg font-bold text-[#F4F5F7] tabular-nums whitespace-nowrap">
                  {formatBRL(selectedTotal)}
                </div>
              </div>
              <button
                type="button"
                onClick={() => commitMut.mutate()}
                disabled={selectedItems.length === 0 || commitMut.isPending}
                className="rounded-lg bg-[#10B981] px-4 py-2 text-xs font-semibold text-[#04130D] hover:bg-[#059669] disabled:opacity-40 transition cursor-pointer whitespace-nowrap"
              >
                {commitMut.isPending ? 'Importando...' : `Confirmar (${selectedItems.length})`}
              </button>
            </div>
          </div>

          {preview.warnings.length > 0 && (
            <div className="mx-5 rounded-lg border border-amber-500/30 bg-amber-500/10 p-3 text-xs text-amber-200 space-y-1">
              <div className="font-semibold flex items-center gap-1.5 text-[#FBBF24]">
                <AlertTriangle className="h-3.5 w-3.5" />
                Avisos do parser
              </div>
              {preview.warnings.map((w, i) => (
                <div key={i}>• {w}</div>
              ))}
            </div>
          )}

          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-y border-[#242830] bg-[#0E1013] text-[11px] uppercase tracking-wider text-[#7C8492]">
                <tr>
                  <th className="px-3 py-2.5 font-semibold">Imp.</th>
                  <th className="px-3 py-2.5 font-semibold">Status</th>
                  <th className="px-3 py-2.5 font-semibold">Data / Fatura</th>
                  <th className="px-3 py-2.5 font-semibold">Estabelecimento</th>
                  <th className="px-3 py-2.5 font-semibold">Parcela</th>
                  <th className="px-3 py-2.5 font-semibold">Categoria</th>
                  <th className="px-3 py-2.5 font-semibold">Tags</th>
                  <th className="px-3 py-2.5 font-semibold text-right">Valor</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#1E222A]">
                {items.map((it, idx) => (
                  <tr
                    key={idx}
                    className={it.selected ? 'hover:bg-[#181B20]/60' : 'opacity-45 bg-[#0E1013]/60'}
                  >
                    <td className="px-3 py-2.5">
                      <input
                        type="checkbox"
                        aria-label={`Selecionar ${it.description}`}
                        checked={it.selected}
                        onChange={(e) => updateItem(idx, { selected: e.target.checked })}
                        className="rounded border-[#343A46] bg-[#181B20]"
                      />
                    </td>
                    <td className="px-3 py-2.5 whitespace-nowrap">
                      {it.duplicate_status === 'new' && (
                        <span className="rounded-md bg-emerald-500/12 border border-emerald-500/25 px-1.5 py-0.5 text-[10px] text-[#34D399]">
                          Novo
                        </span>
                      )}
                      {it.duplicate_status === 'duplicate' && (
                        <span className="rounded-md bg-[#181B20] border border-[#242830] px-1.5 py-0.5 text-[10px] text-[#9CA3AF]">
                          Duplicado
                        </span>
                      )}
                      {it.duplicate_status === 'reconciled_installment' && (
                        <span className="rounded-md bg-[#181B20] border border-[#343A46] px-1.5 py-0.5 text-[10px] text-[#D1D5DB]">
                          Parcela existe
                        </span>
                      )}
                      {it.duplicate_status === 'possible_manual_match' && (
                        <span className="rounded-md bg-amber-500/12 border border-amber-500/25 px-1.5 py-0.5 text-[10px] text-[#FBBF24]">
                          Possível manual
                        </span>
                      )}
                    </td>
                    <td className="px-3 py-2.5 whitespace-nowrap">
                      <div className="text-[#F4F5F7] tabular-nums">{formatDateBR(it.purchase_date)}</div>
                      <div className="text-[10px] text-[#7C8492]">
                        Fatura {formatYearMonth(it.statement_month)}
                      </div>
                    </td>
                    <td className="px-3 py-2.5 min-w-48">
                      <input
                        type="text"
                        aria-label="Estabelecimento"
                        value={it.description}
                        onChange={(e) => updateItem(idx, { description: e.target.value })}
                        className="w-full rounded-lg border border-[#242830] bg-[#181B20] px-2.5 py-1 text-xs text-[#F4F5F7]"
                      />
                    </td>
                    <td className="px-3 py-2.5 whitespace-nowrap">
                      {it.installment_total > 1 ? (
                        <div className="space-y-1">
                          <span className="rounded-md bg-amber-500/12 border border-amber-500/25 px-1.5 py-0.5 text-[10px] text-[#FBBF24] font-medium tabular-nums">
                            {it.installment_current}/{it.installment_total}
                          </span>
                          {it.installment_current < it.installment_total && (
                            <label className="flex items-center gap-1 text-[10px] text-[#9CA3AF] cursor-pointer">
                              <input
                                type="checkbox"
                                checked={it.project_future_installments}
                                onChange={(e) =>
                                  updateItem(idx, {
                                    project_future_installments: e.target.checked,
                                  })
                                }
                              />
                              Projetar futuras
                            </label>
                          )}
                        </div>
                      ) : (
                        <span className="text-[#7C8492]">1x</span>
                      )}
                    </td>
                    <td className="px-3 py-2.5">
                      <div className="flex items-center gap-1.5">
                        <select
                          aria-label={`Categoria de ${it.description}`}
                          value={it.category_id ?? ''}
                          onChange={(e) =>
                            updateItem(idx, {
                              category_id: e.target.value ? Number(e.target.value) : null,
                            })
                          }
                          className="w-36 rounded-lg border border-[#242830] bg-[#181B20] px-2 py-1 text-xs text-[#F4F5F7]"
                        >
                          <option value="">Sem categoria</option>
                          {categories.map((c) => (
                            <option key={c.id} value={c.id}>
                              {c.name}
                            </option>
                          ))}
                        </select>
                        {it.suggested_category_id && (
                          <span
                            title="Sugerida por regra automática"
                            className="inline-flex items-center rounded-md bg-emerald-500/12 p-1 text-[#34D399]"
                          >
                            <Check className="h-3 w-3" />
                          </span>
                        )}
                      </div>
                    </td>
                    <td className="px-3 py-2.5">
                      <input
                        type="text"
                        aria-label={`Tags de ${it.description}`}
                        value={it.tags_text}
                        onChange={(e) => updateItem(idx, { tags_text: e.target.value })}
                        placeholder="tag1, tag2"
                        className="w-28 rounded-lg border border-[#242830] bg-[#181B20] px-2 py-1 text-xs text-[#F4F5F7] placeholder-[#7C8492]"
                      />
                    </td>
                    <td
                      className={`px-3 py-2.5 text-right font-semibold whitespace-nowrap tabular-nums ${
                        it.amount_cents < 0 ? 'text-[#34D399]' : 'text-[#F4F5F7]'
                      }`}
                    >
                      {formatBRL(it.amount_cents)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Import History */}
      <div className="rounded-xl border border-[#242830] bg-[#121417] p-5 space-y-3">
        <div className="flex items-center gap-2">
          <History className="h-4 w-4 text-[#9CA3AF]" />
          <h2 className="font-display text-sm font-semibold text-[#F4F5F7]">
            Histórico de Importações
          </h2>
        </div>

        {batches.length === 0 ? (
          <div className="text-xs text-[#7C8492] py-4">Nenhuma importação realizada ainda.</div>
        ) : (
          <div className="divide-y divide-[#1E222A]">
            {batches.map((b) => (
              <div key={b.id} className="py-3 flex flex-wrap items-center justify-between gap-3 text-xs">
                <div>
                  <div className="font-medium text-[#F4F5F7] flex flex-wrap items-center gap-2">
                    <span className="break-all">{b.filename}</span>
                    <span className="rounded-md bg-[#181B20] border border-[#242830] px-1.5 py-0.5 text-[10px] uppercase text-[#9CA3AF]">
                      {b.file_format} · {institutionLabel(b.bank_profile)}
                    </span>
                  </div>
                  <div className="text-[#9CA3AF] mt-0.5">
                    {b.card_name} · {b.imported_rows} importados · {b.skipped_duplicates} ignorados
                    {b.statement_month ? ` · Fatura ${formatYearMonth(b.statement_month)}` : ''}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    if (
                      window.confirm(
                        `Desfazer a importação "${b.filename}"? Todos os ${b.imported_rows} lançamentos e parcelas desse lote serão removidos.`,
                      )
                    ) {
                      undoMut.mutate(b.id)
                    }
                  }}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-rose-500/30 bg-rose-500/10 px-3 py-1.5 text-xs font-medium text-[#FB7185] hover:bg-rose-500/20 transition cursor-pointer"
                >
                  <RotateCcw className="h-3.5 w-3.5" />
                  Desfazer Lote
                </button>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  )
}
