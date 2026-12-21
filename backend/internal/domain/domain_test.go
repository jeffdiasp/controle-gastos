package domain

import (
	"testing"
	"time"
)

func date(y int, m time.Month, d int) time.Time {
	return time.Date(y, m, d, 0, 0, 0, 0, time.UTC)
}

func TestResolveStatementMonth(t *testing.T) {
	tests := []struct {
		name         string
		purchaseDate time.Time
		closingDay   int
		dueDay       int
		want         string
	}{
		{
			name:         "same-month cycle before closing",
			purchaseDate: date(2026, time.April, 4),
			closingDay:   5,
			dueDay:       12,
			want:         "2026-04",
		},
		{
			name:         "same-month cycle on closing day rolls to next month",
			purchaseDate: date(2026, time.April, 5),
			closingDay:   5,
			dueDay:       12,
			want:         "2026-05",
		},
		{
			name:         "cross-month cycle before closing enters next month due",
			purchaseDate: date(2026, time.April, 24),
			closingDay:   25,
			dueDay:       5,
			want:         "2026-05",
		},
		{
			name:         "cross-month cycle on closing day enters month+2 due",
			purchaseDate: date(2026, time.April, 25),
			closingDay:   25,
			dueDay:       5,
			want:         "2026-06",
		},
		{
			name:         "year rollover dec to jan/feb",
			purchaseDate: date(2026, time.December, 26),
			closingDay:   25,
			dueDay:       5,
			want:         "2027-02",
		},
		{
			name:         "short month clamping february day 28 with closing 31",
			purchaseDate: date(2026, time.February, 28),
			closingDay:   31,
			dueDay:       10,
			want:         "2026-04",
		},
		{
			name:         "short month clamping february day 27 with closing 31",
			purchaseDate: date(2026, time.February, 27),
			closingDay:   31,
			dueDay:       10,
			want:         "2026-03",
		},
	}

	for _, tc := range tests {
		t.Run(tc.name, func(t *testing.T) {
			got := ResolveStatementMonth(tc.purchaseDate, tc.closingDay, tc.dueDay)
			if got != tc.want {
				t.Fatalf("ResolveStatementMonth() = %s, want %s", got, tc.want)
			}
			// Invariante: purchaseDate sempre é anterior à data de fechamento da fatura atribuída.
			closingDate, _, err := StatementDates(got, tc.closingDay, tc.dueDay)
			if err != nil {
				t.Fatalf("StatementDates() error: %v", err)
			}
			if !tc.purchaseDate.Before(closingDate) {
				t.Fatalf("invariant failed: purchase %s should be before statement %s closing %s",
					tc.purchaseDate.Format("2006-01-02"), got, closingDate.Format("2006-01-02"))
			}
		})
	}
}

func TestBestPurchaseDay(t *testing.T) {
	info := BestPurchaseDay(25, 5, date(2026, time.April, 25))
	if info.Day != 25 {
		t.Fatalf("want day 25, got %d", info.Day)
	}
	if !info.IsBestWindowToday {
		t.Fatalf("expected best window on closing day")
	}
	if info.DaysUntilDue != 41 {
		t.Fatalf("expected 41 days until 2026-06-05 from 2026-04-25, got %d", info.DaysUntilDue)
	}
}

func TestGenerateInstallments(t *testing.T) {
	// R$ 100,00 em 3x -> R$ 33,34 + R$ 33,33 + R$ 33,33
	specs, err := GenerateInstallments(10000, 3, "2026-05")
	if err != nil {
		t.Fatalf("unexpected error: %v", err)
	}
	if len(specs) != 3 {
		t.Fatalf("expected 3 specs, got %d", len(specs))
	}
	if specs[0].AmountCents != 3334 || specs[1].AmountCents != 3333 || specs[2].AmountCents != 3333 {
		t.Fatalf("unexpected amounts: %+v", specs)
	}
	if specs[0].StatementMonth != "2026-05" || specs[1].StatementMonth != "2026-06" || specs[2].StatementMonth != "2026-07" {
		t.Fatalf("unexpected months: %+v", specs)
	}
}

func TestGenerateRemainingInstallments(t *testing.T) {
	specs, err := GenerateRemainingInstallments(12000, 4, 10, "2026-04", true)
	if err != nil {
		t.Fatalf("unexpected error: %v", err)
	}
	if len(specs) != 7 {
		t.Fatalf("expected 7 installments (4..10), got %d", len(specs))
	}
	if specs[0].Number != 4 || specs[0].StatementMonth != "2026-04" {
		t.Fatalf("unexpected first spec: %+v", specs[0])
	}
	if specs[6].Number != 10 || specs[6].StatementMonth != "2026-10" {
		t.Fatalf("unexpected last spec: %+v", specs[6])
	}
}

