// Package cors lets the browser frontend (a different origin) call the API
// with its session cookie.
//
// Only listed origins get CORS headers. Any other origin gets none, so the
// browser refuses to hand the response to that page's JavaScript. This is a
// browser-side guard, not authentication: auth is still the session cookie.
// The WebSocket handshake does not use CORS at all; it is protected by the
// Origin check in websocket.Accept (OriginPatterns).
package cors

import (
	"net/http"
	"slices"
)

const (
	allowMethods = "GET, POST, DELETE"
	allowHeaders = "Content-Type"
	maxAge       = "600" // seconds a browser may cache a preflight answer
)

// Middleware adds CORS headers for requests from allowedOrigins and answers
// preflight (OPTIONS) requests itself.
func Middleware(allowedOrigins []string, next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		origin := r.Header.Get("Origin")
		allowed := origin != "" && slices.Contains(allowedOrigins, origin)

		// The response differs by Origin, so caches must key on it.
		w.Header().Add("Vary", "Origin")

		if allowed {
			w.Header().Set("Access-Control-Allow-Origin", origin)
			w.Header().Set("Access-Control-Allow-Credentials", "true")
		}

		// Preflight 
		if r.Method == http.MethodOptions && r.Header.Get("Access-Control-Request-Method") != "" {
			if allowed {
				w.Header().Set("Access-Control-Allow-Methods", allowMethods)
				w.Header().Set("Access-Control-Allow-Headers", allowHeaders)
				w.Header().Set("Access-Control-Max-Age", maxAge)
			}
			w.WriteHeader(http.StatusNoContent)
			return
		}

		next.ServeHTTP(w, r)
	})
}
