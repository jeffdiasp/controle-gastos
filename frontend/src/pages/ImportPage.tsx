import { useEffect, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import {
  AlertTriangle,
  CheckCircle2,
  FileUp,
  History,
  RotateCcw,
  Sparkles,
  Upload,
} from 'lucide-react'
import { api } from '../api/client'
import { formatBRL, formatDateBR, formatYearMonth, institutionLabel } from '../utils/format'
import type { ImportPreviewItem, ImportPreviewResponse } from '../types/api'

interface EditablePreviewItem extends ImportPreviewItem {
  category_id: number | null
  tags_text: string
}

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
    },
  })

  const updateItem = (idx: number, patch: Partial<EditablePreviewItem>) => {
    setItems((prev) => prev.map((it, i) => (i === idx ? { ...it, ...patch } : it)))
  }

  const selectedItems = items.filter((it) => it.selected)
  const selectedTotal = selectedItems.reduce((acc, it) => acc + it.amount_cents, 0)

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight text-white">Importar Extrato / Fatura</h1>
        <p className="text-sm text-slate-400">
          Suporte nativo a <strong>CSV</strong>, <strong>OFX</strong>, <strong>PDF</strong> (com senha) e{' '}
          <strong>XLS/XLSX</strong> do Bradesco, Itaú, Nubank e Inter — com deduplicação e projeção de parcelas.
        </p>
      </div>

      {error && (
        <div className="rounded-xl border border-rose-500/40 bg-rose-500/10 px-4 py-3 text-sm text-rose-300">
          {error}
        </div>
      )}

      {successMsg && (
        <div className="rounded-xl border border-emerald-500/40 bg-emerald-500/15 px-4 py-3 text-sm text-emerald-200 flex items-center gap-2">
          <CheckCircle2 className="h-4 w-4 shrink-0" />
          {successMsg}
        </div>
      )}

      {/* Step 1: Upload Form */}
      <div className="rounded-2xl border border-slate-800 bg-slate-900/80 p-6 space-y-5">
        <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
          <div>
            <label className="block text-xs text-slate-400 mb-1.5">Cartão de destino</label>
            <select
              value={cardId}
              onChange={(e) => setCardId(Number(e.target.value))}
              className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white"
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
            <label className="block text-xs text-slate-400 mb-1.5">Banco / Perfil</label>
            <select
              value={bankHint}
              onChange={(e) => setBankHint(e.target.value)}
              className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white"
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
            <label className="block text-xs text-slate-400 mb-1.5">Fatura alvo (opcional)</label>
            <input
              type="month"
              value={stmtOverride}
              onChange={(e) => setStmtOverride(e.target.value)}
              className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white"
            />
          </div>

          <div>
            <label className="block text-xs text-slate-400 mb-1.5">Senha PDF (se protegido)</label>
            <input
              type="password"
              value={pdfPassword}
              onChange={(e) => setPdfPassword(e.target.value)}
              placeholder="Ex: 6 dígitos do CPF"
              className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white placeholder-slate-500"
            />
          </div>
        </div>

        <label className="flex flex-col items-center justify-center rounded-2xl border-2 border-dashed border-slate-700 bg-slate-950/60 p-8 cursor-pointer hover:border-indigo-500/70 transition">
          <FileUp className="h-8 w-8 text-indigo-400 mb-2" />
          <div className="text-sm font-medium text-slate-200">
            {file ? file.name : 'Clique para selecionar a fatura (.csv, .ofx, .pdf, .xls, .xlsx)'}
          </div>
          <div className="text-xs text-slate-500 mt-1">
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
          <div className="flex flex-wrap items-center gap-5 text-xs text-slate-300">
            <label className="inline-flex items-center gap-2 cursor-pointer">
              <input
                type="checkbox"
                checked={skipPayments}
                onChange={(e) => setSkipPayments(e.target.checked)}
                className="rounded border-slate-600 bg-slate-900 text-indigo-500"
              />
              Ignorar linhas de "Pagamento Efetuado"
            </label>
            <label className="inline-flex items-center gap-2 cursor-pointer">
              <input
                type="checkbox"
                checked={invertSign}
                onChange={(e) => setInvertSign(e.target.checked)}
                className="rounded border-slate-600 bg-slate-900 text-indigo-500"
              />
              Inverter sinal dos valores (+/-)
            </label>
          </div>

          <button
            onClick={() => previewMut.mutate()}
            disabled={!file || !cardId || previewMut.isPending}
            className="inline-flex items-center gap-2 rounded-xl bg-indigo-600 px-5 py-2.5 text-sm font-medium text-white hover:bg-indigo-500 disabled:opacity-40 cursor-pointer"
          >
            <Upload className="h-4 w-4" />
            {previewMut.isPending ? 'Analisando arquivo...' : 'Analisar e Pré-visualizar'}
          </button>
        </div>
      </div>

      {/* Step 2: Interactive Preview */}
      {preview && (
        <div className="rounded-2xl border border-indigo-500/30 bg-slate-900/90 overflow-hidden space-y-4">
          <div className="p-5 border-b border-slate-800 flex flex-wrap items-center justify-between gap-4">
            <div>
              <div className="flex items-center gap-2">
                <h2 className="text-base font-bold text-white">Preview da Importação</h2>
                <span className="rounded-md bg-slate-800 px-2 py-0.5 text-[11px] uppercase text-indigo-300 font-semibold">
                  {preview.file_format} · {institutionLabel(preview.bank_profile)}
                </span>
              </div>
              <div className="text-xs text-slate-400 mt-1">
                {preview.new_rows} novos · {preview.duplicate_rows} duplicados/conciliados ·{' '}
                {preview.possible_match_rows} possíveis conciliações manuais
              </div>
            </div>

            <div className="flex items-center gap-4">
              <div className="text-right">
                <div className="text-[11px] text-slate-400">
                  Selecionados ({selectedItems.length}/{items.length})
                </div>
                <div className="text-lg font-bold text-white tabular-nums">
                  {formatBRL(selectedTotal)}
                </div>
              </div>
              <button
                onClick={() => commitMut.mutate()}
                disabled={selectedItems.length === 0 || commitMut.isPending}
                className="rounded-xl bg-emerald-600 px-5 py-2.5 text-sm font-semibold text-white hover:bg-emerald-500 disabled:opacity-40 cursor-pointer"
              >
                {commitMut.isPending ? 'Importando...' : `Confirmar (${selectedItems.length})`}
              </button>
            </div>
          </div>

          {preview.warnings.length > 0 && (
            <div className="mx-5 rounded-xl border border-amber-500/30 bg-amber-500/10 p-3 text-xs text-amber-200 space-y-1">
              <div className="font-semibold flex items-center gap-1.5">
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
              <thead className="border-y border-slate-800 bg-slate-950/70 uppercase text-slate-400">
                <tr>
                  <th className="px-3 py-2.5">Imp.</th>
                  <th className="px-3 py-2.5">Status</th>
                  <th className="px-3 py-2.5">Data / Fatura</th>
                  <th className="px-3 py-2.5">Estabelecimento</th>
                  <th className="px-3 py-2.5">Parcela</th>
                  <th className="px-3 py-2.5">Categoria</th>
                  <th className="px-3 py-2.5">Tags</th>
                  <th className="px-3 py-2.5 text-right">Valor</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/70">
                {items.map((it, idx) => (
                  <tr
                    key={idx}
                    className={`${
                      it.selected ? 'bg-slate-900/40' : 'opacity-50 bg-slate-950/40'
                    }`}
                  >
                    <td className="px-3 py-2.5">
                      <input
                        type="checkbox"
                        checked={it.selected}
                        onChange={(e) => updateItem(idx, { selected: e.target.checked })}
                        className="rounded border-slate-600 bg-slate-900 text-indigo-500"
                      />
                    </td>
                    <td className="px-3 py-2.5 whitespace-nowrap">
                      {it.duplicate_status === 'new' && (
                        <span className="rounded bg-emerald-500/15 px-1.5 py-0.5 text-[10px] text-emerald-300">
                          Novo
                        </span>
                      )}
                      {it.duplicate_status === 'duplicate' && (
                        <span className="rounded bg-slate-800 px-1.5 py-0.5 text-[10px] text-slate-400">
                          Duplicado
                        </span>
                      )}
                      {it.duplicate_status === 'reconciled_installment' && (
                        <span className="rounded bg-sky-500/15 px-1.5 py-0.5 text-[10px] text-sky-300">
                          Parcela já existe
                        </span>
                      )}
                      {it.duplicate_status === 'possible_manual_match' && (
                        <span className="rounded bg-amber-500/15 px-1.5 py-0.5 text-[10px] text-amber-300">
                          Possível manual
                        </span>
                      )}
                    </td>
                    <td className="px-3 py-2.5 whitespace-nowrap">
                      <div className="text-slate-200 tabular-nums">{formatDateBR(it.purchase_date)}</div>
                      <div className="text-[10px] text-slate-500">
                        Fatura {formatYearMonth(it.statement_month)}
                      </div>
                    </td>
                    <td className="px-3 py-2.5 min-w-48">
                      <input
                        type="text"
                        value={it.description}
                        onChange={(e) => updateItem(idx, { description: e.target.value })}
                        className="w-full rounded border border-slate-800 bg-slate-950 px-2 py-1 text-xs text-slate-100"
                      />
                    </td>
                    <td className="px-3 py-2.5 whitespace-nowrap">
                      {it.installment_total > 1 ? (
                        <div className="space-y-1">
                          <span className="rounded bg-amber-500/15 px-1.5 py-0.5 text-[10px] text-amber-300 font-medium">
                            {it.installment_current}/{it.installment_total}
                          </span>
                          {it.installment_current < it.installment_total && (
                            <label className="flex items-center gap-1 text-[10px] text-slate-400 cursor-pointer">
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
                        <span className="text-slate-500">1x</span>
                      )}
                    </td>
                    <td className="px-3 py-2.5">
                      <div className="flex items-center gap-1">
                        <select
                          value={it.category_id ?? ''}
                          onChange={(e) =>
                            updateItem(idx, {
                              category_id: e.target.value ? Number(e.target.value) : null,
                            })
                          }
                          className="rounded border border-slate-700 bg-slate-950 px-2 py-1 text-xs text-slate-200"
                        >
                          <option value="">Sem categoria</option>
                          {categories.map((c) => (
                            <option key={c.id} value={c.id}>
                              {c.name}
                            </option>
                          ))}
                        </select>
                        {it.suggested_category_id && (
                          <span title="Sugerida por regra automática">
                            <Sparkles className="h-3 w-3 text-emerald-400" />
                          </span>
                        )}
                      </div>
                    </td>
                    <td className="px-3 py-2.5">
                      <input
                        type="text"
                        value={it.tags_text}
                        onChange={(e) => updateItem(idx, { tags_text: e.target.value })}
                        placeholder="tag1, tag2"
                        className="w-28 rounded border border-slate-800 bg-slate-950 px-2 py-1 text-xs text-slate-200"
                      />
                    </td>
                    <td
                      className={`px-3 py-2.5 text-right font-semibold whitespace-nowrap tabular-nums ${
                        it.amount_cents < 0 ? 'text-emerald-400' : 'text-slate-100'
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
      <div className="rounded-2xl border border-slate-800 bg-slate-900/80 p-5 space-y-3">
        <div className="flex items-center gap-2">
          <History className="h-4 w-4 text-slate-400" />
          <h2 className="text-sm font-semibold text-white">Histórico de Importações</h2>
        </div>

        {batches.length === 0 ? (
          <div className="text-xs text-slate-500 py-4">Nenhuma importação realizada ainda.</div>
        ) : (
          <div className="divide-y divide-slate-800/70">
            {batches.map((b) => (
              <div key={b.id} className="py-3 flex flex-wrap items-center justify-between gap-3 text-xs">
                <div>
                  <div className="font-medium text-slate-100">
                    {b.filename}{' '}
                    <span className="ml-1.5 rounded bg-slate-800 px-1.5 py-0.5 text-[10px] uppercase text-slate-300">
                      {b.file_format} · {institutionLabel(b.bank_profile)}
                    </span>
                  </div>
                  <div className="text-slate-400 mt-0.5">
                    {b.card_name} · {b.imported_rows} importados · {b.skipped_duplicates} ignorados
                    {b.statement_month ? ` · Fatura ${formatYearMonth(b.statement_month)}` : ''}
                  </div>
                </div>
                <button
                  onClick={() => {
                    if (
                      window.confirm(
                        `Desfazer a importação "${b.filename}"? Todos os ${b.imported_rows} lançamentos e parcelas desse lote serão removidos.`,
                      )
                    ) {
                      undoMut.mutate(b.id)
                    }
                  }}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-rose-500/30 bg-rose-500/10 px-3 py-1.5 text-xs text-rose-300 hover:bg-rose-500/20 cursor-pointer"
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
