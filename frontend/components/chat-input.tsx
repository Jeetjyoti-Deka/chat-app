"use client";

import React from "react";

import { Button } from "@/components/ui/button";
import { useChat } from "@/contexts/chat-context";
import { Send } from "lucide-react";
import { useEffect, useRef, useState } from "react";

interface ChatInputProps {
  disabled?: boolean;
}

export function ChatInput({ disabled = false }: ChatInputProps) {
  const [message, setMessage] = useState("");
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const { sendTypingMessage, sendMessage } = useChat();

  useEffect(() => {
    return () => {
      sendTypingMessage.cancel(); // cleanup on unmount
    };
  }, [sendTypingMessage]);

  useEffect(() => {
    if (textareaRef.current) {
      textareaRef.current.style.height = "auto";
      textareaRef.current.style.height =
        Math.min(textareaRef.current.scrollHeight, 120) + "px";
    }
  }, [message]);

  const onSendMessage = () => {
    if (!message.trim() || disabled) return;

    sendMessage("chat", { text: message.trim() });
    setMessage("");
    textareaRef.current?.style.setProperty("height", "auto");
  };

  const handleSubmit = (e: React.SubmitEvent) => {
    e.preventDefault();
    onSendMessage();
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault(); // 🚀 Prevent newline
      onSendMessage();
    }
  };

  return (
    <form
      onSubmit={handleSubmit}
      className="flex gap-2 items-end transition-all duration-200"
    >
      <textarea
        ref={textareaRef}
        value={message}
        onChange={(e) => {
          sendTypingMessage();
          setMessage(e.target.value);
        }}
        onKeyDown={handleKeyDown}
        placeholder="Type a message... (Ctrl+Enter to send)"
        disabled={disabled}
        className="flex-1 px-4 py-3 rounded-2xl bg-input text-foreground placeholder-muted-foreground resize-none focus:outline-none focus:ring-2 focus:ring-primary/50 transition-all duration-200 disabled:opacity-50 min-h-12 max-h-32 font-sans text-sm"
      />
      <Button
        type="submit"
        size="icon"
        disabled={!message.trim() || disabled}
        className="rounded-full h-10 w-10 transition-all duration-200 hover:scale-105 active:scale-95"
      >
        <Send className="h-5 w-5" />
      </Button>
    </form>
  );
}
