package importer

import (
	"bytes"
	"fmt"
	"strings"
	"testing"

	"github.com/xuri/excelize/v2"
	"golang.org/x/text/encoding/charmap"
)

func TestParseBradescoCSVWindows1252(t *testing.T) {
	csvUTF8 := strings.Join([]string{
		"Bradesco Cartões - Fatura de Cartão de Crédito",
		"Vencimento: 05/05/2026",
		"",
		"Data;Histórico;Valor (R$)",
		"10/04/2026;IFOOD *PADARIA SÃO PAULO;45,90",
		"12/04/2026;AMAZON BR 04/10;120,00",
		"15/04/2026;PAGAMENTO EFETUADO;-1.500,00",
		"18/04/2026;ESTORNO LOJA ABC;-30,00",
	}, "\r\n")

	win1252Bytes, err := charmap.Windows1252.NewEncoder().Bytes([]byte(csvUTF8))
	if err != nil {
		t.Fatalf("encode windows-1252: %v", err)
	}

	res, err := ParseFile(win1252Bytes, ParseOptions{
		Filename:     "fatura_bradesco_abril.csv",
		SkipPayments: true,
	})
	if err != nil {
		t.Fatalf("ParseFile() error: %v", err)
	}

	if res.FileFormat != "csv" || res.BankProfile != "bradesco" {
		t.Fatalf("got format=%s bank=%s, want csv/bradesco", res.FileFormat, res.BankProfile)
	}
	if res.StatementMonthHint != "2026-05" {
		t.Fatalf("got stmt hint %q, want 2026-05", res.StatementMonthHint)
	}
	if len(res.Rows) != 3 {
		t.Fatalf("expected 3 rows (payment skipped), got %d: %+v", len(res.Rows), res.Rows)
	}
	if res.Rows[0].AmountCents != 4590 || !strings.Contains(res.Rows[0].Description, "SÃO PAULO") {
		t.Fatalf("unexpected row 0: %+v", res.Rows[0])
	}
	if res.Rows[1].InstallmentCurrent != 4 || res.Rows[1].InstallmentTotal != 10 || res.Rows[1].AmountCents != 12000 {
		t.Fatalf("unexpected installment row 1: %+v", res.Rows[1])
	}
	if res.Rows[2].AmountCents != -3000 {
		t.Fatalf("expected refund -3000, got %+v", res.Rows[2])
	}
}

func TestParseItauCSVAndOFX(t *testing.T) {
	itauCSV := `data,lançamento,valor
2026-04-02,UBER *TRIP,28.50
2026-04-05,MERCADOLIVRE 02/06,199.90
`
	res, err := ParseFile([]byte(itauCSV), ParseOptions{
		Filename:     "itau_202604.csv",
		SkipPayments: true,
	})
	if err != nil {
		t.Fatalf("ParseFile CSV error: %v", err)
	}
	if res.BankProfile != "itau" || len(res.Rows) != 2 {
		t.Fatalf("unexpected Itaú CSV result: %+v", res)
	}
	if res.Rows[1].InstallmentCurrent != 2 || res.Rows[1].InstallmentTotal != 6 {
		t.Fatalf("unexpected Itaú installment: %+v", res.Rows[1])
	}

	ofx := `OFXHEADER:100
DATA:OFXSGML
VERSION:102
CHARSET:1252

<OFX>
<CREDITCARDMSGSRSV1>
<CCSTMTTRNRS>
<CCSTMTRS>
<ORG>ITAU UNIBANCO
<BANKTRANLIST>
<STMTTRN>
<TRNTYPE>DEBIT
<DTPOSTED>20260408120000[-3:BRT]
<TRNAMT>-89.90
<FITID>ITAU20260408001
<MEMO>SPOTIFY *BRASIL
</STMTTRN>
<STMTTRN>
<TRNTYPE>DEBIT
<DTPOSTED>20260409120000[-3:BRT]
<TRNAMT>-250.00
<FITID>ITAU20260409002
<MEMO>KABUM 03/05
</STMTTRN>
<STMTTRN>
<TRNTYPE>CREDIT
<DTPOSTED>20260410120000[-3:BRT]
<TRNAMT>1200.00
<FITID>ITAU20260410003
<MEMO>PAGAMENTO EFETUADO
</STMTTRN>
</BANKTRANLIST>
</CCSTMTRS>
</CCSTMTTRNRS>
</CREDITCARDMSGSRSV1>
</OFX>`

	ofxRes, err := ParseFile([]byte(ofx), ParseOptions{
		Filename:     "extrato_itau.ofx",
		SkipPayments: true,
	})
	if err != nil {
		t.Fatalf("ParseFile OFX error: %v", err)
	}
	if ofxRes.FileFormat != "ofx" || ofxRes.BankProfile != "itau" {
		t.Fatalf("unexpected OFX meta: %+v", ofxRes)
	}
	if len(ofxRes.Rows) != 2 {
		t.Fatalf("expected 2 OFX rows, got %d: %+v", len(ofxRes.Rows), ofxRes.Rows)
	}
	if ofxRes.Rows[0].AmountCents != 8990 || ofxRes.Rows[0].ExternalID != "ITAU20260408001" {
		t.Fatalf("unexpected OFX row 0: %+v", ofxRes.Rows[0])
	}
	if ofxRes.Rows[1].InstallmentCurrent != 3 || ofxRes.Rows[1].InstallmentTotal != 5 {
		t.Fatalf("unexpected OFX row 1: %+v", ofxRes.Rows[1])
	}
}

