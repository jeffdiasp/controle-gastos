package repository

import (
	"database/sql"
	"fmt"
	"strings"

	"cardpulse/backend/internal/domain"
)

type TransactionFilter struct {
	CardID          int64
	StatementMonth  string
	CategoryID      *int64
	Uncategorized   bool
	Tag             string
	Search          string
	Kind            string
	OnlyInstallment bool
	Limit           int
	Offset          int
}

type CreateTxParams struct {
	Card               domain.Card
	ImportBatchID      *int64
	Description        string
	RawDescription     string
	MerchantNormalized string
	PurchaseDate       string
	TotalAmountCents   int64
	InstallmentCount   int
	Kind               string
	CategoryID         *int64
	Notes              string
	Fingerprint        string
	Tags               []string
	Installments       []domain.InstallmentSpec
}

// CreateTransactionWithInstallments persiste uma transação, suas parcelas, tags e
// garante os registros de fatura correspondentes dentro de uma única transação SQLite.
func (s *Store) CreateTransactionWithInstallments(p CreateTxParams) (*domain.Transaction, error) {
	tx, err := s.db.Begin()
	if err != nil {
		return nil, err
	}
	id, err := s.createTransactionTx(tx, p)
	if err != nil {
		_ = tx.Rollback()
		return nil, err
	}
	if err := tx.Commit(); err != nil {
		return nil, err
	}
	return s.GetTransaction(id)
}

