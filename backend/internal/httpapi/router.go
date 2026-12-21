package httpapi

import (
	"encoding/json"
	"io"
	"net/http"
	"strconv"
	"strings"

	"cardpulse/backend/internal/domain"
	"cardpulse/backend/internal/importer"
	"cardpulse/backend/internal/repository"
	"cardpulse/backend/internal/service"
	"github.com/go-chi/chi/v5"
	"github.com/go-chi/chi/v5/middleware"
	"github.com/go-chi/cors"
)

type Server struct {
	svc *service.AppService
}

func NewRouter(svc *service.AppService, allowedOrigins []string) http.Handler {
	s := &Server{svc: svc}
	r := chi.NewRouter()

	r.Use(middleware.RequestID)
	r.Use(middleware.RealIP)
	r.Use(middleware.Logger)
	r.Use(middleware.Recoverer)
	r.Use(cors.Handler(cors.Options{
		AllowedOrigins:   allowedOrigins,
		AllowedMethods:   []string{"GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"},
		AllowedHeaders:   []string{"Accept", "Authorization", "Content-Type"},
		AllowCredentials: false,
		MaxAge:           300,
	}))

	r.Route("/api/v1", func(r chi.Router) {
		r.Get("/health", func(w http.ResponseWriter, r *http.Request) {
			writeJSON(w, http.StatusOK, map[string]string{"status": "ok"})
		})

		// Cards
		r.Get("/cards", s.handleListCards)
		r.Post("/cards", s.handleCreateCard)
		r.Put("/cards/{id}", s.handleUpdateCard)
		r.Delete("/cards/{id}", s.handleDeleteCard)

		// Statements
		r.Get("/statements", s.handleListStatements)
		r.Get("/statements/{cardID}/{month}", s.handleGetStatementDetail)
		r.Patch("/statements/{cardID}/{month}/status", s.handleUpdateStatementStatus)

		// Transactions & Installments
		r.Get("/transactions", s.handleListTransactions)
		r.Post("/transactions/preview", s.handlePreviewTransaction)
		r.Post("/transactions", s.handleCreateTransaction)
		r.Get("/transactions/{id}", s.handleGetTransaction)
		r.Put("/transactions/{id}", s.handleUpdateTransaction)
		r.Delete("/transactions/{id}", s.handleDeleteTransaction)
		r.Post("/transactions/{id}/anticipate", s.handleAnticipate)
		r.Patch("/installments/{id}", s.handleUpdateInstallment)

		// Imports
		r.Post("/imports/preview", s.handleImportPreview)
		r.Post("/imports/commit", s.handleImportCommit)
		r.Get("/imports", s.handleListImports)
		r.Delete("/imports/{id}", s.handleDeleteImport)

		// Categories & Tags
		r.Get("/categories", s.handleListCategories)
		r.Post("/categories", s.handleCreateCategory)
		r.Put("/categories/{id}", s.handleUpdateCategory)
		r.Delete("/categories/{id}", s.handleDeleteCategory)

		r.Get("/tags", s.handleListTags)
		r.Post("/tags", s.handleCreateTag)
		r.Delete("/tags/{id}", s.handleDeleteTag)

		// Categorization Rules
		r.Get("/rules", s.handleListRules)
		r.Post("/rules", s.handleCreateRule)
		r.Put("/rules/{id}", s.handleUpdateRule)
		r.Delete("/rules/{id}", s.handleDeleteRule)
		r.Post("/rules/apply", s.handleApplyRules)

		// Analytics
		r.Get("/analytics/summary", s.handleAnalyticsSummary)
		r.Get("/analytics/projection", s.handleAnalyticsProjection)
		r.Get("/analytics/by-category", s.handleAnalyticsByCategory)
		r.Get("/analytics/by-tag", s.handleAnalyticsByTag)
	})

	return r
}

// --- JSON Helpers ---

func writeJSON(w http.ResponseWriter, status int, data any) {
	w.Header().Set("Content-Type", "application/json; charset=utf-8")
	w.WriteHeader(status)
	_ = json.NewEncoder(w).Encode(data)
}

