/* eslint-disable @typescript-eslint/no-explicit-any */
"use client";

import { roomsApi } from "@/lib/api/rooms";
import { Message, MessageType } from "@/lib/types/message";
import { createChatSocket } from "@/lib/ws";
import { DebouncedFuncLeading } from "lodash";
import throttle from "lodash/throttle";
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { useRooms } from "./room-context";
import { useUser } from "./user-context";

type ChatContextType = {
  messages: any[];
  sendMessage: (
    type: MessageType,
    payload: { text: string } | { isTyping: boolean },
  ) => void;
  showUserSearch: boolean;
  toggleUserSearch: (val: boolean) => void;
  chatLoading: boolean;
  sendTypingMessage: DebouncedFuncLeading<() => void>;
  typingUsers: Record<string, boolean>;
};

const ChatContext = createContext<ChatContextType | null>(null);

export function ChatProvider({ children }: { children: React.ReactNode }) {
  const { activeRoomId, updateRoom, updatePresence } = useRooms();
  const [chatLoading, setChatLoading] = useState(true);
  const { currentUser } = useUser();

  const [typingUsers, setTypingUsers] = useState<Record<string, boolean>>({});

  const [messages, setMessages] = useState<Message[]>([]);

  const wsRef = useRef<WebSocket | null>(null);

  const [showUserSearch, setShowUserSearch] = useState(false);

  const toggleUserSearch = (val: boolean) => {
    setShowUserSearch(val);
  };

  const triggerTypingIndicator = useCallback((userId: string) => {
    if (!userId) return;
    setTypingUsers((prev) => ({ ...prev, [userId]: true }));

    setTimeout(() => {
      setTypingUsers((prev) => {
        const updated = { ...prev };
        delete updated[userId];
        return updated;
      });
    }, 3000);
  }, []);

  const clearTypingIndicator = useCallback((userId: string) => {
    setTypingUsers((prev) => {
      const updated = { ...prev };
      delete updated[userId];
      return updated;
    });
  }, []);

  useEffect(() => {
    if (!activeRoomId) return;

    const getRoomMessages = async () => {
      try {
        const res = await roomsApi.getRoomMessages(activeRoomId);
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

    const ws = createChatSocket(activeRoomId, (data) => {
      if (data.type === "type") {
        triggerTypingIndicator(data.senderId);
        return;
      }

      if (data.type === "chat") {
        clearTypingIndicator(data.senderId);
        updateRoom(activeRoomId, data);
        setMessages((prev) => [...prev, data]);
      }

      if (data.type === "presence_update") {
        console.log("presence data: ", data);
        updatePresence(activeRoomId, data);
      }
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
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeRoomId]);

  const sendMessage = useCallback(
    (type: MessageType, payload: { text: string } | { isTyping: boolean }) => {
      if (wsRef.current?.readyState !== WebSocket.OPEN) return;

      wsRef.current.send(
        JSON.stringify({
          type,
          senderId: currentUser?.id,
          timestamp: new Date().toISOString(),
          payload,
        }),
      );
    },
    [currentUser?.id],
  );

  const sendTypingMessage = useMemo(
    () =>
      throttle(
        () => {
          sendMessage("type", { isTyping: true });
        },
        3000,
        { leading: true, trailing: false },
      ),
    [sendMessage],
  );

  return (
    <ChatContext.Provider
      value={{
        messages,
        sendMessage,
        showUserSearch,
        toggleUserSearch,
        chatLoading,
        sendTypingMessage,
        typingUsers,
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