func (s *Store) createTransactionTx(tx *sql.Tx, p CreateTxParams) (int64, error) {
	now := nowRFC3339()
	if p.Kind == "" {
		if p.TotalAmountCents < 0 {
			p.Kind = "refund"
		} else {
			p.Kind = "purchase"
		}
	}
	if p.MerchantNormalized == "" {
		p.MerchantNormalized = domain.NormalizeMerchant(p.Description)
	}
	if p.RawDescription == "" {
		p.RawDescription = p.Description
	}
	if p.InstallmentCount < 1 {
		p.InstallmentCount = 1
	}

	res, err := tx.Exec(
		`INSERT INTO transactions (
			card_id, import_batch_id, description, raw_description, merchant_normalized,
			purchase_date, total_amount_cents, installment_count, kind, category_id,
			notes, fingerprint, created_at, updated_at
		) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
		p.Card.ID, p.ImportBatchID, strings.TrimSpace(p.Description), strings.TrimSpace(p.RawDescription),
		p.MerchantNormalized, p.PurchaseDate, p.TotalAmountCents, p.InstallmentCount, p.Kind,
		p.CategoryID, p.Notes, p.Fingerprint, now, now,
	)
	if err != nil {
		return 0, fmt.Errorf("insert transaction: %w", err)
	}
	txID, err := res.LastInsertId()
	if err != nil {
		return 0, err
	}

	for _, spec := range p.Installments {
		if _, err := tx.Exec(
			`INSERT INTO installments (
				transaction_id, card_id, statement_month, original_statement_month,
				installment_number, installment_total, amount_cents, status, notes, created_at, updated_at
			) VALUES (?, ?, ?, ?, ?, ?, ?, 'open', '', ?, ?)`,
			txID, p.Card.ID, spec.StatementMonth, spec.StatementMonth,
			spec.Number, spec.Total, spec.AmountCents, now, now,
		); err != nil {
			return 0, fmt.Errorf("insert installment %d/%d: %w", spec.Number, spec.Total, err)
		}

		// Garante existência do registro de fatura para esse mês.
		closingDate, dueDate, err := domain.StatementDates(spec.StatementMonth, p.Card.ClosingDay, p.Card.DueDay)
		if err == nil {
			_, _ = tx.Exec(
				`INSERT OR IGNORE INTO statements (card_id, statement_month, closing_date, due_date, status, paid_amount_cents)
				 VALUES (?, ?, ?, ?, 'open', 0)`,
				p.Card.ID, spec.StatementMonth, closingDate.Format("2006-01-02"), dueDate.Format("2006-01-02"),
			)
		}
	}

	if err := s.replaceTransactionTagsTx(tx, txID, p.Tags); err != nil {
		return 0, err
	}

	return txID, nil
}

func (s *Store) replaceTransactionTagsTx(tx *sql.Tx, txID int64, tagNames []string) error {
	if _, err := tx.Exec(`DELETE FROM transaction_tags WHERE transaction_id = ?`, txID); err != nil {
		return err
	}
	seen := make(map[string]bool)
	for _, raw := range tagNames {
		norm := domain.NormalizeTag(raw)
		if norm == "" || seen[norm] {
			continue
		}
		seen[norm] = true
		tag, err := s.EnsureTagTx(tx, norm, "")
		if err != nil {
			return err
		}
		if _, err := tx.Exec(`INSERT OR IGNORE INTO transaction_tags (transaction_id, tag_id) VALUES (?, ?)`, txID, tag.ID); err != nil {
			return err
		}
	}
	return nil
}

func (s *Store) GetTransaction(id int64) (*domain.Transaction, error) {
	var t domain.Transaction
	var batchID sql.NullInt64
	var catID sql.NullInt64
	var catName sql.NullString
	var catColor sql.NullString

	err := s.db.QueryRow(
		`SELECT t.id, t.card_id, c.name, c.color, t.import_batch_id, t.description, t.raw_description,
		        t.merchant_normalized, t.purchase_date, t.total_amount_cents, t.installment_count,
		        t.kind, t.category_id, cat.name, cat.color, t.notes, t.fingerprint, t.created_at, t.updated_at
		 FROM transactions t
		 JOIN cards c ON c.id = t.card_id
		 LEFT JOIN categories cat ON cat.id = t.category_id
		 WHERE t.id = ?`, id,
	).Scan(
		&t.ID, &t.CardID, &t.CardName, &t.CardColor, &batchID, &t.Description, &t.RawDescription,
		&t.MerchantNormalized, &t.PurchaseDate, &t.TotalAmountCents, &t.InstallmentCount,
		&t.Kind, &catID, &catName, &catColor, &t.Notes, &t.Fingerprint, &t.CreatedAt, &t.UpdatedAt,
	)
	if err == sql.ErrNoRows {
		return nil, nil
	}
	if err != nil {
		return nil, err
	}
	if batchID.Valid {
		t.ImportBatchID = &batchID.Int64
	}
	if catID.Valid {
		t.CategoryID = &catID.Int64
		t.CategoryName = catName.String
		t.CategoryColor = catColor.String
	}

	tagsMap, err := s.loadTagsForTransactions([]int64{t.ID})
	if err != nil {
		return nil, err
	}
	t.Tags = tagsMap[t.ID]
	if t.Tags == nil {
		t.Tags = []domain.Tag{}
	}

	insts, err := s.ListInstallmentsByTransaction(t.ID)
	if err != nil {
		return nil, err
	}
	t.Installments = insts
	return &t, nil
}

func (s *Store) ListTransactions(f TransactionFilter) ([]domain.Transaction, error) {
	where := []string{"1=1"}
	args := []any{}

	if f.CardID > 0 {
		where = append(where, "t.card_id = ?")
		args = append(args, f.CardID)
	}
	if f.StatementMonth != "" {
		where = append(where, "EXISTS (SELECT 1 FROM installments i WHERE i.transaction_id = t.id AND i.statement_month = ? AND i.status != 'refunded')")
		args = append(args, f.StatementMonth)
	}
	if f.Uncategorized {
		where = append(where, "t.category_id IS NULL")
	} else if f.CategoryID != nil {
		where = append(where, "t.category_id = ?")
		args = append(args, *f.CategoryID)
	}
	if f.Tag != "" {
		normTag := domain.NormalizeTag(f.Tag)
		where = append(where, "EXISTS (SELECT 1 FROM transaction_tags tt JOIN tags tg ON tg.id = tt.tag_id WHERE tt.transaction_id = t.id AND tg.name = ?)")
		args = append(args, normTag)
	}
	if f.Search != "" {
		like := "%" + strings.ToUpper(domain.RemoveAccents(strings.TrimSpace(f.Search))) + "%"
		where = append(where, "(UPPER(t.description) LIKE ? OR t.merchant_normalized LIKE ? OR UPPER(t.notes) LIKE ?)")
		args = append(args, like, like, like)
	}
	if f.Kind != "" {
		where = append(where, "t.kind = ?")
		args = append(args, f.Kind)
	}
	if f.OnlyInstallment {
		where = append(where, "t.installment_count > 1")
	}

	limit := f.Limit
	if limit <= 0 || limit > 500 {
		limit = 200
	}

	q := fmt.Sprintf(
		`SELECT t.id, t.card_id, c.name, c.color, t.import_batch_id, t.description, t.raw_description,
		        t.merchant_normalized, t.purchase_date, t.total_amount_cents, t.installment_count,
		        t.kind, t.category_id, cat.name, cat.color, t.notes, t.fingerprint, t.created_at, t.updated_at
		 FROM transactions t
		 JOIN cards c ON c.id = t.card_id
		 LEFT JOIN categories cat ON cat.id = t.category_id
		 WHERE %s
		 ORDER BY t.purchase_date DESC, t.id DESC
		 LIMIT ? OFFSET ?`,
		strings.Join(where, " AND "),
	)
	args = append(args, limit, f.Offset)

	rows, err := s.db.Query(q, args...)
	if err != nil {
		return nil, err
	}
	defer func() { _ = rows.Close() }()

	out := make([]domain.Transaction, 0)
	var ids []int64
	for rows.Next() {
		var t domain.Transaction
		var batchID sql.NullInt64
		var catID sql.NullInt64
		var catName sql.NullString
		var catColor sql.NullString
		if err := rows.Scan(
			&t.ID, &t.CardID, &t.CardName, &t.CardColor, &batchID, &t.Description, &t.RawDescription,
			&t.MerchantNormalized, &t.PurchaseDate, &t.TotalAmountCents, &t.InstallmentCount,
			&t.Kind, &catID, &catName, &catColor, &t.Notes, &t.Fingerprint, &t.CreatedAt, &t.UpdatedAt,
		); err != nil {
			return nil, err
		}
		if batchID.Valid {
			t.ImportBatchID = &batchID.Int64
		}
		if catID.Valid {
			t.CategoryID = &catID.Int64
			t.CategoryName = catName.String
			t.CategoryColor = catColor.String
		}
		t.Tags = []domain.Tag{}
		out = append(out, t)
		ids = append(ids, t.ID)
	}
	if err := rows.Err(); err != nil {
		return nil, err
	}

	if len(ids) > 0 {
		tagsMap, err := s.loadTagsForTransactions(ids)
		if err != nil {
			return nil, err
		}
		for i := range out {
			if tgs, ok := tagsMap[out[i].ID]; ok {
				out[i].Tags = tgs
			}
		}

		if f.StatementMonth != "" {
			monthSummary, err := s.loadStatementMonthSummaryForTransactions(ids, f.StatementMonth)
			if err != nil {
				return nil, err
			}
			for i := range out {
				if ms, ok := monthSummary[out[i].ID]; ok {
					amt := ms.amountCents
					out[i].StatementMonthAmountCents = &amt
					out[i].StatementInstallmentLabel = ms.installmentLabel
				}
			}
		}
	}

	return out, nil
}

type txMonthSummary struct {
	amountCents      int64
	installmentLabel string
}

func (s *Store) loadStatementMonthSummaryForTransactions(txIDs []int64, statementMonth string) (map[int64]txMonthSummary, error) {
	if len(txIDs) == 0 {
		return map[int64]txMonthSummary{}, nil
	}
	placeholders := make([]string, len(txIDs))
	args := make([]any, 0, len(txIDs)+1)
	args = append(args, statementMonth)
	for i, id := range txIDs {
		placeholders[i] = "?"
		args = append(args, id)
	}

	q := fmt.Sprintf(
		`SELECT transaction_id, installment_number, installment_total, amount_cents
		 FROM installments
		 WHERE statement_month = ? AND status != 'refunded' AND transaction_id IN (%s)
		 ORDER BY installment_number ASC`, strings.Join(placeholders, ","),
	)
	rows, err := s.db.Query(q, args...)
	if err != nil {
		return nil, err
	}
	defer func() { _ = rows.Close() }()

	type acc struct {
		sum    int64
		labels []string
	}
	byTx := make(map[int64]*acc)
	for rows.Next() {
		var txID int64
		var num, tot int
		var amt int64
		if err := rows.Scan(&txID, &num, &tot, &amt); err != nil {
			return nil, err
		}
		entry, ok := byTx[txID]
		if !ok {
			entry = &acc{}
			byTx[txID] = entry
		}
		entry.sum += amt
		if tot > 1 {
			entry.labels = append(entry.labels, fmt.Sprintf("%d/%d", num, tot))
		}
	}
	if err := rows.Err(); err != nil {
		return nil, err
	}

	res := make(map[int64]txMonthSummary, len(byTx))
	for txID, entry := range byTx {
		res[txID] = txMonthSummary{
			amountCents:      entry.sum,
			installmentLabel: strings.Join(entry.labels, ", "),
		}
	}
	return res, nil
}

func (s *Store) UpdateTransaction(id int64, description string, categoryID *int64, notes, kind string, tags []string, updateTags bool) (*domain.Transaction, error) {
	tx, err := s.db.Begin()
	if err != nil {
		return nil, err
	}

	now := nowRFC3339()
	merchantNorm := domain.NormalizeMerchant(description)
	res, err := tx.Exec(
		`UPDATE transactions SET description=?, merchant_normalized=?, category_id=?, notes=?, kind=?, updated_at=? WHERE id=?`,
		strings.TrimSpace(description), merchantNorm, categoryID, notes, kind, now, id,
	)
	if err != nil {
		_ = tx.Rollback()
		return nil, err
	}
	n, _ := res.RowsAffected()
	if n == 0 {
		_ = tx.Rollback()
		return nil, nil
	}

	if updateTags {
		if err := s.replaceTransactionTagsTx(tx, id, tags); err != nil {
			_ = tx.Rollback()
			return nil, err
		}
	}

	if err := tx.Commit(); err != nil {
		return nil, err
	}
	return s.GetTransaction(id)
}

func (s *Store) DeleteTransaction(id int64) (bool, error) {
	res, err := s.db.Exec(`DELETE FROM transactions WHERE id = ?`, id)
	if err != nil {
		return false, err
	}
	n, _ := res.RowsAffected()
	return n > 0, nil
}

// --- INSTALLMENTS ---

func (s *Store) ListInstallmentsByTransaction(txID int64) ([]domain.Installment, error) {
	rows, err := s.db.Query(
		`SELECT i.id, i.transaction_id, i.card_id, i.statement_month, i.original_statement_month,
		        i.installment_number, i.installment_total, i.amount_cents, i.status, i.notes, i.created_at, i.updated_at
		 FROM installments i
		 WHERE i.transaction_id = ?
		 ORDER BY i.installment_number ASC`, txID,
	)
	if err != nil {
		return nil, err
	}
	defer func() { _ = rows.Close() }()

	out := make([]domain.Installment, 0)
	for rows.Next() {
		var inst domain.Installment
		if err := rows.Scan(
			&inst.ID, &inst.TransactionID, &inst.CardID, &inst.StatementMonth, &inst.OriginalStatementMonth,
			&inst.InstallmentNumber, &inst.InstallmentTotal, &inst.AmountCents, &inst.Status, &inst.Notes, &inst.CreatedAt, &inst.UpdatedAt,
		); err != nil {
			return nil, err
		}
		out = append(out, inst)
	}
	return out, rows.Err()
}

func (s *Store) ListInstallmentsByStatement(cardID int64, statementMonth string) ([]domain.Installment, error) {
	where := []string{"i.statement_month = ?"}
	args := []any{statementMonth}
	if cardID > 0 {
		where = append(where, "i.card_id = ?")
		args = append(args, cardID)
	}

	q := fmt.Sprintf(
		`SELECT i.id, i.transaction_id, i.card_id, c.name, c.color, t.description, t.purchase_date, t.kind,
		        t.category_id, cat.name, cat.color,
		        i.statement_month, i.original_statement_month, i.installment_number, i.installment_total,
		        i.amount_cents, i.status, i.notes, i.created_at, i.updated_at
		 FROM installments i
		 JOIN transactions t ON t.id = i.transaction_id
		 JOIN cards c ON c.id = i.card_id
		 LEFT JOIN categories cat ON cat.id = t.category_id
		 WHERE %s
		 ORDER BY t.purchase_date DESC, i.id DESC`,
		strings.Join(where, " AND "),
	)

	rows, err := s.db.Query(q, args...)
	if err != nil {
		return nil, err
	}
	defer func() { _ = rows.Close() }()

	out := make([]domain.Installment, 0)
	txIDSet := make(map[int64]bool)
	var txIDs []int64
	for rows.Next() {
		var inst domain.Installment
		var catID sql.NullInt64
		var catName sql.NullString
		var catColor sql.NullString
		if err := rows.Scan(
			&inst.ID, &inst.TransactionID, &inst.CardID, &inst.CardName, &inst.CardColor,
			&inst.Description, &inst.PurchaseDate, &inst.Kind,
			&catID, &catName, &catColor,
			&inst.StatementMonth, &inst.OriginalStatementMonth, &inst.InstallmentNumber, &inst.InstallmentTotal,
			&inst.AmountCents, &inst.Status, &inst.Notes, &inst.CreatedAt, &inst.UpdatedAt,
		); err != nil {
			return nil, err
		}
		if catID.Valid {
			inst.CategoryID = &catID.Int64
			inst.CategoryName = catName.String
			inst.CategoryColor = catColor.String
		}
		inst.Tags = []domain.Tag{}
		out = append(out, inst)
		if !txIDSet[inst.TransactionID] {
			txIDSet[inst.TransactionID] = true
			txIDs = append(txIDs, inst.TransactionID)
		}
	}
	if err := rows.Err(); err != nil {
		return nil, err
	}

	if len(txIDs) > 0 {
		tagsMap, err := s.loadTagsForTransactions(txIDs)
		if err != nil {
			return nil, err
		}
		for i := range out {
			if tgs, ok := tagsMap[out[i].TransactionID]; ok {
				out[i].Tags = tgs
			}
		}
	}

	return out, nil
}

func (s *Store) ListAllInstallmentsByCard(cardID int64) ([]domain.Installment, error) {
	rows, err := s.db.Query(
		`SELECT id, transaction_id, card_id, statement_month, original_statement_month,
		        installment_number, installment_total, amount_cents, status, notes, created_at, updated_at
		 FROM installments WHERE card_id = ?`, cardID,
	)
	if err != nil {
		return nil, err
	}
	defer func() { _ = rows.Close() }()

	out := make([]domain.Installment, 0)
	for rows.Next() {
		var inst domain.Installment
		if err := rows.Scan(
			&inst.ID, &inst.TransactionID, &inst.CardID, &inst.StatementMonth, &inst.OriginalStatementMonth,
			&inst.InstallmentNumber, &inst.InstallmentTotal, &inst.AmountCents, &inst.Status, &inst.Notes, &inst.CreatedAt, &inst.UpdatedAt,
		); err != nil {
			return nil, err
		}
		out = append(out, inst)
	}
	return out, rows.Err()
}

func (s *Store) UpdateInstallment(id int64, amountCents *int64, statementMonth, status, notes *string) (*domain.Installment, error) {
	var cur domain.Installment
	err := s.db.QueryRow(
		`SELECT id, transaction_id, card_id, statement_month, original_statement_month,
		        installment_number, installment_total, amount_cents, status, notes, created_at, updated_at
		 FROM installments WHERE id = ?`, id,
	).Scan(
		&cur.ID, &cur.TransactionID, &cur.CardID, &cur.StatementMonth, &cur.OriginalStatementMonth,
		&cur.InstallmentNumber, &cur.InstallmentTotal, &cur.AmountCents, &cur.Status, &cur.Notes, &cur.CreatedAt, &cur.UpdatedAt,
	)
	if err == sql.ErrNoRows {
		return nil, nil
	}
	if err != nil {
		return nil, err
	}

	if amountCents != nil {
		cur.AmountCents = *amountCents
	}
	if statementMonth != nil && *statementMonth != "" {
		cur.StatementMonth = *statementMonth
	}
	if status != nil && *status != "" {
		cur.Status = *status
	}
	if notes != nil {
		cur.Notes = *notes
	}
	cur.UpdatedAt = nowRFC3339()

	if _, err := s.db.Exec(
		`UPDATE installments SET amount_cents=?, statement_month=?, status=?, notes=?, updated_at=? WHERE id=?`,
		cur.AmountCents, cur.StatementMonth, cur.Status, cur.Notes, cur.UpdatedAt, cur.ID,
	); err != nil {
		return nil, err
	}
	return &cur, nil
}

func (s *Store) ApplyAnticipationUpdates(card domain.Card, targetMonth string, updates []domain.AnticipatedUpdate) error {
	tx, err := s.db.Begin()
	if err != nil {
		return err
	}
	now := nowRFC3339()
	for _, u := range updates {
		if _, err := tx.Exec(
			`UPDATE installments SET statement_month=?, amount_cents=?, status=?, updated_at=? WHERE id=?`,
			u.NewMonth, u.NewAmountCents, u.NewStatus, now, u.InstallmentID,
		); err != nil {
			_ = tx.Rollback()
			return err
		}
	}
	if closingDate, dueDate, err := domain.StatementDates(targetMonth, card.ClosingDay, card.DueDay); err == nil {
		_, _ = tx.Exec(
			`INSERT OR IGNORE INTO statements (card_id, statement_month, closing_date, due_date, status, paid_amount_cents)
			 VALUES (?, ?, ?, ?, 'open', 0)`,
			card.ID, targetMonth, closingDate.Format("2006-01-02"), dueDate.Format("2006-01-02"),
		)
	}
	return tx.Commit()
}

// --- IMPORT BATCHES & DEDUPLICATION ---

func (s *Store) ExistingFingerprints(cardID int64) (map[string]bool, error) {
	rows, err := s.db.Query(`SELECT fingerprint FROM transactions WHERE card_id = ? AND fingerprint != ''`, cardID)
	if err != nil {
		return nil, err
	}
	defer func() { _ = rows.Close() }()

	out := make(map[string]bool)
	for rows.Next() {
		var fp string
		if err := rows.Scan(&fp); err != nil {
			return nil, err
		}
		out[fp] = true
	}
	return out, rows.Err()
}

// HasInstallmentMatch verifica se já existe uma parcela compatível (mesmo cartão, mês da fatura,
// número/total da parcela e estabelecimento similar) — evita duplicar uma parcela de uma compra já cadastrada.
func (s *Store) HasInstallmentMatch(cardID int64, statementMonth, merchantNorm string, instNum, instTotal int, amountCents int64) (bool, error) {
	var count int
	err := s.db.QueryRow(
		`SELECT COUNT(1)
		 FROM installments i
		 JOIN transactions t ON t.id = i.transaction_id
		 WHERE i.card_id = ?
		   AND i.statement_month = ?
		   AND i.installment_number = ?
		   AND i.installment_total = ?
		   AND (t.merchant_normalized = ? OR ABS(i.amount_cents - ?) <= 5)`,
		cardID, statementMonth, instNum, instTotal, merchantNorm, amountCents,
	).Scan(&count)
	return count > 0, err
}

// HasPossibleManualMatch detecta lançamento manual próximo (mesmo cartão, mesmo valor exato, data ±2 dias).
func (s *Store) HasPossibleManualMatch(cardID int64, purchaseDate string, amountCents int64) (bool, error) {
	var count int
	err := s.db.QueryRow(
		`SELECT COUNT(1)
		 FROM transactions t
		 WHERE t.card_id = ?
		   AND t.import_batch_id IS NULL
		   AND (t.total_amount_cents = ? OR EXISTS (SELECT 1 FROM installments i WHERE i.transaction_id = t.id AND i.amount_cents = ?))
		   AND ABS(julianday(t.purchase_date) - julianday(?)) <= 2`,
		cardID, amountCents, amountCents, purchaseDate,
	).Scan(&count)
	return count > 0, err
}

func (s *Store) CommitImportBatch(batch domain.ImportBatch, items []CreateTxParams) (*domain.ImportBatch, error) {
	tx, err := s.db.Begin()
	if err != nil {
		return nil, err
	}
	now := nowRFC3339()
	res, err := tx.Exec(
		`INSERT INTO import_batches (card_id, filename, file_format, bank_profile, statement_month, total_rows, imported_rows, skipped_duplicates, created_at)
		 VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
		batch.CardID, batch.Filename, batch.FileFormat, batch.BankProfile, batch.StatementMonth,
		batch.TotalRows, len(items), batch.SkippedDuplicates, now,
	)
	if err != nil {
		_ = tx.Rollback()
		return nil, err
	}
	batchID, err := res.LastInsertId()
	if err != nil {
		_ = tx.Rollback()
		return nil, err
	}

	for _, item := range items {
		item.ImportBatchID = &batchID
		if _, err := s.createTransactionTx(tx, item); err != nil {
			_ = tx.Rollback()
			return nil, err
		}
	}

	if err := tx.Commit(); err != nil {
		return nil, err
	}

	batch.ID = batchID
	batch.ImportedRows = len(items)
	batch.CreatedAt = now
	return &batch, nil
}

