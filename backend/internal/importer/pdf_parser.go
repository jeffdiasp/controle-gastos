package importer

import (
	"bytes"
	"context"
	"fmt"
	"math"
	"regexp"
	"sort"
	"strings"

	"cardpulse/backend/internal/domain"
	"github.com/dslipak/pdf"
	"github.com/pdfcpu/pdfcpu/pkg/api"
	"github.com/pdfcpu/pdfcpu/pkg/pdfcpu/model"
)

var (
	// Casa linhas típicas de faturas PDF brasileiras (Bradesco, Itaú, Nubank, Inter):
	// Exemplos:
	//   "10/04 UBER *TRIP 24,90"
	//   "05/04/2026 AMAZON BR 04/10 120,00"
	//   "12/04 IFOOD *BURGER -35,50"
	//   "15/04 LOJA XYZ 02/06 R$ 1.234,56"
	rePDFTransactionLine = regexp.MustCompile(`^\s*(\d{2}/\d{2}(?:/\d{2,4})?)\s+(.+?)\s+(?:R\$\s*)?(-?\d{1,3}(?:\.\d{3})*,\d{2}-?(?:\s*[CD])?|-?\d+,\d{2}-?(?:\s*[CD])?)\s*$`)

	rePDFDateToken  = regexp.MustCompile(`^\d{2}/\d{2}(?:/\d{2,4})?$`)
	rePDFMoneyToken = regexp.MustCompile(`^(?:R\$\s*)?-?(?:\d{1,3}(?:\.\d{3})*|\d+),\d{2}-?(?:\s*(?:C|CR|D))?$`)
	rePDFFXRate     = regexp.MustCompile(`^\d+,\d{2,4}$`)
	rePDFTwoDigits  = regexp.MustCompile(`^\d{2}$`)
	rePDFYearDigits = regexp.MustCompile(`^\d{2,4}$`)
	rePDFMultiSpace = regexp.MustCompile(`\s+`)
)

// ParsePDF extrai lançamentos de faturas de cartão em PDF (Bradesco, Itaú e outros)
// em Go puro, com suporte a desbloqueio por senha (ex: primeiros dígitos do CPF).
func ParsePDF(data []byte, opts ParseOptions) (*ParseResult, error) {
	pdfBytes := data
	if strings.TrimSpace(opts.PDFPassword) != "" {
		decrypted, err := decryptPDF(data, opts.PDFPassword)
		if err != nil {
			return nil, fmt.Errorf("falha ao desbloquear PDF com a senha informada: %w", err)
		}
		pdfBytes = decrypted
	}

	reader, err := pdf.NewReader(bytes.NewReader(pdfBytes), int64(len(pdfBytes)))
	if err != nil {
		if strings.Contains(strings.ToLower(err.Error()), "encrypt") || strings.Contains(strings.ToLower(err.Error()), "password") {
			return nil, fmt.Errorf("este PDF está protegido por senha; informe a senha (geralmente os primeiros dígitos do CPF) e tente novamente")
		}
		return nil, fmt.Errorf("erro ao ler PDF: %w", err)
	}

	var positionedLines []string
	var rawTokens []string

	numPages := reader.NumPage()
	for p := 1; p <= numPages; p++ {
		page := reader.Page(p)
		if page.V.IsNull() {
			continue
		}

		rows, err := page.GetTextByRow()
		if err == nil && len(rows) > 0 {
			collapsed := hasCollapsedCoordinates(rows)
			for _, row := range rows {
				items := make([]pdf.Text, len(row.Content))
				copy(items, row.Content)
				if !collapsed {
					sort.SliceStable(items, func(i, j int) bool {
						return items[i].X < items[j].X
					})
				}

				for _, item := range items {
					s := strings.TrimSpace(item.S)
					if s != "" {
						rawTokens = append(rawTokens, s)
					}
				}

				if !collapsed {
					if line := joinRowItems(items); line != "" {
						positionedLines = append(positionedLines, line)
					}
				}
			}
			continue
		}

		// Fallback para GetPlainText caso GetTextByRow não retorne dados.
		plain, err := page.GetPlainText(nil)
		if err == nil && plain != "" {
			for _, l := range strings.Split(plain, "\n") {
				l = strings.TrimSpace(l)
				if l != "" {
					positionedLines = append(positionedLines, l)
					rawTokens = append(rawTokens, l)
				}
			}
		}
	}

	normalizedTokens := normalizePDFTokens(rawTokens)
	rawText := strings.Join(normalizedTokens, "\n")
	if rawText == "" && len(positionedLines) > 0 {
		rawText = strings.Join(positionedLines, "\n")
	}

	bankProfile := DetectBankProfile(rawText, opts.Filename, opts.BankHint)
	stmtHint := opts.StatementMonthOverride
	if stmtHint == "" {
		stmtHint = DetectStatementMonthFromText(rawText)
	}

	var parsedRows []RawParsedRow
	if len(positionedLines) > 0 {
		parsedRows = parsePDFPositionedLines(positionedLines, stmtHint, opts)
	}
	if len(parsedRows) == 0 && len(normalizedTokens) > 0 {
		parsedRows = parsePDFTokenStream(normalizedTokens, stmtHint, opts)
	}

	var warnings []string
	if len(parsedRows) == 0 {
		if len(normalizedTokens) == 0 && len(positionedLines) == 0 {
			warnings = append(warnings, "Nenhum texto legível foi encontrado neste PDF (pode ser um PDF gerado como imagem/escaneado). Tente exportar a fatura em CSV, OFX ou XLS.")
		} else {
			warnings = append(warnings, "O PDF contém texto, mas não foi possível reconhecer as linhas de lançamento automaticamente neste layout. Tente exportar em CSV/OFX/XLS ou informe o modelo de fatura.")
		}
	} else if stmtHint == "" {
		warnings = append(warnings, "Competência da fatura não identificada no cabeçalho do PDF; revise o mês de fatura selecionado antes de confirmar.")
	}

	return &ParseResult{
		FileFormat:         "pdf",
		BankProfile:        bankProfile,
		StatementMonthHint: stmtHint,
		Rows:               parsedRows,
		Warnings:           warnings,
	}, nil
}