func writeError(w http.ResponseWriter, status int, msg string) {
	writeJSON(w, status, map[string]string{"error": msg})
}

func decodeJSON(r *http.Request, dst any) error {
	dec := json.NewDecoder(r.Body)
	return dec.Decode(dst)
}

func parseIDParam(r *http.Request, name string) (int64, error) {
	return strconv.ParseInt(chi.URLParam(r, name), 10, 64)
}

// --- Cards ---

func (s *Server) handleListCards(w http.ResponseWriter, r *http.Request) {
	includeInactive := r.URL.Query().Get("include_inactive") == "true"
	cards, err := s.svc.ListCardsOverview(includeInactive)
	if err != nil {
		writeError(w, http.StatusInternalServerError, err.Error())
		return
	}
	writeJSON(w, http.StatusOK, cards)
}

func (s *Server) handleCreateCard(w http.ResponseWriter, r *http.Request) {
	var in domain.Card
	if err := decodeJSON(r, &in); err != nil {
		writeError(w, http.StatusBadRequest, "JSON inválido: "+err.Error())
		return
	}
	card, err := s.svc.CreateCard(in)
	if err != nil {
		writeError(w, http.StatusBadRequest, err.Error())
		return
	}
	writeJSON(w, http.StatusCreated, card)
}

func (s *Server) handleUpdateCard(w http.ResponseWriter, r *http.Request) {
	id, err := parseIDParam(r, "id")
	if err != nil {
		writeError(w, http.StatusBadRequest, "ID inválido")
		return
	}
	var in domain.Card
	if err := decodeJSON(r, &in); err != nil {
		writeError(w, http.StatusBadRequest, "JSON inválido: "+err.Error())
		return
	}
	in.ID = id
	card, err := s.svc.UpdateCard(in)
	if err != nil {
		writeError(w, http.StatusBadRequest, err.Error())
		return
	}
	if card == nil {
		writeError(w, http.StatusNotFound, "cartão não encontrado")
		return
	}
	writeJSON(w, http.StatusOK, card)
}

func (s *Server) handleDeleteCard(w http.ResponseWriter, r *http.Request) {
	id, err := parseIDParam(r, "id")
	if err != nil {
		writeError(w, http.StatusBadRequest, "ID inválido")
		return
	}
	deleted, err := s.svc.Store().DeleteCard(id)
	if err != nil {
		writeError(w, http.StatusInternalServerError, err.Error())
		return
	}
	if !deleted {
		writeError(w, http.StatusNotFound, "cartão não encontrado")
		return
	}
	writeJSON(w, http.StatusOK, map[string]bool{"deleted": true})
}

// --- Statements ---

func (s *Server) handleListStatements(w http.ResponseWriter, r *http.Request) {
	month := r.URL.Query().Get("month")
	if month == "" {
		summary, err := s.svc.GetDashboardSummary()
		if err == nil {
			month = summary.ReferenceMonth
		}
	}
	var cardID int64
	if cid := r.URL.Query().Get("card_id"); cid != "" {
		cardID, _ = strconv.ParseInt(cid, 10, 64)
	}
	stmts, err := s.svc.ListStatementsForMonth(month, cardID)
	if err != nil {
		writeError(w, http.StatusBadRequest, err.Error())
		return
	}
	writeJSON(w, http.StatusOK, stmts)
}

func (s *Server) handleGetStatementDetail(w http.ResponseWriter, r *http.Request) {
	cardID, err := parseIDParam(r, "cardID")
	if err != nil {
		writeError(w, http.StatusBadRequest, "cardID inválido")
		return
	}
	month := chi.URLParam(r, "month")
	detail, err := s.svc.GetStatementDetail(cardID, month)
	if err != nil {
		writeError(w, http.StatusBadRequest, err.Error())
		return
	}
	writeJSON(w, http.StatusOK, detail)
}

