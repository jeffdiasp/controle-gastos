export interface LimitSummary {
  credit_limit_cents: number
  current_statement_cents: number
  future_installments_cents: number
  past_unpaid_cents: number
  committed_cents: number
  available_cents: number
  utilization_percent: number
}

export interface Card {
  id: number
  name: string
  institution: string
  last_four: string
  brand: string
  credit_limit_cents: number
  closing_day: number
  due_day: number
  color: string
  is_active: boolean
  created_at: string
  updated_at: string
}

export interface CardOverview extends Card {
  current_statement_month: string
  best_purchase_day: number
  next_best_purchase_date: string
  days_until_due_if_bought_best: number
  is_best_window_today: boolean
  limit: LimitSummary
}

export interface Category {
  id: number
  name: string
  color: string
  icon: string
  is_system: boolean
  created_at: string
}

export interface Tag {
  id: number
  name: string
  color: string
  created_at: string
}

export interface Statement {
  id: number
  card_id: number
  card_name?: string
  card_color?: string
  statement_month: string
  closing_date: string
  due_date: string
  status: 'open' | 'closed' | 'paid'
  paid_amount_cents: number
  paid_at?: string | null
  total_cents: number
  item_count: number
}

export interface Installment {
  id: number
  transaction_id: number
  card_id: number
  card_name?: string
  card_color?: string
  description?: string
  purchase_date?: string
  kind?: string
  category_id?: number | null
  category_name?: string
  category_color?: string
  tags?: Tag[]
  statement_month: string
  original_statement_month: string
  installment_number: number
  installment_total: number
  amount_cents: number
  status: 'open' | 'paid' | 'anticipated' | 'refunded'
  notes: string
  created_at: string
  updated_at: string
}

export interface Transaction {
  id: number
  card_id: number
  card_name?: string
  card_color?: string
  import_batch_id?: number | null
  description: string
  raw_description: string
  merchant_normalized: string
  purchase_date: string
  total_amount_cents: number
  installment_count: number
  kind: 'purchase' | 'refund' | 'fee' | 'adjustment'
  category_id?: number | null
  category_name?: string
  category_color?: string
  notes: string
  fingerprint?: string
  tags: Tag[]
  installments?: Installment[]
  statement_month_amount_cents?: number
  statement_installment_label?: string
  created_at: string
  updated_at: string
}

export interface CategorizationRule {
  id: number
  name: string
  pattern: string
  match_type: 'contains' | 'regex' | 'exact'
  category_id: number
  default_tags: string[]
  priority: number
  is_active: boolean
  created_at: string
}

export interface ImportBatch {
  id: number
  card_id: number
  card_name?: string
  filename: string
  file_format: string
  bank_profile: string
  statement_month: string
  total_rows: number
  imported_rows: number
  skipped_duplicates: number
  created_at: string
}

export interface ImportPreviewItem {
  row_index: number
  selected: boolean
  purchase_date: string
  statement_month: string
  description: string
  raw_description: string
  merchant_normalized: string
  amount_cents: number
  installment_current: number
  installment_total: number
  project_future_installments: boolean
  kind: string
  fingerprint: string
  duplicate_status: 'new' | 'duplicate' | 'reconciled_installment' | 'possible_manual_match'
  suggested_category_id?: number | null
  suggested_tags: string[]
}

export interface ImportPreviewResponse {
  card_id: number
  filename: string
  file_format: string
  bank_profile: string
  statement_month: string
  total_rows: number
  new_rows: number
  duplicate_rows: number
  possible_match_rows: number
  selected_total_cents: number
  warnings: string[]
  items: ImportPreviewItem[]
}

export interface DashboardSummary {
  reference_month: string
  consolidated: LimitSummary
  cards: CardOverview[]
  next_month_total_cents: number
}

export interface ProjectionMonth {
  month: string
  total_cents: number
  one_time_cents: number
  installment_cents: number
  by_card: Record<number, number>
  card_totals: Array<{
    card_id: number
    card_name: string
    card_color: string
    amount_cents: number
  }>
}

export interface CategoryBreakdown {
  category_id: number | null
  category_name: string
  color: string
  amount_cents: number
  count: number
  percent: number
}

export interface StatementDetail {
  statement: Statement
  installments: Installment[]
}

export interface TransactionPreviewOutput {
  first_statement_month: string
  installments: Array<{
    Number: number
    Total: number
    StatementMonth: string
    AmountCents: number
  }>
  suggested_category_id?: number | null
  suggested_tags: string[]
}
