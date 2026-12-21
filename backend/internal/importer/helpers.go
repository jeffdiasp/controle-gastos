package importer

import (
	"bytes"
	"fmt"
	"math"
	"regexp"
	"strconv"
	"strings"
	"time"
	"unicode/utf8"

	"cardpulse/backend/internal/domain"
	"golang.org/x/text/encoding/charmap"
)

var (
	reDueDateHeader = regexp.MustCompile(`(?i)(?:vencimento|vcto\.?|data\s+de\s+vencimento)[:\s]*(\d{2})/(\d{2})/(\d{4})`)
	reYearMonthText = regexp.MustCompile(`\b(20\d{2})[-/](0[1-9]|1[0-2])\b`)
	reAmountClean   = regexp.MustCompile(`[^\d,.\-()]`)
)

// DecodeText converte bytes possivelmente em Windows-1252 / ISO-8859-1 (comum em CSV/OFX do Bradesco e Itaú)
// ou UTF-8 com BOM para uma string UTF-8 limpa.
func DecodeText(data []byte) string {
	// Remove UTF-8 BOM se presente.
	data = bytes.TrimPrefix(data, []byte{0xEF, 0xBB, 0xBF})
	if utf8.Valid(data) {
		return string(data)
	}
	decoded, err := charmap.Windows1252.NewDecoder().Bytes(data)
	if err == nil {
		return string(decoded)
	}
	return string(data)
}

// DetectBankProfile tenta identificar a instituição bancária pelo nome do arquivo ou texto.
func DetectBankProfile(text, filename, hint string) string {
	h := strings.ToLower(strings.TrimSpace(hint))
	if h != "" && h != "auto" {
		return h
	}
	combined := strings.ToLower(filename + " " + domain.RemoveAccents(text))
	switch {
	case strings.Contains(combined, "bradesco") || strings.Contains(combined, "bradescard"):
		return "bradesco"
	case strings.Contains(combined, "itau") || strings.Contains(combined, "itaucard") || strings.Contains(combined, "credicard"):
		return "itau"
	case strings.Contains(combined, "nubank") || strings.Contains(combined, "nu pagamentos"):
		return "nubank"
	case strings.Contains(combined, "banco inter") || strings.Contains(combined, "intermedium"):
		return "inter"
	case strings.Contains(combined, "xp investimentos") || strings.Contains(combined, "cartao xp"):
		return "xp"
	default:
		return "generic"
	}
}

// ParseAmountCents interpreta valores monetários em formato brasileiro ("R$ 1.234,56", "-45,90",
// "(120,00)", "120,50-", "120,50 C") ou internacional ("1234.56", "-45.90").
func ParseAmountCents(raw string) (int64, error) {
	s := strings.TrimSpace(raw)
	if s == "" {
		return 0, fmt.Errorf("empty amount")
	}

	upper := strings.ToUpper(s)
	negative := false

	// Sufixo de crédito ("C" ou "CR") em faturas costuma representar estorno/crédito (negativo).
	if strings.HasSuffix(upper, " C") || strings.HasSuffix(upper, " CR") {
		negative = true
	}
	if strings.HasSuffix(s, "-") {
		negative = true
		s = strings.TrimSuffix(s, "-")
	}
	if strings.HasPrefix(s, "(") && strings.HasSuffix(s, ")") {
		negative = true
		s = strings.TrimSuffix(strings.TrimPrefix(s, "("), ")")
	}

	s = strings.ReplaceAll(s, "R$", "")
	s = strings.ReplaceAll(s, "BRL", "")
	s = strings.ReplaceAll(s, "US$", "")
	s = reAmountClean.ReplaceAllString(s, "")
	s = strings.TrimSpace(s)

	if strings.HasPrefix(s, "-") {
		negative = !negative
		s = strings.TrimPrefix(s, "-")
	}
	if s == "" {
		return 0, fmt.Errorf("no digits in amount %q", raw)
	}

	// Normaliza separador decimal vs milhar.
	lastComma := strings.LastIndex(s, ",")
	lastDot := strings.LastIndex(s, ".")

	normalized := s
	switch {
	case lastComma > lastDot:
		// Formato BR: 1.234,56 -> 1234.56
		normalized = strings.ReplaceAll(s, ".", "")
		normalized = strings.ReplaceAll(normalized, ",", ".")
	case lastDot > lastComma:
		// Formato US: 1,234.56 -> 1234.56 (mas verifica se é milhar BR sem decimais, ex: 1.200)
		decimals := len(s) - lastDot - 1
		if lastComma == -1 && decimals == 3 {
			normalized = strings.ReplaceAll(s, ".", "")
		} else {
			normalized = strings.ReplaceAll(s, ",", "")
		}
	case lastComma != -1:
		// Só vírgula: 123,45 -> 123.45
		normalized = strings.ReplaceAll(s, ",", ".")
	}

	val, err := strconv.ParseFloat(normalized, 64)
	if err != nil {
		return 0, fmt.Errorf("parse amount %q (norm=%q): %w", raw, normalized, err)
	}

	cents := int64(math.Round(val * 100))
	if negative && cents > 0 {
		cents = -cents
	}
	return cents, nil
}