func (s *Server) handleUpdateStatementStatus(w http.ResponseWriter, r *http.Request) {
	cardID, err := parseIDParam(r, "cardID")
	if err != nil {
		writeError(w, http.StatusBadRequest, "cardID inválido")
		return
	}
	month := chi.URLParam(r, "month")
	var body struct {
		Status          string `json:"status"`
		PaidAmountCents int64  `json:"paid_amount_cents"`
	}
	if err := decodeJSON(r, &body); err != nil {
		writeError(w, http.StatusBadRequest, "JSON inválido")
		return
	}
	if body.Status != "open" && body.Status != "closed" && body.Status != "paid" {
		writeError(w, http.StatusBadRequest, "status deve ser open, closed ou paid")
		return
	}
	card, err := s.svc.Store().GetCard(cardID)
	if err != nil || card == nil {
		writeError(w, http.StatusNotFound, "cartão não encontrado")
		return
	}
	st, err := s.svc.Store().UpdateStatementStatus(*card, month, body.Status, body.PaidAmountCents)
	if err != nil {
		writeError(w, http.StatusInternalServerError, err.Error())
		return
	}
	writeJSON(w, http.StatusOK, st)
}

// --- Transactions & Installments ---

func (s *Server) handleListTransactions(w http.ResponseWriter, r *http.Request) {
	q := r.URL.Query()
	var f repository.TransactionFilter
	if cid := q.Get("card_id"); cid != "" {
		f.CardID, _ = strconv.ParseInt(cid, 10, 64)
	}
	f.StatementMonth = q.Get("month")
	if catStr := q.Get("category_id"); catStr != "" {
		if catStr == "uncategorized" {
			f.Uncategorized = true
		} else if id, err := strconv.ParseInt(catStr, 10, 64); err == nil {
			f.CategoryID = &id
		}
	}
	f.Tag = q.Get("tag")
	f.Search = q.Get("search")
	f.Kind = q.Get("kind")
	f.OnlyInstallment = q.Get("only_installments") == "true"
	if lim, err := strconv.Atoi(q.Get("limit")); err == nil && lim > 0 {
		f.Limit = lim
	}
	if off, err := strconv.Atoi(q.Get("offset")); err == nil && off > 0 {
		f.Offset = off
	}

	txs, err := s.svc.Store().ListTransactions(f)
	if err != nil {
		writeError(w, http.StatusInternalServerError, err.Error())
		return
	}
	writeJSON(w, http.StatusOK, txs)
}

func (s *Server) handlePreviewTransaction(w http.ResponseWriter, r *http.Request) {
	var in service.CreateTransactionInput
	if err := decodeJSON(r, &in); err != nil {
		writeError(w, http.StatusBadRequest, "JSON inválido")
		return
	}
	out, err := s.svc.PreviewManualTransaction(in)
	if err != nil {
		writeError(w, http.StatusBadRequest, err.Error())
		return
	}
	writeJSON(w, http.StatusOK, out)
}

func (s *Server) handleCreateTransaction(w http.ResponseWriter, r *http.Request) {
	var in service.CreateTransactionInput
	if err := decodeJSON(r, &in); err != nil {
		writeError(w, http.StatusBadRequest, "JSON inválido: "+err.Error())
		return
	}
	txObj, err := s.svc.CreateManualTransaction(in)
	if err != nil {
		writeError(w, http.StatusBadRequest, err.Error())
		return
	}
	writeJSON(w, http.StatusCreated, txObj)
}

func (s *Server) handleGetTransaction(w http.ResponseWriter, r *http.Request) {
	id, err := parseIDParam(r, "id")
	if err != nil {
		writeError(w, http.StatusBadRequest, "ID inválido")
		return
	}
	txObj, err := s.svc.Store().GetTransaction(id)
	if err != nil {
		writeError(w, http.StatusInternalServerError, err.Error())
		return
	}
	if txObj == nil {
		writeError(w, http.StatusNotFound, "lançamento não encontrado")
		return
	}
	writeJSON(w, http.StatusOK, txObj)
}

