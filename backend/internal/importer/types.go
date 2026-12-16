package importer

// ParseOptions controla opções de detecção e parsing de extratos/faturas.
type ParseOptions struct {
	Filename               string
	BankHint               string // "auto" | "bradesco" | "itau" | "nubank" | "inter" | "xp" | "generic"
	StatementMonthOverride string // "YYYY-MM" opcional
	PDFPassword            string
	InvertSign             bool
	SkipPayments           bool
}

// RawParsedRow representa um lançamento extraído de um arquivo de extrato/fatura.
type RawParsedRow struct {
	PurchaseDate       string `json:"purchase_date"`        // YYYY-MM-DD
	StatementMonthHint string `json:"statement_month_hint"` // YYYY-MM opcional
	Description        string `json:"description"`
	RawDescription     string `json:"raw_description"`
	AmountCents        int64  `json:"amount_cents"` // positivo = gasto/compra; negativo = estorno/crédito
	InstallmentCurrent int    `json:"installment_current"`
	InstallmentTotal   int    `json:"installment_total"`
	ExternalID         string `json:"external_id,omitempty"` // ex: FITID do OFX
	IsPaymentLine      bool   `json:"is_payment_line"`
}

// ParseResult consolida o resultado da extração antes da conciliação com o banco de dados.
type ParseResult struct {
	FileFormat         string         `json:"file_format"`
	BankProfile        string         `json:"bank_profile"`
	StatementMonthHint string         `json:"statement_month_hint"`
	Rows               []RawParsedRow `json:"rows"`
	Warnings           []string       `json:"warnings"`
}
