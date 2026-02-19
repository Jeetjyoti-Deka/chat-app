"use client";

import { ChatHeader } from "@/components/chat-header";
import { ChatInput } from "@/components/chat-input";
import { Message } from "@/components/message";
import { UserSearchDialog } from "@/components/user-search-dialog";
import { useChat } from "@/contexts/chat-context";
import { useEffect, useRef, useState } from "react";

interface ChatPageProps {
  params: Promise<{
    roomId?: string;
  }>;
}

export default function ChatPage({ params }: ChatPageProps) {
  const [isLoading, setIsLoading] = useState(false);
  const [showUserSearch, setShowUserSearch] = useState(false);
  const messagesEndRef = useRef<HTMLDivElement>(null);
  const scrollAreaRef = useRef<HTMLDivElement>(null);

  const { messages, sendMessage } = useChat();

  const scrollToBottom = () => {
    messagesEndRef.current?.scrollIntoView({ behavior: "smooth" });
  };

  useEffect(() => {
    scrollToBottom();
  }, [messages]);

  const getTimestamp = () => {
    return new Date().toLocaleTimeString("en-US", {
      hour: "2-digit",
      minute: "2-digit",
    });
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
          <ChatInput onSendMessage={sendMessage} disabled={isLoading} />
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
