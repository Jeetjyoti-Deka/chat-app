"use client";

import { roomsApi } from "@/lib/api/rooms";
import type { ChatMessage } from "@/lib/types/message";
import { roomFromRow, type RoomPreview } from "@/lib/types/room";
import { useParams } from "next/navigation";
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { useUser } from "./user-context";

type RoomContextType = {
  rooms: RoomPreview[];
  roomsLoading: boolean;
  activeRoomId: string | undefined;
  activeRoom: RoomPreview | undefined;
  refreshRooms: () => Promise<void>;
  // Update the sidebar preview from a message (live frame or own ack).
  applyMessage: (msg: ChatMessage) => void;
  // Advance my read marker locally and on the server.
  markRead: (roomId: string, seq: number) => void;
};

const RoomContext = createContext<RoomContextType | null>(null);

function sortKey(r: RoomPreview): string {
  return r.lastMessage?.createdAt ?? r.createdAt;
}

function sortRooms(rooms: RoomPreview[]): RoomPreview[] {
  // Newest activity first, like GET /rooms.
  return [...rooms].sort((a, b) => sortKey(b).localeCompare(sortKey(a)));
}

export function RoomsProvider({ children }: { children: React.ReactNode }) {
  const params = useParams();
  const activeRoomId = params.roomId as string | undefined;
  const { currentUser } = useUser();
  const meRef = useRef<string | undefined>(undefined);
  meRef.current = currentUser?.id;

  const [rooms, setRoomsState] = useState<RoomPreview[]>([]);
  const roomsRef = useRef<RoomPreview[]>([]);
  const setRooms = (next: RoomPreview[]) => {
    roomsRef.current = next;
    setRoomsState(next);
  };
  const [roomsLoading, setRoomsLoading] = useState(true);

  const refreshRooms = useCallback(async () => {
    try {
      const data = await roomsApi.list();
      setRooms(sortRooms((data.rooms ?? []).map(roomFromRow)));
    } catch (err) {
      console.error(err);
    } finally {
      setRoomsLoading(false);
    }
  }, []);

  useEffect(() => {
    void refreshRooms();
  }, [refreshRooms]);

  const applyMessage = useCallback(
    (msg: ChatMessage) => {
      const current = roomsRef.current;
      const room = current.find((r) => r.roomId === msg.roomId);
      if (!room) {
        // Someone started a chat with me: the room isn't in my list yet.
        void refreshRooms();
        return;
      }
      const isNewest = msg.seq >= (room.lastMessage?.seq ?? 0);
      const updated: RoomPreview = {
        ...room,
        lastSeq: Math.max(room.lastSeq, msg.seq),
        lastMessage: isNewest
          ? {
              seq: msg.seq,
              senderId: msg.senderId,
              text: msg.text,
              createdAt: msg.createdAt,
            }
          : room.lastMessage,
        // Sending advances the sender's own read marker (server does the same).
        myLastRead:
          msg.senderId === meRef.current
            ? Math.max(room.myLastRead, msg.seq)
            : room.myLastRead,
      };
      setRooms(
        sortRooms(current.map((r) => (r.roomId === msg.roomId ? updated : r))),
      );
    },
    [refreshRooms],
  );

  const markRead = useCallback((roomId: string, seq: number) => {
    const current = roomsRef.current;
    const room = current.find((r) => r.roomId === roomId);
    if (!room || seq <= room.myLastRead) return;
    setRooms(
      current.map((r) => (r.roomId === roomId ? { ...r, myLastRead: seq } : r)),
    );
    roomsApi.markRead(roomId, seq).catch((e) => console.error(e));
  }, []);

  const activeRoom = useMemo(
    () => rooms.find((r) => r.roomId === activeRoomId),
    [rooms, activeRoomId],
  );

  return (
    <RoomContext.Provider
      value={{
        rooms,
        roomsLoading,
        activeRoomId,
        activeRoom,
        refreshRooms,
        applyMessage,
        markRead,
      }}
    >
      {children}
    </RoomContext.Provider>
  );
}

export const useRooms = () => {
  const ctx = useContext(RoomContext);
  if (!ctx) throw new Error("useRooms must be used inside RoomsProvider");
  return ctx;
};
