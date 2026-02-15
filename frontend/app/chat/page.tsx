"use client";

import { useState, useRef, useEffect } from "react";
import { ChatHeader } from "@/components/chat-header";
import { Message } from "@/components/message";
import { ChatInput } from "@/components/chat-input";
import { ChatSidebar } from "@/components/chat-sidebar";
import { UserSearchDialog } from "@/components/user-search-dialog";

interface ChatMessage {
  id: string;
  role: "user" | "assistant";
  content: string;
  timestamp: string;
}

interface Conversation {
  id: string;
  name: string;
  messages: ChatMessage[];
}

export default function Home() {
  const [conversations, setConversations] = useState<Conversation[]>([
    {
      id: "1",
      name: "Alice",
      messages: [
        {
          id: "1",
          role: "assistant",
          content: "Hey! How are you doing today?",
          timestamp: "2:30 PM",
        },
      ],
    },
    {
      id: "2",
      name: "Bob",
      messages: [
        {
          id: "1",
          role: "assistant",
          content: "Great to chat with you! What's up?",
          timestamp: "1:15 PM",
        },
      ],
    },
    {
      id: "3",
      name: "Charlie",
      messages: [
        {
          id: "1",
          role: "assistant",
          content: "Hey there! Looking forward to our conversation.",
          timestamp: "11:45 AM",
        },
      ],
    },
  ]);
  const [activeConversationId, setActiveConversationId] = useState("1");
  const [isLoading, setIsLoading] = useState(false);
  const [showUserSearch, setShowUserSearch] = useState(false);
  const messagesEndRef = useRef<HTMLDivElement>(null);
  const scrollAreaRef = useRef<HTMLDivElement>(null);

  const activeConversation = conversations.find(
    (c) => c.id === activeConversationId,
  );
  const messages = activeConversation?.messages || [];

  const scrollToBottom = () => {
    messagesEndRef.current?.scrollIntoView({ behavior: "smooth" });
  };

  useEffect(() => {
    scrollToBottom();
  }, [messages]);

  const getTimestamp = () => {
    return new Date().toLocaleTimeString("en-US", {
      hour: "2-digit",
      minute: "2-digit",
    });
  };

  const handleSendMessage = async (content: string) => {
    const userMessage: ChatMessage = {
      id: "id",
      role: "user",
      content,
      timestamp: getTimestamp(),
    };

    setConversations((prev) =>
      prev.map((conv) =>
        conv.id === activeConversationId
          ? { ...conv, messages: [...conv.messages, userMessage] }
          : conv,
      ),
    );
    setIsLoading(true);

    // Simulate a response with a delay
    setTimeout(() => {
      const assistantMessage: ChatMessage = {
        id: (Date.now() + 1).toString(),
        role: "assistant",
        content: generateResponse(content),
        timestamp: getTimestamp(),
      };
      setConversations((prev) =>
        prev.map((conv) =>
          conv.id === activeConversationId
            ? { ...conv, messages: [...conv.messages, assistantMessage] }
            : conv,
        ),
      );
      setIsLoading(false);
    }, 800);
  };

  const handleUserSelect = (user: { id: string; username: string }) => {
    // Check if conversation with this user already exists
    const existingConversation = conversations.find((c) => c.id === user.id);

    if (existingConversation) {
      setActiveConversationId(user.id);
      return;
    }

    // Create new conversation with selected user
    const newConversation: Conversation = {
      id: user.id,
      name: user.username,
      messages: [
        {
          id: "1",
          role: "assistant",
          content: `Hey! I'm ${user.username}. How can I help you today?`,
          timestamp: getTimestamp(),
        },
      ],
    };
    setConversations((prev) => [newConversation, ...prev]);
    setActiveConversationId(user.id);
  };

  const handleDeleteConversation = (id: string) => {
    setConversations((prev) => prev.filter((conv) => conv.id !== id));
    if (activeConversationId === id) {
      setActiveConversationId(
        conversations.find((c) => c.id !== id)?.id || "1",
      );
    }
  };

  const handleNewConversation = () => {
    // Implement new conversation logic here
  };

  const generateResponse = (input: string): string => {
    const responses: Record<string, string> = {
      hello:
        "Hello! Thanks for reaching out. What would you like to chat about?",
      hi: "Hi there! How can I assist you today?",
      how: "I'm doing great, thanks for asking! How about you?",
      help: "Of course! I'm here to help. What do you need assistance with?",
      bye: "See you later! Feel free to come back anytime.",
      thanks: "You're welcome! Is there anything else I can help you with?",
    };

    const input_lower = input.toLowerCase();
    for (const [key, value] of Object.entries(responses)) {
      if (input_lower.includes(key)) {
        return value;
      }
    }

    return "That's interesting! Tell me more about what you're thinking. This is a demo, so I'm using predefined responses. In a real application, I'd be connected to an AI model!";
  };

  const sidebarConversations = conversations.map((conv) => ({
    id: conv.id,
    name: conv.name,
    lastMessage: conv.messages[conv.messages.length - 1]?.content.slice(0, 40),
    timestamp: conv.messages[conv.messages.length - 1]?.timestamp,
  }));

  return (
    <div className="flex h-screen bg-background">
      <ChatSidebar
        conversations={sidebarConversations}
        activeConversationId={activeConversationId}
        onSelectConversation={setActiveConversationId}
        onNewConversation={() => setShowUserSearch(true)}
        onDeleteConversation={handleDeleteConversation}
      />

      <div className="flex-1 flex flex-col">
        <ChatHeader
          title={activeConversation?.name || "Chat"}
          subtitle="A smooth conversation"
        />

        <div
          ref={scrollAreaRef}
          className="flex-1 overflow-y-auto p-6 space-y-4 scrollbar-thin scrollbar-thumb-primary/20 scrollbar-track-transparent"
        >
          {messages.map((message) => (
            <Message
              key={message.id}
              role={message.role}
              content={message.content}
              timestamp={message.timestamp}
            />
          ))}

          {isLoading && (
            <div className="flex gap-3 animate-in-up">
              <div className="flex gap-1 items-center px-4 py-3 rounded-2xl bg-muted rounded-bl-sm">
                <div className="h-2 w-2 rounded-full bg-muted-foreground animate-pulse-subtle" />
                <div className="h-2 w-2 rounded-full bg-muted-foreground animate-pulse-subtle animation-delay-100" />
                <div className="h-2 w-2 rounded-full bg-muted-foreground animate-pulse-subtle animation-delay-200" />
              </div>
            </div>
          )}

          <div ref={messagesEndRef} />
        </div>

        <div className="border-t border-border bg-card p-6">
          <ChatInput onSendMessage={handleSendMessage} disabled={isLoading} />
        </div>
      </div>

      {/* User Search Dialog */}
      <UserSearchDialog
        isOpen={showUserSearch}
        onClose={() => setShowUserSearch(false)}
        onSelectUser={handleUserSelect}
        existingConversationIds={conversations.map((c) => c.id)}
      />
    </div>
  );
}