func TestParseXLSXAndHTMLXLS(t *testing.T) {
	// 1. XLSX real gerado com excelize
	f := excelize.NewFile()
	sheet := f.GetSheetName(0)
	_ = f.SetSheetRow(sheet, "A1", &[]string{"Itaucard - Fatura"})
	_ = f.SetSheetRow(sheet, "A2", &[]string{"Data", "Estabelecimento", "Valor"})
	_ = f.SetSheetRow(sheet, "A3", &[]string{"10/04/2026", "SUPERMERCADO EXTRA", "342,15"})
	_ = f.SetSheetRow(sheet, "A4", &[]string{"11/04/2026", "DROGASIL 01/03", "90,00"})

	var buf bytes.Buffer
	if err := f.Write(&buf); err != nil {
		t.Fatalf("write xlsx: %v", err)
	}

	xlsxRes, err := ParseFile(buf.Bytes(), ParseOptions{Filename: "fatura_itau.xlsx", SkipPayments: true})
	if err != nil {
		t.Fatalf("ParseFile XLSX error: %v", err)
	}
	if xlsxRes.FileFormat != "xlsx" || len(xlsxRes.Rows) != 2 {
		t.Fatalf("unexpected XLSX res: %+v", xlsxRes)
	}
	if xlsxRes.Rows[0].AmountCents != 34215 {
		t.Fatalf("unexpected XLSX amount: %+v", xlsxRes.Rows[0])
	}

	// 2. HTML disfarçado de .xls (padrão clássico Bradesco Internet Banking)
	htmlXLS := `<html><body>
	<p>Bradesco Cartoes - Vencimento: 10/05/2026</p>
	<table>
		<tr><th>Data</th><th>Histórico</th><th>Valor (R$)</th></tr>
		<tr><td>05/04/2026</td><td>POSTO SHELL</td><td>180,00</td></tr>
		<tr><td>06/04/2026</td><td>NETFLIX.COM</td><td>55,90</td></tr>
	</table>
	</body></html>`

	htmlRes, err := ParseFile([]byte(htmlXLS), ParseOptions{Filename: "bradesco_abril.xls", SkipPayments: true})
	if err != nil {
		t.Fatalf("ParseFile HTML-XLS error: %v", err)
	}
	if htmlRes.FileFormat != "xls" || htmlRes.BankProfile != "bradesco" || len(htmlRes.Rows) != 2 {
		t.Fatalf("unexpected HTML-XLS res: %+v", htmlRes)
	}
}

func TestParseMinimalPDF(t *testing.T) {
	pdfBytes := buildMinimalPDF([]string{
		"BRADESCO CARTOES - Vencimento: 10/01/2027",
		"28/12 RESTAURANTE MINEIRO 145,50",
		"02/01 FARMACIA SAO PAULO 02/04 60,00",
		"03/01 PAGAMENTO EFETUADO -1.000,00",
	})

	res, err := ParseFile(pdfBytes, ParseOptions{Filename: "fatura_bradesco.pdf", SkipPayments: true})
	if err != nil {
		t.Fatalf("ParseFile PDF error: %v", err)
	}
	if res.FileFormat != "pdf" || res.BankProfile != "bradesco" {
		t.Fatalf("unexpected PDF meta: %+v", res)
	}
	if res.StatementMonthHint != "2027-01" {
		t.Fatalf("expected 2027-01 hint, got %q", res.StatementMonthHint)
	}
	if len(res.Rows) != 2 {
		t.Fatalf("expected 2 PDF rows, got %d: %+v", len(res.Rows), res.Rows)
	}
	// Verifica virada de ano: compra em 28/12 numa fatura com vencimento 10/01/2027 -> 2026-12-28!
	if res.Rows[0].PurchaseDate != "2026-12-28" || res.Rows[0].AmountCents != 14550 {
		t.Fatalf("unexpected row 0 (year rollover): %+v", res.Rows[0])
	}
	if res.Rows[1].PurchaseDate != "2027-01-02" || res.Rows[1].InstallmentCurrent != 2 || res.Rows[1].InstallmentTotal != 4 {
		t.Fatalf("unexpected row 1: %+v", res.Rows[1])
	}
}

