"use client";

import { useRooms } from "@/contexts/room-context";
import { useUser } from "@/contexts/user-context";
import type { RoomPreview } from "@/lib/types/room";
import { formatMessageTime } from "@/lib/utils";
import { X } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState } from "react";

export default function ConversationItem({ room }: { room: RoomPreview }) {
  const router = useRouter();
  const [hoveredId, setHoveredId] = useState<string | null>(null);
  const { activeRoom } = useRooms();
  const { currentUser } = useUser();

  console.log("room: ", room);
  console.log("current user: ", currentUser);
  console.log(room.lastMessage?.senderId === currentUser?.id);

  const onSelectRoom = () => {
    router.push(`/chat/${room.roomId}`);
  };

  // TODO: implement unread_count
  return (
    <div
      key={room.roomId}
      onMouseEnter={() => setHoveredId(room.roomId)}
      onMouseLeave={() => setHoveredId(null)}
      className="group animate-in-up relative"
    >
      <button
        onClick={() => onSelectRoom()}
        className={`w-full text-left px-4 py-3 rounded-lg transition-all duration-200 flex-1 ${
          activeRoom?.roomId === room.roomId
            ? "bg-primary text-primary-foreground group-hover:bg-primary/70"
            : "text-foreground hover:bg-muted"
        }`}
      >
        <div className="font-medium truncate text-sm">
          @{room.otherUser.username}
        </div>
        {room.lastMessage && (
          <div
            className={`text-xs truncate mt-1 ${
              activeRoom?.roomId === room.roomId
                ? "text-primary-foreground/70"
                : "text-muted-foreground"
            }`}
          >
            {/* TODO: add a 'you' if the last message was from the current user */}
            {room.lastMessage.senderId === currentUser?.id && "you: "}
            {room.lastMessage.payload.text}
          </div>
        )}
        {room.lastMessage?.timestamp && (
          <div
            className={`text-xs mt-1 ${
              activeRoom?.roomId === room.roomId
                ? "text-primary-foreground/50"
                : "text-muted-foreground"
            }`}
          >
            {formatMessageTime(room.lastMessage?.timestamp)}
          </div>
        )}
      </button>
      {hoveredId === room.roomId && (
        <button
          onClick={(e) => {
            e.stopPropagation();
            // TODO: implement this later
            // onDeleteroom(room.roomId);
          }}
          className="absolute right-3 mt-2 p-1.5 rounded-md hover:bg-destructive/10 text-destructive opacity-0 group-hover:opacity-100 transition-opacity duration-200"
        >
          <X size={16} />
        </button>
      )}
    </div>
  );
}
