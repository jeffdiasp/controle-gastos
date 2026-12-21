package domain

import (
	"crypto/sha256"
	"encoding/hex"
	"fmt"
	"regexp"
	"sort"
	"strconv"
	"strings"
	"unicode"

	"golang.org/x/text/runes"
	"golang.org/x/text/transform"
	"golang.org/x/text/unicode/norm"
)

var (
	reInstallmentExplicit = regexp.MustCompile(`(?i)\b(?:parc(?:ela)?\.?\s*)?(\d{1,2})\s*(?:/|de)\s*(\d{1,2})\b`)
	// Faturas de largura fixa (ex: Bradesco) frequentemente colam a parcela ao nome truncado:
	// "GRUPO CASAS BAHIA SA07/10", "HD AUTOMOTIVE OFICIN03/06", "APP *UPALPHA01/03".
	reInstallmentGlued = regexp.MustCompile(`([A-Za-zÀ-ÿ])(\d{2})/(\d{2})(?:\s|$)`)
	reMultiSpaces      = regexp.MustCompile(`\s+`)
	reNonAlnumSpace    = regexp.MustCompile(`[^A-Z0-9\s]`)
)

// InstallmentHint representa o resultado da extração de parcela de uma descrição bancária.
type InstallmentHint struct {
	Current      int
	Total        int
	Found        bool
	CleanSummary string
}

// ExtractInstallmentInfo extrai informações de parcelamento de descrições de faturas
// brasileiras (ex: "AMAZON BR 04/10", "LOJA XYZ PARC 2/6", "MERCADOLIVRE PARCELA 03 DE 12",
// "GRUPO CASAS BAHIA SA07/10").
func ExtractInstallmentInfo(raw string) InstallmentHint {
	trimmed := strings.TrimSpace(raw)
	matches := reInstallmentExplicit.FindAllStringSubmatchIndex(trimmed, -1)

	// Analisa do último match para o primeiro, evitando falsos positivos com datas no início.
	for i := len(matches) - 1; i >= 0; i-- {
		m := matches[i]
		curStr := trimmed[m[2]:m[3]]
		totStr := trimmed[m[4]:m[5]]
		cur, err1 := strconv.Atoi(curStr)
		tot, err2 := strconv.Atoi(totStr)
		if err1 != nil || err2 != nil {
			continue
		}
		// Parcelas válidas: total entre 2 e 48, atual entre 1 e total.
		if tot >= 2 && tot <= 48 && cur >= 1 && cur <= tot {
			clean := strings.TrimSpace(trimmed[:m[0]] + " " + trimmed[m[1]:])
			clean = strings.Trim(clean, " -–—|")
			clean = reMultiSpaces.ReplaceAllString(clean, " ")
			if clean == "" {
				clean = trimmed
			}
			return InstallmentHint{
				Current:      cur,
				Total:        tot,
				Found:        true,
				CleanSummary: clean,
			}
		}
	}

	// Fallback para parcelas coladas diretamente ao final de uma palavra (ex: "SA07/10", "OFICIN03/06").
	gluedMatches := reInstallmentGlued.FindAllStringSubmatchIndex(trimmed, -1)
	for i := len(gluedMatches) - 1; i >= 0; i-- {
		m := gluedMatches[i]
		curStr := trimmed[m[4]:m[5]]
		totStr := trimmed[m[6]:m[7]]
		cur, err1 := strconv.Atoi(curStr)
		tot, err2 := strconv.Atoi(totStr)
		if err1 != nil || err2 != nil {
			continue
		}
		if tot >= 2 && tot <= 48 && cur >= 1 && cur <= tot {
			// Preserva a letra imediatamente anterior (grupo 1: m[2]:m[3]) e remove apenas "XX/YY".
			clean := strings.TrimSpace(trimmed[:m[3]] + " " + trimmed[m[7]:])
			clean = strings.Trim(clean, " -–—|")
			clean = reMultiSpaces.ReplaceAllString(clean, " ")
			if clean == "" {
				clean = trimmed
			}
			return InstallmentHint{
				Current:      cur,
				Total:        tot,
				Found:        true,
				CleanSummary: clean,
			}
		}
	}

	return InstallmentHint{Current: 1, Total: 1, Found: false, CleanSummary: trimmed}
}

