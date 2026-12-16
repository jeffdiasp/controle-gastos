-- Cartões de crédito
CREATE TABLE IF NOT EXISTS cards (
    id                 INTEGER PRIMARY KEY AUTOINCREMENT,
    name               TEXT    NOT NULL,
    institution        TEXT    NOT NULL,
    last_four          TEXT    NOT NULL DEFAULT '',
    brand              TEXT    NOT NULL DEFAULT '',
    credit_limit_cents INTEGER NOT NULL CHECK (credit_limit_cents >= 0),
    closing_day        INTEGER NOT NULL CHECK (closing_day BETWEEN 1 AND 31),
    due_day            INTEGER NOT NULL CHECK (due_day BETWEEN 1 AND 31),
    color              TEXT    NOT NULL DEFAULT '#2563eb',
    is_active          INTEGER NOT NULL DEFAULT 1,
    created_at         TEXT    NOT NULL,
    updated_at         TEXT    NOT NULL
);

-- Categorias fixas editáveis
CREATE TABLE IF NOT EXISTS categories (
    id         INTEGER PRIMARY KEY AUTOINCREMENT,
    name       TEXT    NOT NULL UNIQUE,
    color      TEXT    NOT NULL,
    icon       TEXT    NOT NULL,
    is_system  INTEGER NOT NULL DEFAULT 0,
    created_at TEXT    NOT NULL
);

-- Tags livres (#viagem-sp, #reembolsavel, etc.)
CREATE TABLE IF NOT EXISTS tags (
    id         INTEGER PRIMARY KEY AUTOINCREMENT,
    name       TEXT    NOT NULL UNIQUE,
    color      TEXT    NOT NULL DEFAULT '#64748b',
    created_at TEXT    NOT NULL
);

-- Metadados de faturas por cartão e competência (YYYY-MM do vencimento)
CREATE TABLE IF NOT EXISTS statements (
    id                INTEGER PRIMARY KEY AUTOINCREMENT,
    card_id           INTEGER NOT NULL REFERENCES cards(id) ON DELETE CASCADE,
    statement_month   TEXT    NOT NULL,
    closing_date      TEXT    NOT NULL,
    due_date          TEXT    NOT NULL,
    status            TEXT    NOT NULL DEFAULT 'open',
    paid_amount_cents INTEGER NOT NULL DEFAULT 0,
    paid_at           TEXT,
    UNIQUE(card_id, statement_month)
);

-- Histórico de lotes importados (permite auditoria e undo completo)
CREATE TABLE IF NOT EXISTS import_batches (
    id                 INTEGER PRIMARY KEY AUTOINCREMENT,
    card_id            INTEGER NOT NULL REFERENCES cards(id) ON DELETE CASCADE,
    filename           TEXT    NOT NULL,
    file_format        TEXT    NOT NULL,
    bank_profile       TEXT    NOT NULL,
    statement_month    TEXT    NOT NULL DEFAULT '',
    total_rows         INTEGER NOT NULL,
    imported_rows      INTEGER NOT NULL,
    skipped_duplicates INTEGER NOT NULL,
    created_at         TEXT    NOT NULL
);

-- Fato gerador da compra / lançamento pai
CREATE TABLE IF NOT EXISTS transactions (
    id                  INTEGER PRIMARY KEY AUTOINCREMENT,
    card_id             INTEGER NOT NULL REFERENCES cards(id) ON DELETE CASCADE,
    import_batch_id     INTEGER REFERENCES import_batches(id) ON DELETE CASCADE,
    description         TEXT    NOT NULL,
    raw_description     TEXT    NOT NULL DEFAULT '',
    merchant_normalized TEXT    NOT NULL DEFAULT '',
    purchase_date       TEXT    NOT NULL,
    total_amount_cents  INTEGER NOT NULL,
    installment_count   INTEGER NOT NULL DEFAULT 1 CHECK (installment_count >= 1),
    kind                TEXT    NOT NULL DEFAULT 'purchase',
    category_id         INTEGER REFERENCES categories(id) ON DELETE SET NULL,
    notes               TEXT    NOT NULL DEFAULT '',
    fingerprint         TEXT    NOT NULL DEFAULT '',
    created_at          TEXT    NOT NULL,
    updated_at          TEXT    NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_transactions_card_date
    ON transactions(card_id, purchase_date);
CREATE INDEX IF NOT EXISTS idx_transactions_fingerprint
    ON transactions(card_id, fingerprint) WHERE fingerprint != '';

-- Parcelas alocadas em cada fatura (1 linha mesmo para compra à vista)
CREATE TABLE IF NOT EXISTS installments (
    id                       INTEGER PRIMARY KEY AUTOINCREMENT,
    transaction_id           INTEGER NOT NULL REFERENCES transactions(id) ON DELETE CASCADE,
    card_id                  INTEGER NOT NULL REFERENCES cards(id) ON DELETE CASCADE,
    statement_month          TEXT    NOT NULL,
    original_statement_month TEXT    NOT NULL,
    installment_number       INTEGER NOT NULL,
    installment_total        INTEGER NOT NULL,
    amount_cents             INTEGER NOT NULL,
    status                   TEXT    NOT NULL DEFAULT 'open',
    notes                    TEXT    NOT NULL DEFAULT '',
    created_at               TEXT    NOT NULL,
    updated_at               TEXT    NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_installments_card_month
    ON installments(card_id, statement_month);
CREATE INDEX IF NOT EXISTS idx_installments_month_status
    ON installments(statement_month, status);
CREATE INDEX IF NOT EXISTS idx_installments_tx
    ON installments(transaction_id);

-- Relacionamento N:N Transação <-> Tags
CREATE TABLE IF NOT EXISTS transaction_tags (
    transaction_id INTEGER NOT NULL REFERENCES transactions(id) ON DELETE CASCADE,
    tag_id         INTEGER NOT NULL REFERENCES tags(id) ON DELETE CASCADE,
    PRIMARY KEY (transaction_id, tag_id)
);

-- Regras automáticas de categorização
CREATE TABLE IF NOT EXISTS categorization_rules (
    id                INTEGER PRIMARY KEY AUTOINCREMENT,
    name              TEXT    NOT NULL,
    pattern           TEXT    NOT NULL,
    match_type        TEXT    NOT NULL DEFAULT 'contains',
    category_id       INTEGER NOT NULL REFERENCES categories(id) ON DELETE CASCADE,
    default_tags_json TEXT    NOT NULL DEFAULT '[]',
    priority          INTEGER NOT NULL DEFAULT 100,
    is_active         INTEGER NOT NULL DEFAULT 1,
    created_at        TEXT    NOT NULL
);
