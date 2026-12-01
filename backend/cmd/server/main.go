package main

import (
	"context"
	"errors"
	"log/slog"
	"net/http"
	"os"
	"os/signal"
	"syscall"
	"time"

	"github.com/jackc/pgx/v5/pgxpool"

	"github.com/Jeetjyoti-Deka/chat-app/backend/internal/config"
	"github.com/Jeetjyoti-Deka/chat-app/backend/internal/cors"
	"github.com/Jeetjyoti-Deka/chat-app/backend/internal/handler"
	"github.com/Jeetjyoti-Deka/chat-app/backend/internal/messaging"
	"github.com/Jeetjyoti-Deka/chat-app/backend/internal/realtime"
	"github.com/Jeetjyoti-Deka/chat-app/backend/internal/store"
)

func main() {
	log := slog.New(slog.NewJSONHandler(os.Stdout, nil))
	if err := run(log); err != nil {
		log.Error("server exited", "err", err)
		os.Exit(1)
	}
}

func run(log *slog.Logger) error {
	// Cancelled on SIGINT/SIGTERM (ECS sends SIGTERM before stopping a task).
	ctx, stop := signal.NotifyContext(context.Background(), os.Interrupt, syscall.SIGTERM)
	defer stop()

	cfg, err := config.Load()
	if err != nil {
		return err
	}

	pool, err := pgxpool.New(ctx, cfg.DatabaseURL)
	if err != nil {
		return err
	}
	defer pool.Close()
	if err := pool.Ping(ctx); err != nil {
		return err
	}

	repo := store.New(pool)
	msgService := messaging.NewService(pool, repo)

	hub := realtime.New(msgService, log)
	hnd := handler.New(repo, log, pool, &cfg, hub)

	mux := http.NewServeMux()
	mux.HandleFunc("GET /healthz", func(w http.ResponseWriter, r *http.Request) {
		w.WriteHeader(http.StatusOK)
	})
	// TODO(jeet): register auth, users, rooms, messages and /ws handlers here.
	mux.Handle("GET /rooms", hnd.AuthMiddleware(http.HandlerFunc(hnd.GetRooms)))
	mux.Handle("POST /room/{other_user_id}", hnd.AuthMiddleware(http.HandlerFunc(hnd.CreateRoom)))
	mux.HandleFunc("POST /login", hnd.Login)
	mux.HandleFunc("POST /signup", hnd.Signup)
	mux.Handle("DELETE /logout", hnd.AuthMiddleware(http.HandlerFunc(hnd.Logout)))
	mux.Handle("GET /ws", hnd.AuthMiddleware(http.HandlerFunc(hnd.UpgradeWS)))
	mux.Handle("GET /rooms/{room_id}/messages", hnd.AuthMiddleware(http.HandlerFunc(hnd.GetMessages)))
	mux.Handle("POST /rooms/{room_id}/read", hnd.AuthMiddleware(http.HandlerFunc(hnd.MarkRoomRead)))
	mux.Handle("GET /users/me", hnd.AuthMiddleware(http.HandlerFunc(hnd.GetMe)))
	mux.Handle("GET /users/search", hnd.AuthMiddleware(http.HandlerFunc(hnd.SearchUsers)))

	srv := &http.Server{
		Addr:              cfg.ListenAddr,
		Handler:           cors.Middleware(cfg.AllowedOrigins, mux),
		ReadHeaderTimeout: 5 * time.Second,
		IdleTimeout:       60 * time.Second,
		// No ReadTimeout/WriteTimeout: they would also apply to hijacked WebSocket
		// connections. Per-request and per-connection deadlines are set in handlers.
	}

	errCh := make(chan error, 1)
	go func() {
		log.Info("listening", "addr", cfg.ListenAddr)
		errCh <- srv.ListenAndServe()
	}()

	select {
	case err := <-errCh:
		return err
	case <-ctx.Done():
	}

	// Shutdown stops accepting and waits for in-flight HTTP requests. It does NOT
	// close hijacked WebSocket connections; draining those is Phase 6.
	log.Info("shutting down")
	shutdownCtx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
	defer cancel()
	if err := srv.Shutdown(shutdownCtx); err != nil && !errors.Is(err, http.ErrServerClosed) {
		return err
	}
	return nil
}