func TestCalculateAnticipation(t *testing.T) {
	selected := []Installment{
		{ID: 10, AmountCents: 10000, StatementMonth: "2026-06", Status: "open"},
		{ID: 11, AmountCents: 10000, StatementMonth: "2026-07", Status: "open"},
		{ID: 12, AmountCents: 10000, StatementMonth: "2026-08", Status: "open"},
	}
	updates, err := CalculateAnticipation(selected, "2026-05", 1000)
	if err != nil {
		t.Fatalf("unexpected error: %v", err)
	}
	var newSum int64
	for _, u := range updates {
		if u.NewMonth != "2026-05" || u.NewStatus != "anticipated" {
			t.Fatalf("unexpected update: %+v", u)
		}
		newSum += u.NewAmountCents
	}
	if newSum != 29000 {
		t.Fatalf("expected discounted total 29000, got %d", newSum)
	}
}

func TestCalculateLimitSummary(t *testing.T) {
	insts := []Installment{
		{StatementMonth: "2026-03", AmountCents: 50000, Status: "paid"},
		{StatementMonth: "2026-04", AmountCents: 30000, Status: "open"}, // past unpaid
		{StatementMonth: "2026-05", AmountCents: 80000, Status: "open"}, // current
		{StatementMonth: "2026-06", AmountCents: 40000, Status: "open"}, // future
		{StatementMonth: "2026-07", AmountCents: 40000, Status: "open"}, // future
		{StatementMonth: "2026-08", AmountCents: 20000, Status: "refunded"},
	}
	summary := CalculateLimitSummary(500000, "2026-05", insts, nil)
	if summary.PastUnpaidCents != 30000 {
		t.Fatalf("past unpaid = %d, want 30000", summary.PastUnpaidCents)
	}
	if summary.CurrentStatementCents != 80000 {
		t.Fatalf("current = %d, want 80000", summary.CurrentStatementCents)
	}
	if summary.FutureInstallmentsCents != 80000 {
		t.Fatalf("future = %d, want 80000", summary.FutureInstallmentsCents)
	}
	if summary.CommittedCents != 190000 || summary.AvailableCents != 310000 {
		t.Fatalf("unexpected committed/available: %+v", summary)
	}
}

func TestExtractInstallmentInfoAndRules(t *testing.T) {
	hint := ExtractInstallmentInfo("AMAZON MARKETPLACE 04/10")
	if !hint.Found || hint.Current != 4 || hint.Total != 10 {
		t.Fatalf("expected 4/10, got %+v", hint)
	}
	if hint.CleanSummary != "AMAZON MARKETPLACE" {
		t.Fatalf("clean summary = %q", hint.CleanSummary)
	}

	hint2 := ExtractInstallmentInfo("MAGALU PARCELA 2 DE 12")
	if !hint2.Found || hint2.Current != 2 || hint2.Total != 12 {
		t.Fatalf("expected 2/12, got %+v", hint2)
	}

	gluedCases := []struct {
		raw       string
		wantCur   int
		wantTot   int
		wantClean string
	}{
		{"GRUPO CASAS BAHIA SA07/10", 7, 10, "GRUPO CASAS BAHIA SA"},
		{"HD AUTOMOTIVE OFICIN03/06", 3, 6, "HD AUTOMOTIVE OFICIN"},
		{"APP         *UPALPHA01/03", 1, 3, "APP *UPALPHA"},
	}
	for _, tc := range gluedCases {
		h := ExtractInstallmentInfo(tc.raw)
		if !h.Found || h.Current != tc.wantCur || h.Total != tc.wantTot || h.CleanSummary != tc.wantClean {
			t.Fatalf("ExtractInstallmentInfo(%q) = %+v, want %d/%d clean=%q", tc.raw, h, tc.wantCur, tc.wantTot, tc.wantClean)
		}
	}

	rules := []CategorizationRule{
		{ID: 1, Name: "iFood", Pattern: "IFOOD", MatchType: "contains", CategoryID: 2, DefaultTags: []string{"delivery"}, Priority: 10, IsActive: true},
		{ID: 2, Name: "Geral", Pattern: "IFD", MatchType: "regex", CategoryID: 1, Priority: 50, IsActive: true},
	}
	res := MatchCategorizationRule("IFOOD *RESTAURANTE", "", rules)
	if !res.Matched || res.CategoryID != 2 {
		t.Fatalf("expected rule 1 (cat 2), got %+v", res)
	}
}
