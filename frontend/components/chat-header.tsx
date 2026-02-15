"use client";

import { MessageCircle } from "lucide-react";

interface ChatHeaderProps {
  title?: string;
  subtitle?: string;
}

export function ChatHeader({
  title = "Minimalist Chat",
  subtitle = "A smooth, elegant conversation experience",
}: ChatHeaderProps) {
  return (
    <div className="animate-in-down border-b border-border bg-card p-6">
      <div className="flex items-center gap-3">
        <div className="p-2 rounded-full bg-primary/10">
          <MessageCircle className="h-5 w-5 text-primary" />
        </div>
        <div>
          <h1 className="text-xl font-semibold text-foreground">{title}</h1>
          <p className="text-sm text-muted-foreground">{subtitle}</p>
        </div>
      </div>
    </div>
  );
}
