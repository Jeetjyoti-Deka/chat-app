"use client";

import { Plus, X } from "lucide-react";
import { useState } from "react";

interface Conversation {
  id: string;
  name: string;
  lastMessage?: string;
  timestamp?: string;
}

interface ChatSidebarProps {
  conversations: Conversation[];
  activeConversationId: string;
  onSelectConversation: (id: string) => void;
  onNewConversation: () => void;
  onDeleteConversation: (id: string) => void;
}

export function ChatSidebar({
  conversations,
  activeConversationId,
  onSelectConversation,
  onNewConversation,
  onDeleteConversation,
}: ChatSidebarProps) {
  const [hoveredId, setHoveredId] = useState<string | null>(null);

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
        {conversations.length === 0 ? (
          <div className="text-center py-8 text-muted-foreground text-sm">
            No conversations yet
          </div>
        ) : (
          conversations.map((conversation) => (
            <div
              key={conversation.id}
              onMouseEnter={() => setHoveredId(conversation.id)}
              onMouseLeave={() => setHoveredId(null)}
              className="group animate-in-up"
            >
              <button
                onClick={() => onSelectConversation(conversation.id)}
                className={`w-full text-left px-4 py-3 rounded-lg transition-all duration-200 flex-1 ${
                  activeConversationId === conversation.id
                    ? "bg-primary text-primary-foreground"
                    : "text-foreground hover:bg-muted"
                }`}
              >
                <div className="font-medium truncate text-sm">
                  {conversation.name}
                </div>
                {conversation.lastMessage && (
                  <div
                    className={`text-xs truncate mt-1 ${
                      activeConversationId === conversation.id
                        ? "text-primary-foreground/70"
                        : "text-muted-foreground"
                    }`}
                  >
                    {conversation.lastMessage}
                  </div>
                )}
                {conversation.timestamp && (
                  <div
                    className={`text-xs mt-1 ${
                      activeConversationId === conversation.id
                        ? "text-primary-foreground/50"
                        : "text-muted-foreground"
                    }`}
                  >
                    {conversation.timestamp}
                  </div>
                )}
              </button>
              {hoveredId === conversation.id && (
                <button
                  onClick={(e) => {
                    e.stopPropagation();
                    onDeleteConversation(conversation.id);
                  }}
                  className="absolute right-3 mt-2 p-1.5 rounded-md hover:bg-destructive/10 text-destructive opacity-0 group-hover:opacity-100 transition-opacity duration-200"
                >
                  <X size={16} />
                </button>
              )}
            </div>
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
