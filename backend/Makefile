-include .env
export

# Integration tests use a separate database so they never wipe dev data.
TEST_DATABASE_URL ?= postgres://chat:chat@localhost:5432/chat_test?sslmode=disable

.PHONY: db-up db-down migrate-up migrate-down test-db sqlc run test lint

db-up:
	docker compose up -d --wait postgres

db-down:
	docker compose down

migrate-up:
	migrate -path migrations -database "$(DATABASE_URL)" up

migrate-down:
	migrate -path migrations -database "$(DATABASE_URL)" down 1

# Create the test database (if missing) and migrate it to the latest schema.
test-db:
	docker compose exec -T postgres psql -U chat -d chat -tc \
		"SELECT 1 FROM pg_database WHERE datname = 'chat_test'" | grep -q 1 || \
		docker compose exec -T postgres createdb -U chat chat_test
	migrate -path migrations -database "$(TEST_DATABASE_URL)" up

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
