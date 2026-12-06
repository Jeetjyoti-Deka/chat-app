"use client";

import { ChatHeader } from "@/components/chat-header";
import { ChatInput } from "@/components/chat-input";
import { Message } from "@/components/message";
import { TypingIndicator } from "@/components/typing-indicator";
import { useChat } from "@/contexts/chat-context";
import { useRooms } from "@/contexts/room-context";
import { useUser } from "@/contexts/user-context";
import { useEffect, useLayoutEffect, useRef } from "react";

export default function ChatPage() {
  const scrollAreaRef = useRef<HTMLDivElement>(null);
  const { roomState, pendingFor, openRoom, loadOlder, typingIn } = useChat();
  const { roomsLoading, activeRoom, activeRoomId, markRead } = useRooms();
  const { currentUser, userLoading } = useUser();

  const state = activeRoomId ? roomState(activeRoomId) : undefined;
  const messages = state?.messages ?? [];
  const pending = activeRoomId ? pendingFor(activeRoomId) : [];
  const newestSeq = messages.length ? messages[messages.length - 1].seq : 0;

  useEffect(() => {
    if (activeRoomId) openRoom(activeRoomId);
  }, [activeRoomId, openRoom]);

  // Mark read when new messages show up while the tab is visible.
  useEffect(() => {
    if (!activeRoomId || newestSeq === 0) return;
    if (document.visibilityState !== "visible") return;
    markRead(activeRoomId, newestSeq);
  }, [activeRoomId, newestSeq, markRead]);

  useEffect(() => {
    const onVisible = () => {
      if (document.visibilityState === "visible" && activeRoomId && newestSeq) {
        markRead(activeRoomId, newestSeq);
      }
    };
    document.addEventListener("visibilitychange", onVisible);
    return () => document.removeEventListener("visibilitychange", onVisible);
  }, [activeRoomId, newestSeq, markRead]);

  // Scrolling: stick to the bottom when a new message arrives at the end,
  // keep the reading position when older messages are prepended.
  const firstSeq = messages[0]?.seq;
  const prevFirstSeq = useRef<number | undefined>(undefined);
  const prevHeight = useRef(0);
  useLayoutEffect(() => {
    const el = scrollAreaRef.current;
    if (!el) return;
    const prepended =
      prevFirstSeq.current !== undefined &&
      firstSeq !== undefined &&
      firstSeq < prevFirstSeq.current;
    if (prepended) {
      el.scrollTop += el.scrollHeight - prevHeight.current;
    } else {
      el.scrollTop = el.scrollHeight;
    }
    prevFirstSeq.current = firstSeq;
    prevHeight.current = el.scrollHeight;
  }, [firstSeq, newestSeq, pending.length]);

  if (userLoading || roomsLoading) {
    return <div className="w-full h-full flex items-center justify-center">loading...</div>;
  }

  if (!activeRoom) {
    return (
      <div className="w-full h-full flex items-center justify-center text-muted-foreground">
        Conversation not found.
      </div>
    );
  }

  return (
    <div className="flex-1 flex flex-col min-w-0">
      <ChatHeader />

      <div
        ref={scrollAreaRef}
        className="flex-1 overflow-y-auto p-6 space-y-4 scrollbar-thin scrollbar-thumb-primary/20 scrollbar-track-transparent"
      >
        {state?.hasOlder && (
          <div className="flex justify-center">
            <button
              onClick={() => loadOlder(activeRoom.roomId)}
              disabled={state.loadingOlder}
              className="text-xs text-primary hover:underline disabled:opacity-50"
            >
              {state.loadingOlder ? "loading…" : "Load older messages"}
            </button>
          </div>
        )}

        {(!state || state.status === "loading") && messages.length === 0 && (
          <div className="text-center text-sm text-muted-foreground">loading...</div>
        )}
        {state?.status === "error" && (
          <div className="text-center text-sm text-destructive">
            Couldn&apos;t load messages.{" "}
            <button className="underline" onClick={() => openRoom(activeRoom.roomId)}>
              Try again
            </button>
          </div>
        )}
        {state?.status === "ready" && messages.length === 0 && pending.length === 0 && (
          <div className="text-center text-sm text-muted-foreground">
            No messages yet. Say hi!
          </div>
        )}

        {messages.map((m) => (
          <Message
            key={m.seq}
            kind="stored"
            message={m}
            isMine={m.senderId === currentUser?.id}
          />
        ))}
        {pending.map((p) => (
          <Message key={p.clientMsgId} kind="pending" message={p} />
        ))}
      </div>

      <TypingIndicator
        username={
          typingIn(activeRoom.roomId).includes(activeRoom.otherUser.id)
            ? activeRoom.otherUser.username
            : null
        }
      />

      <div className="border-t border-border bg-card p-6">
        <ChatInput roomId={activeRoom.roomId} />
      </div>
    </div>
  );
}
