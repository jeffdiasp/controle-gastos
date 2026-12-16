package service

import (
	"fmt"
	"math"
	"sort"
	"strings"
	"time"

	"cardpulse/backend/internal/domain"
	"cardpulse/backend/internal/importer"
	"cardpulse/backend/internal/repository"
)

type AppService struct {
	store *repository.Store
	nowFn func() time.Time
}

func NewAppService(store *repository.Store) *AppService {
	return &AppService{
		store: store,
		nowFn: func() time.Time { return time.Now() },
	}
}

func (a *AppService) SetNowFunc(fn func() time.Time) {
	a.nowFn = fn
}

func (a *AppService) Store() *repository.Store {
	return a.store
}

// --- CARDS ---

func (a *AppService) ListCardsOverview(includeInactive bool) ([]domain.CardOverview, error) {
	cards, err := a.store.ListCards(includeInactive)
	if err != nil {
		return nil, err
	}
	now := a.nowFn()
	out := make([]domain.CardOverview, 0, len(cards))
	for _, c := range cards {
		ov, err := a.buildCardOverview(c, now)
		if err != nil {
			return nil, err
		}
		out = append(out, ov)
	}
	return out, nil
}

func (a *AppService) buildCardOverview(c domain.Card, now time.Time) (domain.CardOverview, error) {
	currentMonth := domain.CurrentOpenStatementMonth(now, c.ClosingDay, c.DueDay)
	best := domain.BestPurchaseDay(c.ClosingDay, c.DueDay, now)

	insts, err := a.store.ListAllInstallmentsByCard(c.ID)
	if err != nil {
		return domain.CardOverview{}, err
	}
	paidMonths, err := a.store.PaidStatementMonthsByCard(c.ID)
	if err != nil {
		return domain.CardOverview{}, err
	}
	limit := domain.CalculateLimitSummary(c.CreditLimitCents, currentMonth, insts, paidMonths)

	return domain.CardOverview{
		Card:                     c,
		CurrentStatementMonth:    currentMonth,
		BestPurchaseDay:          best.Day,
		NextBestPurchaseDate:     best.NextBestDate.Format("2006-01-02"),
		DaysUntilDueIfBoughtBest: best.DaysUntilDue,
		IsBestWindowToday:        best.IsBestWindowToday,
		Limit:                    limit,
	}, nil
}

func (a *AppService) CreateCard(c domain.Card) (*domain.CardOverview, error) {
	if strings.TrimSpace(c.Name) == "" {
		return nil, fmt.Errorf("nome do cartão é obrigatório")
	}
	if c.ClosingDay < 1 || c.ClosingDay > 31 || c.DueDay < 1 || c.DueDay > 31 {
		return nil, fmt.Errorf("dias de fechamento e vencimento devem estar entre 1 e 31")
	}
	if c.CreditLimitCents < 0 {
		return nil, fmt.Errorf("limite não pode ser negativo")
	}
	if c.Institution == "" {
		c.Institution = "other"
	}
	c.IsActive = true
	created, err := a.store.CreateCard(c)
	if err != nil {
		return nil, err
	}
	ov, err := a.buildCardOverview(*created, a.nowFn())
	if err != nil {
		return nil, err
	}
	return &ov, nil
}

func (a *AppService) UpdateCard(c domain.Card) (*domain.CardOverview, error) {
	if c.ClosingDay < 1 || c.ClosingDay > 31 || c.DueDay < 1 || c.DueDay > 31 {
		return nil, fmt.Errorf("dias de fechamento e vencimento devem estar entre 1 e 31")
	}
	updated, err := a.store.UpdateCard(c)
	if err != nil || updated == nil {
		return nil, err
	}
	ov, err := a.buildCardOverview(*updated, a.nowFn())
	if err != nil {
		return nil, err
	}
	return &ov, nil
}

// --- TRANSACTIONS & INSTALLMENTS ---

