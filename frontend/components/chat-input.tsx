"use client";

import React, { useEffect, useRef, useState } from "react";

import { Button } from "@/components/ui/button";
import { useChat } from "@/contexts/chat-context";
import { Send } from "lucide-react";

export function ChatInput({ roomId }: { roomId: string }) {
  const [message, setMessage] = useState("");
  const [error, setError] = useState<string | null>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const { sendMessage, notifyTyping } = useChat();

  useEffect(() => {
    if (textareaRef.current) {
      textareaRef.current.style.height = "auto";
      textareaRef.current.style.height =
        Math.min(textareaRef.current.scrollHeight, 120) + "px";
    }
  }, [message]);

  // Sending works while disconnected too: the message stays pending and is
  // sent after reconnect.
  const onSendMessage = () => {
    if (!message.trim()) return;
    const err = sendMessage(roomId, message);
    setError(err);
    if (err) return;
    setMessage("");
    textareaRef.current?.style.setProperty("height", "auto");
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      onSendMessage();
    }
  };

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        onSendMessage();
      }}
      className="flex flex-col gap-1"
    >
      <div className="flex gap-2 items-end transition-all duration-200">
        <textarea
          ref={textareaRef}
          value={message}
          onChange={(e) => {
            setMessage(e.target.value);
            setError(null);
            // Clearing the box isn't typing.
            if (e.target.value.trim()) notifyTyping(roomId);
          }}
          onKeyDown={handleKeyDown}
          placeholder="Type a message... (Enter to send)"
          className="flex-1 px-4 py-3 rounded-2xl bg-input text-foreground placeholder-muted-foreground resize-none focus:outline-none focus:ring-2 focus:ring-primary/50 transition-all duration-200 min-h-12 max-h-32 font-sans text-sm"
        />
        <Button
          type="submit"
          size="icon"
          disabled={!message.trim()}
          className="rounded-full h-10 w-10 transition-all duration-200 hover:scale-105 active:scale-95"
        >
          <Send className="h-5 w-5" />
        </Button>
      </div>
      {error && <p className="text-xs text-destructive">{error}</p>}
    </form>
  );
}
