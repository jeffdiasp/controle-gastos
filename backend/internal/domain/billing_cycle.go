package domain

import (
	"fmt"
	"time"
)

// DaysInMonth retorna o total de dias de um mês específico considerando anos bissextos.
func DaysInMonth(year int, month time.Month) int {
	return time.Date(year, month+1, 0, 0, 0, 0, 0, time.UTC).Day()
}

// ClampDay garante que um dia de fechamento/vencimento (ex: 31) caiba no mês alvo (ex: fev -> 28/29).
func ClampDay(year int, month time.Month, day int) int {
	if day < 1 {
		return 1
	}
	maxDay := DaysInMonth(year, month)
	if day > maxDay {
		return maxDay
	}
	return day
}

// ParseYearMonth converte "YYYY-MM" em ano e mês.
func ParseYearMonth(ym string) (int, time.Month, error) {
	t, err := time.Parse("2006-01", ym)
	if err != nil {
		return 0, 0, fmt.Errorf("invalid statement month %q: %w", ym, err)
	}
	return t.Year(), t.Month(), nil
}

// FormatYearMonth formata ano e mês como "YYYY-MM".
func FormatYearMonth(year int, month time.Month) string {
	return fmt.Sprintf("%04d-%02d", year, int(month))
}

// AddMonths desloca um "YYYY-MM" por delta meses (positivo ou negativo).
func AddMonths(ym string, delta int) (string, error) {
	y, m, err := ParseYearMonth(ym)
	if err != nil {
		return "", err
	}
	t := time.Date(y, m, 1, 0, 0, 0, 0, time.UTC).AddDate(0, delta, 0)
	return FormatYearMonth(t.Year(), t.Month()), nil
}

// ResolveStatementMonth determina a competência de vencimento ("YYYY-MM") da fatura
// em que uma compra feita em purchaseDate cairá, dado o dia de fechamento e vencimento do cartão.
//
// Regras do ciclo bancário brasileiro:
// - Se closingDay < dueDay (ex: fecha 05, vence 12): a fatura de vencimento M fecha no dia closingDay de M.
//   Compras antes do fechamento caem em M; no dia do fechamento ou depois caem em M+1.
// - Se closingDay >= dueDay (ex: fecha 25, vence 05): a fatura de vencimento M fecha no dia closingDay de M-1.
//   Compras no mês X antes do fechamento caem em X+1; no fechamento ou depois caem em X+2.
func ResolveStatementMonth(purchaseDate time.Time, closingDay, dueDay int) string {
	y, m, d := purchaseDate.Year(), purchaseDate.Month(), purchaseDate.Day()
	effectiveClosing := ClampDay(y, m, closingDay)

	monthOffset := 0
	if closingDay < dueDay {
		if d >= effectiveClosing {
			monthOffset = 1
		}
	} else {
		if d < effectiveClosing {
			monthOffset = 1
		} else {
			monthOffset = 2
		}
	}

	target := time.Date(y, m, 1, 0, 0, 0, 0, time.UTC).AddDate(0, monthOffset, 0)
	return FormatYearMonth(target.Year(), target.Month())
}

// StatementDates calcula as datas exatas de fechamento e vencimento para uma fatura "YYYY-MM".
func StatementDates(statementMonth string, closingDay, dueDay int) (closingDate, dueDate time.Time, err error) {
	y, m, err := ParseYearMonth(statementMonth)
	if err != nil {
		return time.Time{}, time.Time{}, err
	}

	dueDate = time.Date(y, m, ClampDay(y, m, dueDay), 0, 0, 0, 0, time.UTC)

	if closingDay < dueDay {
		closingDate = time.Date(y, m, ClampDay(y, m, closingDay), 0, 0, 0, 0, time.UTC)
	} else {
		prev := time.Date(y, m, 1, 0, 0, 0, 0, time.UTC).AddDate(0, -1, 0)
		closingDate = time.Date(prev.Year(), prev.Month(), ClampDay(prev.Year(), prev.Month(), closingDay), 0, 0, 0, 0, time.UTC)
	}

	return closingDate, dueDate, nil
}

// CurrentOpenStatementMonth retorna a fatura atualmente aberta para novas compras na data `now`.
func CurrentOpenStatementMonth(now time.Time, closingDay, dueDay int) string {
	return ResolveStatementMonth(now, closingDay, dueDay)
}

// BestPurchaseInfo descreve o melhor dia de compra de um cartão em relação a `referenceDate`.
type BestPurchaseInfo struct {
	Day                  int
	NextBestDate         time.Time
	DaysUntilDue         int
	IsBestWindowToday    bool // true nos 5 primeiros dias a partir do fechamento
}

// BestPurchaseDay calcula o melhor dia de compra (dia de fechamento), a próxima data desse dia
// e quantos dias de prazo o usuário ganha até o vencimento comprando nessa data.
func BestPurchaseDay(closingDay, dueDay int, referenceDate time.Time) BestPurchaseInfo {
	ref := time.Date(referenceDate.Year(), referenceDate.Month(), referenceDate.Day(), 0, 0, 0, 0, time.UTC)
	effThisMonth := ClampDay(ref.Year(), ref.Month(), closingDay)
	thisMonthBest := time.Date(ref.Year(), ref.Month(), effThisMonth, 0, 0, 0, 0, time.UTC)

	var nextBest time.Time
	var lastBest time.Time
	if !ref.After(thisMonthBest) {
		nextBest = thisMonthBest
		prev := time.Date(ref.Year(), ref.Month(), 1, 0, 0, 0, 0, time.UTC).AddDate(0, -1, 0)
		lastBest = time.Date(prev.Year(), prev.Month(), ClampDay(prev.Year(), prev.Month(), closingDay), 0, 0, 0, 0, time.UTC)
	} else {
		lastBest = thisMonthBest
		next := time.Date(ref.Year(), ref.Month(), 1, 0, 0, 0, 0, time.UTC).AddDate(0, 1, 0)
		nextBest = time.Date(next.Year(), next.Month(), ClampDay(next.Year(), next.Month(), closingDay), 0, 0, 0, 0, time.UTC)
	}

	// Janela ótima: hoje é o dia do fechamento ou até 4 dias depois dele.
	daysSinceClosing := int(ref.Sub(lastBest).Hours() / 24)
	isBestWindow := ref.Equal(thisMonthBest) || (daysSinceClosing >= 0 && daysSinceClosing <= 4)

	stmtMonth := ResolveStatementMonth(nextBest, closingDay, dueDay)
	_, dueDate, _ := StatementDates(stmtMonth, closingDay, dueDay)
	daysUntilDue := int(dueDate.Sub(nextBest).Hours() / 24)

	return BestPurchaseInfo{
		Day:               closingDay,
		NextBestDate:      nextBest,
		DaysUntilDue:      daysUntilDue,
		IsBestWindowToday: isBestWindow,
	}
}
