package domain

// Card representa um cartão de crédito cadastrado.
type Card struct {
	ID               int64  `json:"id"`
	Name             string `json:"name"`
	Institution      string `json:"institution"` // bradesco, itau, nubank, inter, xp, other
	LastFour         string `json:"last_four"`
	Brand            string `json:"brand"` // visa, mastercard, elo, amex, other
	CreditLimitCents int64  `json:"credit_limit_cents"`
	ClosingDay       int    `json:"closing_day"`
	DueDay           int    `json:"due_day"`
	Color            string `json:"color"`
	IsActive         bool   `json:"is_active"`
	CreatedAt        string `json:"created_at"`
	UpdatedAt        string `json:"updated_at"`
}

// CardOverview combina o cartão com métricas em tempo real de limite e melhor dia de compra.
type CardOverview struct {
	Card
	CurrentStatementMonth    string       `json:"current_statement_month"`
	BestPurchaseDay          int          `json:"best_purchase_day"`
	NextBestPurchaseDate     string       `json:"next_best_purchase_date"`
	DaysUntilDueIfBoughtBest int          `json:"days_until_due_if_bought_best"`
	IsBestWindowToday        bool         `json:"is_best_window_today"`
	Limit                    LimitSummary `json:"limit"`
}

// LimitSummary detalha limite real vs. comprometido.
type LimitSummary struct {
	CreditLimitCents        int64   `json:"credit_limit_cents"`
	CurrentStatementCents   int64   `json:"current_statement_cents"`
	FutureInstallmentsCents int64   `json:"future_installments_cents"`
	PastUnpaidCents         int64   `json:"past_unpaid_cents"`
	CommittedCents          int64   `json:"committed_cents"`
	AvailableCents          int64   `json:"available_cents"`
	UtilizationPercent      float64 `json:"utilization_percent"`
}

type Category struct {
	ID        int64  `json:"id"`
	Name      string `json:"name"`
	Color     string `json:"color"`
	Icon      string `json:"icon"`
	IsSystem  bool   `json:"is_system"`
	CreatedAt string `json:"created_at"`
}

type Tag struct {
	ID        int64  `json:"id"`
	Name      string `json:"name"`
	Color     string `json:"color"`
	CreatedAt string `json:"created_at"`
}

type Statement struct {
	ID              int64   `json:"id"`
	CardID          int64   `json:"card_id"`
	CardName        string  `json:"card_name,omitempty"`
	CardColor       string  `json:"card_color,omitempty"`
	StatementMonth  string  `json:"statement_month"`
	ClosingDate     string  `json:"closing_date"`
	DueDate         string  `json:"due_date"`
	Status          string  `json:"status"` // open | closed | paid
	PaidAmountCents int64   `json:"paid_amount_cents"`
	PaidAt          *string `json:"paid_at,omitempty"`
	TotalCents      int64   `json:"total_cents"`
	ItemCount       int     `json:"item_count"`
}

type Transaction struct {
	ID                 int64         `json:"id"`
	CardID             int64         `json:"card_id"`
	CardName           string        `json:"card_name,omitempty"`
	CardColor          string        `json:"card_color,omitempty"`
	ImportBatchID      *int64        `json:"import_batch_id,omitempty"`
	Description        string        `json:"description"`
	RawDescription     string        `json:"raw_description"`
	MerchantNormalized string        `json:"merchant_normalized"`
	PurchaseDate       string        `json:"purchase_date"` // YYYY-MM-DD
	TotalAmountCents   int64         `json:"total_amount_cents"`
	InstallmentCount   int           `json:"installment_count"`
	Kind               string        `json:"kind"` // purchase | refund | fee | adjustment
	CategoryID         *int64        `json:"category_id,omitempty"`
	CategoryName       string        `json:"category_name,omitempty"`
	CategoryColor      string        `json:"category_color,omitempty"`
	Notes              string        `json:"notes"`
	Fingerprint        string        `json:"fingerprint,omitempty"`
	Tags                      []Tag         `json:"tags"`
	Installments              []Installment `json:"installments,omitempty"`
	StatementMonthAmountCents *int64        `json:"statement_month_amount_cents,omitempty"`
	StatementInstallmentLabel string        `json:"statement_installment_label,omitempty"`
	CreatedAt                 string        `json:"created_at"`
	UpdatedAt                 string        `json:"updated_at"`
}

