/* eslint-disable @typescript-eslint/no-explicit-any */
"use client";

import { roomsApi } from "@/lib/api/rooms";
import { Message } from "@/lib/types/message";
import { createChatSocket } from "@/lib/ws";
import { createContext, useContext, useEffect, useRef, useState } from "react";
import { useRooms } from "./room-context";

type ChatContextType = {
  messages: any[];
  sendMessage: (msg: any) => void;
  showUserSearch: boolean;
  toggleUserSearch: (val: boolean) => void;
  chatLoading: boolean;
};

const ChatContext = createContext<ChatContextType | null>(null);

export function ChatProvider({ children }: { children: React.ReactNode }) {
  const { activeRoom, updateRoom } = useRooms();
  const [chatLoading, setChatLoading] = useState(true);

  const [messages, setMessages] = useState<Message[]>([]);
  const wsRef = useRef<WebSocket | null>(null);

  const [showUserSearch, setShowUserSearch] = useState(false);

  const toggleUserSearch = (val: boolean) => {
    setShowUserSearch(val);
  };

  useEffect(() => {
    if (!activeRoom) return;

    const getRoomMessages = async () => {
      try {
        const res = await roomsApi.getRoomMessages(activeRoom.roomId);
        setMessages(res.messages);
      } catch (e) {
        console.error(e);
      } finally {
        setChatLoading(false);
      }
    };

    // 🔥 Close any existing socket before creating a new one
    if (wsRef.current) {
      wsRef.current.close();
      wsRef.current = null;
    }

    const ws = createChatSocket(activeRoom.roomId, (data) => {
      updateRoom(activeRoom.roomId, data);
      setMessages((prev) => [...prev, data]);
    });

    wsRef.current = ws;

    getRoomMessages();

    return () => {
      // Cleanup on unmount
      if (wsRef.current) {
        wsRef.current.close();
        wsRef.current = null;
      }
    };
  }, [activeRoom, updateRoom]);

  const sendMessage = (content: any) => {
    if (wsRef.current?.readyState === WebSocket.OPEN) {
      wsRef.current.send(
        JSON.stringify({
          type: "chat",
          senderId: "13407561-c24a-4625-93fe-aaf76e391fb5",
          payload: { text: content },
          timestamp: new Date(),
        }),
      );
    }
  };

  return (
    <ChatContext.Provider
      value={{
        messages,
        sendMessage,
        showUserSearch,
        toggleUserSearch,
        chatLoading,
      }}
    >
      {children}
    </ChatContext.Provider>
  );
}

export const useChat = () => {
  const ctx = useContext(ChatContext);
  if (!ctx) throw new Error("useChat must be used inside ChatProvider");
  return ctx;
};
