"use client";

import debounce from "lodash/debounce";
import { X, Search } from "lucide-react";
import { useState, useMemo, useEffect } from "react";
import { useRouter } from "next/navigation";

import type { UserSummary } from "@/lib/types/user";
import { usersApi } from "@/lib/api/users";
import { roomsApi } from "@/lib/api/rooms";
import { useChat } from "@/contexts/chat-context";
import { useRooms } from "@/contexts/room-context";
import { useUser } from "@/contexts/user-context";

export function UserSearchDialog() {
  const router = useRouter();
  const { showUserSearch, toggleUserSearch } = useChat();
  const { rooms, refreshRooms } = useRooms();
  const { currentUser } = useUser();

  const [searchQuery, setSearchQuery] = useState("");
  const [debouncedQuery, setDebouncedQuery] = useState("");
  const [users, setUsers] = useState<UserSummary[]>([]);
  const [isLoading, setIsLoading] = useState(false);
  const [isCreatingRoom, setIsCreatingRoom] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Debounce input
  const debouncedSetQuery = useMemo(
    () =>
      debounce((value: string) => {
        setDebouncedQuery(value);
      }, 300),
    [],
  );

  useEffect(() => {
    debouncedSetQuery(searchQuery);

    return () => {
      debouncedSetQuery.cancel();
    };
  }, [searchQuery, debouncedSetQuery]);

  // Fetch users
  useEffect(() => {
    if (!debouncedQuery.trim()) {
      setUsers([]);
      return;
    }

    const fetchUsers = async () => {
      try {
        setIsLoading(true);
        setError(null);

        const data = await usersApi.search(debouncedQuery);

        setUsers(data.users.filter((user) => user.id !== currentUser?.id));
      } catch {
        setError("Something went wrong");
      } finally {
        setIsLoading(false);
      }
    };

    fetchUsers();
  }, [debouncedQuery, currentUser?.id]);

  const handleStartChat = async (user: UserSummary) => {
    try {
      setIsCreatingRoom(true);
      setError(null);

      // Already chatting with them: just open it.
      const existing = rooms.find((r) => r.otherUser.id === user.id);
      let roomId = existing?.roomId;
      if (!roomId) {
        // Idempotent on the server: the pair can only ever have one room.
        roomId = (await roomsApi.createDirect(user.id)).roomId;
        await refreshRooms();
      }

      router.push(`/chat/${roomId}`);

      // Reset state
      setSearchQuery("");
      setUsers([]);
      toggleUserSearch(false);
    } catch {
      setError("Failed to create chat room");
    } finally {
      setIsCreatingRoom(false);
    }
  };

  if (!showUserSearch) return null;

  return (
    <>
      {/* Overlay */}
      <div
        onClick={() => {
          toggleUserSearch(false);
        }}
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
              onClick={() => {
                toggleUserSearch(false);
              }}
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
            {isLoading && (
              <div className="py-8 text-center text-sm text-muted-foreground">
                Searching...
              </div>
            )}

            {!isLoading && users.length === 0 && (
              <div className="flex flex-col items-center justify-center py-12 px-4 text-center">
                <div className="text-muted-foreground text-sm mb-2">
                  {debouncedQuery
                    ? "No users found matching your search"
                    : "Search to find people"}
                </div>
                {debouncedQuery && (
                  <button
                    onClick={() => setSearchQuery("")}
                    className="text-primary text-sm hover:underline mt-2"
                  >
                    Clear search
                  </button>
                )}
              </div>
            )}

            {!isLoading && users.length > 0 && (
              <div className="divide-y divide-border">
                {users.map((user) => (
                  <button
                    key={user.id}
                    disabled={isCreatingRoom}
                    onClick={() => handleStartChat(user)}
                    className="w-full px-6 py-3 text-left hover:bg-muted transition-colors duration-200 flex items-center gap-3 disabled:opacity-50"
                  >
                    <div className="w-10 h-10 rounded-full bg-primary text-primary-foreground flex items-center justify-center font-semibold text-sm">
                      {user.username.charAt(0).toUpperCase()}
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

            {error && (
              <div className="py-6 text-center text-sm text-red-500">
                {error}
              </div>
            )}
          </div>
        </div>
      </div>
    </>
  );
}