func (s *Store) ListImportBatches() ([]domain.ImportBatch, error) {
	rows, err := s.db.Query(
		`SELECT b.id, b.card_id, c.name, b.filename, b.file_format, b.bank_profile, b.statement_month,
		        b.total_rows, b.imported_rows, b.skipped_duplicates, b.created_at
		 FROM import_batches b
		 JOIN cards c ON c.id = b.card_id
		 ORDER BY b.id DESC LIMIT 50`,
	)
	if err != nil {
		return nil, err
	}
	defer func() { _ = rows.Close() }()

	out := make([]domain.ImportBatch, 0)
	for rows.Next() {
		var b domain.ImportBatch
		if err := rows.Scan(
			&b.ID, &b.CardID, &b.CardName, &b.Filename, &b.FileFormat, &b.BankProfile,
			&b.StatementMonth, &b.TotalRows, &b.ImportedRows, &b.SkippedDuplicates, &b.CreatedAt,
		); err != nil {
			return nil, err
		}
		out = append(out, b)
	}
	return out, rows.Err()
}

func (s *Store) DeleteImportBatch(id int64) (bool, error) {
	res, err := s.db.Exec(`DELETE FROM import_batches WHERE id = ?`, id)
	if err != nil {
		return false, err
	}
	n, _ := res.RowsAffected()
	return n > 0, nil
}