type Installment struct {
	ID                     int64   `json:"id"`
	TransactionID          int64   `json:"transaction_id"`
	CardID                 int64   `json:"card_id"`
	CardName               string  `json:"card_name,omitempty"`
	CardColor              string  `json:"card_color,omitempty"`
	Description            string  `json:"description,omitempty"`
	PurchaseDate           string  `json:"purchase_date,omitempty"`
	Kind                   string  `json:"kind,omitempty"`
	CategoryID             *int64  `json:"category_id,omitempty"`
	CategoryName           string  `json:"category_name,omitempty"`
	CategoryColor          string  `json:"category_color,omitempty"`
	Tags                   []Tag   `json:"tags,omitempty"`
	StatementMonth         string  `json:"statement_month"`
	OriginalStatementMonth string  `json:"original_statement_month"`
	InstallmentNumber      int     `json:"installment_number"`
	InstallmentTotal       int     `json:"installment_total"`
	AmountCents            int64   `json:"amount_cents"`
	Status                 string  `json:"status"` // open | paid | anticipated | refunded
	Notes                  string  `json:"notes"`
	CreatedAt              string  `json:"created_at"`
	UpdatedAt              string  `json:"updated_at"`
}

type CategorizationRule struct {
	ID          int64    `json:"id"`
	Name        string   `json:"name"`
	Pattern     string   `json:"pattern"`
	MatchType   string   `json:"match_type"` // contains | regex | exact
	CategoryID  int64    `json:"category_id"`
	DefaultTags []string `json:"default_tags"`
	Priority    int      `json:"priority"`
	IsActive    bool     `json:"is_active"`
	CreatedAt   string   `json:"created_at"`
}

type ImportBatch struct {
	ID                int64  `json:"id"`
	CardID            int64  `json:"card_id"`
	CardName          string `json:"card_name,omitempty"`
	Filename          string `json:"filename"`
	FileFormat        string `json:"file_format"`
	BankProfile       string `json:"bank_profile"`
	StatementMonth    string `json:"statement_month"`
	TotalRows         int    `json:"total_rows"`
	ImportedRows      int    `json:"imported_rows"`
	SkippedDuplicates int    `json:"skipped_duplicates"`
	CreatedAt         string `json:"created_at"`
}

type ProjectionMonth struct {
	Month            string            `json:"month"`
	TotalCents       int64             `json:"total_cents"`
	OneTimeCents     int64             `json:"one_time_cents"`
	InstallmentCents int64             `json:"installment_cents"`
	ByCard           map[int64]int64   `json:"by_card"`
	CardTotals       []CardMonthAmount `json:"card_totals"`
}

type CardMonthAmount struct {
	CardID      int64  `json:"card_id"`
	CardName    string `json:"card_name"`
	CardColor   string `json:"card_color"`
	AmountCents int64  `json:"amount_cents"`
}

type CategoryBreakdown struct {
	CategoryID   *int64  `json:"category_id"`
	CategoryName string  `json:"category_name"`
	Color        string  `json:"color"`
	AmountCents  int64   `json:"amount_cents"`
	Count        int     `json:"count"`
	Percent      float64 `json:"percent"`
}

type TagBreakdown struct {
	TagID       int64   `json:"tag_id"`
	TagName     string  `json:"tag_name"`
	Color       string  `json:"color"`
	AmountCents int64   `json:"amount_cents"`
	Count       int     `json:"count"`
	Percent     float64 `json:"percent"`
}
