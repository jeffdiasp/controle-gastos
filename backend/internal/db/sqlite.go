package db

import (
	"database/sql"
	"embed"
	"fmt"
	"io/fs"
	"os"
	"path/filepath"
	"sort"
	"strings"
	"time"

	_ "modernc.org/sqlite"
)

//go:embed migrations/*.sql
var migrationsFS embed.FS

type defaultCategory struct {
	Name  string
	Color string
	Icon  string
}

var defaultCategories = []defaultCategory{
	{Name: "Alimentação", Color: "#f97316", Icon: "utensils"},
	{Name: "Delivery", Color: "#ef4444", Icon: "bike"},
	{Name: "Mercado", Color: "#10b981", Icon: "shopping-cart"},
	{Name: "Transporte", Color: "#3b82f6", Icon: "car"},
	{Name: "Combustível", Color: "#6366f1", Icon: "fuel"},
	{Name: "Moradia", Color: "#8b5cf6", Icon: "home"},
	{Name: "Saúde", Color: "#ec4899", Icon: "heart-pulse"},
	{Name: "Lazer", Color: "#eab308", Icon: "gamepad-2"},
	{Name: "Assinaturas", Color: "#06b6d4", Icon: "repeat"},
	{Name: "Compras", Color: "#a855f7", Icon: "shopping-bag"},
	{Name: "Educação", Color: "#14b8a6", Icon: "graduation-cap"},
	{Name: "Viagem", Color: "#0ea5e9", Icon: "plane"},
	{Name: "Serviços e Taxas", Color: "#64748b", Icon: "receipt"},
	{Name: "Outros", Color: "#94a3b8", Icon: "tag"},
}

// Open inicializa uma conexão SQLite com WAL e foreign keys habilitadas,
// aplica todas as migrations pendentes e faz o seed das categorias padrão.
func Open(dbPath string) (*sql.DB, error) {
	if dbPath != ":memory:" && !strings.HasPrefix(dbPath, "file:") {
		dir := filepath.Dir(dbPath)
		if dir != "" && dir != "." {
			if err := os.MkdirAll(dir, 0o755); err != nil {
				return nil, fmt.Errorf("create db directory: %w", err)
			}
		}
	}

	dsn := dbPath
	if !strings.Contains(dsn, "?") {
		dsn += "?_pragma=foreign_keys(1)&_pragma=busy_timeout(5000)"
	}

	conn, err := sql.Open("sqlite", dsn)
	if err != nil {
		return nil, fmt.Errorf("open sqlite: %w", err)
	}

	// SQLite trabalha melhor com 1 conexão para escrita sem contenção de locks.
	conn.SetMaxOpenConns(1)
	conn.SetMaxIdleConns(1)

	if err := conn.Ping(); err != nil {
		_ = conn.Close()
		return nil, fmt.Errorf("ping sqlite: %w", err)
	}

	pragmas := []string{
		"PRAGMA foreign_keys = ON;",
		"PRAGMA busy_timeout = 5000;",
	}
	if dbPath != ":memory:" {
		pragmas = append(pragmas, "PRAGMA journal_mode = WAL;")
	}
	for _, p := range pragmas {
		if _, err := conn.Exec(p); err != nil {
			_ = conn.Close()
			return nil, fmt.Errorf("exec pragma %q: %w", p, err)
		}
	}

	if err := runMigrations(conn); err != nil {
		_ = conn.Close()
		return nil, err
	}

	if err := seedDefaultCategories(conn); err != nil {
		_ = conn.Close()
		return nil, err
	}

	return conn, nil
}

func runMigrations(conn *sql.DB) error {
	_, err := conn.Exec(`
		CREATE TABLE IF NOT EXISTS schema_migrations (
			version    TEXT PRIMARY KEY,
			applied_at TEXT NOT NULL
		);
	`)
	if err != nil {
		return fmt.Errorf("create schema_migrations: %w", err)
	}

	entries, err := fs.ReadDir(migrationsFS, "migrations")
	if err != nil {
		return fmt.Errorf("read migrations dir: %w", err)
	}

	var names []string
	for _, e := range entries {
		if !e.IsDir() && strings.HasSuffix(e.Name(), ".sql") {
			names = append(names, e.Name())
		}
	}
	sort.Strings(names)

	for _, name := range names {
		var exists int
		if err := conn.QueryRow(`SELECT COUNT(1) FROM schema_migrations WHERE version = ?`, name).Scan(&exists); err != nil {
			return fmt.Errorf("check migration %s: %w", name, err)
		}
		if exists > 0 {
			continue
		}

		content, err := migrationsFS.ReadFile("migrations/" + name)
		if err != nil {
			return fmt.Errorf("read migration %s: %w", name, err)
		}

		tx, err := conn.Begin()
		if err != nil {
			return fmt.Errorf("begin migration %s: %w", name, err)
		}

		if _, err := tx.Exec(string(content)); err != nil {
			_ = tx.Rollback()
			return fmt.Errorf("exec migration %s: %w", name, err)
		}

		if _, err := tx.Exec(`INSERT INTO schema_migrations (version, applied_at) VALUES (?, ?)`, name, time.Now().UTC().Format(time.RFC3339)); err != nil {
			_ = tx.Rollback()
			return fmt.Errorf("record migration %s: %w", name, err)
		}

		if err := tx.Commit(); err != nil {
			return fmt.Errorf("commit migration %s: %w", name, err)
		}
	}

	return nil
}

func seedDefaultCategories(conn *sql.DB) error {
	var count int
	if err := conn.QueryRow(`SELECT COUNT(1) FROM categories`).Scan(&count); err != nil {
		return fmt.Errorf("count categories: %w", err)
	}
	if count > 0 {
		return nil
	}

	now := time.Now().UTC().Format(time.RFC3339)
	tx, err := conn.Begin()
	if err != nil {
		return err
	}
	for _, c := range defaultCategories {
		if _, err := tx.Exec(
			`INSERT OR IGNORE INTO categories (name, color, icon, is_system, created_at) VALUES (?, ?, ?, 1, ?)`,
			c.Name, c.Color, c.Icon, now,
		); err != nil {
			_ = tx.Rollback()
			return fmt.Errorf("seed category %s: %w", c.Name, err)
		}
	}
	return tx.Commit()
}
