-include .env
export

.PHONY: db-up db-down migrate-up migrate-down sqlc run test lint

db-up:
	docker compose up -d --wait postgres

db-down:
	docker compose down

migrate-up:
	migrate -path migrations -database "$(DATABASE_URL)" up

migrate-down:
	migrate -path migrations -database "$(DATABASE_URL)" down 1

sqlc:
	sqlc generate

run:
	go run ./cmd/server

test:
	go test -race ./...

lint:
	gofmt -l -w .
	go vet ./...
	staticcheck ./...
