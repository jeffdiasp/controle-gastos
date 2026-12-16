import type {
  CardOverview,
  CategorizationRule,
  Category,
  CategoryBreakdown,
  DashboardSummary,
  ImportBatch,
  ImportPreviewResponse,
  Installment,
  ProjectionMonth,
  Statement,
  StatementDetail,
  Tag,
  Transaction,
  TransactionPreviewOutput,
} from '../types/api'

const BASE = '/api/v1'

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(`${BASE}${path}`, {
    ...init,
    headers:
      init?.body instanceof FormData
        ? init.headers
        : {
            'Content-Type': 'application/json',
            ...(init?.headers ?? {}),
          },
  })

  if (!res.ok) {
    let msg = `Erro HTTP ${res.status}`
    try {
      const data = await res.json()
      if (data?.error) msg = data.error
    } catch {
      // ignore json parse error
    }
    throw new Error(msg)
  }
  return res.json() as Promise<T>
}

export const api = {
  // Dashboard & Analytics
  getSummary: () => request<DashboardSummary>('/analytics/summary'),
  getProjection: (months: number, cardId?: number, startMonth?: string) => {
    const p = new URLSearchParams({ months: String(months) })
    if (cardId) p.set('card_id', String(cardId))
    if (startMonth) p.set('start_month', startMonth)
    return request<ProjectionMonth[]>(`/analytics/projection?${p}`)
  },
  getByCategory: (month: string, cardId?: number) => {
    const p = new URLSearchParams({ month })
    if (cardId) p.set('card_id', String(cardId))
    return request<CategoryBreakdown[]>(`/analytics/by-category?${p}`)
  },

  // Cards
  listCards: (includeInactive = false) =>
    request<CardOverview[]>(`/cards?include_inactive=${includeInactive}`),
  createCard: (payload: {
    name: string
    institution: string
    last_four: string
    brand: string
    credit_limit_cents: number
    closing_day: number
    due_day: number
    color: string
  }) =>
    request<CardOverview>('/cards', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  updateCard: (id: number, payload: Record<string, unknown>) =>
    request<CardOverview>(`/cards/${id}`, {
      method: 'PUT',
      body: JSON.stringify(payload),
    }),
  deleteCard: (id: number) =>
    request<{ deleted: boolean }>(`/cards/${id}`, { method: 'DELETE' }),

  // Statements
  listStatements: (month: string, cardId?: number) => {
    const p = new URLSearchParams({ month })
    if (cardId) p.set('card_id', String(cardId))
    return request<Statement[]>(`/statements?${p}`)
  },
  getStatementDetail: (cardId: number, month: string) =>
    request<StatementDetail>(`/statements/${cardId}/${month}`),
  updateStatementStatus: (
    cardId: number,
    month: string,
    status: 'open' | 'closed' | 'paid',
    paidAmountCents = 0,
  ) =>
    request<Statement>(`/statements/${cardId}/${month}/status`, {
      method: 'PATCH',
      body: JSON.stringify({ status, paid_amount_cents: paidAmountCents }),
    }),

  // Transactions & Installments
  listTransactions: (filters: {
    card_id?: number
    month?: string
    category_id?: string
    tag?: string
    search?: string
    only_installments?: boolean
  }) => {
    const p = new URLSearchParams()
    if (filters.card_id) p.set('card_id', String(filters.card_id))
    if (filters.month) p.set('month', filters.month)
    if (filters.category_id) p.set('category_id', filters.category_id)
    if (filters.tag) p.set('tag', filters.tag)
    if (filters.search) p.set('search', filters.search)
    if (filters.only_installments) p.set('only_installments', 'true')
    return request<Transaction[]>(`/transactions?${p}`)
  },
  getTransaction: (id: number) => request<Transaction>(`/transactions/${id}`),
  previewTransaction: (payload: Record<string, unknown>) =>
    request<TransactionPreviewOutput>('/transactions/preview', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  createTransaction: (payload: Record<string, unknown>) =>
    request<Transaction>('/transactions', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  updateTransaction: (id: number, payload: Record<string, unknown>) =>
    request<Transaction>(`/transactions/${id}`, {
      method: 'PUT',
      body: JSON.stringify(payload),
    }),
  deleteTransaction: (id: number) =>
    request<{ deleted: boolean }>(`/transactions/${id}`, { method: 'DELETE' }),
  anticipateInstallments: (
    txId: number,
    payload: {
      installment_ids: number[]
      target_month: string
      discount_cents: number
    },
  ) =>
    request<Transaction>(`/transactions/${txId}/anticipate`, {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  updateInstallment: (
    id: number,
    payload: {
      amount_cents?: number
      statement_month?: string
      status?: string
      notes?: string
    },
  ) =>
    request<Installment>(`/installments/${id}`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
    }),

  // Imports
  previewImport: (formData: FormData) =>
    request<ImportPreviewResponse>('/imports/preview', {
      method: 'POST',
      body: formData,
    }),
  commitImport: (payload: Record<string, unknown>) =>
    request<ImportBatch>('/imports/commit', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  listImports: () => request<ImportBatch[]>('/imports'),
  undoImport: (id: number) =>
    request<{ deleted: boolean }>(`/imports/${id}`, { method: 'DELETE' }),

  // Categories & Tags
  listCategories: () => request<Category[]>('/categories'),
  createCategory: (payload: { name: string; color: string; icon: string }) =>
    request<Category>('/categories', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  deleteCategory: (id: number) =>
    request<{ deleted: boolean }>(`/categories/${id}`, { method: 'DELETE' }),

  listTags: () => request<Tag[]>('/tags'),
  createTag: (payload: { name: string; color?: string }) =>
    request<Tag>('/tags', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  deleteTag: (id: number) =>
    request<{ deleted: boolean }>(`/tags/${id}`, { method: 'DELETE' }),

  // Rules
  listRules: () => request<CategorizationRule[]>('/rules'),
  createRule: (payload: {
    name: string
    pattern: string
    match_type: 'contains' | 'regex' | 'exact'
    category_id: number
    default_tags: string[]
    priority: number
  }) =>
    request<CategorizationRule>('/rules', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  deleteRule: (id: number) =>
    request<{ deleted: boolean }>(`/rules/${id}`, { method: 'DELETE' }),
  applyRules: (onlyUncategorized = true) =>
    request<{ updated: number }>('/rules/apply', {
      method: 'POST',
      body: JSON.stringify({ only_uncategorized: onlyUncategorized }),
    }),
}
