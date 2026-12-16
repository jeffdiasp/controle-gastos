package config

import (
	"os"
	"path/filepath"
)

type Config struct {
	Port           string
	DBPath         string
	AllowedOrigins []string
}

func Load() Config {
	port := os.Getenv("PORT")
	if port == "" {
		port = "8080"
	}

	dbPath := os.Getenv("DB_PATH")
	if dbPath == "" {
		dbPath = filepath.Join("data", "cardpulse.db")
	}

	return Config{
		Port:   port,
		DBPath: dbPath,
		AllowedOrigins: []string{
			"http://localhost:5173",
			"http://127.0.0.1:5173",
			"http://localhost:4173",
			"http://127.0.0.1:4173",
			"http://localhost:8080",
		},
	}
}
