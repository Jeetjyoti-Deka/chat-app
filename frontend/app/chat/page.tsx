"use client";

import { useChat } from "@/contexts/chat-context";
import { useRooms } from "@/contexts/room-context";
import { useUser } from "@/contexts/user-context";
import { MessageCircle, Plus } from "lucide-react";

const ChatNotSelectedPage = () => {
  const { toggleUserSearch } = useChat();
  const { roomsLoading } = useRooms();
  const { userLoading } = useUser();
  if (roomsLoading || userLoading) {
    return (
      <div className="w-full h-full flex items-center justify-center">
        loading...
      </div>
    );
  }
  return (
    <div className="flex-1 flex flex-col items-center justify-center p-6 bg-background">
      <div className="text-center max-w-md animate-in-up">
        {/* Icon */}
        <div className="mb-6 flex justify-center">
          <div className="p-4 rounded-full bg-primary/10">
            <MessageCircle size={40} className="text-primary" />
          </div>
        </div>

        {/* Title */}
        <h2 className="text-4xl font-semibold text-foreground mb-3 text-balance">
          Start a Conversation
        </h2>

        {/* Subtitle */}
        <p className="text-muted-foreground mb-8 text-balance leading-relaxed">
          Select a conversation from the sidebar or create a new one to get
          started
        </p>

        {/* CTA Button */}
        <button
          onClick={() => {
            toggleUserSearch(true);
          }}
          className="inline-flex items-center gap-2 px-6 py-3 bg-primary text-primary-foreground rounded-lg font-medium hover:opacity-90 transition-opacity duration-200 hover:scale-105 transform"
        >
          <Plus size={20} />
          Start New Chat
        </button>

        {/* Decorative elements */}
        <div className="mt-12 flex justify-center gap-2">
          <div className="h-1 w-1 rounded-full bg-primary/30" />
          <div className="h-1 w-2 rounded-full bg-primary/50" />
          <div className="h-1 w-1 rounded-full bg-primary/30" />
        </div>
      </div>
    </div>
  );
};
export default ChatNotSelectedPage;
