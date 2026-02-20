"use client";

import { ChatSidebar } from "@/components/chat-sidebar";
import { UserSearchDialog } from "@/components/user-search-dialog";
import { ChatProvider } from "@/contexts/chat-context";
import { RoomsProvider } from "@/contexts/room-context";

export default function ChatLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <RoomsProvider>
      <ChatProvider>
        <div className="flex h-screen bg-background">
          <ChatSidebar />
          {/* User Search Dialog */}
          <UserSearchDialog
            // TODO: fix this
            existingConversationIds={[]}
          />
          {children}
        </div>
      </ChatProvider>
    </RoomsProvider>
  );
}
