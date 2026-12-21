import { useEffect, useState } from 'react'
import { NavLink, Outlet, useLocation } from 'react-router-dom'
import {
  Activity,
  CreditCard,
  FileSpreadsheet,
  LayoutDashboard,
  ListFilter,
  Menu,
  Plus,
  ReceiptText,
  SlidersHorizontal,
  X,
} from 'lucide-react'
import { NewTransactionModal } from './NewTransactionModal'

const NAV_ITEMS = [
  { to: '/', label: 'Dashboard', icon: LayoutDashboard, end: true },
  { to: '/statements', label: 'Faturas', icon: ReceiptText },
  { to: '/transactions', label: 'Lançamentos', icon: ListFilter },
  { to: '/import', label: 'Importar Extrato', icon: FileSpreadsheet },
  { to: '/cards', label: 'Cartões', icon: CreditCard },
  { to: '/rules', label: 'Categorias & Regras', icon: SlidersHorizontal },
]

export function Layout() {
  const [newTxOpen, setNewTxOpen] = useState(false)
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false)
  const location = useLocation()

  useEffect(() => {
    setMobileMenuOpen(false)
  }, [location.pathname, location.search])

  return (
    <div className="min-h-screen flex flex-col lg:flex-row bg-[#0B0C0E] text-[#F4F5F7]">
      {/* Mobile compact header (< lg) */}
      <header className="lg:hidden sticky top-0 z-30 flex items-center justify-between gap-2 h-14 px-4 border-b border-[#242830] bg-[#0E1013]">
        <div className="flex items-center gap-2.5 min-w-0">
          <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-emerald-500/35 bg-emerald-500/12 text-emerald-400">
            <Activity className="h-4 w-4" />
          </div>
          <span className="font-display text-sm font-bold tracking-tight text-[#F4F5F7] truncate">
            CardPulse
          </span>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setNewTxOpen(true)}
            className="inline-flex items-center gap-1.5 rounded-lg bg-[#10B981] px-3 py-1.5 text-xs font-semibold text-[#04130D] hover:bg-[#059669] transition cursor-pointer whitespace-nowrap"
          >
            <Plus className="h-3.5 w-3.5 stroke-[2.5]" />
            Novo
          </button>
          <button
            type="button"
            onClick={() => setMobileMenuOpen((v) => !v)}
            aria-label={mobileMenuOpen ? 'Fechar menu' : 'Abrir menu de navegação'}
            aria-expanded={mobileMenuOpen}
            className="h-9 w-9 inline-flex items-center justify-center rounded-lg border border-[#242830] bg-[#121417] text-[#9CA3AF] hover:text-[#F4F5F7] transition cursor-pointer"
          >
            {mobileMenuOpen ? <X className="h-4 w-4" /> : <Menu className="h-4 w-4" />}
          </button>
        </div>
      </header>

      {/* Mobile collapsible navigation drawer */}
      {mobileMenuOpen && (
        <nav
          aria-label="Navegação principal"
          className="lg:hidden border-b border-[#242830] bg-[#0E1013] px-3 py-3 space-y-1"
        >
          {NAV_ITEMS.map(({ to, label, icon: Icon, end }) => (
            <NavLink
              key={to}
              to={to}
              end={end}
              className={({ isActive }) =>
                `relative flex items-center gap-3 rounded-lg px-3 py-2.5 text-sm font-medium transition ${
                  isActive
                    ? 'bg-[#181B20] text-[#F4F5F7]'
                    : 'text-[#9CA3AF] hover:bg-[#14171C] hover:text-[#F4F5F7]'
                }`
              }
            >
              {({ isActive }) => (
                <>
                  {isActive && (
                    <span className="absolute left-0 top-1.5 bottom-1.5 w-0.5 rounded-full bg-[#10B981]" />
                  )}
                  <Icon className={`h-4 w-4 shrink-0 ${isActive ? 'text-[#34D399]' : 'text-[#7C8492]'}`} />
                  {label}
                </>
              )}
            </NavLink>
          ))}
        </nav>
      )}

      {/* Desktop fixed sidebar (lg+) */}
      <aside className="hidden lg:flex w-60 shrink-0 border-r border-[#242830] bg-[#0E1013] flex-col sticky top-0 h-screen">
        <div className="flex items-center gap-2.5 px-5 py-5">
          <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-emerald-500/35 bg-emerald-500/12 text-emerald-400">
            <Activity className="h-4 w-4" />
          </div>
          <div className="min-w-0">
            <div className="font-display text-[15px] font-bold tracking-tight text-[#F4F5F7] leading-tight">
              CardPulse
            </div>
            <div className="text-[11px] text-[#7C8492] leading-tight mt-0.5">Cartões & Faturas</div>
          </div>
        </div>

        <div className="px-4 pb-4">
          <button
            type="button"
            onClick={() => setNewTxOpen(true)}
            className="w-full flex items-center justify-center gap-2 rounded-lg bg-[#10B981] px-4 py-2.5 text-sm font-semibold text-[#04130D] hover:bg-[#059669] active:scale-[0.98] transition cursor-pointer"
          >
            <Plus className="h-4 w-4 stroke-[2.5]" />
            Novo Lançamento
          </button>
        </div>

        <nav aria-label="Navegação principal" className="flex-1 px-3 space-y-1 overflow-y-auto">
          {NAV_ITEMS.map(({ to, label, icon: Icon, end }) => (
            <NavLink
              key={to}
              to={to}
              end={end}
              className={({ isActive }) =>
                `relative flex items-center gap-3 rounded-lg px-3 py-2 text-[13px] font-medium transition ${
                  isActive
                    ? 'bg-[#181B20] text-[#F4F5F7]'
                    : 'text-[#9CA3AF] hover:bg-[#14171C] hover:text-[#F4F5F7]'
                }`
              }
            >
              {({ isActive }) => (
                <>
                  {isActive && (
                    <span className="absolute left-0 top-1.5 bottom-1.5 w-0.5 rounded-full bg-[#10B981]" />
                  )}
                  <Icon className={`h-4 w-4 shrink-0 ${isActive ? 'text-[#34D399]' : 'text-[#7C8492]'}`} />
                  <span className="truncate">{label}</span>
                </>
              )}
            </NavLink>
          ))}
        </nav>

        <div className="border-t border-[#242830] px-5 py-3.5 text-[11px] text-[#7C8492]">
          SQLite Local · 100% offline
        </div>
      </aside>

      <main className="flex-1 min-w-0 px-4 py-5 sm:px-6 sm:py-6 lg:px-8 lg:py-7 max-w-[1220px] mx-auto w-full">
        <Outlet />
      </main>

      <NewTransactionModal open={newTxOpen} onClose={() => setNewTxOpen(false)} />
    </div>
  )
}
