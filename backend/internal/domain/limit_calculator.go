package domain

import "math"

// CalculateLimitSummary calcula limite disponível real descontando faturas anteriores
// não pagas, fatura aberta atual e todas as parcelas futuras já assumidas.
func CalculateLimitSummary(creditLimitCents int64, currentOpenMonth string, installments []Installment, paidStatementMonths map[string]bool) LimitSummary {
	var currentCents int64
	var futureCents int64
	var pastUnpaidCents int64

	for _, inst := range installments {
		if inst.Status == "paid" || inst.Status == "refunded" {
			continue
		}
		if paidStatementMonths != nil && paidStatementMonths[inst.StatementMonth] {
			continue
		}

		switch {
		case inst.StatementMonth == currentOpenMonth:
			currentCents += inst.AmountCents
		case inst.StatementMonth > currentOpenMonth:
			futureCents += inst.AmountCents
		default:
			pastUnpaidCents += inst.AmountCents
		}
	}

	committed := pastUnpaidCents + currentCents + futureCents
	if committed < 0 {
		committed = 0
	}
	available := creditLimitCents - committed

	var pct float64
	if creditLimitCents > 0 {
		pct = math.Round((float64(committed)/float64(creditLimitCents))*10000) / 100
	}

	return LimitSummary{
		CreditLimitCents:        creditLimitCents,
		CurrentStatementCents:   currentCents,
		FutureInstallmentsCents: futureCents,
		PastUnpaidCents:         pastUnpaidCents,
		CommittedCents:          committed,
		AvailableCents:          available,
		UtilizationPercent:      pct,
	}
}

// ConsolidateLimits soma os resumos de limite de múltiplos cartões ativos.
func ConsolidateLimits(summaries []LimitSummary) LimitSummary {
	var total LimitSummary
	for _, s := range summaries {
		total.CreditLimitCents += s.CreditLimitCents
		total.CurrentStatementCents += s.CurrentStatementCents
		total.FutureInstallmentsCents += s.FutureInstallmentsCents
		total.PastUnpaidCents += s.PastUnpaidCents
		total.CommittedCents += s.CommittedCents
		total.AvailableCents += s.AvailableCents
	}
	if total.CreditLimitCents > 0 {
		total.UtilizationPercent = math.Round((float64(total.CommittedCents)/float64(total.CreditLimitCents))*10000) / 100
	}
	return total
}
