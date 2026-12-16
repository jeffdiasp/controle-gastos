package repository

import (
	"database/sql"
	"encoding/json"
	"fmt"
	"strings"

	"cardpulse/backend/internal/domain"
)

// --- CARDS ---

func (s *Store) ListCards(includeInactive bool) ([]domain.Card, error) {
	q := `SELECT id, name, institution, last_four, brand, credit_limit_cents, closing_day, due_day, color, is_active, created_at, updated_at
	      FROM cards`
	if !includeInactive {
		q += ` WHERE is_active = 1`
	}
	q += ` ORDER BY is_active DESC, name ASC`

	rows, err := s.db.Query(q)
	if err != nil {
		return nil, err
	}
	defer func() { _ = rows.Close() }()

	cards := make([]domain.Card, 0)
	for rows.Next() {
		var c domain.Card
		var active int
		if err := rows.Scan(&c.ID, &c.Name, &c.Institution, &c.LastFour, &c.Brand, &c.CreditLimitCents, &c.ClosingDay, &c.DueDay, &c.Color, &active, &c.CreatedAt, &c.UpdatedAt); err != nil {
			return nil, err
		}
		c.IsActive = active == 1
		cards = append(cards, c)
	}
	return cards, rows.Err()
}

func (s *Store) GetCard(id int64) (*domain.Card, error) {
	var c domain.Card
	var active int
	err := s.db.QueryRow(
		`SELECT id, name, institution, last_four, brand, credit_limit_cents, closing_day, due_day, color, is_active, created_at, updated_at
		 FROM cards WHERE id = ?`, id,
	).Scan(&c.ID, &c.Name, &c.Institution, &c.LastFour, &c.Brand, &c.CreditLimitCents, &c.ClosingDay, &c.DueDay, &c.Color, &active, &c.CreatedAt, &c.UpdatedAt)
	if err == sql.ErrNoRows {
		return nil, nil
	}
	if err != nil {
		return nil, err
	}
	c.IsActive = active == 1
	return &c, nil
}

