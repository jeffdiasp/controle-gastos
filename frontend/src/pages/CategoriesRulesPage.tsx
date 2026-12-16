import { useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Play, Plus, Sparkles, Tag as TagIcon, Trash2 } from 'lucide-react'
import { api } from '../api/client'

export function CategoriesRulesPage() {
  const qc = useQueryClient()
  const { data: categories = [] } = useQuery({ queryKey: ['categories'], queryFn: api.listCategories })
  const { data: tags = [] } = useQuery({ queryKey: ['tags'], queryFn: api.listTags })
  const { data: rules = [] } = useQuery({ queryKey: ['rules'], queryFn: api.listRules })

  // New rule state
  const [ruleName, setRuleName] = useState('')
  const [pattern, setPattern] = useState('')
  const [matchType, setMatchType] = useState<'contains' | 'regex' | 'exact'>('contains')
  const [ruleCatId, setRuleCatId] = useState<number>(0)
  const [ruleTags, setRuleTags] = useState('')
  const [priority, setPriority] = useState(50)
  const [applyMsg, setApplyMsg] = useState<string | null>(null)

  // New category state
  const [catName, setCatName] = useState('')
  const [catColor, setCatColor] = useState('#6366f1')

  // New tag state
  const [tagName, setTagName] = useState('')

  const createRuleMut = useMutation({
    mutationFn: () =>
      api.createRule({
        name: ruleName.trim() || pattern.trim(),
        pattern: pattern.trim(),
        match_type: matchType,
        category_id: ruleCatId || (categories[0]?.id ?? 1),
        default_tags: ruleTags
          .split(/[,\s]+/)
          .map((t) => t.replace(/^#/, '').trim())
          .filter(Boolean),
        priority,
      }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['rules'] })
      setRuleName('')
      setPattern('')
      setRuleTags('')
    },
  })

  const deleteRuleMut = useMutation({
    mutationFn: api.deleteRule,
    onSuccess: () => qc.invalidateQueries({ queryKey: ['rules'] }),
  })

  const applyRulesMut = useMutation({
    mutationFn: (onlyUncategorized: boolean) => api.applyRules(onlyUncategorized),
    onSuccess: (res) => {
      qc.invalidateQueries({ queryKey: ['transactions'] })
      qc.invalidateQueries({ queryKey: ['statement-detail'] })
      qc.invalidateQueries({ queryKey: ['by-category'] })
      setApplyMsg(`${res.updated} lançamentos categorizados automaticamente pelas regras!`)
      setTimeout(() => setApplyMsg(null), 4000)
    },
  })

  const createCatMut = useMutation({
    mutationFn: () => api.createCategory({ name: catName.trim(), color: catColor, icon: 'tag' }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['categories'] })
      setCatName('')
    },
  })

  const deleteCatMut = useMutation({
    mutationFn: api.deleteCategory,
    onSuccess: () => qc.invalidateQueries({ queryKey: ['categories'] }),
  })

  const createTagMut = useMutation({
    mutationFn: () => api.createTag({ name: tagName.trim() }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['tags'] })
      setTagName('')
    },
  })

  const deleteTagMut = useMutation({
    mutationFn: api.deleteTag,
    onSuccess: () => qc.invalidateQueries({ queryKey: ['tags'] }),
  })

  const catById = new Map(categories.map((c) => [c.id, c]))

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-white">Categorias, Tags & Regras</h1>
          <p className="text-sm text-slate-400">
            Ensine o CardPulse a categorizar automaticamente extratos do Bradesco e Itaú.
          </p>
        </div>

        <button
          onClick={() => applyRulesMut.mutate(true)}
          disabled={applyRulesMut.isPending}
          className="inline-flex items-center gap-2 rounded-xl bg-emerald-600 px-4 py-2 text-xs font-semibold text-white hover:bg-emerald-500 cursor-pointer"
        >
          <Play className="h-3.5 w-3.5" />
          Aplicar Regras nos Sem Categoria
        </button>
      </div>

      {applyMsg && (
        <div className="rounded-xl border border-emerald-500/40 bg-emerald-500/15 px-4 py-2.5 text-sm text-emerald-200">
          {applyMsg}
        </div>
      )}

      {/* Automatic Categorization Rules */}
      <div className="rounded-2xl border border-slate-800 bg-slate-900/80 p-5 space-y-5">
        <div className="flex items-center gap-2">
          <Sparkles className="h-4 w-4 text-indigo-400" />
          <h2 className="text-base font-semibold text-white">Regras de Categorização Automática</h2>
        </div>

        <form
          onSubmit={(e) => {
            e.preventDefault()
            if (pattern.trim()) createRuleMut.mutate()
          }}
          className="grid grid-cols-1 md:grid-cols-6 gap-3"
        >
          <input
            type="text"
            value={pattern}
            onChange={(e) => setPattern(e.target.value)}
            placeholder="Texto padrão (ex: IFOOD, UBER, NETFLIX)"
            className="md:col-span-2 rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-white placeholder-slate-500"
          />
          <select
            value={matchType}
            onChange={(e) => setMatchType(e.target.value as 'contains' | 'regex' | 'exact')}
            className="rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-slate-200"
          >
            <option value="contains">Contém</option>
            <option value="exact">Exato</option>
            <option value="regex">Regex</option>
          </select>
          <select
            value={ruleCatId || (categories[0]?.id ?? 0)}
            onChange={(e) => setRuleCatId(Number(e.target.value))}
            className="rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-slate-200"
          >
            {categories.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </select>
          <input
            type="text"
            value={ruleTags}
            onChange={(e) => setRuleTags(e.target.value)}
            placeholder="Tags padrão (#delivery)"
            className="rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-white placeholder-slate-500"
          />
          <button
            type="submit"
            disabled={!pattern.trim() || createRuleMut.isPending}
            className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-indigo-600 px-4 py-2 text-xs font-semibold text-white hover:bg-indigo-500 disabled:opacity-40 cursor-pointer"
          >
            <Plus className="h-3.5 w-3.5" />
            Criar Regra
          </button>
        </form>

        {rules.length === 0 ? (
          <div className="text-xs text-slate-500 py-4 text-center">
            Nenhuma regra criada ainda. Ex: padrão <code>IFOOD</code> → categoria <strong>Delivery</strong>.
          </div>
        ) : (
          <div className="divide-y divide-slate-800/70">
            {rules.map((r) => {
              const cat = catById.get(r.category_id)
              return (
                <div key={r.id} className="py-2.5 flex items-center justify-between gap-3 text-xs">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="rounded bg-slate-800 px-2 py-0.5 font-mono text-indigo-300">
                      {r.pattern}
                    </span>
                    <span className="text-slate-500">({r.match_type})</span>
                    <span className="text-slate-500">→</span>
                    {cat && (
                      <span className="inline-flex items-center gap-1.5 rounded-full bg-slate-800/90 px-2.5 py-0.5 text-slate-200">
                        <span className="h-2 w-2 rounded-full" style={{ backgroundColor: cat.color }} />
                        {cat.name}
                      </span>
                    )}
                    {r.default_tags.map((tg) => (
                      <span key={tg} className="rounded bg-slate-800 px-1.5 py-0.5 text-[10px] text-slate-300">
                        #{tg}
                      </span>
                    ))}
                  </div>
                  <button
                    onClick={() => deleteRuleMut.mutate(r.id)}
                    className="rounded p-1 text-slate-500 hover:bg-rose-500/15 hover:text-rose-400 cursor-pointer"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              )
            })}
          </div>
        )}
      </div>

      {/* Categories & Tags Grid */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <div className="rounded-2xl border border-slate-800 bg-slate-900/80 p-5 space-y-4">
          <h2 className="text-base font-semibold text-white">Categorias ({categories.length})</h2>
          <form
            onSubmit={(e) => {
              e.preventDefault()
              if (catName.trim()) createCatMut.mutate()
            }}
            className="flex gap-2"
          >
            <input
              type="color"
              value={catColor}
              onChange={(e) => setCatColor(e.target.value)}
              className="h-9 w-11 rounded-lg border border-slate-700 bg-slate-950 p-1 cursor-pointer"
            />
            <input
              type="text"
              value={catName}
              onChange={(e) => setCatName(e.target.value)}
              placeholder="Nova categoria..."
              className="flex-1 rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-white"
            />
            <button
              type="submit"
              className="rounded-xl bg-indigo-600 px-3.5 py-2 text-xs font-medium text-white hover:bg-indigo-500 cursor-pointer"
            >
              Adicionar
            </button>
          </form>

          <div className="grid grid-cols-2 gap-2 max-h-72 overflow-y-auto pr-1">
            {categories.map((c) => (
              <div
                key={c.id}
                className="flex items-center justify-between rounded-xl border border-slate-800 bg-slate-950/70 px-3 py-2 text-xs"
              >
                <span className="flex items-center gap-2 truncate text-slate-200">
                  <span className="h-2.5 w-2.5 rounded-full shrink-0" style={{ backgroundColor: c.color }} />
                  <span className="truncate">{c.name}</span>
                </span>
                <button
                  onClick={() => deleteCatMut.mutate(c.id)}
                  className="text-slate-600 hover:text-rose-400 cursor-pointer"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              </div>
            ))}
          </div>
        </div>

        <div className="rounded-2xl border border-slate-800 bg-slate-900/80 p-5 space-y-4">
          <div className="flex items-center gap-2">
            <TagIcon className="h-4 w-4 text-indigo-400" />
            <h2 className="text-base font-semibold text-white">Tags Livres ({tags.length})</h2>
          </div>

          <form
            onSubmit={(e) => {
              e.preventDefault()
              if (tagName.trim()) createTagMut.mutate()
            }}
            className="flex gap-2"
          >
            <input
              type="text"
              value={tagName}
              onChange={(e) => setTagName(e.target.value)}
              placeholder="Ex: #viagem-sp, #reembolsavel"
              className="flex-1 rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-white"
            />
            <button
              type="submit"
              className="rounded-xl bg-indigo-600 px-3.5 py-2 text-xs font-medium text-white hover:bg-indigo-500 cursor-pointer"
            >
              Criar Tag
            </button>
          </form>

          {tags.length === 0 ? (
            <div className="text-xs text-slate-500 py-6 text-center">
              Tags também são criadas automaticamente ao adicioná-las em lançamentos ou importações.
            </div>
          ) : (
            <div className="flex flex-wrap gap-2">
              {tags.map((tg) => (
                <span
                  key={tg.id}
                  className="inline-flex items-center gap-1.5 rounded-full border border-slate-700 bg-slate-950 px-3 py-1 text-xs text-indigo-300"
                >
                  #{tg.name}
                  <button
                    onClick={() => deleteTagMut.mutate(tg.id)}
                    className="text-slate-500 hover:text-rose-400 cursor-pointer"
                  >
                    ×
                  </button>
                </span>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  )
}
