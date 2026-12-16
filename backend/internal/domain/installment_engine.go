package domain

import "fmt"

// InstallmentSpec descreve uma parcela gerada pelo motor de parcelamento.
type InstallmentSpec struct {
	Number         int
	Total          int
	StatementMonth string
	AmountCents    int64
}

// GenerateInstallments divide totalCents em `count` parcelas exatas em centavos,
// alocando o eventual resto indivisível na 1ª parcela (padrão bancário brasileiro).
// Suporta também valores negativos (estornos parcelados).
func GenerateInstallments(totalCents int64, count int, firstStatementMonth string) ([]InstallmentSpec, error) {
	if count < 1 {
		return nil, fmt.Errorf("installment count must be >= 1, got %d", count)
	}
	if _, _, err := ParseYearMonth(firstStatementMonth); err != nil {
		return nil, err
	}

	base := totalCents / int64(count)
	rem := totalCents % int64(count)

	specs := make([]InstallmentSpec, 0, count)
	for i := 0; i < count; i++ {
		month, err := AddMonths(firstStatementMonth, i)
		if err != nil {
			return nil, err
		}
		amt := base
		if i == 0 {
			amt += rem
		}
		specs = append(specs, InstallmentSpec{
			Number:         i + 1,
			Total:          count,
			StatementMonth: month,
			AmountCents:    amt,
		})
	}
	return specs, nil
}

// GenerateRemainingInstallments gera a parcela atual (`currentNum/total`) na fatura
// `currentStatementMonth` e, se `projectFuture` for true, projeta as parcelas restantes
// (`currentNum+1` até `total`) nos meses subsequentes.
func GenerateRemainingInstallments(perInstallmentCents int64, currentNum, total int, currentStatementMonth string, projectFuture bool) ([]InstallmentSpec, error) {
	if total < 1 || currentNum < 1 || currentNum > total {
		return nil, fmt.Errorf("invalid installment %d/%d", currentNum, total)
	}
	if _, _, err := ParseYearMonth(currentStatementMonth); err != nil {
		return nil, err
	}

	end := currentNum
	if projectFuture {
		end = total
	}

	specs := make([]InstallmentSpec, 0, end-currentNum+1)
	for num := currentNum; num <= end; num++ {
		offset := num - currentNum
		month, err := AddMonths(currentStatementMonth, offset)
		if err != nil {
			return nil, err
		}
		specs = append(specs, InstallmentSpec{
			Number:         num,
			Total:          total,
			StatementMonth: month,
			AmountCents:    perInstallmentCents,
		})
	}
	return specs, nil
}

// AnticipatedUpdate representa a alteração a persistir em uma parcela antecipada.
type AnticipatedUpdate struct {
	InstallmentID  int64
	NewMonth       string
	NewAmountCents int64
	NewStatus      string
}

// CalculateAnticipation move as parcelas selecionadas para `targetMonth` e aplica
// opcionalmente um desconto total (distribuído proporcionalmente entre as parcelas).
func CalculateAnticipation(selected []Installment, targetMonth string, totalDiscountCents int64) ([]AnticipatedUpdate, error) {
	if len(selected) == 0 {
		return nil, fmt.Errorf("no installments selected for anticipation")
	}
	if _, _, err := ParseYearMonth(targetMonth); err != nil {
		return nil, err
	}
	if totalDiscountCents < 0 {
		return nil, fmt.Errorf("discount cannot be negative")
	}

	var sum int64
	for _, inst := range selected {
		if inst.Status == "paid" || inst.Status == "refunded" {
			return nil, fmt.Errorf("installment %d cannot be anticipated (status=%s)", inst.ID, inst.Status)
		}
		sum += inst.AmountCents
	}
	if totalDiscountCents > sum && sum > 0 {
		return nil, fmt.Errorf("discount (%d) exceeds selected total (%d)", totalDiscountCents, sum)
	}

	updates := make([]AnticipatedUpdate, len(selected))
	remainingDiscount := totalDiscountCents

	for i, inst := range selected {
		var share int64
		if totalDiscountCents > 0 && sum > 0 {
			if i == len(selected)-1 {
				share = remainingDiscount
			} else {
				share = (totalDiscountCents * inst.AmountCents) / sum
				remainingDiscount -= share
			}
		}

		updates[i] = AnticipatedUpdate{
			InstallmentID:  inst.ID,
			NewMonth:       targetMonth,
			NewAmountCents: inst.AmountCents - share,
			NewStatus:      "anticipated",
		}
	}

	return updates, nil
}
