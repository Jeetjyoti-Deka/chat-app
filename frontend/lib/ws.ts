export function createChatSocket(
  room: string,
  // user: string,
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  onMessage: (data: any) => void,
) {
  console.log("room: ", room);

  const ws = new WebSocket(`ws://localhost:8080/ws?room=${room}`);

  ws.onopen = () => {
    console.log("WebSocket connected");
  };

  ws.onmessage = (event) => {
    try {
      const data = JSON.parse(event.data);
      console.log("ws message data: ", data);

      onMessage(data);
    } catch {
      console.error("invalid message", event.data);
    }
  };

  ws.onclose = () => {
    console.log("WebSocket closed");
  };

  ws.onerror = (err) => {
    console.error("WebSocket error", err);
  };

  return ws;
}
