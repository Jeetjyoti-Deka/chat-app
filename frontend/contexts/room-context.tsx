"use client";

import { roomsApi } from "@/lib/api/rooms";
import { RoomPreview } from "@/lib/types/room";
import { createContext, useContext, useEffect, useState } from "react";

type RoomContextType = {
  rooms: RoomPreview[];
  roomsLoading: boolean;
  addNewRoom: (room: RoomPreview) => void;
};

const RoomContext = createContext<RoomContextType | null>(null);

export function RoomsProvider({ children }: { children: React.ReactNode }) {
  const [rooms, setRooms] = useState<RoomPreview[]>([]);
  const [roomsLoading, setRoomsLoading] = useState(true);

  const addNewRoom = (room: RoomPreview) => {
    setRooms((prev) => [...prev, room]);
  };

  useEffect(() => {
    async function load() {
      try {
        const data = await roomsApi.list();

        setRooms(data.rooms);
      } catch (err) {
        console.error(err);
      } finally {
        setRoomsLoading(false);
      }
    }

    load();
  }, []);

  return (
    <RoomContext.Provider value={{ rooms, roomsLoading, addNewRoom }}>
      {children}
    </RoomContext.Provider>
  );
}

export const useRooms = () => {
  const ctx = useContext(RoomContext);
  if (!ctx) throw new Error("useRooms must be used inside RoomsProvider");
  return ctx;
};
