const brlFormatter = new Intl.NumberFormat('pt-BR', {
  style: 'currency',
  currency: 'BRL',
})

export function formatBRL(cents: number): string {
  return brlFormatter.format((cents || 0) / 100)
}

export function parseBRLToCents(raw: string): number {
  const cleaned = raw
    .replace(/R\$/g, '')
    .replace(/\s+/g, '')
    .replace(/\./g, '')
    .replace(',', '.')
  const val = Number.parseFloat(cleaned)
  if (Number.isNaN(val)) return 0
  return Math.round(val * 100)
}

const MONTHS_PT = [
  'Jan',
  'Fev',
  'Mar',
  'Abr',
  'Mai',
  'Jun',
  'Jul',
  'Ago',
  'Set',
  'Out',
  'Nov',
  'Dez',
]

export function formatYearMonth(ym: string): string {
  if (!ym || !ym.includes('-')) return ym
  const [y, m] = ym.split('-')
  const idx = Number.parseInt(m, 10) - 1
  if (idx < 0 || idx > 11) return ym
  return `${MONTHS_PT[idx]}/${y}`
}

export function shiftYearMonth(ym: string, delta: number): string {
  const [y, m] = ym.split('-').map((n) => Number.parseInt(n, 10))
  const d = new Date(Date.UTC(y, m - 1 + delta, 1))
  const ny = d.getUTCFullYear()
  const nm = String(d.getUTCMonth() + 1).padStart(2, '0')
  return `${ny}-${nm}`
}

export function currentYearMonth(): string {
  const now = new Date()
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`
}

export function todayISO(): string {
  const now = new Date()
  const y = now.getFullYear()
  const m = String(now.getMonth() + 1).padStart(2, '0')
  const d = String(now.getDate()).padStart(2, '0')
  return `${y}-${m}-${d}`
}

export function formatDateBR(iso: string): string {
  if (!iso || iso.length < 10) return iso
  const [y, m, d] = iso.slice(0, 10).split('-')
  return `${d}/${m}/${y}`
}

export const INSTITUTIONS = [
  { value: 'bradesco', label: 'Bradesco', color: '#dc2626' },
  { value: 'itau', label: 'Itaú', color: '#ea580c' },
  { value: 'nubank', label: 'Nubank', color: '#7c3aed' },
  { value: 'inter', label: 'Banco Inter', color: '#f97316' },
  { value: 'xp', label: 'XP Investimentos', color: '#1e293b' },
  { value: 'other', label: 'Outro', color: '#2563eb' },
]

export function institutionLabel(code: string): string {
  return INSTITUTIONS.find((i) => i.value === code)?.label ?? code
}