// hasCollapsedCoordinates detecta PDFs (como faturas do Bradesco Cartões) em que o extrator
// não obtém posições (X, Y) individuais e agrupa toda a página em uma única linha com X=0, Y=0.
func hasCollapsedCoordinates(rows pdf.Rows) bool {
	if len(rows) <= 1 {
		return true
	}
	for _, row := range rows {
		for _, item := range row.Content {
			if strings.TrimSpace(item.S) == "" {
				continue
			}
			if math.Abs(item.X) > 0.01 || math.Abs(item.Y) > 0.01 {
				return false
			}
		}
	}
	return true
}

func joinRowItems(items []pdf.Text) string {
	var b strings.Builder
	var prev string
	for _, item := range items {
		s := strings.TrimSpace(item.S)
		if s == "" {
			continue
		}
		if b.Len() > 0 && needsSpaceBetween(prev, s) {
			b.WriteByte(' ')
		}
		b.WriteString(s)
		prev = s
	}
	return strings.TrimSpace(b.String())
}

func needsSpaceBetween(prev, cur string) bool {
	if strings.HasSuffix(prev, "/") || strings.HasPrefix(cur, "/") {
		return false
	}
	if cur == "," || cur == "." || cur == "%" || cur == ":" {
		return false
	}
	if cur == "-" && isMoneyToken(prev) {
		return false
	}
	return true
}

// normalizePDFTokens junta fragmentos comuns em faturas PDF brasileiras:
//   - Datas quebradas: ["17", "/", "05"] -> "17/05" e ["10", "/", "12", "/", "2026"] -> "10/12/2026"
//   - Valores precedidos por "R$": ["R$", "2.850,62"] -> "R$ 2.850,62"
//   - Sinais de crédito/estorno separados: ["6,26", "-"] -> "6,26-"
func normalizePDFTokens(raw []string) []string {
	cleaned := make([]string, 0, len(raw))
	for _, t := range raw {
		s := strings.TrimSpace(t)
		if s != "" {
			cleaned = append(cleaned, s)
		}
	}

	out := make([]string, 0, len(cleaned))
	for i := 0; i < len(cleaned); i++ {
		tok := cleaned[i]

		// DD / MM / YYYY (ou YY)
		if i+4 < len(cleaned) &&
			rePDFTwoDigits.MatchString(tok) &&
			cleaned[i+1] == "/" &&
			rePDFTwoDigits.MatchString(cleaned[i+2]) &&
			cleaned[i+3] == "/" &&
			rePDFYearDigits.MatchString(cleaned[i+4]) {
			out = append(out, tok+"/"+cleaned[i+2]+"/"+cleaned[i+4])
			i += 4
			continue
		}

		// DD / MM
		if i+2 < len(cleaned) &&
			rePDFTwoDigits.MatchString(tok) &&
			cleaned[i+1] == "/" &&
			rePDFTwoDigits.MatchString(cleaned[i+2]) {
			out = append(out, tok+"/"+cleaned[i+2])
			i += 2
			continue
		}

		// "R$" + valor monetário
		if strings.EqualFold(tok, "R$") && i+1 < len(cleaned) && isMoneyToken(cleaned[i+1]) {
			out = append(out, "R$ "+cleaned[i+1])
			i++
			continue
		}

		// Sinal negativo / crédito ("-", "C", "CR") logo após valor monetário
		if len(out) > 0 && isMoneyToken(out[len(out)-1]) {
			upper := strings.ToUpper(tok)
			if tok == "-" {
				out[len(out)-1] = out[len(out)-1] + "-"
				continue
			}
			if upper == "C" || upper == "CR" {
				out[len(out)-1] = out[len(out)-1] + " " + upper
				continue
			}
		}

		out = append(out, tok)
	}

	return out
}