// --- ANALYTICS QUERIES ---

func (s *Store) ListInstallmentsInMonths(months []string, cardID int64) ([]domain.Installment, error) {
	if len(months) == 0 {
		return []domain.Installment{}, nil
	}
	placeholders := make([]string, len(months))
	args := make([]any, 0, len(months)+1)
	for i, m := range months {
		placeholders[i] = "?"
		args = append(args, m)
	}
	where := fmt.Sprintf("i.statement_month IN (%s) AND i.status != 'refunded'", strings.Join(placeholders, ","))
	if cardID > 0 {
		where += " AND i.card_id = ?"
		args = append(args, cardID)
	}

	q := fmt.Sprintf(
		`SELECT i.id, i.transaction_id, i.card_id, c.name, c.color,
		        t.category_id, cat.name, cat.color,
		        i.statement_month, i.installment_number, i.installment_total, i.amount_cents, i.status
		 FROM installments i
		 JOIN transactions t ON t.id = i.transaction_id
		 JOIN cards c ON c.id = i.card_id
		 LEFT JOIN categories cat ON cat.id = t.category_id
		 WHERE %s`, where,
	)

	rows, err := s.db.Query(q, args...)
	if err != nil {
		return nil, err
	}
	defer func() { _ = rows.Close() }()

	out := make([]domain.Installment, 0)
	for rows.Next() {
		var inst domain.Installment
		var catID sql.NullInt64
		var catName sql.NullString
		var catColor sql.NullString
		if err := rows.Scan(
			&inst.ID, &inst.TransactionID, &inst.CardID, &inst.CardName, &inst.CardColor,
			&catID, &catName, &catColor,
			&inst.StatementMonth, &inst.InstallmentNumber, &inst.InstallmentTotal, &inst.AmountCents, &inst.Status,
		); err != nil {
			return nil, err
		}
		if catID.Valid {
			inst.CategoryID = &catID.Int64
			inst.CategoryName = catName.String
			inst.CategoryColor = catColor.String
		}
		out = append(out, inst)
	}
	return out, rows.Err()
}

