export type TextMessagePayload = {
  type: "chat";
  payload: {
    text: string;
  };
};

export type MessagePayload = TextMessagePayload;

export type Message = {
  id: string;
  room_id: string;
  sender_id: string;
  created_at: string;
} & MessagePayload;
