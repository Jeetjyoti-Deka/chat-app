"use client";

import { ChatSidebar } from "@/components/chat-sidebar";
import { UserSearchDialog } from "@/components/user-search-dialog";
import { AuthProvider } from "@/contexts/auth-context";
import { ChatProvider } from "@/contexts/chat-context";
import { RoomsProvider } from "@/contexts/room-context";
import { UserProvider } from "@/contexts/user-context";

export default function ChatLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <AuthProvider>
      <UserProvider>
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
      </UserProvider>
    </AuthProvider>
  );
}
