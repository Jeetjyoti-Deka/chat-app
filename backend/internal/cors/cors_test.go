package cors

import (
	"net/http"
	"net/http/httptest"
	"testing"
)

const frontend = "http://localhost:3000"

func serve(t *testing.T, method, origin string, preflight bool) (*httptest.ResponseRecorder, bool) {
	t.Helper()
	reached := false
	next := http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		reached = true
		w.WriteHeader(http.StatusOK)
	})
	req := httptest.NewRequest(method, "/rooms", nil)
	if origin != "" {
		req.Header.Set("Origin", origin)
	}
	if preflight {
		req.Header.Set("Access-Control-Request-Method", http.MethodPost)
	}
	rec := httptest.NewRecorder()
	Middleware([]string{frontend}, next).ServeHTTP(rec, req)
	return rec, reached
}

func TestAllowedOriginGetsCredentialedHeaders(t *testing.T) {
	rec, reached := serve(t, http.MethodGet, frontend, false)
	if !reached {
		t.Fatal("request did not reach the handler")
	}
	if got := rec.Header().Get("Access-Control-Allow-Origin"); got != frontend {
		t.Errorf("Allow-Origin = %q, want %q", got, frontend)
	}
	if got := rec.Header().Get("Access-Control-Allow-Credentials"); got != "true" {
		t.Errorf("Allow-Credentials = %q, want true", got)
	}
}

func TestOtherOriginGetsNoHeaders(t *testing.T) {
	rec, reached := serve(t, http.MethodGet, "https://evil.example", false)
	if !reached {
		t.Fatal("request did not reach the handler")
	}
	if got := rec.Header().Get("Access-Control-Allow-Origin"); got != "" {
		t.Errorf("Allow-Origin = %q, want none", got)
	}
}

func TestPreflightIsAnsweredWithoutCallingHandler(t *testing.T) {
	rec, reached := serve(t, http.MethodOptions, frontend, true)
	if reached {
		t.Fatal("preflight reached the handler")
	}
	if rec.Code != http.StatusNoContent {
		t.Errorf("status = %d, want 204", rec.Code)
	}
	if got := rec.Header().Get("Access-Control-Allow-Methods"); got == "" {
		t.Error("missing Allow-Methods on preflight")
	}
}

func TestPreflightFromOtherOriginGetsNoAllowHeaders(t *testing.T) {
	rec, _ := serve(t, http.MethodOptions, "https://evil.example", true)
	if got := rec.Header().Get("Access-Control-Allow-Methods"); got != "" {
		t.Errorf("Allow-Methods = %q, want none", got)
	}
}
