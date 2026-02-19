"use client";

import { ChatSidebar } from "@/components/chat-sidebar";
import { useState } from "react";

export default function ChatLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const [showUserSearch, setShowUserSearch] = useState(false);
  return (
    <div className="flex h-screen bg-background">
      <ChatSidebar onNewConversation={() => setShowUserSearch(true)} />
      {children}
    </div>
  );
}
