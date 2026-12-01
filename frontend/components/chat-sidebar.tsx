"use client";

import { Plus } from "lucide-react";

import { useChat } from "@/contexts/chat-context";
import { useRooms } from "@/contexts/room-context";
import ConversationItem from "./chat/conversation-item";
import { Button } from "./ui/button";
import { useCallback } from "react";
import { authApi } from "@/lib/api/auth";
import { useRouter } from "next/navigation";

export function ChatSidebar() {
  const { toggleUserSearch } = useChat();
  const { rooms, roomsLoading } = useRooms();
  const router = useRouter();

  const handleLogout = useCallback(async () => {
    try {
      await authApi.logout();
    } catch (e) {
      console.error(e);
    } finally {
      // Leaving /chat unmounts ChatProvider, which closes the socket with 1000.
      router.push("/");
    }
  }, [router]);

  if (roomsLoading) {
    return null;
  }

  return (
    <div className="w-64 bg-card border-r border-border h-screen flex flex-col animate-fade-in">
      {/* Header */}
      <div className="p-4 border-b border-border">
        <button
          onClick={() => {
            toggleUserSearch(true);
          }}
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
        <Button variant="ghost" onClick={handleLogout}>
          logout
        </Button>
      </div>
    </div>
  );
}
