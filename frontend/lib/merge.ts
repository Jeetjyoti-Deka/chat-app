import type { ChatMessage } from "./types/message";

// Union of two message lists, deduplicated by seq, sorted ascending.
// The same message can legitimately arrive twice (live frame + catch-up
// fetch, or ack + catch-up); seq is its identity within a room.
export function mergeBySeq(
  existing: ChatMessage[],
  incoming: ChatMessage[],
): ChatMessage[] {
  if (incoming.length === 0) return existing;
  const bySeq = new Map<number, ChatMessage>();
  for (const m of existing) bySeq.set(m.seq, m);
  for (const m of incoming) bySeq.set(m.seq, m);
  return [...bySeq.values()].sort((a, b) => a.seq - b.seq);
}

// The highest seq N such that every message from the first one held up to N
// is present. Catch-up asks for ?after=N, so a hole anywhere (a frame missed
// while a page was loading, or while the socket was down) refills itself.
// Returns null when nothing is held: the caller loads the latest page instead.
export function contiguousEnd(messages: ChatMessage[]): number | null {
  if (messages.length === 0) return null;
  let end = messages[0].seq;
  for (let i = 1; i < messages.length; i++) {
    if (messages[i].seq !== end + 1) break;
    end = messages[i].seq;
  }
  return end;
}

export function hasGap(messages: ChatMessage[]): boolean {
  return (
    messages.length > 0 &&
    contiguousEnd(messages) !== messages[messages.length - 1].seq
  );
}

const encoder = new TextEncoder();

// The server limits text by UTF-8 bytes (maxTextBytes in realtime/hub.go),
// not by JS string length.
export const MAX_TEXT_BYTES = 4096;
export function textBytes(text: string): number {
  return encoder.encode(text).length;
}