func (s *Server) handleUpdateTransaction(w http.ResponseWriter, r *http.Request) {
	id, err := parseIDParam(r, "id")
	if err != nil {
		writeError(w, http.StatusBadRequest, "ID inválido")
		return
	}
	existing, err := s.svc.Store().GetTransaction(id)
	if err != nil || existing == nil {
		writeError(w, http.StatusNotFound, "lançamento não encontrado")
		return
	}

	var body struct {
		Description *string   `json:"description"`
		CategoryID  *int64    `json:"category_id"`
		ClearCat    bool      `json:"clear_category"`
		Notes       *string   `json:"notes"`
		Kind        *string   `json:"kind"`
		Tags        *[]string `json:"tags"`
	}
	if err := decodeJSON(r, &body); err != nil {
		writeError(w, http.StatusBadRequest, "JSON inválido")
		return
	}

	desc := existing.Description
	if body.Description != nil && strings.TrimSpace(*body.Description) != "" {
		desc = *body.Description
	}
	catID := existing.CategoryID
	if body.ClearCat {
		catID = nil
	} else if body.CategoryID != nil {
		catID = body.CategoryID
	}
	notes := existing.Notes
	if body.Notes != nil {
		notes = *body.Notes
	}
	kind := existing.Kind
	if body.Kind != nil && *body.Kind != "" {
		kind = *body.Kind
	}

	updateTags := false
	var tagNames []string
	if body.Tags != nil {
		updateTags = true
		tagNames = *body.Tags
	}

	updated, err := s.svc.Store().UpdateTransaction(id, desc, catID, notes, kind, tagNames, updateTags)
	if err != nil {
		writeError(w, http.StatusInternalServerError, err.Error())
		return
	}
	writeJSON(w, http.StatusOK, updated)
}

func (s *Server) handleDeleteTransaction(w http.ResponseWriter, r *http.Request) {
	id, err := parseIDParam(r, "id")
	if err != nil {
		writeError(w, http.StatusBadRequest, "ID inválido")
		return
	}
	deleted, err := s.svc.Store().DeleteTransaction(id)
	if err != nil {
		writeError(w, http.StatusInternalServerError, err.Error())
		return
	}
	if !deleted {
		writeError(w, http.StatusNotFound, "lançamento não encontrado")
		return
	}
	writeJSON(w, http.StatusOK, map[string]bool{"deleted": true})
}

func (s *Server) handleAnticipate(w http.ResponseWriter, r *http.Request) {
	id, err := parseIDParam(r, "id")
	if err != nil {
		writeError(w, http.StatusBadRequest, "ID inválido")
		return
	}
	var in service.AnticipateInput
	if err := decodeJSON(r, &in); err != nil {
		writeError(w, http.StatusBadRequest, "JSON inválido")
		return
	}
	txObj, err := s.svc.AnticipateInstallments(id, in)
	if err != nil {
		writeError(w, http.StatusBadRequest, err.Error())
		return
	}
	writeJSON(w, http.StatusOK, txObj)
}

func (s *Server) handleUpdateInstallment(w http.ResponseWriter, r *http.Request) {
	id, err := parseIDParam(r, "id")
	if err != nil {
		writeError(w, http.StatusBadRequest, "ID inválido")
		return
	}
	var body struct {
		AmountCents    *int64  `json:"amount_cents"`
		StatementMonth *string `json:"statement_month"`
		Status         *string `json:"status"`
		Notes          *string `json:"notes"`
	}
	if err := decodeJSON(r, &body); err != nil {
		writeError(w, http.StatusBadRequest, "JSON inválido")
		return
	}
	inst, err := s.svc.Store().UpdateInstallment(id, body.AmountCents, body.StatementMonth, body.Status, body.Notes)
	if err != nil {
		writeError(w, http.StatusInternalServerError, err.Error())
		return
	}
	if inst == nil {
		writeError(w, http.StatusNotFound, "parcela não encontrada")
		return
	}
	writeJSON(w, http.StatusOK, inst)
}

// --- Imports ---