type CreateTransactionInput struct {
	CardID                int64    `json:"card_id"`
	Description           string   `json:"description"`
	PurchaseDate          string   `json:"purchase_date"` // YYYY-MM-DD
	TotalAmountCents      int64    `json:"total_amount_cents"`
	InstallmentCount      int      `json:"installment_count"`
	Kind                  string   `json:"kind"` // purchase | refund | fee | adjustment
	CategoryID            *int64   `json:"category_id"`
	Tags                  []string `json:"tags"`
	Notes                 string   `json:"notes"`
	FirstStatementMonth   string   `json:"first_statement_month"` // override opcional
}

type TransactionPreviewOutput struct {
	FirstStatementMonth string                   `json:"first_statement_month"`
	Installments        []domain.InstallmentSpec `json:"installments"`
	SuggestedCategoryID *int64                   `json:"suggested_category_id,omitempty"`
	SuggestedTags       []string                 `json:"suggested_tags"`
}

func (a *AppService) PreviewManualTransaction(in CreateTransactionInput) (*TransactionPreviewOutput, error) {
	card, err := a.store.GetCard(in.CardID)
	if err != nil {
		return nil, err
	}
	if card == nil {
		return nil, fmt.Errorf("cartão não encontrado")
	}
	if in.InstallmentCount < 1 {
		in.InstallmentCount = 1
	}

	firstMonth := strings.TrimSpace(in.FirstStatementMonth)
	if firstMonth == "" {
		dt, err := time.Parse("2006-01-02", in.PurchaseDate)
		if err != nil {
			return nil, fmt.Errorf("data da compra inválida (use YYYY-MM-DD)")
		}
		firstMonth = domain.ResolveStatementMonth(dt, card.ClosingDay, card.DueDay)
	}

	specs, err := domain.GenerateInstallments(in.TotalAmountCents, in.InstallmentCount, firstMonth)
	if err != nil {
		return nil, err
	}

	var suggestedCat *int64
	suggestedTags := []string{}
	if strings.TrimSpace(in.Description) != "" {
		rules, err := a.store.ListRules()
		if err == nil {
			match := domain.MatchCategorizationRule(in.Description, "", rules)
			if match.Matched {
				catID := match.CategoryID
				suggestedCat = &catID
				suggestedTags = match.DefaultTags
			}
		}
	}

	return &TransactionPreviewOutput{
		FirstStatementMonth: firstMonth,
		Installments:        specs,
		SuggestedCategoryID: suggestedCat,
		SuggestedTags:       suggestedTags,
	}, nil
}

func (a *AppService) CreateManualTransaction(in CreateTransactionInput) (*domain.Transaction, error) {
	if strings.TrimSpace(in.Description) == "" {
		return nil, fmt.Errorf("descrição é obrigatória")
	}
	if in.TotalAmountCents == 0 {
		return nil, fmt.Errorf("valor deve ser diferente de zero")
	}
	card, err := a.store.GetCard(in.CardID)
	if err != nil {
		return nil, err
	}
	if card == nil {
		return nil, fmt.Errorf("cartão não encontrado")
	}
	if in.InstallmentCount < 1 {
		in.InstallmentCount = 1
	}

	dt, err := time.Parse("2006-01-02", in.PurchaseDate)
	if err != nil {
		return nil, fmt.Errorf("data da compra inválida (use YYYY-MM-DD)")
	}

	firstMonth := strings.TrimSpace(in.FirstStatementMonth)
	if firstMonth == "" {
		firstMonth = domain.ResolveStatementMonth(dt, card.ClosingDay, card.DueDay)
	}

	totalCents := in.TotalAmountCents
	if in.Kind == "refund" && totalCents > 0 {
		totalCents = -totalCents
	}

	specs, err := domain.GenerateInstallments(totalCents, in.InstallmentCount, firstMonth)
	if err != nil {
		return nil, err
	}

	catID := in.CategoryID
	tags := append([]string{}, in.Tags...)
	if catID == nil {
		if rules, err := a.store.ListRules(); err == nil {
			match := domain.MatchCategorizationRule(in.Description, "", rules)
			if match.Matched {
				cid := match.CategoryID
				catID = &cid
				tags = append(tags, match.DefaultTags...)
			}
		}
	}

	return a.store.CreateTransactionWithInstallments(repository.CreateTxParams{
		Card:               *card,
		Description:        in.Description,
		RawDescription:     in.Description,
		MerchantNormalized: domain.NormalizeMerchant(in.Description),
		PurchaseDate:       in.PurchaseDate,
		TotalAmountCents:   totalCents,
		InstallmentCount:   in.InstallmentCount,
		Kind:               in.Kind,
		CategoryID:         catID,
		Notes:              in.Notes,
		Tags:               tags,
		Installments:       specs,
	})
}

