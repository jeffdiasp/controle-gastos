package importer

import (
	"bytes"
	"context"
	"fmt"
	"regexp"
	"sort"
	"strings"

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

	var allLines []string
	var fullText strings.Builder

	numPages := reader.NumPage()
	for p := 1; p <= numPages; p++ {
		page := reader.Page(p)
		if page.V.IsNull() {
			continue
		}

		rows, err := page.GetTextByRow()
		if err == nil && len(rows) > 0 {
			for _, row := range rows {
				// Ordena fragmentos da linha por posição X crescente.
				items := make([]pdf.Text, len(row.Content))
				copy(items, row.Content)
				sort.Slice(items, func(i, j int) bool {
					return items[i].X < items[j].X
				})
				var lineBuilder strings.Builder
				for i, item := range items {
					s := strings.TrimSpace(item.S)
					if s == "" {
						continue
					}
					if i > 0 {
						lineBuilder.WriteByte(' ')
					}
					lineBuilder.WriteString(s)
				}
				line := strings.TrimSpace(lineBuilder.String())
				if line != "" {
					allLines = append(allLines, line)
					fullText.WriteString(line)
					fullText.WriteByte('\n')
				}
			}
			continue
		}

		// Fallback para GetPlainText caso GetTextByRow não retorne linhas estruturadas.
		plain, err := page.GetPlainText(nil)
		if err == nil && plain != "" {
			for _, l := range strings.Split(plain, "\n") {
				l = strings.TrimSpace(l)
				if l != "" {
					allLines = append(allLines, l)
					fullText.WriteString(l)
					fullText.WriteByte('\n')
				}
			}
		}
	}

	rawText := fullText.String()
	bankProfile := DetectBankProfile(rawText, opts.Filename, opts.BankHint)
	stmtHint := opts.StatementMonthOverride
	if stmtHint == "" {
		stmtHint = DetectStatementMonthFromText(rawText)
	}

	var parsedRows []RawParsedRow
	var warnings []string

	for _, line := range allLines {
		m := rePDFTransactionLine.FindStringSubmatch(line)
		if len(m) != 4 {
			continue
		}

		dateRaw := strings.TrimSpace(m[1])
		descRaw := strings.TrimSpace(m[2])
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

	if len(parsedRows) == 0 {
		warnings = append(warnings, "Não foi possível extrair linhas automaticamente deste PDF. Bancos podem variar o layout ou gerar PDF como imagem; tente exportar em CSV/OFX/XLS ou verifique a senha.")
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
