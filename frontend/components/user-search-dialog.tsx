"use client";

import { X, Search } from "lucide-react";
import { useState, useMemo } from "react";

interface User {
  id: string;
  username: string;
}

interface UserSearchDialogProps {
  isOpen: boolean;
  onClose: () => void;
  onSelectUser: (user: User) => void;
  existingConversationIds: string[];
}

const AVAILABLE_USERS: User[] = [
  { id: "4", username: "Diana" },
  { id: "5", username: "Emma" },
  { id: "6", username: "Frank" },
  { id: "7", username: "Grace" },
  { id: "8", username: "Henry" },
  { id: "9", username: "Ivy" },
  { id: "10", username: "Jack" },
  { id: "11", username: "Kate" },
];

export function UserSearchDialog({
  isOpen,
  onClose,
  onSelectUser,
  existingConversationIds,
}: UserSearchDialogProps) {
  const [searchQuery, setSearchQuery] = useState("");

  const filteredUsers = useMemo(() => {
    return AVAILABLE_USERS.filter(
      (user) =>
        user.username.toLowerCase().includes(searchQuery.toLowerCase()) &&
        !existingConversationIds.includes(user.id),
    );
  }, [searchQuery, existingConversationIds]);

  if (!isOpen) return null;

  return (
    <>
      {/* Overlay */}
      <div
        onClick={onClose}
        className="fixed inset-0 bg-black/50 z-40 animate-fade-in"
      />

      {/* Dialog */}
      <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
        <div className="bg-card rounded-2xl shadow-lg w-full max-w-md animate-in-up">
          {/* Header */}
          <div className="flex items-center justify-between p-6 border-b border-border">
            <div>
              <h2 className="text-lg font-semibold text-foreground">
                Start New Chat
              </h2>
              <p className="text-sm text-muted-foreground mt-1">
                Search for a user to chat with
              </p>
            </div>
            <button
              onClick={onClose}
              className="p-2 hover:bg-muted rounded-lg transition-colors duration-200"
            >
              <X size={20} className="text-muted-foreground" />
            </button>
          </div>

          {/* Search Input */}
          <div className="p-4 border-b border-border">
            <div className="relative">
              <Search
                size={18}
                className="absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground"
              />
              <input
                type="text"
                placeholder="Search by username..."
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                className="w-full pl-10 pr-4 py-2 bg-muted border border-border rounded-lg text-foreground placeholder-muted-foreground focus:outline-none focus:ring-2 focus:ring-primary transition-all duration-200"
                autoFocus
              />
            </div>
          </div>

          {/* Users List */}
          <div className="max-h-96 overflow-y-auto">
            {filteredUsers.length === 0 ? (
              <div className="flex flex-col items-center justify-center py-12 px-4 text-center">
                <div className="text-muted-foreground text-sm mb-2">
                  {searchQuery
                    ? "No users found matching your search"
                    : "No available users"}
                </div>
                {searchQuery && (
                  <button
                    onClick={() => setSearchQuery("")}
                    className="text-primary text-sm hover:underline mt-2"
                  >
                    Clear search
                  </button>
                )}
              </div>
            ) : (
              <div className="divide-y divide-border">
                {filteredUsers.map((user) => (
                  <button
                    key={user.id}
                    onClick={() => {
                      onSelectUser(user);
                      onClose();
                      setSearchQuery("");
                    }}
                    className="w-full px-6 py-3 text-left hover:bg-muted transition-colors duration-200 flex items-center gap-3"
                  >
                    <div className="w-10 h-10 rounded-full bg-primary text-primary-foreground flex items-center justify-center font-semibold text-sm">
                      {user.username.charAt(0)}
                    </div>
                    <div className="flex-1">
                      <div className="font-medium text-foreground">
                        {user.username}
                      </div>
                      <div className="text-xs text-muted-foreground">
                        @{user.username.toLowerCase()}
                      </div>
                    </div>
                  </button>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>
    </>
  );
}