type AnticipateInput struct {
	InstallmentIDs []int64 `json:"installment_ids"`
	TargetMonth    string  `json:"target_month"`
	DiscountCents  int64   `json:"discount_cents"`
}

func (a *AppService) AnticipateInstallments(txID int64, in AnticipateInput) (*domain.Transaction, error) {
	txObj, err := a.store.GetTransaction(txID)
	if err != nil {
		return nil, err
	}
	if txObj == nil {
		return nil, fmt.Errorf("lançamento não encontrado")
	}
	card, err := a.store.GetCard(txObj.CardID)
	if err != nil || card == nil {
		return nil, fmt.Errorf("cartão não encontrado")
	}

	idSet := make(map[int64]bool, len(in.InstallmentIDs))
	for _, id := range in.InstallmentIDs {
		idSet[id] = true
	}

	var selected []domain.Installment
	for _, inst := range txObj.Installments {
		if len(idSet) == 0 {
			// Se nenhum ID específico for enviado, antecipa todas futuras em aberto.
			if inst.Status == "open" && inst.StatementMonth > in.TargetMonth {
				selected = append(selected, inst)
			}
		} else if idSet[inst.ID] {
			selected = append(selected, inst)
		}
	}

	updates, err := domain.CalculateAnticipation(selected, in.TargetMonth, in.DiscountCents)
	if err != nil {
		return nil, err
	}
	if err := a.store.ApplyAnticipationUpdates(*card, in.TargetMonth, updates); err != nil {
		return nil, err
	}
	return a.store.GetTransaction(txID)
}

// --- STATEMENTS ---

type StatementDetail struct {
	Statement    domain.Statement     `json:"statement"`
	Installments []domain.Installment `json:"installments"`
}

func (a *AppService) GetStatementDetail(cardID int64, statementMonth string) (*StatementDetail, error) {
	card, err := a.store.GetCard(cardID)
	if err != nil {
		return nil, err
	}
	if card == nil {
		return nil, fmt.Errorf("cartão não encontrado")
	}
	st, err := a.store.GetOrUpsertStatement(*card, statementMonth)
	if err != nil {
		return nil, err
	}
	insts, err := a.store.ListInstallmentsByStatement(cardID, statementMonth)
	if err != nil {
		return nil, err
	}
	return &StatementDetail{
		Statement:    *st,
		Installments: insts,
	}, nil
}

func (a *AppService) ListStatementsForMonth(statementMonth string, cardID int64) ([]domain.Statement, error) {
	cards, err := a.store.ListCards(false)
	if err != nil {
		return nil, err
	}
	out := make([]domain.Statement, 0, len(cards))
	for _, c := range cards {
		if cardID > 0 && c.ID != cardID {
			continue
		}
		st, err := a.store.GetOrUpsertStatement(c, statementMonth)
		if err != nil {
			return nil, err
		}
		out = append(out, *st)
	}
	return out, nil
}

// --- IMPORT PIPELINE (PREVIEW -> COMMIT) ---

