import { useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Play, Plus, SlidersHorizontal, Tag as TagIcon, Trash2 } from 'lucide-react'
import { api } from '../api/client'

const INPUT_CLASS =
  'rounded-lg border border-[#242830] bg-[#181B20] px-3 py-2 text-xs text-[#F4F5F7] placeholder-[#7C8492] hover:border-[#343A46] focus:border-[#10B981] focus:outline-none transition'

export function CategoriesRulesPage() {
  const qc = useQueryClient()
  const { data: categories = [] } = useQuery({ queryKey: ['categories'], queryFn: api.listCategories })
  const { data: tags = [] } = useQuery({ queryKey: ['tags'], queryFn: api.listTags })
  const { data: rules = [] } = useQuery({ queryKey: ['rules'], queryFn: api.listRules })

  const [ruleName, setRuleName] = useState('')
  const [pattern, setPattern] = useState('')
  const [matchType, setMatchType] = useState<'contains' | 'regex' | 'exact'>('contains')
  const [ruleCatId, setRuleCatId] = useState<number>(0)
  const [ruleTags, setRuleTags] = useState('')
  const [priority] = useState(50)
  const [applyMsg, setApplyMsg] = useState<string | null>(null)

  const [catName, setCatName] = useState('')
  const [catColor, setCatColor] = useState('#10B981')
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
      setApplyMsg(`${res.updated} lançamentos categorizados automaticamente pelas regras.`)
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
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-bold tracking-tight text-[#F4F5F7]">
            Categorias, Tags & Regras
          </h1>
          <p className="text-xs sm:text-sm text-[#9CA3AF] mt-0.5">
            Ensine o CardPulse a categorizar automaticamente extratos do Bradesco, Itaú, Nubank e Inter.
          </p>
        </div>

        <button
          type="button"
          onClick={() => applyRulesMut.mutate(true)}
          disabled={applyRulesMut.isPending}
          className="inline-flex items-center gap-2 rounded-lg border border-[#242830] bg-[#181B20] px-4 py-2 text-xs font-medium text-[#F4F5F7] hover:border-[#10B981] hover:text-[#34D399] disabled:opacity-50 transition cursor-pointer"
        >
          <Play className="h-3.5 w-3.5 text-[#34D399]" />
          Aplicar Regras nos Sem Categoria
        </button>
      </div>

      {applyMsg && (
        <div
          role="status"
          className="rounded-lg border border-emerald-500/35 bg-emerald-500/12 px-4 py-2.5 text-xs text-[#D1FAE5]"
        >
          {applyMsg}
        </div>
      )}

      {/* Automatic Categorization Rules */}
      <section className="rounded-xl border border-[#242830] bg-[#121417] p-5 space-y-4">
        <div className="flex items-center gap-2">
          <SlidersHorizontal className="h-4 w-4 text-[#9CA3AF]" />
          <h2 className="font-display text-[15px] font-semibold text-[#F4F5F7]">
            Regras de Categorização Automática
          </h2>
        </div>

        <form
          onSubmit={(e) => {
            e.preventDefault()
            if (pattern.trim()) createRuleMut.mutate()
          }}
          className="grid grid-cols-1 md:grid-cols-6 gap-2.5"
        >
          <input
            type="text"
            aria-label="Texto padrão do estabelecimento"
            value={pattern}
            onChange={(e) => setPattern(e.target.value)}
            placeholder="Texto padrão (ex: IFOOD, UBER, NETFLIX)"
            className={`md:col-span-2 ${INPUT_CLASS}`}
          />
          <select
            aria-label="Tipo de correspondência"
            value={matchType}
            onChange={(e) => setMatchType(e.target.value as 'contains' | 'regex' | 'exact')}
            className={INPUT_CLASS}
          >
            <option value="contains">Contém</option>
            <option value="exact">Exato</option>
            <option value="regex">Regex</option>
          </select>
          <select
            aria-label="Categoria destino da regra"
            value={ruleCatId || (categories[0]?.id ?? 0)}
            onChange={(e) => setRuleCatId(Number(e.target.value))}
            className={INPUT_CLASS}
          >
            {categories.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </select>
          <input
            type="text"
            aria-label="Tags padrão da regra"
            value={ruleTags}
            onChange={(e) => setRuleTags(e.target.value)}
            placeholder="Tags padrão (#delivery)"
            className={INPUT_CLASS}
          />
          <button
            type="submit"
            disabled={!pattern.trim() || createRuleMut.isPending}
            className="inline-flex items-center justify-center gap-1.5 rounded-lg bg-[#10B981] px-4 py-2 text-xs font-semibold text-[#04130D] hover:bg-[#059669] disabled:opacity-40 transition cursor-pointer"
          >
            <Plus className="h-3.5 w-3.5 stroke-[2.5]" />
            Criar Regra
          </button>
        </form>

        {rules.length === 0 ? (
          <div className="text-xs text-[#7C8492] py-4 text-center">
            Nenhuma regra criada ainda. Ex.: padrão <code className="text-[#D1D5DB]">IFOOD</code> → categoria{' '}
            <strong className="text-[#D1D5DB]">Delivery</strong>.
          </div>
        ) : (
          <div className="divide-y divide-[#1E222A]">
            {rules.map((r) => {
              const cat = catById.get(r.category_id)
              return (
                <div key={r.id} className="py-2.5 flex items-center justify-between gap-3 text-xs">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="rounded-md bg-[#181B20] border border-[#242830] px-2 py-0.5 font-mono text-[#34D399]">
                      {r.pattern}
                    </span>
                    <span className="text-[#7C8492]">({r.match_type})</span>
                    <span className="text-[#7C8492]">→</span>
                    {cat && (
                      <span className="inline-flex items-center gap-1.5 rounded-md bg-[#181B20] border border-[#242830] px-2 py-0.5 text-[#F4F5F7]">
                        <span className="h-2 w-2 rounded-full" style={{ backgroundColor: cat.color }} />
                        {cat.name}
                      </span>
                    )}
                    {r.default_tags.map((tg) => (
                      <span
                        key={tg}
                        className="rounded-md bg-[#181B20] border border-[#242830] px-1.5 py-0.5 text-[10px] text-[#9CA3AF]"
                      >
                        #{tg}
                      </span>
                    ))}
                  </div>
                  <button
                    type="button"
                    aria-label={`Excluir regra ${r.pattern}`}
                    onClick={() => deleteRuleMut.mutate(r.id)}
                    className="h-7 w-7 inline-flex items-center justify-center rounded-lg text-[#9CA3AF] hover:bg-rose-500/12 hover:text-[#FB7185] transition cursor-pointer"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              )
            })}
          </div>
        )}
      </section>

      {/* Categories & Tags Grid */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <section className="rounded-xl border border-[#242830] bg-[#121417] p-5 space-y-4">
          <h2 className="font-display text-[15px] font-semibold text-[#F4F5F7]">
            Categorias ({categories.length})
          </h2>
          <form
            onSubmit={(e) => {
              e.preventDefault()
              if (catName.trim()) createCatMut.mutate()
            }}
            className="flex gap-2"
          >
            <input
              type="color"
              aria-label="Cor da nova categoria"
              value={catColor}
              onChange={(e) => setCatColor(e.target.value)}
              className="h-9 w-11 rounded-lg border border-[#242830] bg-[#181B20] p-1 cursor-pointer shrink-0"
            />
            <input
              type="text"
              aria-label="Nome da nova categoria"
              value={catName}
              onChange={(e) => setCatName(e.target.value)}
              placeholder="Nova categoria..."
              className={`flex-1 ${INPUT_CLASS}`}
            />
            <button
              type="submit"
              disabled={!catName.trim() || createCatMut.isPending}
              className="rounded-lg bg-[#10B981] px-3.5 py-2 text-xs font-semibold text-[#04130D] hover:bg-[#059669] disabled:opacity-40 transition cursor-pointer"
            >
              Adicionar
            </button>
          </form>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 max-h-72 overflow-y-auto pr-1">
            {categories.map((c) => (
              <div
                key={c.id}
                className="flex items-center justify-between gap-2 rounded-lg border border-[#242830] bg-[#181B20] px-3 py-2 text-xs"
              >
                <span className="flex items-center gap-2 truncate text-[#F4F5F7]">
                  <span className="h-2 w-2 rounded-full shrink-0" style={{ backgroundColor: c.color }} />
                  <span className="truncate">{c.name}</span>
                </span>
                <button
                  type="button"
                  aria-label={`Excluir categoria ${c.name}`}
                  onClick={() => deleteCatMut.mutate(c.id)}
                  className="h-7 w-7 shrink-0 inline-flex items-center justify-center rounded-md text-[#9CA3AF] hover:bg-rose-500/12 hover:text-[#FB7185] transition cursor-pointer"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              </div>
            ))}
          </div>
        </section>

        <section className="rounded-xl border border-[#242830] bg-[#121417] p-5 space-y-4">
          <div className="flex items-center gap-2">
            <TagIcon className="h-4 w-4 text-[#9CA3AF]" />
            <h2 className="font-display text-[15px] font-semibold text-[#F4F5F7]">
              Tags Livres ({tags.length})
            </h2>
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
              aria-label="Nome da nova tag"
              value={tagName}
              onChange={(e) => setTagName(e.target.value)}
              placeholder="Ex: #viagem-sp, #reembolsavel"
              className={`flex-1 ${INPUT_CLASS}`}
            />
            <button
              type="submit"
              disabled={!tagName.trim() || createTagMut.isPending}
              className="rounded-lg bg-[#10B981] px-3.5 py-2 text-xs font-semibold text-[#04130D] hover:bg-[#059669] disabled:opacity-40 transition cursor-pointer"
            >
              Criar Tag
            </button>
          </form>

          {tags.length === 0 ? (
            <div className="text-xs text-[#7C8492] py-6 text-center">
              Tags também são criadas automaticamente ao adicioná-las em lançamentos ou importações.
            </div>
          ) : (
            <div className="flex flex-wrap gap-2">
              {tags.map((tg) => (
                <span
                  key={tg.id}
                  className="inline-flex items-center gap-1.5 rounded-md border border-[#242830] bg-[#181B20] px-2.5 py-1 text-xs text-[#34D399]"
                >
                  #{tg.name}
                  <button
                    type="button"
                    aria-label={`Excluir tag ${tg.name}`}
                    onClick={() => deleteTagMut.mutate(tg.id)}
                    className="text-[#9CA3AF] hover:text-[#FB7185] transition cursor-pointer"
                  >
                    ×
                  </button>
                </span>
              ))}
            </div>
          )}
        </section>
      </div>
    </div>
  )
}