func (s *Store) CreateCard(c domain.Card) (*domain.Card, error) {
	now := nowRFC3339()
	if c.Color == "" {
		c.Color = "#2563eb"
	}
	res, err := s.db.Exec(
		`INSERT INTO cards (name, institution, last_four, brand, credit_limit_cents, closing_day, due_day, color, is_active, created_at, updated_at)
		 VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
		c.Name, c.Institution, c.LastFour, c.Brand, c.CreditLimitCents, c.ClosingDay, c.DueDay, c.Color, boolToInt(c.IsActive), now, now,
	)
	if err != nil {
		return nil, err
	}
	id, err := res.LastInsertId()
	if err != nil {
		return nil, err
	}
	return s.GetCard(id)
}

func (s *Store) UpdateCard(c domain.Card) (*domain.Card, error) {
	now := nowRFC3339()
	res, err := s.db.Exec(
		`UPDATE cards SET name=?, institution=?, last_four=?, brand=?, credit_limit_cents=?, closing_day=?, due_day=?, color=?, is_active=?, updated_at=?
		 WHERE id=?`,
		c.Name, c.Institution, c.LastFour, c.Brand, c.CreditLimitCents, c.ClosingDay, c.DueDay, c.Color, boolToInt(c.IsActive), now, c.ID,
	)
	if err != nil {
		return nil, err
	}
	n, _ := res.RowsAffected()
	if n == 0 {
		return nil, nil
	}
	return s.GetCard(c.ID)
}

func (s *Store) DeleteCard(id int64) (bool, error) {
	res, err := s.db.Exec(`DELETE FROM cards WHERE id = ?`, id)
	if err != nil {
		return false, err
	}
	n, _ := res.RowsAffected()
	return n > 0, nil
}

// --- CATEGORIES ---

func (s *Store) ListCategories() ([]domain.Category, error) {
	rows, err := s.db.Query(`SELECT id, name, color, icon, is_system, created_at FROM categories ORDER BY name ASC`)
	if err != nil {
		return nil, err
	}
	defer func() { _ = rows.Close() }()

	out := make([]domain.Category, 0)
	for rows.Next() {
		var c domain.Category
		var sys int
		if err := rows.Scan(&c.ID, &c.Name, &c.Color, &c.Icon, &sys, &c.CreatedAt); err != nil {
			return nil, err
		}
		c.IsSystem = sys == 1
		out = append(out, c)
	}
	return out, rows.Err()
}

func (s *Store) CreateCategory(name, color, icon string) (*domain.Category, error) {
	if color == "" {
		color = "#64748b"
	}
	if icon == "" {
		icon = "tag"
	}
	now := nowRFC3339()
	res, err := s.db.Exec(`INSERT INTO categories (name, color, icon, is_system, created_at) VALUES (?, ?, ?, 0, ?)`, strings.TrimSpace(name), color, icon, now)
	if err != nil {
		return nil, err
	}
	id, _ := res.LastInsertId()
	return &domain.Category{ID: id, Name: strings.TrimSpace(name), Color: color, Icon: icon, IsSystem: false, CreatedAt: now}, nil
}

func (s *Store) UpdateCategory(id int64, name, color, icon string) (*domain.Category, error) {
	res, err := s.db.Exec(`UPDATE categories SET name=?, color=?, icon=? WHERE id=?`, strings.TrimSpace(name), color, icon, id)
	if err != nil {
		return nil, err
	}
	n, _ := res.RowsAffected()
	if n == 0 {
		return nil, nil
	}
	var c domain.Category
	var sys int
	err = s.db.QueryRow(`SELECT id, name, color, icon, is_system, created_at FROM categories WHERE id=?`, id).
		Scan(&c.ID, &c.Name, &c.Color, &c.Icon, &sys, &c.CreatedAt)
	if err != nil {
		return nil, err
	}
	c.IsSystem = sys == 1
	return &c, nil
}

func (s *Store) DeleteCategory(id int64) (bool, error) {
	res, err := s.db.Exec(`DELETE FROM categories WHERE id=?`, id)
	if err != nil {
		return false, err
	}
	n, _ := res.RowsAffected()
	return n > 0, nil
}

// --- TAGS ---

func (s *Store) ListTags() ([]domain.Tag, error) {
	rows, err := s.db.Query(`SELECT id, name, color, created_at FROM tags ORDER BY name ASC`)
	if err != nil {
		return nil, err
	}
	defer func() { _ = rows.Close() }()

	out := make([]domain.Tag, 0)
	for rows.Next() {
		var t domain.Tag
		if err := rows.Scan(&t.ID, &t.Name, &t.Color, &t.CreatedAt); err != nil {
			return nil, err
		}
		out = append(out, t)
	}
	return out, rows.Err()
}

func (s *Store) EnsureTagTx(tx *sql.Tx, rawName, color string) (domain.Tag, error) {
	norm := domain.NormalizeTag(rawName)
	if norm == "" {
		return domain.Tag{}, fmt.Errorf("empty tag name")
	}
	if color == "" {
		color = "#6366f1"
	}

	var t domain.Tag
	err := tx.QueryRow(`SELECT id, name, color, created_at FROM tags WHERE name = ?`, norm).
		Scan(&t.ID, &t.Name, &t.Color, &t.CreatedAt)
	if err == nil {
		return t, nil
	}
	if err != sql.ErrNoRows {
		return domain.Tag{}, err
	}

	now := nowRFC3339()
	res, err := tx.Exec(`INSERT INTO tags (name, color, created_at) VALUES (?, ?, ?)`, norm, color, now)
	if err != nil {
		return domain.Tag{}, err
	}
	id, _ := res.LastInsertId()
	return domain.Tag{ID: id, Name: norm, Color: color, CreatedAt: now}, nil
}

func (s *Store) CreateTag(rawName, color string) (*domain.Tag, error) {
	tx, err := s.db.Begin()
	if err != nil {
		return nil, err
	}
	t, err := s.EnsureTagTx(tx, rawName, color)
	if err != nil {
		_ = tx.Rollback()
		return nil, err
	}
	if err := tx.Commit(); err != nil {
		return nil, err
	}
	return &t, nil
}

func (s *Store) DeleteTag(id int64) (bool, error) {
	res, err := s.db.Exec(`DELETE FROM tags WHERE id=?`, id)
	if err != nil {
		return false, err
	}
	n, _ := res.RowsAffected()
	return n > 0, nil
}

// --- CATEGORIZATION RULES ---

func (s *Store) ListRules() ([]domain.CategorizationRule, error) {
	rows, err := s.db.Query(
		`SELECT id, name, pattern, match_type, category_id, default_tags_json, priority, is_active, created_at
		 FROM categorization_rules ORDER BY priority ASC, id ASC`,
	)
	if err != nil {
		return nil, err
	}
	defer func() { _ = rows.Close() }()

	out := make([]domain.CategorizationRule, 0)
	for rows.Next() {
		var r domain.CategorizationRule
		var tagsJSON string
		var active int
		if err := rows.Scan(&r.ID, &r.Name, &r.Pattern, &r.MatchType, &r.CategoryID, &tagsJSON, &r.Priority, &active, &r.CreatedAt); err != nil {
			return nil, err
		}
		r.IsActive = active == 1
		r.DefaultTags = []string{}
		_ = json.Unmarshal([]byte(tagsJSON), &r.DefaultTags)
		out = append(out, r)
	}
	return out, rows.Err()
}

func (s *Store) CreateRule(r domain.CategorizationRule) (*domain.CategorizationRule, error) {
	if r.MatchType == "" {
		r.MatchType = "contains"
	}
	if r.Priority <= 0 {
		r.Priority = 100
	}
	normTags := make([]string, 0, len(r.DefaultTags))
	for _, t := range r.DefaultTags {
		if nt := domain.NormalizeTag(t); nt != "" {
			normTags = append(normTags, nt)
		}
	}
	tagsBytes, _ := json.Marshal(normTags)
	now := nowRFC3339()

	res, err := s.db.Exec(
		`INSERT INTO categorization_rules (name, pattern, match_type, category_id, default_tags_json, priority, is_active, created_at)
		 VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
		strings.TrimSpace(r.Name), strings.TrimSpace(r.Pattern), r.MatchType, r.CategoryID, string(tagsBytes), r.Priority, boolToInt(r.IsActive), now,
	)
	if err != nil {
		return nil, err
	}
	id, _ := res.LastInsertId()
	r.ID = id
	r.DefaultTags = normTags
	r.CreatedAt = now
	return &r, nil
}

