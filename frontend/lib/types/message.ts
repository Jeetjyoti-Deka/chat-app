export type TextMessagePayload = {
  type: "chat";
  payload: {
    text: string;
  };
};

export type MessagePayload = TextMessagePayload;

export type Message = {
  id: string;
  roomId: string;
  senderId: string;
  timestamp: string;
} & MessagePayload;
