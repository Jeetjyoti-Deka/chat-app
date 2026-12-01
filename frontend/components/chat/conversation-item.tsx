"use client";

import { useRooms } from "@/contexts/room-context";
import { useUser } from "@/contexts/user-context";
import { unreadCount, type RoomPreview } from "@/lib/types/room";
import { formatMessageTime } from "@/lib/utils";
import { useRouter } from "next/navigation";

export default function ConversationItem({ room }: { room: RoomPreview }) {
  const router = useRouter();
  const { activeRoomId } = useRooms();
  const { currentUser } = useUser();
  const isActive = activeRoomId === room.roomId;
  const unread = isActive ? 0 : unreadCount(room);

  return (
    <button
      onClick={() => router.push(`/chat/${room.roomId}`)}
      className={`w-full text-left px-4 py-3 rounded-lg transition-all duration-200 animate-in-up ${
        isActive
          ? "bg-primary text-primary-foreground hover:bg-primary/70"
          : "text-foreground hover:bg-muted"
      }`}
    >
      <div className="flex items-center justify-between gap-2">
        <div className="font-medium truncate text-sm">
          @{room.otherUser.username}
        </div>
        {unread > 0 && (
          <span className="shrink-0 rounded-full bg-primary text-primary-foreground text-xs px-2 py-0.5">
            {unread > 99 ? "99+" : unread}
          </span>
        )}
      </div>
      {room.lastMessage && (
        <>
          <div
            className={`text-xs truncate mt-1 ${
              isActive ? "text-primary-foreground/70" : "text-muted-foreground"
            }`}
          >
            {room.lastMessage.senderId === currentUser?.id && "you: "}
            {room.lastMessage.text}
          </div>
          <div
            className={`text-xs mt-1 ${
              isActive ? "text-primary-foreground/50" : "text-muted-foreground"
            }`}
          >
            {formatMessageTime(room.lastMessage.createdAt)}
          </div>
        </>
      )}
    </button>
  );
}