// RemoveAccents remove acentos e diacríticos de texto Unicode.
func RemoveAccents(s string) string {
	t := transform.Chain(norm.NFD, runes.Remove(runes.In(unicode.Mn)), norm.NFC)
	res, _, err := transform.String(t, s)
	if err != nil {
		return s
	}
	return res
}

// NormalizeMerchant normaliza o nome do estabelecimento para comparação em regras e deduplicação.
func NormalizeMerchant(raw string) string {
	hint := ExtractInstallmentInfo(raw)
	clean := RemoveAccents(strings.ToUpper(strings.TrimSpace(hint.CleanSummary)))
	clean = reNonAlnumSpace.ReplaceAllString(clean, " ")
	clean = reMultiSpaces.ReplaceAllString(clean, " ")
	return strings.TrimSpace(clean)
}

// NormalizeTag normaliza tags livres (remove '#', lowercase, espaços -> hífen).
func NormalizeTag(raw string) string {
	s := strings.TrimSpace(strings.ToLower(raw))
	s = strings.TrimPrefix(s, "#")
	s = RemoveAccents(s)
	s = reMultiSpaces.ReplaceAllString(s, "-")
	return strings.Trim(s, "-")
}

// BuildFingerprint gera um hash determinístico para detecção de duplicidade na importação.
// `occurrenceSeq` (1, 2, ...) diferencia duas compras legítimas idênticas no mesmo dia dentro
// do mesmo extrato, ao mesmo tempo que bloqueia re-importar o mesmo extrato.
func BuildFingerprint(cardID int64, purchaseDate string, amountCents int64, merchantNormalized string, instCurrent, instTotal, occurrenceSeq int, externalID string) string {
	var payload string
	if strings.TrimSpace(externalID) != "" {
		payload = fmt.Sprintf("fitid|%d|%s|%d", cardID, strings.TrimSpace(externalID), amountCents)
	} else {
		payload = fmt.Sprintf(
			"tx|%d|%s|%d|%s|%d/%d|#%d",
			cardID,
			strings.TrimSpace(purchaseDate),
			amountCents,
			strings.TrimSpace(merchantNormalized),
			instCurrent,
			instTotal,
			occurrenceSeq,
		)
	}
	sum := sha256.Sum256([]byte(payload))
	return hex.EncodeToString(sum[:])
}

// MatchRuleResult devolve a categoria e tags sugeridas pela regra vencedora.
type MatchRuleResult struct {
	Matched     bool
	RuleID      int64
	CategoryID  int64
	DefaultTags []string
}

// MatchCategorizationRule avalia as regras ativas por ordem de prioridade crescente
// (menor priority = mais prioritário) contra a descrição normalizada e bruta.
func MatchCategorizationRule(description, merchantNormalized string, rules []CategorizationRule) MatchRuleResult {
	sorted := make([]CategorizationRule, 0, len(rules))
	for _, r := range rules {
		if r.IsActive {
			sorted = append(sorted, r)
		}
	}
	sort.Slice(sorted, func(i, j int) bool {
		if sorted[i].Priority != sorted[j].Priority {
			return sorted[i].Priority < sorted[j].Priority
		}
		return sorted[i].ID < sorted[j].ID
	})

	normDesc := RemoveAccents(strings.ToUpper(strings.TrimSpace(description)))
	if merchantNormalized == "" {
		merchantNormalized = NormalizeMerchant(description)
	}

	for _, r := range sorted {
		patNorm := RemoveAccents(strings.ToUpper(strings.TrimSpace(r.Pattern)))
		if patNorm == "" {
			continue
		}

		matched := false
		switch strings.ToLower(r.MatchType) {
		case "exact":
			matched = merchantNormalized == patNorm || normDesc == patNorm
		case "regex":
			if re, err := regexp.Compile("(?i)" + r.Pattern); err == nil {
				matched = re.MatchString(description) || re.MatchString(merchantNormalized)
			}
		default: // "contains"
			matched = strings.Contains(merchantNormalized, patNorm) || strings.Contains(normDesc, patNorm)
		}

		if matched {
			return MatchRuleResult{
				Matched:     true,
				RuleID:      r.ID,
				CategoryID:  r.CategoryID,
				DefaultTags: r.DefaultTags,
			}
		}
	}

	return MatchRuleResult{Matched: false}
}
