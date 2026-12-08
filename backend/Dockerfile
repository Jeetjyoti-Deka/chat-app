# syntax=docker/dockerfile:1

# Two images from one file (docs/phase-5a-deploy-design.md):
#   docker build --target migrate  ->  the migrate CLI plus this commit's migrations
#   docker build                   ->  the server (the last stage is the default)

# ---- build: compile a static binary ----
# Runs on the build machine's own architecture ($BUILDPLATFORM) and cross-compiles
# for the target ($TARGETARCH), so building the arm64 image for t4g on an amd64
# laptop or CI runner needs no CPU emulation.
FROM --platform=$BUILDPLATFORM golang:1.26 AS build
WORKDIR /src

# Dependencies first: this layer is reused until go.mod/go.sum change.
COPY go.mod go.sum ./
RUN --mount=type=cache,target=/go/pkg/mod go mod download

COPY . .
ARG TARGETOS TARGETARCH
# CGO_ENABLED=0: no libc dependency, so the binary runs on distroless/static.
# -trimpath: no local paths in the binary. -s -w: drop debug symbols (smaller).
RUN --mount=type=cache,target=/go/pkg/mod \
    --mount=type=cache,target=/root/.cache/go-build \
    CGO_ENABLED=0 GOOS=$TARGETOS GOARCH=$TARGETARCH \
    go build -trimpath -ldflags="-s -w" -o /out/server ./cmd/server

# ---- migrate: one-off container run before a new server starts ----
# Baking the migrations into an image ties them to the same commit as the server.
FROM migrate/migrate:v4.18.3 AS migrate
COPY migrations /migrations

# ---- server: only the binary ----
# No shell, no package manager; :nonroot runs as uid 65532.
FROM gcr.io/distroless/static-debian12:nonroot AS server
COPY --from=build /out/server /server
EXPOSE 8080
ENTRYPOINT ["/server"]
