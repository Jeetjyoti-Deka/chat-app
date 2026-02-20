"use client";

import { roomsApi } from "@/lib/api/rooms";
import { Message } from "@/lib/types/message";
import { RoomPreview } from "@/lib/types/room";
import { useParams } from "next/navigation";
import { createContext, useContext, useEffect, useState } from "react";

type RoomContextType = {
  rooms: RoomPreview[];
  roomsLoading: boolean;
  addNewRoom: (room: RoomPreview) => void;
  activeRoom: string | undefined;
  updateRoom: (roomId: string, lastMessage: Message) => void;
};

const RoomContext = createContext<RoomContextType | null>(null);

export function RoomsProvider({ children }: { children: React.ReactNode }) {
  const params = useParams();
  const activeRoomId = params.roomId as string | undefined;
  const [rooms, setRooms] = useState<RoomPreview[]>([]);
  const [roomsLoading, setRoomsLoading] = useState(true);

  const addNewRoom = (room: RoomPreview) => {
    setRooms((prev) => [room, ...prev]);
  };

  const updateRoom = (roomId: string, lastMessage: Message) => {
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

  async function getRooms() {
    try {
      const data = await roomsApi.list();

      setRooms(data.rooms);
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
        activeRoom: activeRoomId,
        updateRoom,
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