func (s *Store) TagBreakdownForMonth(month string, cardID int64) ([]domain.TagBreakdown, error) {
	where := "i.statement_month = ? AND i.status != 'refunded'"
	args := []any{month}
	if cardID > 0 {
		where += " AND i.card_id = ?"
		args = append(args, cardID)
	}

	q := fmt.Sprintf(
		`SELECT tg.id, tg.name, tg.color, SUM(i.amount_cents), COUNT(DISTINCT i.id)
		 FROM installments i
		 JOIN transaction_tags tt ON tt.transaction_id = i.transaction_id
		 JOIN tags tg ON tg.id = tt.tag_id
		 WHERE %s
		 GROUP BY tg.id, tg.name, tg.color
		 ORDER BY SUM(i.amount_cents) DESC`, where,
	)
	rows, err := s.db.Query(q, args...)
	if err != nil {
		return nil, err
	}
	defer func() { _ = rows.Close() }()

	out := make([]domain.TagBreakdown, 0)
	var total int64
	for rows.Next() {
		var b domain.TagBreakdown
		if err := rows.Scan(&b.TagID, &b.TagName, &b.Color, &b.AmountCents, &b.Count); err != nil {
			return nil, err
		}
		if b.AmountCents > 0 {
			total += b.AmountCents
		}
		out = append(out, b)
	}
	for i := range out {
		if total > 0 && out[i].AmountCents > 0 {
			out[i].Percent = float64(int64(float64(out[i].AmountCents)/float64(total)*10000)) / 100
		}
	}
	return out, rows.Err()
}