type ImportPreviewItem struct {
	RowIndex                  int      `json:"row_index"`
	Selected                  bool     `json:"selected"`
	PurchaseDate              string   `json:"purchase_date"`
	StatementMonth            string   `json:"statement_month"`
	Description               string   `json:"description"`
	RawDescription            string   `json:"raw_description"`
	MerchantNormalized        string   `json:"merchant_normalized"`
	AmountCents               int64    `json:"amount_cents"`
	InstallmentCurrent        int      `json:"installment_current"`
	InstallmentTotal          int      `json:"installment_total"`
	ProjectFutureInstallments bool     `json:"project_future_installments"`
	Kind                      string   `json:"kind"`
	Fingerprint               string   `json:"fingerprint"`
	DuplicateStatus           string   `json:"duplicate_status"` // "new" | "duplicate" | "reconciled_installment" | "possible_manual_match"
	SuggestedCategoryID       *int64   `json:"suggested_category_id,omitempty"`
	SuggestedTags             []string `json:"suggested_tags"`
}

type ImportPreviewResponse struct {
	CardID                int64               `json:"card_id"`
	Filename              string              `json:"filename"`
	FileFormat            string              `json:"file_format"`
	BankProfile           string              `json:"bank_profile"`
	StatementMonth        string              `json:"statement_month"`
	TotalRows             int                 `json:"total_rows"`
	NewRows               int                 `json:"new_rows"`
	DuplicateRows         int                 `json:"duplicate_rows"`
	PossibleMatchRows     int                 `json:"possible_match_rows"`
	SelectedTotalCents    int64               `json:"selected_total_cents"`
	Warnings              []string            `json:"warnings"`
	Items                 []ImportPreviewItem `json:"items"`
}

func (a *AppService) PreviewImport(cardID int64, data []byte, opts importer.ParseOptions) (*ImportPreviewResponse, error) {
	card, err := a.store.GetCard(cardID)
	if err != nil {
		return nil, err
	}
	if card == nil {
		return nil, fmt.Errorf("cartão não encontrado")
	}

	parsed, err := importer.ParseFile(data, opts)
	if err != nil {
		return nil, err
	}

	existingFPs, err := a.store.ExistingFingerprints(cardID)
	if err != nil {
		return nil, err
	}
	rules, err := a.store.ListRules()
	if err != nil {
		return nil, err
	}

	// Controla ocorrências idênticas legítimas no mesmo dia dentro do mesmo extrato.
	seqCounter := make(map[string]int)

	items := make([]ImportPreviewItem, 0, len(parsed.Rows))
	newCount := 0
	dupCount := 0
	matchCount := 0
	var selectedTotal int64

	defaultStmtMonth := opts.StatementMonthOverride
	if defaultStmtMonth == "" {
		defaultStmtMonth = parsed.StatementMonthHint
	}

	for idx, r := range parsed.Rows {
		merchantNorm := domain.NormalizeMerchant(r.RawDescription)
		stmtMonth := defaultStmtMonth
		if stmtMonth == "" {
			if dt, err := time.Parse("2006-01-02", r.PurchaseDate); err == nil {
				stmtMonth = domain.ResolveStatementMonth(dt, card.ClosingDay, card.DueDay)
			} else {
				stmtMonth = domain.CurrentOpenStatementMonth(a.nowFn(), card.ClosingDay, card.DueDay)
			}
		}

		seqKey := fmt.Sprintf("%s|%d|%s|%d/%d", r.PurchaseDate, r.AmountCents, merchantNorm, r.InstallmentCurrent, r.InstallmentTotal)
		seqCounter[seqKey]++
		seq := seqCounter[seqKey]

		fp := domain.BuildFingerprint(cardID, r.PurchaseDate, r.AmountCents, merchantNorm, r.InstallmentCurrent, r.InstallmentTotal, seq, r.ExternalID)

		dupStatus := "new"
		selected := true

		if existingFPs[fp] {
			dupStatus = "duplicate"
			selected = false
			dupCount++
		} else if r.InstallmentTotal > 1 {
			if matched, _ := a.store.HasInstallmentMatch(cardID, stmtMonth, merchantNorm, r.InstallmentCurrent, r.InstallmentTotal, r.AmountCents); matched {
				dupStatus = "reconciled_installment"
				selected = false
				dupCount++
			}
		}

		if dupStatus == "new" {
			if matched, _ := a.store.HasPossibleManualMatch(cardID, r.PurchaseDate, r.AmountCents); matched {
				dupStatus = "possible_manual_match"
				selected = false
				matchCount++
			} else {
				newCount++
			}
		}

		var suggestedCat *int64
		suggestedTags := []string{}
		if m := domain.MatchCategorizationRule(r.Description, merchantNorm, rules); m.Matched {
			cid := m.CategoryID
			suggestedCat = &cid
			suggestedTags = m.DefaultTags
		}

		kind := "purchase"
		if r.AmountCents < 0 {
			kind = "refund"
		}

		if selected {
			selectedTotal += r.AmountCents
		}

		items = append(items, ImportPreviewItem{
			RowIndex:                  idx,
			Selected:                  selected,
			PurchaseDate:              r.PurchaseDate,
			StatementMonth:            stmtMonth,
			Description:               r.Description,
			RawDescription:            r.RawDescription,
			MerchantNormalized:        merchantNorm,
			AmountCents:               r.AmountCents,
			InstallmentCurrent:        r.InstallmentCurrent,
			InstallmentTotal:          r.InstallmentTotal,
			ProjectFutureInstallments: r.InstallmentTotal > 1 && r.InstallmentCurrent < r.InstallmentTotal,
			Kind:                      kind,
			Fingerprint:               fp,
			DuplicateStatus:           dupStatus,
			SuggestedCategoryID:       suggestedCat,
			SuggestedTags:             suggestedTags,
		})
	}

	warnings := parsed.Warnings
	if warnings == nil {
		warnings = []string{}
	}

	return &ImportPreviewResponse{
		CardID:             cardID,
		Filename:           opts.Filename,
		FileFormat:         parsed.FileFormat,
		BankProfile:        parsed.BankProfile,
		StatementMonth:     defaultStmtMonth,
		TotalRows:          len(parsed.Rows),
		NewRows:            newCount,
		DuplicateRows:      dupCount,
		PossibleMatchRows:  matchCount,
		SelectedTotalCents: selectedTotal,
		Warnings:           warnings,
		Items:              items,
	}, nil
}

