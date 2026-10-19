export type MessageType = "chat" | "type";

export type TextMessagePayload = {
  type: "chat";
  payload: {
    text: string;
  };
};

export type PresenceMessagePayload = {
  type: "presence_update";
  payload: {
    isOnline: boolean;
  };
};

export type TypingMessagePayload = {
  type: "type";
  payload: {
    isTyping: boolean;
  };
};

export type MessagePayload = TextMessagePayload | TypingMessagePayload;

export type Message = {
  id: string;
  roomId: string;
  senderId: string;
  timestamp: string;
};

export type TextMessage = Message & TextMessagePayload;
export type TypingMessage = Message & TypingMessagePayload;
export type PresenceMessage = Message & PresenceMessagePayload;
