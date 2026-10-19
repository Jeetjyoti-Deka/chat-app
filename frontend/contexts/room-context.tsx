"use client";

import { roomsApi } from "@/lib/api/rooms";
import { PresenceMessage, TextMessage } from "@/lib/types/message";
import { RoomPreview } from "@/lib/types/room";
import { useParams } from "next/navigation";
import { createContext, useContext, useEffect, useMemo, useState } from "react";

type RoomContextType = {
  rooms: RoomPreview[];
  roomsLoading: boolean;
  addNewRoom: (room: RoomPreview) => void;
  activeRoom: RoomPreview | undefined;
  updateRoom: (roomId: string, lastMessage: TextMessage) => void;
  updatePresence: (roomId: string, presenceMessage: PresenceMessage) => void;
  activeRoomId: string | undefined;
};

const RoomContext = createContext<RoomContextType | null>(null);

export function RoomsProvider({ children }: { children: React.ReactNode }) {
  const params = useParams();
  const activeRoomId = params.roomId as string | undefined;
  const [rooms, setRooms] = useState<RoomPreview[]>([]);
  const [roomsLoading, setRoomsLoading] = useState(true);

  console.log("rooms: ", rooms);

  const activeRoom = useMemo(() => {
    return rooms.find((r) => r.roomId === activeRoomId);
  }, [rooms, activeRoomId]);

  const addNewRoom = (room: RoomPreview) => {
    setRooms((prev) => [room, ...prev]);
  };

  const updateRoom = (roomId: string, lastMessage: TextMessage) => {
    setRooms((prev) =>
      prev.map((r) => {
        if (r.roomId == roomId) {
          return { ...r, lastMessage };
        } else {
          return r;
        }
      }),
    );
  };

  const updatePresence = (roomId: string, presenceMessage: PresenceMessage) => {
    console.log("presence message: ", presenceMessage);
    setRooms((prev) =>
      prev.map((room) => {
        if (
          room.roomId === roomId &&
          room.otherUser.id === presenceMessage.senderId
        ) {
          return {
            ...room,
            otherUser: {
              ...room.otherUser,
              isOnline: presenceMessage.payload.isOnline,
            },
          };
        }
        return room;
      }),
    );
  };

  async function getRooms() {
    try {
      const data = await roomsApi.list();

      setRooms(data.rooms || []);
    } catch (err) {
      console.error(err);
    } finally {
      setRoomsLoading(false);
    }
  }

  useEffect(() => {
    getRooms();
  }, []);

  return (
    <RoomContext.Provider
      value={{
        rooms,
        roomsLoading,
        addNewRoom,
        activeRoom,
        updateRoom,
        updatePresence,
        activeRoomId,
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