// ParseDate interpreta datas comuns em faturas brasileiras e retorna "YYYY-MM-DD".
// Quando o ano não está presente ("DD/MM"), usa referenceMonth ("YYYY-MM") ou o ano atual
// tratando corretamente a virada de dezembro -> janeiro.
func ParseDate(raw string, referenceMonth string) (string, error) {
	s := strings.TrimSpace(raw)
	if s == "" {
		return "", fmt.Errorf("empty date")
	}

	// Remove hora caso venha junto (ex: "2026-04-10 14:30:00" ou "10/04/2026 12:00").
	if idx := strings.IndexAny(s, " T"); idx > 0 {
		s = s[:idx]
	}

	layouts := []string{
		"02/01/2006",
		"2/1/2006",
		"2006-01-02",
		"02-01-2006",
		"02/01/06",
		"2006/01/02",
		"20060102",
	}
	for _, layout := range layouts {
		if t, err := time.Parse(layout, s); err == nil {
			return t.Format("2006-01-02"), nil
		}
	}

	// Formato DD/MM sem ano (comum em PDFs de fatura do Bradesco e Itaú).
	if len(s) == 5 && s[2] == '/' {
		day, err1 := strconv.Atoi(s[0:2])
		mon, err2 := strconv.Atoi(s[3:5])
		if err1 == nil && err2 == nil && day >= 1 && day <= 31 && mon >= 1 && mon <= 12 {
			refYear := time.Now().Year()
			refMon := int(time.Now().Month())
			if y, m, err := domain.ParseYearMonth(referenceMonth); err == nil {
				refYear = y
				refMon = int(m)
			}
			year := refYear
			// Se o mês da compra for posterior ao mês de vencimento da fatura (ex: compra em 28/12
			// ou parcela antiga de 17/05 em fatura de 2027-01), pertence ao ano anterior.
			if mon > refMon {
				year = refYear - 1
			}
			t := time.Date(year, time.Month(mon), domain.ClampDay(year, time.Month(mon), day), 0, 0, 0, 0, time.UTC)
			return t.Format("2006-01-02"), nil
		}
	}

	return "", fmt.Errorf("unrecognized date format %q", raw)
}

// DetectStatementMonthFromText tenta extrair a competência ("YYYY-MM") de vencimento de cabeçalhos de fatura.
func DetectStatementMonthFromText(text string) string {
	if m := reDueDateHeader.FindStringSubmatch(text); len(m) == 4 {
		return fmt.Sprintf("%s-%s", m[3], m[2])
	}
	if m := reYearMonthText.FindStringSubmatch(text); len(m) == 3 {
		return fmt.Sprintf("%s-%s", m[1], m[2])
	}
	return ""
}

// IsBillPaymentDescription identifica linhas que representam pagamento da fatura anterior,
// saldos ou totais de resumo (que não devem ser lançados como gastos).
func IsBillPaymentDescription(desc string) bool {
	norm := domain.RemoveAccents(strings.ToUpper(strings.TrimSpace(desc)))
	ignoreTokens := []string{
		"PAGAMENTO EFETUADO",
		"PAGAMENTO RECEBIDO",
		"PAGAMENTO DE FATURA",
		"PAGTO FATURA",
		"PAGTO. FATURA",
		"PAGTO. POR DEB",
		"PAGTO POR DEB",
		"PAGTO EM C/C",
		"DEB EM C/C",
		"DEB. EM C/C",
		"PAGAMENTO FATURA",
		"PAGAMENTO EM CONTA",
		"DEBITO AUTOMATICO",
		"SALDO ANTERIOR",
		"SALDO FATURA ANTERIOR",
		"TOTAL DA FATURA",
		"TOTAL FATURA",
		"SUBTOTAL",
		"VALOR TOTAL",
		"ENCARGOS DE FINANCIAMENTO TOTAL",
		"CREDITO DE PAGAMENTO",
	}
	for _, tok := range ignoreTokens {
		if strings.Contains(norm, tok) {
			return true
		}
	}
	return false
}

// BuildRowFromFields cria uma RawParsedRow normalizada com extração automática de parcelas.
func BuildRowFromFields(purchaseDate, rawDesc string, amountCents int64, externalID, stmtMonthHint string, invertSign bool) RawParsedRow {
	if invertSign {
		amountCents = -amountCents
	}
	hint := domain.ExtractInstallmentInfo(rawDesc)
	cleanDesc := hint.CleanSummary
	if cleanDesc == "" {
		cleanDesc = strings.TrimSpace(rawDesc)
	}
	return RawParsedRow{
		PurchaseDate:       purchaseDate,
		StatementMonthHint: stmtMonthHint,
		Description:        cleanDesc,
		RawDescription:     strings.TrimSpace(rawDesc),
		AmountCents:        amountCents,
		InstallmentCurrent: hint.Current,
		InstallmentTotal:   hint.Total,
		ExternalID:         strings.TrimSpace(externalID),
		IsPaymentLine:      IsBillPaymentDescription(rawDesc),
	}
}