func (s *Store) UpdateRule(r domain.CategorizationRule) (*domain.CategorizationRule, error) {
	normTags := make([]string, 0, len(r.DefaultTags))
	for _, t := range r.DefaultTags {
		if nt := domain.NormalizeTag(t); nt != "" {
			normTags = append(normTags, nt)
		}
	}
	tagsBytes, _ := json.Marshal(normTags)
	res, err := s.db.Exec(
		`UPDATE categorization_rules SET name=?, pattern=?, match_type=?, category_id=?, default_tags_json=?, priority=?, is_active=? WHERE id=?`,
		strings.TrimSpace(r.Name), strings.TrimSpace(r.Pattern), r.MatchType, r.CategoryID, string(tagsBytes), r.Priority, boolToInt(r.IsActive), r.ID,
	)
	if err != nil {
		return nil, err
	}
	n, _ := res.RowsAffected()
	if n == 0 {
		return nil, nil
	}
	r.DefaultTags = normTags
	return &r, nil
}

func (s *Store) DeleteRule(id int64) (bool, error) {
	res, err := s.db.Exec(`DELETE FROM categorization_rules WHERE id=?`, id)
	if err != nil {
		return false, err
	}
	n, _ := res.RowsAffected()
	return n > 0, nil
}

// --- STATEMENTS ---

