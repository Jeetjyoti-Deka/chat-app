"use client";

// "@alice is typing…" under the message list. Rooms are one-to-one for now,
// so the only possible typer is the other user; if group rooms arrive this
// needs a user-id -> name lookup.

export function TypingIndicator({ username }: { username: string | null }) {
  // Always rendered, fixed height: the message list doesn't jump when the
  // indicator appears or disappears.
  return (
    <div className="h-5 px-6 text-xs text-muted-foreground" aria-live="polite">
      {username && (
        <span className="inline-flex items-center gap-1.5">
          <span className="inline-flex gap-0.5" aria-hidden>
            <span className="h-1 w-1 rounded-full bg-muted-foreground animate-bounce [animation-delay:-0.3s]" />
            <span className="h-1 w-1 rounded-full bg-muted-foreground animate-bounce [animation-delay:-0.15s]" />
            <span className="h-1 w-1 rounded-full bg-muted-foreground animate-bounce" />
          </span>
          @{username} is typing…
        </span>
      )}
    </div>
  );
}