func TestParseBradescoCollapsedPDFTokenStream(t *testing.T) {
	// Simula exatamente o stream de tokens retornado pelo dslipak/pdf em faturas do Bradesco Cartões,
	// onde datas vêm quebradas ("17", "/", "05"), sinais negativos vêm separados ("6,26", "-")
	// e cidades podem quebrar em 2 tokens ("ITAPECERICA", "D").
	rawTokens := []string{
		"Fatura Mensal", "Total da fatura", "R$ ", "2.850,62",
		" Vencimento", "10", "/", "12", "/", "2026",
		"Limite de compras", "R$ ", "26.000,00",
		"Lançamentos", "Data", "Histórico de Lançamentos", "Cidade", "US$", "Cotação", "do Dólar", "R$",
		"10", "/", "11", "PAGTO. POR DEB EM C/C", "3.679,08", "-",
		"TITULAR TESTE", "Cartão ", "4066 XXXX XXXX 9056",
		"17", "/", "05", "GRUPO CASAS BAHIA SA07/10", "SAO PAULO", "139,90",
		"14", "/", "11", "LOJAS MACEDO S", "ITAPECERICA", "D", "50,00",
		"Total para", "TITULAR TESTE", "189,90",
		"TITULAR TESTE", "Cartão ", "4066 XXXX XXXX 1240",
		"09", "/", "03", "UNIDAS LOCADORA SA  09/09", "BELO", "HORIZONT", "52,89",
		"25", "/", "10", "DL*GOOGLE Google", "SAO PAULO", "6,26", "-",
		"11", "/", "11", "APP         *UPALPHA01/03", "Salvador", "83,25",
		"Total para", "TITULAR TESTE", "129,88",
		"Total da fatura em real", "319,78",
		"Limites", "Disponível em", "27", "/", "11", "/", "2026", "Compras", "R$ ", "26.000,00",
	}

	normalized := normalizePDFTokens(rawTokens)
	stmtHint := DetectStatementMonthFromText(strings.Join(normalized, "\n"))
	if stmtHint != "2026-12" {
		t.Fatalf("expected statement month 2026-12, got %q", stmtHint)
	}

	rows := parsePDFTokenStream(normalized, stmtHint, ParseOptions{SkipPayments: true})
	if len(rows) != 5 {
		t.Fatalf("expected 5 rows (payment skipped, limits ignored), got %d: %+v", len(rows), rows)
	}

	var sum int64
	for _, r := range rows {
		sum += r.AmountCents
	}
	if sum != 31978 {
		t.Fatalf("expected sum 31978 cents, got %d", sum)
	}

	if rows[0].Description != "GRUPO CASAS BAHIA SA" || rows[0].InstallmentCurrent != 7 || rows[0].InstallmentTotal != 10 || rows[0].AmountCents != 13990 {
		t.Fatalf("unexpected row 0: %+v", rows[0])
	}
	if rows[1].Description != "LOJAS MACEDO S" || rows[1].AmountCents != 5000 {
		t.Fatalf("unexpected row 1 (wrapped city): %+v", rows[1])
	}
	if rows[2].Description != "UNIDAS LOCADORA SA" || rows[2].InstallmentCurrent != 9 || rows[2].InstallmentTotal != 9 {
		t.Fatalf("unexpected row 2: %+v", rows[2])
	}
	if rows[3].Description != "DL*GOOGLE Google" || rows[3].AmountCents != -626 {
		t.Fatalf("unexpected row 3 (refund): %+v", rows[3])
	}
	if rows[4].Description != "APP *UPALPHA" || rows[4].InstallmentCurrent != 1 || rows[4].InstallmentTotal != 3 || rows[4].AmountCents != 8325 {
		t.Fatalf("unexpected row 4 (glued installment): %+v", rows[4])
	}
}

// buildMinimalPDF gera um PDF 1.4 válido em memória com linhas de texto posicionadas para testar ParsePDF.
func buildMinimalPDF(lines []string) []byte {
	var stream strings.Builder
	stream.WriteString("BT\n/F1 11 Tf\n")
	y := 760
	for _, line := range lines {
		escaped := strings.ReplaceAll(line, `\`, `\\`)
		escaped = strings.ReplaceAll(escaped, "(", `\(`)
		escaped = strings.ReplaceAll(escaped, ")", `\)`)
		stream.WriteString(fmt.Sprintf("1 0 0 1 40 %d Tm (%s) Tj\n", y, escaped))
		y -= 18
	}
	stream.WriteString("ET\n")
	streamStr := stream.String()

	objs := []string{
		"1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n",
		"2 0 obj\n<< /Type /Pages /Kids [3 0 R] /Count 1 >>\nendobj\n",
		"3 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>\nendobj\n",
		"4 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>\nendobj\n",
		fmt.Sprintf("5 0 obj\n<< /Length %d >>\nstream\n%sendstream\nendobj\n", len(streamStr), streamStr),
	}

	var buf bytes.Buffer
	buf.WriteString("%PDF-1.4\n")
	offsets := make([]int, len(objs)+1)
	for i, o := range objs {
		offsets[i+1] = buf.Len()
		buf.WriteString(o)
	}
	xrefPos := buf.Len()
	buf.WriteString(fmt.Sprintf("xref\n0 %d\n0000000000 65535 f \n", len(objs)+1))
	for i := 1; i <= len(objs); i++ {
		buf.WriteString(fmt.Sprintf("%010d 00000 n \n", offsets[i]))
	}
	buf.WriteString(fmt.Sprintf("trailer\n<< /Size %d /Root 1 0 R >>\nstartxref\n%d\n%%%%EOF\n", len(objs)+1, xrefPos))
	return buf.Bytes()
}