type ImportCommitItem struct {
	PurchaseDate              string   `json:"purchase_date"`
	StatementMonth            string   `json:"statement_month"`
	Description               string   `json:"description"`
	RawDescription            string   `json:"raw_description"`
	AmountCents               int64    `json:"amount_cents"`
	InstallmentCurrent        int      `json:"installment_current"`
	InstallmentTotal          int      `json:"installment_total"`
	ProjectFutureInstallments bool     `json:"project_future_installments"`
	Kind                      string   `json:"kind"`
	CategoryID                *int64   `json:"category_id"`
	Tags                      []string `json:"tags"`
	Fingerprint               string   `json:"fingerprint"`
}

type ImportCommitInput struct {
	CardID            int64              `json:"card_id"`
	Filename          string             `json:"filename"`
	FileFormat        string             `json:"file_format"`
	BankProfile       string             `json:"bank_profile"`
	StatementMonth    string             `json:"statement_month"`
	TotalRows         int                `json:"total_rows"`
	SkippedDuplicates int                `json:"skipped_duplicates"`
	Items             []ImportCommitItem `json:"items"`
}

func (a *AppService) CommitImport(in ImportCommitInput) (*domain.ImportBatch, error) {
	card, err := a.store.GetCard(in.CardID)
	if err != nil {
		return nil, err
	}
	if card == nil {
		return nil, fmt.Errorf("cartão não encontrado")
	}
	if len(in.Items) == 0 {
		return nil, fmt.Errorf("nenhum item selecionado para importação")
	}

	existingFPs, err := a.store.ExistingFingerprints(in.CardID)
	if err != nil {
		return nil, err
	}

	txParams := make([]repository.CreateTxParams, 0, len(in.Items))
	skipped := in.SkippedDuplicates

	for _, item := range in.Items {
		if item.Fingerprint != "" && existingFPs[item.Fingerprint] {
			skipped++
			continue
		}
		if item.Fingerprint != "" {
			existingFPs[item.Fingerprint] = true
		}

		instCur := item.InstallmentCurrent
		instTot := item.InstallmentTotal
		if instTot < 1 {
			instTot = 1
		}
		if instCur < 1 || instCur > instTot {
			instCur = 1
		}

		stmtMonth := item.StatementMonth
		if stmtMonth == "" {
			if dt, err := time.Parse("2006-01-02", item.PurchaseDate); err == nil {
				stmtMonth = domain.ResolveStatementMonth(dt, card.ClosingDay, card.DueDay)
			} else {
				stmtMonth = domain.CurrentOpenStatementMonth(a.nowFn(), card.ClosingDay, card.DueDay)
			}
		}

		specs, err := domain.GenerateRemainingInstallments(item.AmountCents, instCur, instTot, stmtMonth, item.ProjectFutureInstallments)
		if err != nil {
			return nil, fmt.Errorf("erro ao gerar parcelas para %q: %w", item.Description, err)
		}

		var totalCents int64
		for _, sp := range specs {
			totalCents += sp.AmountCents
		}

		txParams = append(txParams, repository.CreateTxParams{
			Card:               *card,
			Description:        item.Description,
			RawDescription:     item.RawDescription,
			MerchantNormalized: domain.NormalizeMerchant(item.Description),
			PurchaseDate:       item.PurchaseDate,
			TotalAmountCents:   totalCents,
			InstallmentCount:   instTot,
			Kind:               item.Kind,
			CategoryID:         item.CategoryID,
			Fingerprint:        item.Fingerprint,
			Tags:               item.Tags,
			Installments:       specs,
		})
	}

	batch := domain.ImportBatch{
		CardID:            in.CardID,
		Filename:          in.Filename,
		FileFormat:        in.FileFormat,
		BankProfile:       in.BankProfile,
		StatementMonth:    in.StatementMonth,
		TotalRows:         in.TotalRows,
		SkippedDuplicates: skipped,
	}

	return a.store.CommitImportBatch(batch, txParams)
}

