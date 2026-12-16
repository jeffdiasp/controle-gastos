import { useState } from 'react'
import { NavLink, Outlet } from 'react-router-dom'
import {
  CreditCard,
  FileSpreadsheet,
  LayoutDashboard,
  ListFilter,
  Plus,
  ReceiptText,
  SlidersHorizontal,
  WalletCards,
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

  return (
    <div className="min-h-screen flex flex-col lg:flex-row bg-slate-950 text-slate-100">
      <aside className="w-full lg:w-64 shrink-0 border-b lg:border-b-0 lg:border-r border-slate-800/80 bg-slate-900/60 flex flex-col">
        <div className="flex items-center justify-between px-5 py-4 border-b border-slate-800/80">
          <div className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-indigo-600 shadow-lg shadow-indigo-600/30">
              <WalletCards className="h-5 w-5 text-white" />
            </div>
            <div>
              <div className="text-base font-bold tracking-tight text-white">CardPulse</div>
              <div className="text-[11px] text-slate-400">Cartões & Faturas</div>
            </div>
          </div>
        </div>

        <div className="p-4">
          <button
            onClick={() => setNewTxOpen(true)}
            className="w-full flex items-center justify-center gap-2 rounded-xl bg-indigo-600 px-4 py-2.5 text-sm font-medium text-white shadow-lg shadow-indigo-600/20 hover:bg-indigo-500 transition cursor-pointer"
          >
            <Plus className="h-4 w-4" />
            Novo Lançamento
          </button>
        </div>

        <nav className="flex-1 px-3 pb-4 flex lg:flex-col gap-1 overflow-x-auto">
          {NAV_ITEMS.map(({ to, label, icon: Icon, end }) => (
            <NavLink
              key={to}
              to={to}
              end={end}
              className={({ isActive }) =>
                `flex items-center gap-3 rounded-xl px-3.5 py-2.5 text-sm font-medium whitespace-nowrap transition ${
                  isActive
                    ? 'bg-indigo-500/15 text-indigo-300 border border-indigo-500/30'
                    : 'text-slate-400 hover:bg-slate-800/70 hover:text-slate-100 border border-transparent'
                }`
              }
            >
              <Icon className="h-4 w-4 shrink-0" />
              {label}
            </NavLink>
          ))}
        </nav>

        <div className="hidden lg:block border-t border-slate-800/80 px-5 py-3 text-[11px] text-slate-500">
          SQLite Local · Dados 100% no seu PC
        </div>
      </aside>

      <main className="flex-1 min-w-0 p-4 sm:p-6 lg:p-8 max-w-7xl mx-auto w-full">
        <Outlet />
      </main>

      <NewTransactionModal open={newTxOpen} onClose={() => setNewTxOpen(false)} />
    </div>
  )
}
