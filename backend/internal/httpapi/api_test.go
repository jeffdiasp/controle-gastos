package httpapi_test

import (
	"bytes"
	"encoding/json"
	"fmt"
	"mime/multipart"
	"net/http"
	"net/http/httptest"
	"testing"
	"time"

	"cardpulse/backend/internal/db"
	"cardpulse/backend/internal/domain"
	"cardpulse/backend/internal/httpapi"
	"cardpulse/backend/internal/repository"
	"cardpulse/backend/internal/service"
)

func setupTestServer(t *testing.T) http.Handler {
	t.Helper()
	conn, err := db.Open(":memory:")
	if err != nil {
		t.Fatalf("open in-memory db: %v", err)
	}
	t.Cleanup(func() { _ = conn.Close() })

	store := repository.NewStore(conn)
	svc := service.NewAppService(store)
	svc.SetNowFunc(func() time.Time {
		return time.Date(2026, time.April, 10, 12, 0, 0, 0, time.UTC)
	})
	return httpapi.NewRouter(svc, []string{"*"})
}

func doJSON(t *testing.T, h http.Handler, method, path string, body any) *httptest.ResponseRecorder {
	t.Helper()
	var buf bytes.Buffer
	if body != nil {
		if err := json.NewEncoder(&buf).Encode(body); err != nil {
			t.Fatalf("encode body: %v", err)
		}
	}
	req := httptest.NewRequest(method, path, &buf)
	req.Header.Set("Content-Type", "application/json")
	rec := httptest.NewRecorder()
	h.ServeHTTP(rec, req)
	return rec
}