// --- RULES APPLICATION ---

func (a *AppService) ApplyRules(onlyUncategorized bool) (int, error) {
	rules, err := a.store.ListRules()
	if err != nil {
		return 0, err
	}
	txs, err := a.store.ListTransactions(repository.TransactionFilter{
		Uncategorized: onlyUncategorized,
		Limit:         500,
	})
	if err != nil {
		return 0, err
	}

	updated := 0
	for _, t := range txs {
		m := domain.MatchCategorizationRule(t.Description, t.MerchantNormalized, rules)
		if !m.Matched {
			continue
		}
		if err := a.store.ApplyRuleToTransaction(t.ID, m.CategoryID, m.DefaultTags); err != nil {
			return updated, err
		}
		updated++
	}
	return updated, nil
}

// --- ANALYTICS ---

type DashboardSummary struct {
	ReferenceMonth string                 `json:"reference_month"`
	Consolidated   domain.LimitSummary    `json:"consolidated"`
	Cards          []domain.CardOverview  `json:"cards"`
	NextMonthTotal int64                  `json:"next_month_total_cents"`
}

func (a *AppService) GetDashboardSummary() (*DashboardSummary, error) {
	cards, err := a.ListCardsOverview(false)
	if err != nil {
		return nil, err
	}
	limits := make([]domain.LimitSummary, 0, len(cards))
	for _, c := range cards {
		limits = append(limits, c.Limit)
	}
	consolidated := domain.ConsolidateLimits(limits)

	now := a.nowFn()
	refMonth := domain.FormatYearMonth(now.Year(), now.Month())
	nextMonth, _ := domain.AddMonths(refMonth, 1)

	nextInsts, err := a.store.ListInstallmentsInMonths([]string{nextMonth}, 0)
	if err != nil {
		return nil, err
	}
	var nextTotal int64
	for _, inst := range nextInsts {
		nextTotal += inst.AmountCents
	}

	return &DashboardSummary{
		ReferenceMonth: refMonth,
		Consolidated:   consolidated,
		Cards:          cards,
		NextMonthTotal: nextTotal,
	}, nil
}

