package main

import (
	"context"
	"log"
	"net/http"
	"os"
	"os/signal"
	"syscall"
	"time"

	"cardpulse/backend/internal/config"
	"cardpulse/backend/internal/db"
	"cardpulse/backend/internal/httpapi"
	"cardpulse/backend/internal/repository"
	"cardpulse/backend/internal/service"
)

func main() {
	cfg := config.Load()

	conn, err := db.Open(cfg.DBPath)
	if err != nil {
		log.Fatalf("failed to open sqlite db: %v", err)
	}
	defer func() { _ = conn.Close() }()

	store := repository.NewStore(conn)
	appSvc := service.NewAppService(store)
	router := httpapi.NewRouter(appSvc, cfg.AllowedOrigins)

	srv := &http.Server{
		Addr:              ":" + cfg.Port,
		Handler:           router,
		ReadHeaderTimeout: 10 * time.Second,
	}

	go func() {
		log.Printf("CardPulse API rodando em http://localhost:%s (SQLite: %s)", cfg.Port, cfg.DBPath)
		if err := srv.ListenAndServe(); err != nil && err != http.ErrServerClosed {
			log.Fatalf("server error: %v", err)
		}
	}()

	quit := make(chan os.Signal, 1)
	signal.Notify(quit, os.Interrupt, syscall.SIGTERM)
	<-quit

	ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
	defer cancel()
	log.Println("Encerrando servidor CardPulse...")
	_ = srv.Shutdown(ctx)
}
