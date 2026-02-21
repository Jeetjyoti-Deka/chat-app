"use client";

import { ChatHeader } from "@/components/chat-header";
import { ChatInput } from "@/components/chat-input";
import { Message } from "@/components/message";
import { UserSearchDialog } from "@/components/user-search-dialog";
import { useChat } from "@/contexts/chat-context";
import { useRooms } from "@/contexts/room-context";
import { useUser } from "@/contexts/user-context";
import { useEffect, useRef, useState } from "react";

interface ChatPageProps {
  params: Promise<{
    roomId?: string;
  }>;
}

export default function ChatPage({ params }: ChatPageProps) {
  const messagesEndRef = useRef<HTMLDivElement>(null);
  const scrollAreaRef = useRef<HTMLDivElement>(null);

  const { messages, sendMessage, chatLoading } = useChat();
  const { roomsLoading } = useRooms();
  const { userLoading } = useUser();

  const scrollToBottom = () => {
    messagesEndRef.current?.scrollIntoView({ behavior: "smooth" });
  };

  useEffect(() => {
    scrollToBottom();
  }, [messages]);

  if (userLoading || roomsLoading || chatLoading) {
    return (
      <div className="w-full h-full flex items-center justify-center">
        loading...
      </div>
    );
  }

  return (
    <>
      <div className="flex-1 flex flex-col">
        <ChatHeader />

        <div
          ref={scrollAreaRef}
          className="flex-1 overflow-y-auto p-6 space-y-4 scrollbar-thin scrollbar-thumb-primary/20 scrollbar-track-transparent"
        >
          {messages.map((message) => (
            <Message key={message.id} message={message} />
          ))}

          {/* TODO: typing indicator */}
          {/* {isLoading && (
            <div className="flex gap-3 animate-in-up">
              <div className="flex gap-1 items-center px-4 py-3 rounded-2xl bg-muted rounded-bl-sm">
                <div className="h-2 w-2 rounded-full bg-muted-foreground animate-pulse-subtle" />
                <div className="h-2 w-2 rounded-full bg-muted-foreground animate-pulse-subtle animation-delay-100" />
                <div className="h-2 w-2 rounded-full bg-muted-foreground animate-pulse-subtle animation-delay-200" />
              </div>
            </div>
          )} */}

          <div ref={messagesEndRef} />
        </div>

        <div className="border-t border-border bg-card p-6">
          <ChatInput onSendMessage={sendMessage} />
        </div>
      </div>
    </>
  );
}