func (a *AppService) GetProjection(monthsCount int, startMonth string, cardID int64) ([]domain.ProjectionMonth, error) {
	if monthsCount != 3 && monthsCount != 6 && monthsCount != 12 {
		if monthsCount <= 0 || monthsCount > 24 {
			monthsCount = 6
		}
	}
	if startMonth == "" {
		now := a.nowFn()
		startMonth = domain.FormatYearMonth(now.Year(), now.Month())
	}

	months := make([]string, monthsCount)
	for i := 0; i < monthsCount; i++ {
		m, err := domain.AddMonths(startMonth, i)
		if err != nil {
			return nil, err
		}
		months[i] = m
	}

	insts, err := a.store.ListInstallmentsInMonths(months, cardID)
	if err != nil {
		return nil, err
	}

	byMonth := make(map[string]*domain.ProjectionMonth, len(months))
	cardMeta := make(map[int64]domain.CardMonthAmount)

	for _, m := range months {
		byMonth[m] = &domain.ProjectionMonth{
			Month:      m,
			ByCard:     make(map[int64]int64),
			CardTotals: []domain.CardMonthAmount{},
		}
	}

	for _, inst := range insts {
		pm := byMonth[inst.StatementMonth]
		if pm == nil {
			continue
		}
		pm.TotalCents += inst.AmountCents
		if inst.InstallmentTotal > 1 {
			pm.InstallmentCents += inst.AmountCents
		} else {
			pm.OneTimeCents += inst.AmountCents
		}
		pm.ByCard[inst.CardID] += inst.AmountCents
		cardMeta[inst.CardID] = domain.CardMonthAmount{
			CardID:    inst.CardID,
			CardName:  inst.CardName,
			CardColor: inst.CardColor,
		}
	}

	out := make([]domain.ProjectionMonth, 0, len(months))
	for _, m := range months {
		pm := byMonth[m]
		for cid, amt := range pm.ByCard {
			meta := cardMeta[cid]
			meta.AmountCents = amt
			pm.CardTotals = append(pm.CardTotals, meta)
		}
		sort.Slice(pm.CardTotals, func(i, j int) bool {
			return pm.CardTotals[i].CardID < pm.CardTotals[j].CardID
		})
		out = append(out, *pm)
	}
	return out, nil
}

func (a *AppService) GetCategoryBreakdown(month string, cardID int64) ([]domain.CategoryBreakdown, error) {
	if month == "" {
		now := a.nowFn()
		month = domain.FormatYearMonth(now.Year(), now.Month())
	}
	insts, err := a.store.ListInstallmentsInMonths([]string{month}, cardID)
	if err != nil {
		return nil, err
	}

	type acc struct {
		item domain.CategoryBreakdown
	}
	grouped := make(map[int64]*acc)
	var totalPositive int64

	for _, inst := range insts {
		var key int64 = -1
		name := "Sem categoria"
		color := "#94a3b8"
		var catID *int64
		if inst.CategoryID != nil {
			key = *inst.CategoryID
			idCopy := *inst.CategoryID
			catID = &idCopy
			name = inst.CategoryName
			color = inst.CategoryColor
		}

		entry, ok := grouped[key]
		if !ok {
			entry = &acc{
				item: domain.CategoryBreakdown{
					CategoryID:   catID,
					CategoryName: name,
					Color:        color,
				},
			}
			grouped[key] = entry
		}
		entry.item.AmountCents += inst.AmountCents
		entry.item.Count++
	}

	out := make([]domain.CategoryBreakdown, 0, len(grouped))
	for _, g := range grouped {
		if g.item.AmountCents > 0 {
			totalPositive += g.item.AmountCents
		}
		out = append(out, g.item)
	}
	for i := range out {
		if totalPositive > 0 && out[i].AmountCents > 0 {
			out[i].Percent = math.Round((float64(out[i].AmountCents)/float64(totalPositive))*10000) / 100
		}
	}
	sort.Slice(out, func(i, j int) bool {
		return out[i].AmountCents > out[j].AmountCents
	})
	return out, nil
}
