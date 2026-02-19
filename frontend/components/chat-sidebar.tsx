"use client";

import { Plus, X } from "lucide-react";
import { useEffect, useState } from "react";

import { roomsApi } from "@/lib/api/rooms";
import type { RoomPreview } from "@/lib/types/room";
import ConversationItem from "./chat/conversation-item";
// import ConversationItem from "./ConversationItem";

interface ChatSidebarProps {
  onNewConversation: () => void;
}

export function ChatSidebar({ onNewConversation }: ChatSidebarProps) {
  const [rooms, setRooms] = useState<RoomPreview[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    async function load() {
      try {
        const data = await roomsApi.list();

        setRooms(data.rooms);
      } catch (err) {
        console.error(err);
      } finally {
        setLoading(false);
      }
    }

    load();
  }, []);

  if (loading) {
    return <div>Loading...</div>;
  }

  console.log("rooms: ", rooms);

  return (
    <div className="w-64 bg-card border-r border-border h-screen flex flex-col animate-fade-in">
      {/* Header */}
      <div className="p-4 border-b border-border">
        <button
          onClick={onNewConversation}
          className="w-full flex items-center justify-center gap-2 px-4 py-3 rounded-lg bg-primary text-primary-foreground font-medium hover:opacity-90 transition-opacity duration-200"
        >
          <Plus size={18} />
          New Chat
        </button>
      </div>

      {/* Conversations List */}
      <div className="flex-1 overflow-y-auto p-3 space-y-2 scrollbar-thin scrollbar-thumb-primary/20 scrollbar-track-transparent">
        {!rooms || rooms.length === 0 ? (
          <div className="text-center py-8 text-muted-foreground text-sm">
            No conversations yet
          </div>
        ) : (
          rooms.map((room) => (
            <ConversationItem room={room} key={room.roomId} />
          ))
        )}
      </div>

      {/* Footer */}
      <div className="border-t border-border p-3 text-xs text-muted-foreground text-center">
        Minimalist Chat
      </div>
    </div>
  );
}
