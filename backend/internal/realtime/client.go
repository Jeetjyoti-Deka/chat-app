package realtime

import (
	"context"
	"fmt"

	"github.com/coder/websocket"
	"github.com/google/uuid"
)

type Client struct {
	UserID uuid.UUID
	Conn   *websocket.Conn
}

func NewClient(userID uuid.UUID, conn *websocket.Conn) *Client {
	return &Client{UserID: userID, Conn: conn}
}

func (c *Client) Close() {
	c.Conn.CloseNow()
}

func (c *Client) ReadPump(ctx context.Context) {
	defer c.Close()

	for {
		_, msg, err := c.Conn.Read(ctx)
		if err != nil {
			break
		}

		// fan out message
		fmt.Println(msg)
	}

}
