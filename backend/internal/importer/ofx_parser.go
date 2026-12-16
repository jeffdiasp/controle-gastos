package importer

import (
	"fmt"
	"regexp"
	"strings"
)

var (
	reOFXBlock   = regexp.MustCompile(`(?is)<STMTTRN>(.*?)</STMTTRN>`)
	reOFXTagLine = regexp.MustCompile(`(?i)<([A-Z0-9_.]+)>([^<\r\n]+)`)
)

// ParseOFX lê arquivos OFX 1.x (SGML sem tags de fechamento, padrão Itaú/Bradesco)
// e OFX 2.x (XML).
func ParseOFX(data []byte, opts ParseOptions) (*ParseResult, error) {
	text := DecodeText(data)
	bankProfile := DetectBankProfile(text, opts.Filename, opts.BankHint)
	stmtHint := opts.StatementMonthOverride
	if stmtHint == "" {
		stmtHint = DetectStatementMonthFromText(text)
	}

	blocks := reOFXBlock.FindAllStringSubmatch(text, -1)
	if len(blocks) == 0 {
		// Alguns arquivos OFX 1.x não possuem </STMTTRN>; faz split por <STMTTRN>.
		parts := regexp.MustCompile(`(?i)<STMTTRN>`).Split(text, -1)
		if len(parts) > 1 {
			for _, p := range parts[1:] {
				if idx := strings.Index(strings.ToUpper(p), "</BANKTRANLIST>"); idx >= 0 {
					p = p[:idx]
				}
				blocks = append(blocks, []string{p, p})
			}
		}
	}

	if len(blocks) == 0 {
		return nil, fmt.Errorf("nenhuma transação (<STMTTRN>) encontrada no arquivo OFX")
	}

	// Em faturas OFX de cartão de crédito, compras vêm como valores negativos (-120.00)
	// e pagamentos/estornos como positivos. Invertemos para nossa convenção (compra = positivo).
	isCreditCardOFX := strings.Contains(strings.ToUpper(text), "CREDITCARD") ||
		strings.Contains(strings.ToUpper(text), "CCSTMTRS") ||
		strings.Contains(strings.ToUpper(text), "CCACCTFROM")

	var rows []RawParsedRow
	var warnings []string

	for idx, blk := range blocks {
		fields := extractOFXFields(blk[1])
		dtRaw := fields["DTPOSTED"]
		if len(dtRaw) >= 8 {
			dtRaw = dtRaw[:8]
		}
		amtRaw := fields["TRNAMT"]
		memo := fields["MEMO"]
		name := fields["NAME"]
		fitid := fields["FITID"]

		desc := strings.TrimSpace(memo)
		if desc == "" {
			desc = strings.TrimSpace(name)
		} else if name != "" && !strings.Contains(strings.ToUpper(desc), strings.ToUpper(name)) {
			desc = strings.TrimSpace(name + " - " + desc)
		}

		if dtRaw == "" || amtRaw == "" || desc == "" {
			warnings = append(warnings, fmt.Sprintf("Bloco OFX #%d incompleto ignorado", idx+1))
			continue
		}

		parsedDate, err := ParseDate(dtRaw, stmtHint)
		if err != nil {
			warnings = append(warnings, fmt.Sprintf("Bloco OFX #%d com data inválida (%q)", idx+1, dtRaw))
			continue
		}

		amountCents, err := ParseAmountCents(amtRaw)
		if err != nil || amountCents == 0 {
			warnings = append(warnings, fmt.Sprintf("Bloco OFX #%d com valor inválido (%q)", idx+1, amtRaw))
			continue
		}

		// Em OFX (cartão ou conta), débitos normalmente vêm negativos.
		// Se invertSign=false, transformamos débito negativo -> compra positiva.
		shouldFlip := isCreditCardOFX || strings.EqualFold(fields["TRNTYPE"], "DEBIT") || amountCents < 0
		if shouldFlip && !isCreditCardOFX {
			// Para arquivos onde todos débitos são negativos e créditos positivos:
			amountCents = -amountCents
		} else if isCreditCardOFX {
			amountCents = -amountCents
		}

		row := BuildRowFromFields(parsedDate, desc, amountCents, fitid, stmtHint, opts.InvertSign)
		if opts.SkipPayments && row.IsPaymentLine {
			continue
		}
		rows = append(rows, row)
	}

	return &ParseResult{
		FileFormat:         "ofx",
		BankProfile:        bankProfile,
		StatementMonthHint: stmtHint,
		Rows:               rows,
		Warnings:           warnings,
	}, nil
}

func extractOFXFields(block string) map[string]string {
	out := make(map[string]string)
	matches := reOFXTagLine.FindAllStringSubmatch(block, -1)
	for _, m := range matches {
		key := strings.ToUpper(strings.TrimSpace(m[1]))
		val := strings.TrimSpace(m[2])
		if key != "" && val != "" {
			out[key] = val
		}
	}
	return out
}