func TestEndToEndFlow(t *testing.T) {
	h := setupTestServer(t)

	// 1. Criar cartão Bradesco (fecha dia 25, vence dia 05, limite R$ 5.000,00)
	rec := doJSON(t, h, http.MethodPost, "/api/v1/cards", map[string]any{
		"name":               "Bradesco Visa Infinite",
		"institution":        "bradesco",
		"last_four":          "4321",
		"brand":              "visa",
		"credit_limit_cents": 500000,
		"closing_day":        25,
		"due_day":            5,
		"color":              "#dc2626",
	})
	if rec.Code != http.StatusCreated {
		t.Fatalf("create card status = %d, body = %s", rec.Code, rec.Body.String())
	}
	var card domain.CardOverview
	_ = json.Unmarshal(rec.Body.Bytes(), &card)
	if card.BestPurchaseDay != 25 || card.CurrentStatementMonth != "2026-05" {
		t.Fatalf("unexpected card overview: %+v", card)
	}

	// 2. Criar regra automática: IFOOD -> categoria 2 (Delivery) + tag "delivery"
	rec = doJSON(t, h, http.MethodPost, "/api/v1/rules", map[string]any{
		"name":         "iFood Delivery",
		"pattern":      "IFOOD",
		"match_type":   "contains",
		"category_id":  2,
		"default_tags": []string{"#delivery"},
		"priority":     10,
	})
	if rec.Code != http.StatusCreated {
		t.Fatalf("create rule status = %d, body = %s", rec.Code, rec.Body.String())
	}

	// 3. Lançar compra parcelada manual de R$ 1.200,00 em 10x em 10/04/2026
	// Como fecha dia 25 e vence dia 05, 10/04 cai na fatura 2026-05 (1ª parcela) até 2027-02 (10ª parcela).
	rec = doJSON(t, h, http.MethodPost, "/api/v1/transactions", map[string]any{
		"card_id":            card.ID,
		"description":        "Notebook Loja Tech",
		"purchase_date":      "2026-04-10",
		"total_amount_cents": 120000,
		"installment_count":  10,
		"tags":               []string{"trabalho"},
	})
	if rec.Code != http.StatusCreated {
		t.Fatalf("create tx status = %d, body = %s", rec.Code, rec.Body.String())
	}
	var createdTx domain.Transaction
	_ = json.Unmarshal(rec.Body.Bytes(), &createdTx)
	if len(createdTx.Installments) != 10 {
		t.Fatalf("expected 10 installments, got %d", len(createdTx.Installments))
	}
	if createdTx.Installments[0].StatementMonth != "2026-05" || createdTx.Installments[9].StatementMonth != "2027-02" {
		t.Fatalf("unexpected installment months: first=%s last=%s", createdTx.Installments[0].StatementMonth, createdTx.Installments[9].StatementMonth)
	}

	// 4. Conferir limite real vs comprometido no summary
	rec = doJSON(t, h, http.MethodGet, "/api/v1/analytics/summary", nil)
	if rec.Code != http.StatusOK {
		t.Fatalf("summary status = %d", rec.Code)
	}
	var summary service.DashboardSummary
	_ = json.Unmarshal(rec.Body.Bytes(), &summary)
	if summary.Consolidated.CurrentStatementCents != 12000 || summary.Consolidated.FutureInstallmentsCents != 108000 || summary.Consolidated.AvailableCents != 380000 {
		t.Fatalf("unexpected consolidated limits: %+v", summary.Consolidated)
	}

	// 5. Antecipar parcelas 9 e 10 para 2026-05 com desconto de R$ 20,00 (2000 centavos)
	rec = doJSON(t, h, http.MethodPost, fmt.Sprintf("/api/v1/transactions/%d/anticipate", createdTx.ID), map[string]any{
		"installment_ids": []int64{createdTx.Installments[8].ID, createdTx.Installments[9].ID},
		"target_month":    "2026-05",
		"discount_cents":  2000,
	})
	if rec.Code != http.StatusOK {
		t.Fatalf("anticipate status = %d, body = %s", rec.Code, rec.Body.String())
	}

	// Verifica fatura 2026-05: 120,00 (parc 1) + 220,00 (parcs 9+10 com R$ 20 desc) = R$ 340,00 (34000 centavos)
	rec = doJSON(t, h, http.MethodGet, fmt.Sprintf("/api/v1/statements/%d/2026-05", card.ID), nil)
	if rec.Code != http.StatusOK {
		t.Fatalf("statement detail status = %d", rec.Code)
	}
	var detail service.StatementDetail
	_ = json.Unmarshal(rec.Body.Bytes(), &detail)
	if detail.Statement.TotalCents != 34000 {
		t.Fatalf("expected statement 2026-05 total 34000 after anticipation, got %d", detail.Statement.TotalCents)
	}

	// 6. Importar extrato CSV do Bradesco (preview -> commit -> re-preview duplicado -> desfazer lote)
	csvContent := "Bradesco Cartoes\nVencimento: 05/05/2026\nData;Histórico;Valor (R$)\n10/04/2026;IFOOD *BURGER;45,90\n11/04/2026;AMAZON BR 04/06;100,00\n"
	preview := uploadImportPreview(t, h, card.ID, "fatura_bradesco.csv", []byte(csvContent))
	if preview.NewRows != 2 || preview.BankProfile != "bradesco" {
		t.Fatalf("unexpected preview: %+v", preview)
	}
	if preview.Items[0].SuggestedCategoryID == nil || *preview.Items[0].SuggestedCategoryID != 2 {
		t.Fatalf("expected IFOOD rule to suggest category 2, got %+v", preview.Items[0].SuggestedCategoryID)
	}
	if !preview.Items[1].ProjectFutureInstallments {
		t.Fatalf("expected AMAZON 04/06 to default to projecting future installments")
	}

	commitItems := make([]service.ImportCommitItem, 0, len(preview.Items))
	for _, it := range preview.Items {
		commitItems = append(commitItems, service.ImportCommitItem{
			PurchaseDate:              it.PurchaseDate,
			StatementMonth:            it.StatementMonth,
			Description:               it.Description,
			RawDescription:            it.RawDescription,
			AmountCents:               it.AmountCents,
			InstallmentCurrent:        it.InstallmentCurrent,
			InstallmentTotal:          it.InstallmentTotal,
			ProjectFutureInstallments: it.ProjectFutureInstallments,
			Kind:                      it.Kind,
			CategoryID:                it.SuggestedCategoryID,
			Tags:                      it.SuggestedTags,
			Fingerprint:               it.Fingerprint,
		})
	}

	rec = doJSON(t, h, http.MethodPost, "/api/v1/imports/commit", service.ImportCommitInput{
		CardID:         card.ID,
		Filename:       preview.Filename,
		FileFormat:     preview.FileFormat,
		BankProfile:    preview.BankProfile,
		StatementMonth: preview.StatementMonth,
		TotalRows:      preview.TotalRows,
		Items:          commitItems,
	})
	if rec.Code != http.StatusCreated {
		t.Fatalf("commit status = %d, body = %s", rec.Code, rec.Body.String())
	}
	var batch domain.ImportBatch
	_ = json.Unmarshal(rec.Body.Bytes(), &batch)

	// Re-upload do mesmo arquivo deve detectar 2 duplicatas (0 novos)!
	preview2 := uploadImportPreview(t, h, card.ID, "fatura_bradesco.csv", []byte(csvContent))
	if preview2.NewRows != 0 || preview2.DuplicateRows != 2 {
		t.Fatalf("expected 0 new and 2 duplicates on re-import, got new=%d dup=%d", preview2.NewRows, preview2.DuplicateRows)
	}

	// Projeção 6 meses deve incluir as parcelas projetadas de AMAZON 04/06 -> 05/06 (2026-06) e 06/06 (2026-07)
	rec = doJSON(t, h, http.MethodGet, "/api/v1/analytics/projection?months=6&start_month=2026-05", nil)
	if rec.Code != http.StatusOK {
		t.Fatalf("projection status = %d", rec.Code)
	}
	var proj []domain.ProjectionMonth
	_ = json.Unmarshal(rec.Body.Bytes(), &proj)
	if len(proj) != 6 {
		t.Fatalf("expected 6 projection months, got %d", len(proj))
	}
	// 2026-06: Notebook parc 2 (12000) + Amazon parc 5/6 (10000) = 22000
	if proj[1].Month != "2026-06" || proj[1].TotalCents != 22000 {
		t.Fatalf("expected 2026-06 total 22000, got %+v", proj[1])
	}

	// Desfazer importação deve remover todas as transações e parcelas do lote
	rec = doJSON(t, h, http.MethodDelete, fmt.Sprintf("/api/v1/imports/%d", batch.ID), nil)
	if rec.Code != http.StatusOK {
		t.Fatalf("undo import status = %d", rec.Code)
	}
	rec = doJSON(t, h, http.MethodGet, "/api/v1/analytics/projection?months=6&start_month=2026-05", nil)
	_ = json.Unmarshal(rec.Body.Bytes(), &proj)
	if proj[1].TotalCents != 12000 {
		t.Fatalf("expected 2026-06 total back to 12000 after undo, got %d", proj[1].TotalCents)
	}
}

func uploadImportPreview(t *testing.T, h http.Handler, cardID int64, filename string, data []byte) service.ImportPreviewResponse {
	t.Helper()
	var body bytes.Buffer
	mw := multipart.NewWriter(&body)
	_ = mw.WriteField("card_id", fmt.Sprintf("%d", cardID))
	fw, err := mw.CreateFormFile("file", filename)
	if err != nil {
		t.Fatalf("create form file: %v", err)
	}
	_, _ = fw.Write(data)
	_ = mw.Close()

	req := httptest.NewRequest(http.MethodPost, "/api/v1/imports/preview", &body)
	req.Header.Set("Content-Type", mw.FormDataContentType())
	rec := httptest.NewRecorder()
	h.ServeHTTP(rec, req)
	if rec.Code != http.StatusOK {
		t.Fatalf("import preview status = %d, body = %s", rec.Code, rec.Body.String())
	}
	var resp service.ImportPreviewResponse
	_ = json.Unmarshal(rec.Body.Bytes(), &resp)
	return resp
}