func parsePDFPositionedLines(lines []string, stmtHint string, opts ParseOptions) []RawParsedRow {
	var parsedRows []RawParsedRow
	for _, line := range lines {
		m := rePDFTransactionLine.FindStringSubmatch(line)
		if len(m) != 4 {
			continue
		}

		dateRaw := strings.TrimSpace(m[1])
		descRaw := cleanPDFDescription(m[2])
		amtRaw := strings.TrimSpace(m[3])

		if descRaw == "" {
			continue
		}

		parsedDate, err := ParseDate(dateRaw, stmtHint)
		if err != nil {
			continue
		}

		amountCents, err := ParseAmountCents(amtRaw)
		if err != nil || amountCents == 0 {
			continue
		}

		row := BuildRowFromFields(parsedDate, descRaw, amountCents, "", stmtHint, opts.InvertSign)
		if opts.SkipPayments && row.IsPaymentLine {
			continue
		}
		parsedRows = append(parsedRows, row)
	}
	return parsedRows
}

// parsePDFTokenStream extrai lançamentos a partir de tokens normalizados em ordem de leitura.
// Projetado para faturas como Bradesco Cartões (com ou sem múltiplos sub-cartões na mesma fatura),
// onde cada lançamento segue a sequência: Data -> Histórico -> [Cidade...] -> [US$ Cotação] R$.
func parsePDFTokenStream(tokens []string, stmtHint string, opts ParseOptions) []RawParsedRow {
	hasMarkers := false
	for _, tok := range tokens {
		if isTxSectionStart(tok) {
			hasMarkers = true
			break
		}
	}

	rows := extractRowsFromTokens(tokens, stmtHint, opts, hasMarkers)
	if len(rows) == 0 && hasMarkers {
		rows = extractRowsFromTokens(tokens, stmtHint, opts, false)
	}
	return rows
}

func extractRowsFromTokens(tokens []string, stmtHint string, opts ParseOptions, requireSection bool) []RawParsedRow {
	var parsedRows []RawParsedRow
	inSection := !requireSection
	hasCityColumn := false

	for i := 0; i < len(tokens); i++ {
		tok := tokens[i]

		if isTxSectionStart(tok) {
			inSection = true
			// Detecta se o cabeçalho da tabela possui coluna de Cidade logo após o início da seção.
			for k := i; k < len(tokens) && k <= i+10; k++ {
				if normalizeUpperASCII(tokens[k]) == "CIDADE" {
					hasCityColumn = true
					break
				}
			}
			continue
		}

		if inSection && isTxSectionEnd(tok) {
			if requireSection {
				inSection = false
			}
			continue
		}

		if !inSection {
			continue
		}

		if !rePDFDateToken.MatchString(tok) {
			continue
		}

		// Ignora datas que pertencem a rótulos informativos (ex: "Vencimento 10/12/2026", "Disponível em 27/11/2026").
		if i > 0 && isInformationalDatePrefix(tokens[i-1]) {
			continue
		}

		parsedDate, err := ParseDate(tok, stmtHint)
		if err != nil {
			continue
		}

		var textParts []string
		var numericParts []string
		j := i + 1
		for j < len(tokens) {
			cur := tokens[j]
			if rePDFDateToken.MatchString(cur) || isTxSectionEnd(cur) || isTxSectionStart(cur) || isRowBoundaryToken(cur) {
				break
			}

			if isMoneyToken(cur) || (len(numericParts) > 0 && rePDFFXRate.MatchString(cur)) {
				numericParts = append(numericParts, cur)
				j++
				continue
			}

			// Após já termos lido o bloco de valores monetários da linha, o próximo texto pertence ao próximo registro/cabeçalho.
			if len(numericParts) > 0 {
				break
			}

			textParts = append(textParts, cur)
			j++
		}

		if len(textParts) == 0 || len(numericParts) == 0 {
			continue
		}

		// Em compras internacionais (US$, Cotação, R$) ou nacionais (R$), o valor cobrado em reais é o último token monetário.
		amtRaw := ""
		for k := len(numericParts) - 1; k >= 0; k-- {
			if isMoneyToken(numericParts[k]) {
				amtRaw = numericParts[k]
				break
			}
		}
		if amtRaw == "" {
			continue
		}

		amountCents, err := ParseAmountCents(amtRaw)
		if err != nil || amountCents == 0 {
			continue
		}

		descRaw := buildStreamDescription(textParts, hasCityColumn)
		if descRaw == "" {
			continue
		}

		row := BuildRowFromFields(parsedDate, descRaw, amountCents, "", stmtHint, opts.InvertSign)
		if !opts.SkipPayments || !row.IsPaymentLine {
			parsedRows = append(parsedRows, row)
		}

		i = j - 1
	}

	return parsedRows
}

