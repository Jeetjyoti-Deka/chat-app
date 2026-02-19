"use client";

import { useState, useRef, useEffect, use } from "react";
import { ChatHeader } from "@/components/chat-header";
import { Message } from "@/components/message";
import { ChatInput } from "@/components/chat-input";
import { UserSearchDialog } from "@/components/user-search-dialog";
import { createChatSocket } from "@/lib/ws";
import { roomsApi } from "@/lib/api/rooms";
import type { Message as MessageType } from "@/lib/types/message";

interface ChatPageProps {
  params: Promise<{
    roomId?: string;
  }>;
}

export default function ChatPage({ params }: ChatPageProps) {
  const { roomId } = use(params);
  const [messages, setMessages] = useState<MessageType[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [showUserSearch, setShowUserSearch] = useState(false);
  const messagesEndRef = useRef<HTMLDivElement>(null);
  const scrollAreaRef = useRef<HTMLDivElement>(null);
  const wsRef = useRef<WebSocket | null>(null);

  const scrollToBottom = () => {
    messagesEndRef.current?.scrollIntoView({ behavior: "smooth" });
  };

  useEffect(() => {
    scrollToBottom();
  }, [messages]);

  useEffect(() => {
    if (!roomId) return;

    const getRoomMessages = async () => {
      try {
        const res = await roomsApi.getRoomMessages(roomId);
        setMessages(res.messages);
      } catch (e) {
        console.error(e);
      } finally {
        setIsLoading(false);
      }
    };

    console.log("roomid:", roomId);

    // 🔥 Close any existing socket before creating a new one
    if (wsRef.current) {
      wsRef.current.close();
      wsRef.current = null;
    }

    const ws = createChatSocket(roomId, (data) => {
      console.log("ws message data: ", data);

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
  }, [roomId]);

  const getTimestamp = () => {
    return new Date().toLocaleTimeString("en-US", {
      hour: "2-digit",
      minute: "2-digit",
    });
  };

  const handleSendMessage = (content: string) => {
    if (!wsRef.current || wsRef.current.readyState !== WebSocket.OPEN) {
      console.error("WebSocket not connected");
      return;
    }

    // Optimistic UI update
    // setConversations((prev) =>
    //   prev.map((conv) =>
    //     conv.id === activeConversationId
    //       ? { ...conv, messages: [...conv.messages, userMessage] }
    //       : conv,
    //   ),
    // );

    // Send to backend
    wsRef.current.send(
      JSON.stringify({
        type: "chat",
        senderId: "13407561-c24a-4625-93fe-aaf76e391fb5",
        payload: { text: content },
        timestamp: new Date(),
      }),
    );
  };

  // TODO: handle chat not found
  // if (roomIdArr && roomIdArr.length > 1) {
  //   return notFound();
  // }

  return (
    <>
      <div className="flex-1 flex flex-col">
        <ChatHeader title={"Jeet"} subtitle="A smooth conversation" />

        <div
          ref={scrollAreaRef}
          className="flex-1 overflow-y-auto p-6 space-y-4 scrollbar-thin scrollbar-thumb-primary/20 scrollbar-track-transparent"
        >
          {messages.map((message) => (
            <Message
              key={message.id}
              id={message.id}
              roomId={message.roomId}
              senderId={message.senderId}
              type={message.type}
              payload={message.payload}
              timestamp={message.timestamp}
            />
          ))}

          {isLoading && (
            <div className="flex gap-3 animate-in-up">
              <div className="flex gap-1 items-center px-4 py-3 rounded-2xl bg-muted rounded-bl-sm">
                <div className="h-2 w-2 rounded-full bg-muted-foreground animate-pulse-subtle" />
                <div className="h-2 w-2 rounded-full bg-muted-foreground animate-pulse-subtle animation-delay-100" />
                <div className="h-2 w-2 rounded-full bg-muted-foreground animate-pulse-subtle animation-delay-200" />
              </div>
            </div>
          )}

          <div ref={messagesEndRef} />
        </div>

        <div className="border-t border-border bg-card p-6">
          <ChatInput onSendMessage={handleSendMessage} disabled={isLoading} />
        </div>
      </div>

      {/* User Search Dialog */}
      <UserSearchDialog
        isOpen={showUserSearch}
        onClose={() => setShowUserSearch(false)}
        // TODO: fix this
        existingConversationIds={[]}
      />
    </>
  );
}
