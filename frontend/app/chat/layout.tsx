"use client";

import { ChatSidebar } from "@/components/chat-sidebar";
import { ChatProvider } from "@/contexts/chat-context";
import { useState } from "react";

export default function ChatLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const [showUserSearch, setShowUserSearch] = useState(false);
  return (
    <ChatProvider>
      <div className="flex h-screen bg-background">
        <ChatSidebar onNewConversation={() => setShowUserSearch(true)} />
        {children}
      </div>
    </ChatProvider>
  );
}
