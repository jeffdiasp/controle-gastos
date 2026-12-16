import { BrowserRouter, Route, Routes } from 'react-router-dom'
import { Layout } from './components/Layout'
import { DashboardPage } from './pages/DashboardPage'
import { StatementsPage } from './pages/StatementsPage'
import { TransactionsPage } from './pages/TransactionsPage'
import { ImportPage } from './pages/ImportPage'
import { CardsPage } from './pages/CardsPage'
import { CategoriesRulesPage } from './pages/CategoriesRulesPage'

export function App() {
  return (
    <BrowserRouter>
      <Routes>
        <Route element={<Layout />}>
          <Route path="/" element={<DashboardPage />} />
          <Route path="/statements" element={<StatementsPage />} />
          <Route path="/transactions" element={<TransactionsPage />} />
          <Route path="/import" element={<ImportPage />} />
          <Route path="/cards" element={<CardsPage />} />
          <Route path="/rules" element={<CategoriesRulesPage />} />
        </Route>
      </Routes>
    </BrowserRouter>
  )
}
