package importer

import (
	"bytes"
	"fmt"
	"strings"

	"github.com/shakinm/xlsReader/xls"
	"github.com/xuri/excelize/v2"
	"golang.org/x/net/html"
)

// ParseXLSX lê planilhas modernas .xlsx (OpenXML) escolhendo automaticamente a aba
// com mais lançamentos válidos.
func ParseXLSX(data []byte, opts ParseOptions) (*ParseResult, error) {
	f, err := excelize.OpenReader(bytes.NewReader(data))
	if err != nil {
		return nil, fmt.Errorf("erro ao abrir arquivo XLSX: %w", err)
	}
	defer func() { _ = f.Close() }()

	sheets := f.GetSheetList()
	if len(sheets) == 0 {
		return nil, fmt.Errorf("planilha XLSX sem abas")
	}

	var best *ParseResult
	for _, sheet := range sheets {
		rows, err := f.GetRows(sheet)
		if err != nil || len(rows) == 0 {
			continue
		}
		var sb strings.Builder
		sb.WriteString(sheet)
		sb.WriteByte('\n')
		for _, r := range rows {
			sb.WriteString(strings.Join(r, " "))
			sb.WriteByte('\n')
		}

		res, err := ParseTabularRows(rows, "xlsx", sb.String(), opts)
		if err != nil {
			continue
		}
		if best == nil || len(res.Rows) > len(best.Rows) {
			best = res
		}
	}

	if best == nil {
		return nil, fmt.Errorf("nenhum lançamento encontrado na planilha XLSX")
	}
	return best, nil
}

// ParseXLSBIFF8 lê planilhas legadas .xls (formato binário OLE2/BIFF8) em Go puro.
func ParseXLSBIFF8(data []byte, opts ParseOptions) (*ParseResult, error) {
	wb, err := xls.OpenReader(bytes.NewReader(data))
	if err != nil {
		return nil, fmt.Errorf("erro ao abrir arquivo XLS binário: %w", err)
	}

	var best *ParseResult
	sheetCount := wb.GetNumberSheets()
	for s := 0; s < sheetCount; s++ {
		sheet, err := wb.GetSheet(s)
		if err != nil || sheet == nil {
			continue
		}
		var rows [][]string
		var sb strings.Builder
		sb.WriteString(sheet.GetName())
		sb.WriteByte('\n')

		numRows := sheet.GetNumberRows()
		for r := 0; r < numRows; r++ {
			row, err := sheet.GetRow(r)
			if err != nil || row == nil {
				continue
			}
			cols := row.GetCols()
			rec := make([]string, len(cols))
			for c, col := range cols {
				rec[c] = strings.TrimSpace(col.GetString())
			}
			rows = append(rows, rec)
			sb.WriteString(strings.Join(rec, " "))
			sb.WriteByte('\n')
		}

		res, err := ParseTabularRows(rows, "xls", sb.String(), opts)
		if err != nil {
			continue
		}
		if best == nil || len(res.Rows) > len(best.Rows) {
			best = res
		}
	}

	if best == nil {
		return nil, fmt.Errorf("nenhum lançamento encontrado na planilha XLS")
	}
	return best, nil
}

// ParseHTMLTable extrai tabelas HTML exportadas com extensão .xls (comum no Internet Banking
// do Bradesco e de outros bancos brasileiros).
func ParseHTMLTable(data []byte, opts ParseOptions) (*ParseResult, error) {
	text := DecodeText(data)
	doc, err := html.Parse(strings.NewReader(text))
	if err != nil {
		return nil, fmt.Errorf("erro ao ler tabela HTML/XLS: %w", err)
	}

	var rows [][]string
	var walk func(*html.Node)
	walk = func(n *html.Node) {
		if n.Type == html.ElementNode && strings.EqualFold(n.Data, "tr") {
			var cells []string
			for c := n.FirstChild; c != nil; c = c.NextSibling {
				if c.Type == html.ElementNode && (strings.EqualFold(c.Data, "td") || strings.EqualFold(c.Data, "th")) {
					cells = append(cells, strings.TrimSpace(extractNodeText(c)))
				}
			}
			if len(cells) > 0 {
				rows = append(rows, cells)
			}
			return
		}
		for c := n.FirstChild; c != nil; c = c.NextSibling {
			walk(c)
		}
	}
	walk(doc)

	return ParseTabularRows(rows, "xls", text, opts)
}

func extractNodeText(n *html.Node) string {
	var sb strings.Builder
	var walk func(*html.Node)
	walk = func(cur *html.Node) {
		if cur.Type == html.TextNode {
			sb.WriteString(cur.Data)
			sb.WriteByte(' ')
		}
		for c := cur.FirstChild; c != nil; c = c.NextSibling {
			walk(c)
		}
	}
	walk(n)
	return strings.Join(strings.Fields(sb.String()), " ")
}