func (s *Server) handleImportPreview(w http.ResponseWriter, r *http.Request) {
	if err := r.ParseMultipartForm(20 << 20); err != nil {
		writeError(w, http.StatusBadRequest, "erro ao ler upload multipart: "+err.Error())
		return
	}

	cardID, err := strconv.ParseInt(r.FormValue("card_id"), 10, 64)
	if err != nil || cardID <= 0 {
		writeError(w, http.StatusBadRequest, "selecione um cartão válido (card_id)")
		return
	}

	file, header, err := r.FormFile("file")
	if err != nil {
		writeError(w, http.StatusBadRequest, "arquivo não enviado (campo 'file')")
		return
	}
	defer func() { _ = file.Close() }()

	data, err := io.ReadAll(io.LimitReader(file, 20<<20))
	if err != nil {
		writeError(w, http.StatusBadRequest, "erro ao ler conteúdo do arquivo")
		return
	}

	skipPayments := true
	if r.FormValue("skip_payments") == "false" {
		skipPayments = false
	}

	opts := importer.ParseOptions{
		Filename:               header.Filename,
		BankHint:               r.FormValue("bank_hint"),
		StatementMonthOverride: strings.TrimSpace(r.FormValue("statement_month")),
		PDFPassword:            r.FormValue("pdf_password"),
		InvertSign:             r.FormValue("invert_sign") == "true",
		SkipPayments:           skipPayments,
	}

	preview, err := s.svc.PreviewImport(cardID, data, opts)
	if err != nil {
		writeError(w, http.StatusBadRequest, err.Error())
		return
	}
	writeJSON(w, http.StatusOK, preview)
}

func (s *Server) handleImportCommit(w http.ResponseWriter, r *http.Request) {
	var in service.ImportCommitInput
	if err := decodeJSON(r, &in); err != nil {
		writeError(w, http.StatusBadRequest, "JSON inválido: "+err.Error())
		return
	}
	batch, err := s.svc.CommitImport(in)
	if err != nil {
		writeError(w, http.StatusBadRequest, err.Error())
		return
	}
	writeJSON(w, http.StatusCreated, batch)
}

func (s *Server) handleListImports(w http.ResponseWriter, r *http.Request) {
	batches, err := s.svc.Store().ListImportBatches()
	if err != nil {
		writeError(w, http.StatusInternalServerError, err.Error())
		return
	}
	writeJSON(w, http.StatusOK, batches)
}

func (s *Server) handleDeleteImport(w http.ResponseWriter, r *http.Request) {
	id, err := parseIDParam(r, "id")
	if err != nil {
		writeError(w, http.StatusBadRequest, "ID inválido")
		return
	}
	deleted, err := s.svc.Store().DeleteImportBatch(id)
	if err != nil {
		writeError(w, http.StatusInternalServerError, err.Error())
		return
	}
	if !deleted {
		writeError(w, http.StatusNotFound, "lote de importação não encontrado")
		return
	}
	writeJSON(w, http.StatusOK, map[string]bool{"deleted": true})
}

// --- Categories & Tags ---

func (s *Server) handleListCategories(w http.ResponseWriter, r *http.Request) {
	cats, err := s.svc.Store().ListCategories()
	if err != nil {
		writeError(w, http.StatusInternalServerError, err.Error())
		return
	}
	writeJSON(w, http.StatusOK, cats)
}

func (s *Server) handleCreateCategory(w http.ResponseWriter, r *http.Request) {
	var body struct {
		Name  string `json:"name"`
		Color string `json:"color"`
		Icon  string `json:"icon"`
	}
	if err := decodeJSON(r, &body); err != nil || strings.TrimSpace(body.Name) == "" {
		writeError(w, http.StatusBadRequest, "nome da categoria é obrigatório")
		return
	}
	cat, err := s.svc.Store().CreateCategory(body.Name, body.Color, body.Icon)
	if err != nil {
		writeError(w, http.StatusBadRequest, err.Error())
		return
	}
	writeJSON(w, http.StatusCreated, cat)
}

