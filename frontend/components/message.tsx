"use client";

import { useUser } from "@/contexts/user-context";
import { Message as MessageType } from "@/lib/types/message";
import { cn, formatMessageTime } from "@/lib/utils";

interface MessageProps {
  message: MessageType;
}

export function Message({ message }: MessageProps) {
  const { currentUser } = useUser();
  const isUser = message.senderId === currentUser?.id;
  return (
    <div
      className={cn(
        "flex gap-3 animate-in-up",
        isUser ? "justify-end" : "justify-start",
      )}
      key={message.id}
    >
      <div
        className={cn(
          "max-w-xs lg:max-w-md px-4 py-2 rounded-2xl transition-all duration-300 ease-out",
          isUser
            ? "bg-primary text-primary-foreground rounded-br-sm"
            : "bg-muted text-muted-foreground rounded-bl-sm",
        )}
      >
        <p className="text-sm leading-relaxed">{message.payload.text}</p>
        {message.timestamp && (
          <p
            className={cn(
              "text-xs mt-1 opacity-70",
              isUser ? "text-primary-foreground" : "text-muted-foreground",
            )}
          >
            {formatMessageTime(message.timestamp)}
          </p>
        )}
      </div>
    </div>
  );
}