func buildStreamDescription(textParts []string, hasCityColumn bool) string {
	if len(textParts) == 0 {
		return ""
	}
	if hasCityColumn {
		desc := cleanPDFDescription(textParts[0])
		// Se o token seguinte for explicitamente uma parcela separada (ex: "02/04"), preserva junto à descrição.
		if len(textParts) > 1 {
			second := strings.TrimSpace(textParts[1])
			if h := domain.ExtractInstallmentInfo(second); h.Found && len(second) <= 12 {
				desc = cleanPDFDescription(desc + " " + second)
			}
		}
		return desc
	}
	return cleanPDFDescription(strings.Join(textParts, " "))
}

func cleanPDFDescription(raw string) string {
	return strings.TrimSpace(rePDFMultiSpace.ReplaceAllString(strings.TrimSpace(raw), " "))
}

func isMoneyToken(tok string) bool {
	return rePDFMoneyToken.MatchString(strings.TrimSpace(tok))
}

func normalizeUpperASCII(s string) string {
	return domain.RemoveAccents(strings.ToUpper(strings.TrimSpace(s)))
}

func isTxSectionStart(tok string) bool {
	norm := normalizeUpperASCII(tok)
	switch norm {
	case "LANCAMENTOS",
		"HISTORICO DE LANCAMENTOS",
		"DEMONSTRATIVO DE DESPESAS",
		"DESPESAS NO BRASIL",
		"DESPESAS NO EXTERIOR",
		"LANCAMENTOS NO BRASIL",
		"LANCAMENTOS INTERNACIONAIS",
		"LANCAMENTOS NACIONAIS":
		return true
	}
	return false
}

func isTxSectionEnd(tok string) bool {
	norm := normalizeUpperASCII(tok)
	endPrefixes := []string{
		"TOTAL DA FATURA",
		"TOTAL EM REAL",
		"MENSAGEM IMPORTANTE",
		"TOTAL PARCELADOS",
		"TOTAL PARA AS PROXIMAS FATURAS",
		"LIMITES",
		"TAXAS MENSAIS",
		"NOVO TETO DE JUROS",
		"PROGRAMA DE FIDELIDADE",
		"OPCOES DE PAGAMENTO",
		"RESUMO DA FATURA",
		"PARCELAMENTO DE FATURA",
	}
	for _, p := range endPrefixes {
		if strings.HasPrefix(norm, p) {
			return true
		}
	}
	return false
}

func isRowBoundaryToken(tok string) bool {
	norm := normalizeUpperASCII(tok)
	prefixes := []string{
		"TOTAL PARA",
		"SUBTOTAL",
		"CARTAO ",
		"NUMERO DO CARTAO",
		"PAGINA ",
	}
	for _, p := range prefixes {
		if strings.HasPrefix(norm, p) {
			return true
		}
	}
	return norm == "CARTAO"
}

func isInformationalDatePrefix(prevTok string) bool {
	norm := normalizeUpperASCII(prevTok)
	markers := []string{
		"VENCIMENTO",
		"FECHAMENTO",
		"DISPONIVEL EM",
		"SALDO DE PONTOS",
		"EMISSAO",
	}
	for _, m := range markers {
		if strings.Contains(norm, m) {
			return true
		}
	}
	return false
}

func decryptPDF(data []byte, password string) ([]byte, error) {
	conf := model.NewDefaultConfiguration()
	conf.UserPW = password
	conf.OwnerPW = password
	conf.ValidationMode = model.ValidationRelaxed

	var out bytes.Buffer
	if err := api.Decrypt(context.Background(), bytes.NewReader(data), &out, conf); err != nil {
		return nil, err
	}
	return out.Bytes(), nil
}
