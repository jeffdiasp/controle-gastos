package importer

import (
	"encoding/csv"
	"fmt"
	"io"
	"strings"

	"cardpulse/backend/internal/domain"
)

type columnMapping struct {
	headerRow int
	dateCol   int
	descCol   int
	amountCol int
	debitCol  int
	creditCol int
}

// ParseCSV lê arquivos CSV/TSV de extratos bancários (Bradesco, Itaú, Nubank, Inter, Genérico),
// com detecção automática de encoding (UTF-8 / Windows-1252), delimitador (;, ,, \t) e cabeçalho.
func ParseCSV(data []byte, opts ParseOptions) (*ParseResult, error) {
	text := DecodeText(data)
	delimiter := detectDelimiter(text)

	reader := csv.NewReader(strings.NewReader(text))
	reader.Comma = delimiter
	reader.FieldsPerRecord = -1
	reader.LazyQuotes = true
	reader.TrimLeadingSpace = true

	var records [][]string
	for {
		rec, err := reader.Read()
		if err == io.EOF {
			break
		}
		if err != nil {
			continue
		}
		records = append(records, rec)
	}

	return ParseTabularRows(records, "csv", text, opts)
}

func detectDelimiter(text string) rune {
	lines := strings.Split(text, "\n")
	sampleCount := 0
	semiCount := 0
	commaCount := 0
	tabCount := 0

	for _, line := range lines {
		line = strings.TrimSpace(line)
		if line == "" {
			continue
		}
		semiCount += strings.Count(line, ";")
		commaCount += strings.Count(line, ",")
		tabCount += strings.Count(line, "\t")
		sampleCount++
		if sampleCount >= 15 {
			break
		}
	}

	switch {
	case semiCount >= commaCount && semiCount >= tabCount && semiCount > 0:
		return ';'
	case tabCount > commaCount && tabCount > 0:
		return '\t'
	default:
		return ','
	}
}

// ParseTabularRows interpreta qualquer matriz de células (CSV, XLSX, XLS BIFF8, HTML-XLS)
// localizando automaticamente a linha de cabeçalho e mapeando colunas por banco.
func ParseTabularRows(records [][]string, fileFormat, rawText string, opts ParseOptions) (*ParseResult, error) {
	if len(records) == 0 {
		return nil, fmt.Errorf("nenhuma linha encontrada no arquivo")
	}

	bankProfile := DetectBankProfile(rawText, opts.Filename, opts.BankHint)
	stmtHint := opts.StatementMonthOverride
	if stmtHint == "" {
		stmtHint = DetectStatementMonthFromText(rawText)
	}

	mapping, found := detectColumnMapping(records)
	if !found {
		// Fallback heurístico para arquivos sem cabeçalho explícito (Data | Descrição | Valor).
		mapping = columnMapping{
			headerRow: -1,
			dateCol:   0,
			descCol:   1,
			amountCol: 2,
			debitCol:  -1,
			creditCol: -1,
		}
	}

	var rows []RawParsedRow
	var warnings []string

	for i := mapping.headerRow + 1; i < len(records); i++ {
		rec := records[i]
		if len(rec) < 2 {
			continue
		}

		dateStr := cellAt(rec, mapping.dateCol)
		descStr := cellAt(rec, mapping.descCol)
		if dateStr == "" || descStr == "" {
			continue
		}

		parsedDate, err := ParseDate(dateStr, stmtHint)
		if err != nil {
			// Ignora rodapés/totais/linhas informativas no fim da planilha.
			continue
		}

		var amountCents int64
		var amtErr error

		if mapping.amountCol >= 0 {
			amtRaw := cellAt(rec, mapping.amountCol)
			if amtRaw == "" {
				continue
			}
			amountCents, amtErr = ParseAmountCents(amtRaw)
		} else {
			debitRaw := cellAt(rec, mapping.debitCol)
			creditRaw := cellAt(rec, mapping.creditCol)
			if debitRaw != "" {
				amountCents, amtErr = ParseAmountCents(debitRaw)
				if amountCents < 0 {
					amountCents = -amountCents
				}
			} else if creditRaw != "" {
				amountCents, amtErr = ParseAmountCents(creditRaw)
				if amountCents > 0 {
					amountCents = -amountCents
				}
			} else {
				continue
			}
		}

		if amtErr != nil || amountCents == 0 {
			warnings = append(warnings, fmt.Sprintf("Linha %d ignorada: valor inválido (%q)", i+1, descStr))
			continue
		}

		row := BuildRowFromFields(parsedDate, descStr, amountCents, "", stmtHint, opts.InvertSign)
		if opts.SkipPayments && row.IsPaymentLine {
			continue
		}
		rows = append(rows, row)
	}

	if len(rows) == 0 {
		warnings = append(warnings, "Nenhum lançamento válido foi encontrado. Verifique se o arquivo é uma fatura de cartão ou se o layout exige ajuste.")
	}

	return &ParseResult{
		FileFormat:         fileFormat,
		BankProfile:        bankProfile,
		StatementMonthHint: stmtHint,
		Rows:               rows,
		Warnings:           warnings,
	}, nil
}

func detectColumnMapping(records [][]string) (columnMapping, bool) {
	maxScan := len(records)
	if maxScan > 35 {
		maxScan = 35
	}

	for r := 0; r < maxScan; r++ {
		rec := records[r]
		m := columnMapping{
			headerRow: r,
			dateCol:   -1,
			descCol:   -1,
			amountCol: -1,
			debitCol:  -1,
			creditCol: -1,
		}

		for c, cell := range rec {
			norm := domain.RemoveAccents(strings.ToLower(strings.TrimSpace(cell)))
			switch {
			case m.dateCol == -1 && (norm == "data" || norm == "date" || strings.HasPrefix(norm, "data ") || strings.Contains(norm, "dt.")):
				m.dateCol = c
			case m.descCol == -1 && (strings.Contains(norm, "lancamento") || strings.Contains(norm, "historico") || strings.Contains(norm, "estabelecimento") || strings.Contains(norm, "descricao") || norm == "title" || norm == "description" || norm == "memo"):
				m.descCol = c
			case m.debitCol == -1 && (strings.Contains(norm, "debito") || norm == "saida"):
				m.debitCol = c
			case m.creditCol == -1 && (strings.Contains(norm, "credito") || norm == "entrada"):
				m.creditCol = c
			case m.amountCol == -1 && (strings.Contains(norm, "valor") || norm == "amount" || norm == "value" || strings.Contains(norm, "r$")):
				m.amountCol = c
			}
		}

		if m.dateCol >= 0 && m.descCol >= 0 && (m.amountCol >= 0 || m.debitCol >= 0 || m.creditCol >= 0) {
			return m, true
		}
	}

	return columnMapping{}, false
}

func cellAt(rec []string, idx int) string {
	if idx < 0 || idx >= len(rec) {
		return ""
	}
	return strings.TrimSpace(rec[idx])
}
