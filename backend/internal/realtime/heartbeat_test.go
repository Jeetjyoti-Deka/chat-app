package realtime

import (
	"testing"
	"time"

	"github.com/google/uuid"
)

// Short heartbeat timings so the tests take well under a second. They are set
// on a fresh hub before any connection exists, so nothing races on them.
const (
	testPingInterval = 100 * time.Millisecond
	testPongTimeout  = 100 * time.Millisecond
)

func newHeartbeatHub(t *testing.T) *Hub {
	t.Helper()
	hub := newTestHub(t)
	hub.pingInterval = testPingInterval
	hub.pongTimeout = testPongTimeout
	return hub
}

// A client that answers pings must survive the heartbeat: several pings go
// out, every pong comes back, nothing is closed.
func TestHeartbeatKeepsResponsiveClient(t *testing.T) {
	hub := newHeartbeatHub(t)
	url, served := newTestServer(t, hub)
	userID := uuid.New()
	conn := dial(t, url, userID)
	defer conn.CloseNow()

	// coder/websocket only answers pings while something is reading.
	// CloseRead starts a background reader that handles control frames.
	conn.CloseRead(t.Context())

	waitFor(t, "client registered", func() bool {
		return len(hub.GetClients(userID)) == 1
	})

	// Several full ping/pong cycles.
	select {
	case <-served:
		t.Fatal("responsive client was disconnected by the heartbeat")
	case <-time.After(5 * testPingInterval):
	}

	if got := len(hub.GetClients(userID)); got != 1 {
		t.Fatalf("clients after a heartbeat = %d, want 1", got)
	}
}

// A client that stops answering pings (here: never reads, so its library
// never sends a pong) models a peer that vanished without a FIN: no close
// frame, no read error. The heartbeat must notice within
// pingInterval + pongTimeout and tear the connection down through the normal
// path, so Serve returns and the client leaves the hub.
func TestHeartbeatDropsUnresponsiveClient(t *testing.T) {
	hub := newHeartbeatHub(t)
	url, served := newTestServer(t, hub)
	userID := uuid.New()
	conn := dial(t, url, userID) // never read from: no pongs
	defer conn.CloseNow()

	waitFor(t, "client registered", func() bool {
		return len(hub.GetClients(userID)) == 1
	})
	start := time.Now()

	// Serve returns only after ReadPump returned and WritePump and
	// PingTicker both exited (wg.Wait), so this also proves no pump
	// goroutine is left behind.
	deadline := testPingInterval + testPongTimeout + 2*time.Second
	select {
	case <-served:
	case <-time.After(deadline):
		t.Fatalf("unresponsive client still connected after %v", deadline)
	}

	elapsed := time.Since(start)
	if elapsed < testPingInterval {
		t.Fatalf("dropped after %v, before the first ping (%v) was even due", elapsed, testPingInterval)
	}
	if got := len(hub.GetClients(userID)); got != 0 {
		t.Fatalf("clients after heartbeat failure = %d, want 0", got)
	}
	t.Logf("dead client detected and removed after %v", elapsed.Round(time.Millisecond))
}
