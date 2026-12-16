# CardPulse — Controle Pessoal de Cartão de Crédito

Aplicativo web local para controle de gastos, ciclos de fatura, parcelamentos futuros e categorização automática a partir de extratos de cartão de crédito (**Bradesco**, **Itaú**, **Nubank**, **Inter**, etc.).

## Stack

- **Backend**: Go (`1.26`), `chi`, **SQLite embarcado em Go puro** (`modernc.org/sqlite`, zero dependência de CGO ou Docker), valores monetários em centavos (`int64`).
- **Frontend**: TypeScript + React 19 + Vite + Tailwind CSS v4 + TanStack Query + Recharts.

## Funcionalidades (Fase 1)

- **Gestão de múltiplos cartões**: dia de fechamento, vencimento, limite e cálculo automático do **melhor dia de compra**.
- **Motor de ciclos e parcelamento**: alocação automática na fatura correta, geração de `N` parcelas futuras, **antecipação de parcelas** (com desconto opcional), edição de valor e estorno.
- **Limite real vs. comprometido**: limite livre descontando faturas em aberto e todas as parcelas futuras já assumidas.
- **Projeção de faturas futuras**: visão em gráfico empilhado para **3, 6 e 12 meses**.
- **Categorização, tags livres e regras automáticas**: categorias fixas editáveis, tags livres (`#viagem-sp`, `#reembolsavel`), criação rápida de regras por estabelecimento e aplicação em lote.
- **Importador multi-formato**:
  - `CSV` (UTF-8 e Windows-1252, delimitador `;` ou `,`, perfis Bradesco/Itaú/Nubank)
  - `OFX` (SGML 1.x e XML 2.x com `FITID`)
  - `XLSX` e `XLS` (BIFF8 nativo + HTML disfarçado de `.xls` exportado por bancos)
  - `PDF` (extração em Go puro com suporte a PDF protegido por senha/CPF)
  - Preview editável antes de salvar, detecção de duplicidade por *fingerprint*, projeção opcional de parcelas restantes (`04/10` → `05/10..10/10`) e botão **Desfazer Lote**.

## Como rodar em desenvolvimento

### Opção 1 — Script único (Windows PowerShell)
```powershell
.\scripts\dev.ps1
```

### Opção 2 — Dois terminais separados
Terminal 1 (Backend Go — `http://localhost:8080`, SQLite em `backend/data/cardpulse.db`):
```powershell
cd backend
go run ./cmd/server
```

Terminal 2 (Frontend React — `http://localhost:5173`):
```powershell
cd frontend
npm run dev
```

## Testes e Build

```powershell
# Backend (testes unitários de domínio, parsers e integração HTTP+SQLite)
cd backend
go test ./... -v

# Frontend (checagem TypeScript + build Vite)
cd frontend
npm run build
```