func (s *Server) handleUpdateCategory(w http.ResponseWriter, r *http.Request) {
	id, err := parseIDParam(r, "id")
	if err != nil {
		writeError(w, http.StatusBadRequest, "ID inválido")
		return
	}
	var body struct {
		Name  string `json:"name"`
		Color string `json:"color"`
		Icon  string `json:"icon"`
	}
	if err := decodeJSON(r, &body); err != nil {
		writeError(w, http.StatusBadRequest, "JSON inválido")
		return
	}
	cat, err := s.svc.Store().UpdateCategory(id, body.Name, body.Color, body.Icon)
	if err != nil {
		writeError(w, http.StatusBadRequest, err.Error())
		return
	}
	if cat == nil {
		writeError(w, http.StatusNotFound, "categoria não encontrada")
		return
	}
	writeJSON(w, http.StatusOK, cat)
}

func (s *Server) handleDeleteCategory(w http.ResponseWriter, r *http.Request) {
	id, err := parseIDParam(r, "id")
	if err != nil {
		writeError(w, http.StatusBadRequest, "ID inválido")
		return
	}
	deleted, err := s.svc.Store().DeleteCategory(id)
	if err != nil {
		writeError(w, http.StatusInternalServerError, err.Error())
		return
	}
	if !deleted {
		writeError(w, http.StatusNotFound, "categoria não encontrada")
		return
	}
	writeJSON(w, http.StatusOK, map[string]bool{"deleted": true})
}

func (s *Server) handleListTags(w http.ResponseWriter, r *http.Request) {
	tags, err := s.svc.Store().ListTags()
	if err != nil {
		writeError(w, http.StatusInternalServerError, err.Error())
		return
	}
	writeJSON(w, http.StatusOK, tags)
}

func (s *Server) handleCreateTag(w http.ResponseWriter, r *http.Request) {
	var body struct {
		Name  string `json:"name"`
		Color string `json:"color"`
	}
	if err := decodeJSON(r, &body); err != nil || strings.TrimSpace(body.Name) == "" {
		writeError(w, http.StatusBadRequest, "nome da tag é obrigatório")
		return
	}
	tag, err := s.svc.Store().CreateTag(body.Name, body.Color)
	if err != nil {
		writeError(w, http.StatusBadRequest, err.Error())
		return
	}
	writeJSON(w, http.StatusCreated, tag)
}

func (s *Server) handleDeleteTag(w http.ResponseWriter, r *http.Request) {
	id, err := parseIDParam(r, "id")
	if err != nil {
		writeError(w, http.StatusBadRequest, "ID inválido")
		return
	}
	deleted, err := s.svc.Store().DeleteTag(id)
	if err != nil {
		writeError(w, http.StatusInternalServerError, err.Error())
		return
	}
	if !deleted {
		writeError(w, http.StatusNotFound, "tag não encontrada")
		return
	}
	writeJSON(w, http.StatusOK, map[string]bool{"deleted": true})
}

// --- Rules ---

func (s *Server) handleListRules(w http.ResponseWriter, r *http.Request) {
	rules, err := s.svc.Store().ListRules()
	if err != nil {
		writeError(w, http.StatusInternalServerError, err.Error())
		return
	}
	writeJSON(w, http.StatusOK, rules)
}

func (s *Server) handleCreateRule(w http.ResponseWriter, r *http.Request) {
	var in domain.CategorizationRule
	if err := decodeJSON(r, &in); err != nil {
		writeError(w, http.StatusBadRequest, "JSON inválido")
		return
	}
	if strings.TrimSpace(in.Pattern) == "" || in.CategoryID <= 0 {
		writeError(w, http.StatusBadRequest, "pattern e category_id são obrigatórios")
		return
	}
	if strings.TrimSpace(in.Name) == "" {
		in.Name = in.Pattern
	}
	in.IsActive = true
	rule, err := s.svc.Store().CreateRule(in)
	if err != nil {
		writeError(w, http.StatusBadRequest, err.Error())
		return
	}
	writeJSON(w, http.StatusCreated, rule)
}

