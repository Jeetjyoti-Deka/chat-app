"use client";

import { useRooms } from "@/contexts/room-context";
import { MessageCircle } from "lucide-react";

export function ChatHeader() {
  const { activeRoom } = useRooms();
  return (
    <div className="animate-in-down border-b border-border bg-card px-6 py-4">
      <div className="flex items-center gap-3">
        <div className="p-2 rounded-full bg-primary/10">
          <MessageCircle className="h-5 w-5 text-primary" />
        </div>
        <div>
          <h1 className="text-xl font-semibold text-foreground">
            {`@${activeRoom?.otherUser.username}` || "Minimalist Chat"}
          </h1>
          <p className="text-sm text-muted-foreground">
            A smooth, elegant conversation experience
          </p>
        </div>
      </div>
    </div>
  );
}
