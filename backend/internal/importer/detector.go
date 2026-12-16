package importer

import (
	"bytes"
	"fmt"
	"path/filepath"
	"strings"
)

// ParseFile detecta automaticamente o formato pelos magic bytes e extensão do arquivo
// e delega para o parser apropriado (PDF, XLSX, XLS BIFF8, HTML-XLS, OFX ou CSV).
func ParseFile(data []byte, opts ParseOptions) (*ParseResult, error) {
	if len(data) == 0 {
		return nil, fmt.Errorf("arquivo vazio")
	}

	ext := strings.ToLower(filepath.Ext(opts.Filename))
	head := bytes.TrimSpace(data)
	if len(head) > 512 {
		head = head[:512]
	}
	headLower := strings.ToLower(string(head))

	switch {
	case bytes.HasPrefix(head, []byte("%PDF-")) || ext == ".pdf":
		return ParsePDF(data, opts)

	case bytes.HasPrefix(data, []byte{0x50, 0x4B, 0x03, 0x04}) || ext == ".xlsx":
		return ParseXLSX(data, opts)

	case bytes.HasPrefix(data, []byte{0xD0, 0xCF, 0x11, 0xE0}):
		return ParseXLSBIFF8(data, opts)

	case strings.Contains(headLower, "<html") || strings.Contains(headLower, "<table") || strings.Contains(headLower, "<!doctype"):
		return ParseHTMLTable(data, opts)

	case strings.Contains(headLower, "ofxheader") || strings.Contains(headLower, "<ofx>") || ext == ".ofx":
		return ParseOFX(data, opts)

	case ext == ".xls":
		// Muitos bancos (ex: Bradesco) exportam TSV/CSV ou HTML com extensão .xls.
		if strings.Contains(headLower, "<tr") || strings.Contains(headLower, "<td") {
			return ParseHTMLTable(data, opts)
		}
		res, err := ParseCSV(data, opts)
		if err == nil {
			res.FileFormat = "xls"
			return res, nil
		}
		return nil, fmt.Errorf("não foi possível ler arquivo .xls: %w", err)

	default:
		return ParseCSV(data, opts)
	}
}