func (s *Store) GetOrUpsertStatement(card domain.Card, statementMonth string) (*domain.Statement, error) {
	closingDate, dueDate, err := domain.StatementDates(statementMonth, card.ClosingDay, card.DueDay)
	if err != nil {
		return nil, err
	}
	closingStr := closingDate.Format("2006-01-02")
	dueStr := dueDate.Format("2006-01-02")

	_, err = s.db.Exec(
		`INSERT OR IGNORE INTO statements (card_id, statement_month, closing_date, due_date, status, paid_amount_cents)
		 VALUES (?, ?, ?, ?, 'open', 0)`,
		card.ID, statementMonth, closingStr, dueStr,
	)
	if err != nil {
		return nil, err
	}

	var st domain.Statement
	var paidAt sql.NullString
	err = s.db.QueryRow(
		`SELECT st.id, st.card_id, c.name, c.color, st.statement_month, st.closing_date, st.due_date, st.status, st.paid_amount_cents, st.paid_at,
		        COALESCE((SELECT SUM(i.amount_cents) FROM installments i WHERE i.card_id = st.card_id AND i.statement_month = st.statement_month AND i.status != 'refunded'), 0),
		        COALESCE((SELECT COUNT(1) FROM installments i WHERE i.card_id = st.card_id AND i.statement_month = st.statement_month AND i.status != 'refunded'), 0)
		 FROM statements st
		 JOIN cards c ON c.id = st.card_id
		 WHERE st.card_id = ? AND st.statement_month = ?`,
		card.ID, statementMonth,
	).Scan(&st.ID, &st.CardID, &st.CardName, &st.CardColor, &st.StatementMonth, &st.ClosingDate, &st.DueDate, &st.Status, &st.PaidAmountCents, &paidAt, &st.TotalCents, &st.ItemCount)
	if err != nil {
		return nil, err
	}
	if paidAt.Valid {
		st.PaidAt = &paidAt.String
	}
	return &st, nil
}

func (s *Store) UpdateStatementStatus(card domain.Card, statementMonth, status string, paidAmountCents int64) (*domain.Statement, error) {
	st, err := s.GetOrUpsertStatement(card, statementMonth)
	if err != nil {
		return nil, err
	}

	tx, err := s.db.Begin()
	if err != nil {
		return nil, err
	}

	var paidAt any
	if status == "paid" {
		if paidAmountCents == 0 {
			paidAmountCents = st.TotalCents
		}
		paidAt = nowRFC3339()
	} else {
		paidAmountCents = 0
		paidAt = nil
	}

	if _, err := tx.Exec(
		`UPDATE statements SET status=?, paid_amount_cents=?, paid_at=? WHERE card_id=? AND statement_month=?`,
		status, paidAmountCents, paidAt, card.ID, statementMonth,
	); err != nil {
		_ = tx.Rollback()
		return nil, err
	}

	// Sincroniza status das parcelas dessa fatura (exceto estornadas).
	if status == "paid" {
		if _, err := tx.Exec(
			`UPDATE installments SET status='paid', updated_at=? WHERE card_id=? AND statement_month=? AND status IN ('open','anticipated')`,
			nowRFC3339(), card.ID, statementMonth,
		); err != nil {
			_ = tx.Rollback()
			return nil, err
		}
	} else {
		if _, err := tx.Exec(
			`UPDATE installments SET status='open', updated_at=? WHERE card_id=? AND statement_month=? AND status='paid'`,
			nowRFC3339(), card.ID, statementMonth,
		); err != nil {
			_ = tx.Rollback()
			return nil, err
		}
	}

	if err := tx.Commit(); err != nil {
		return nil, err
	}
	return s.GetOrUpsertStatement(card, statementMonth)
}

func (s *Store) PaidStatementMonthsByCard(cardID int64) (map[string]bool, error) {
	rows, err := s.db.Query(`SELECT statement_month FROM statements WHERE card_id = ? AND status = 'paid'`, cardID)
	if err != nil {
		return nil, err
	}
	defer func() { _ = rows.Close() }()

	out := make(map[string]bool)
	for rows.Next() {
		var ym string
		if err := rows.Scan(&ym); err != nil {
			return nil, err
		}
		out[ym] = true
	}
	return out, rows.Err()
}