func (s *Store) loadTagsForTransactions(txIDs []int64) (map[int64][]domain.Tag, error) {
	if len(txIDs) == 0 {
		return map[int64][]domain.Tag{}, nil
	}
	placeholders := make([]string, len(txIDs))
	args := make([]any, len(txIDs))
	for i, id := range txIDs {
		placeholders[i] = "?"
		args[i] = id
	}
	q := fmt.Sprintf(
		`SELECT tt.transaction_id, tg.id, tg.name, tg.color, tg.created_at
		 FROM transaction_tags tt
		 JOIN tags tg ON tg.id = tt.tag_id
		 WHERE tt.transaction_id IN (%s)
		 ORDER BY tg.name ASC`, strings.Join(placeholders, ","),
	)
	rows, err := s.db.Query(q, args...)
	if err != nil {
		return nil, err
	}
	defer func() { _ = rows.Close() }()

	res := make(map[int64][]domain.Tag)
	for rows.Next() {
		var txID int64
		var tg domain.Tag
		if err := rows.Scan(&txID, &tg.ID, &tg.Name, &tg.Color, &tg.CreatedAt); err != nil {
			return nil, err
		}
		res[txID] = append(res[txID], tg)
	}
	return res, rows.Err()
}

// ApplyCategoryAndTagsTx aplica categoria e adiciona tags a uma transação existente (usado por ApplyRules).
func (s *Store) ApplyRuleToTransaction(txID int64, categoryID int64, extraTags []string) error {
	tx, err := s.db.Begin()
	if err != nil {
		return err
	}
	if _, err := tx.Exec(`UPDATE transactions SET category_id = ?, updated_at = ? WHERE id = ?`, categoryID, nowRFC3339(), txID); err != nil {
		_ = tx.Rollback()
		return err
	}
	for _, raw := range extraTags {
		norm := domain.NormalizeTag(raw)
		if norm == "" {
			continue
		}
		tag, err := s.EnsureTagTx(tx, norm, "")
		if err != nil {
			_ = tx.Rollback()
			return err
		}
		if _, err := tx.Exec(`INSERT OR IGNORE INTO transaction_tags (transaction_id, tag_id) VALUES (?, ?)`, txID, tag.ID); err != nil {
			_ = tx.Rollback()
			return err
		}
	}
	return tx.Commit()
}
