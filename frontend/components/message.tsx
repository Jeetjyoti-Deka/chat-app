"use client";

import { useChat } from "@/contexts/chat-context";
import type { ChatMessage, PendingMessage } from "@/lib/types/message";
import { cn, formatMessageTime } from "@/lib/utils";

type MessageProps =
  | { kind: "stored"; message: ChatMessage; isMine: boolean }
  | { kind: "pending"; message: PendingMessage };

export function Message(props: MessageProps) {
  const { retry, discard } = useChat();
  const isMine = props.kind === "pending" || props.isMine;
  const pending = props.kind === "pending" ? props.message : null;

  return (
    <div
      className={cn(
        "flex gap-3 animate-in-up",
        isMine ? "justify-end" : "justify-start",
      )}
    >
      <div
        className={cn(
          "max-w-xs lg:max-w-md px-4 py-2 rounded-2xl transition-all duration-300 ease-out",
          isMine
            ? "bg-primary text-primary-foreground rounded-br-sm"
            : "bg-muted text-muted-foreground rounded-bl-sm",
          pending?.status === "sending" && "opacity-60",
          pending?.status === "failed" && "ring-2 ring-destructive",
        )}
      >
        <p className="text-sm leading-relaxed whitespace-pre-wrap wrap-break-word">
          {props.message.text}
        </p>
        <p
          className={cn(
            "text-xs mt-1 opacity-70",
            isMine ? "text-primary-foreground" : "text-muted-foreground",
          )}
        >
          {pending?.status === "sending" && "sending…"}
          {pending?.status === "failed" && (
            <>
              {pending.error ?? "failed"} ·{" "}
              <button className="underline" onClick={() => retry(pending.clientMsgId)}>
                retry
              </button>{" "}
              ·{" "}
              <button className="underline" onClick={() => discard(pending.clientMsgId)}>
                discard
              </button>
            </>
          )}
          {!pending && formatMessageTime(props.message.createdAt)}
        </p>
      </div>
    </div>
  );
}