func (s *Server) handleUpdateRule(w http.ResponseWriter, r *http.Request) {
	id, err := parseIDParam(r, "id")
	if err != nil {
		writeError(w, http.StatusBadRequest, "ID inválido")
		return
	}
	var in domain.CategorizationRule
	if err := decodeJSON(r, &in); err != nil {
		writeError(w, http.StatusBadRequest, "JSON inválido")
		return
	}
	in.ID = id
	rule, err := s.svc.Store().UpdateRule(in)
	if err != nil {
		writeError(w, http.StatusBadRequest, err.Error())
		return
	}
	if rule == nil {
		writeError(w, http.StatusNotFound, "regra não encontrada")
		return
	}
	writeJSON(w, http.StatusOK, rule)
}

func (s *Server) handleDeleteRule(w http.ResponseWriter, r *http.Request) {
	id, err := parseIDParam(r, "id")
	if err != nil {
		writeError(w, http.StatusBadRequest, "ID inválido")
		return
	}
	deleted, err := s.svc.Store().DeleteRule(id)
	if err != nil {
		writeError(w, http.StatusInternalServerError, err.Error())
		return
	}
	if !deleted {
		writeError(w, http.StatusNotFound, "regra não encontrada")
		return
	}
	writeJSON(w, http.StatusOK, map[string]bool{"deleted": true})
}

func (s *Server) handleApplyRules(w http.ResponseWriter, r *http.Request) {
	var body struct {
		OnlyUncategorized bool `json:"only_uncategorized"`
	}
	_ = decodeJSON(r, &body)
	updated, err := s.svc.ApplyRules(body.OnlyUncategorized)
	if err != nil {
		writeError(w, http.StatusInternalServerError, err.Error())
		return
	}
	writeJSON(w, http.StatusOK, map[string]int{"updated": updated})
}

// --- Analytics ---

func (s *Server) handleAnalyticsSummary(w http.ResponseWriter, r *http.Request) {
	summary, err := s.svc.GetDashboardSummary()
	if err != nil {
		writeError(w, http.StatusInternalServerError, err.Error())
		return
	}
	writeJSON(w, http.StatusOK, summary)
}

func (s *Server) handleAnalyticsProjection(w http.ResponseWriter, r *http.Request) {
	months, _ := strconv.Atoi(r.URL.Query().Get("months"))
	if months <= 0 {
		months = 6
	}
	startMonth := r.URL.Query().Get("start_month")
	var cardID int64
	if cid := r.URL.Query().Get("card_id"); cid != "" {
		cardID, _ = strconv.ParseInt(cid, 10, 64)
	}
	proj, err := s.svc.GetProjection(months, startMonth, cardID)
	if err != nil {
		writeError(w, http.StatusBadRequest, err.Error())
		return
	}
	writeJSON(w, http.StatusOK, proj)
}

func (s *Server) handleAnalyticsByCategory(w http.ResponseWriter, r *http.Request) {
	month := r.URL.Query().Get("month")
	var cardID int64
	if cid := r.URL.Query().Get("card_id"); cid != "" {
		cardID, _ = strconv.ParseInt(cid, 10, 64)
	}
	data, err := s.svc.GetCategoryBreakdown(month, cardID)
	if err != nil {
		writeError(w, http.StatusInternalServerError, err.Error())
		return
	}
	writeJSON(w, http.StatusOK, data)
}

func (s *Server) handleAnalyticsByTag(w http.ResponseWriter, r *http.Request) {
	month := r.URL.Query().Get("month")
	if month == "" {
		if sum, err := s.svc.GetDashboardSummary(); err == nil {
			month = sum.ReferenceMonth
		}
	}
	var cardID int64
	if cid := r.URL.Query().Get("card_id"); cid != "" {
		cardID, _ = strconv.ParseInt(cid, 10, 64)
	}
	data, err := s.svc.Store().TagBreakdownForMonth(month, cardID)
	if err != nil {
		writeError(w, http.StatusInternalServerError, err.Error())
		return
	}
	writeJSON(w, http.StatusOK, data)
}
