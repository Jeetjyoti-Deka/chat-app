"use client";

import { useChat } from "@/contexts/chat-context";
import { useRooms } from "@/contexts/room-context";
import { MessageCircle } from "lucide-react";

const STATUS_TEXT = {
  connecting: "Connecting…",
  open: null,
  reconnecting: "Connection lost. Reconnecting…",
  closed: "Disconnected.",
} as const;

export function ChatHeader() {
  const { activeRoom } = useRooms();
  const { status } = useChat();
  const statusText = STATUS_TEXT[status];

  return (
    <div className="animate-in-down border-b border-border bg-card px-6 py-4">
      <div className="flex items-center gap-3">
        <div className="p-2 rounded-full bg-primary/10">
          <MessageCircle className="h-5 w-5 text-primary" />
        </div>
        <div>
          <h1 className="text-xl font-semibold text-foreground">
            {activeRoom ? `@${activeRoom.otherUser.username}` : "Chat"}
          </h1>
          {statusText && (
            <p className="text-sm text-muted-foreground">{statusText}</p>
          )}
        </div>
      </div>
    </div>
  );
}
