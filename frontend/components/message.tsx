"use client";

import { cn, formatMessageTime } from "@/lib/utils";

interface MessageProps {
  id: string;
  type: string;
  roomId: string;
  senderId: string;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  payload: any;
  timestamp: string;
}

export function Message({
  id,
  // senderId,
  // roomId,
  payload,
  // type,
  timestamp,
}: MessageProps) {
  const isUser = true;
  return (
    <div
      className={cn(
        "flex gap-3 animate-in-up",
        isUser ? "justify-end" : "justify-start",
      )}
      key={id}
    >
      <div
        className={cn(
          "max-w-xs lg:max-w-md px-4 py-2 rounded-2xl transition-all duration-300 ease-out",
          isUser
            ? "bg-primary text-primary-foreground rounded-br-sm"
            : "bg-muted text-muted-foreground rounded-bl-sm",
        )}
      >
        <p className="text-sm leading-relaxed">{payload.text}</p>
        {timestamp && (
          <p
            className={cn(
              "text-xs mt-1 opacity-70",
              isUser ? "text-primary-foreground" : "text-muted-foreground",
            )}
          >
            {formatMessageTime(timestamp)}
          </p>
        )}
      </div>
    </div>
  );
}
