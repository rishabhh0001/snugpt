"use client";

import { useEffect, useRef, useState } from "react";
import { ArrowDown, ArrowUpRight, BookOpen, BriefcaseBusiness, GraduationCap, Landmark, MapPin, Menu, SquarePen, Wifi } from "lucide-react";
import { motion, AnimatePresence, useReducedMotion } from "framer-motion";
import MessageBubble, { MessageProps } from "./MessageBubble";
import { useConversations } from "./useConversations";
import { ChatTools } from "./ChatTools";
import Sidebar from "./Sidebar";
import { PureMultimodalInput } from "@/components/ui/multimodal-ai-chat-input";
import Link from "next/link";
import { useSession } from "next-auth/react";
import { campusTopics } from "@/lib/campusTopics";


const topicIcons = [BookOpen, GraduationCap, Landmark, MapPin, BriefcaseBusiness, Wifi];

export default function ChatInterface({ initialDraft = "" }: { initialDraft?: string }) {
  const reduceMotion = useReducedMotion();
  const { conversations, activeId, activeConversation, setActiveId, createNew, updateMessages, deleteConversation } =
    useConversations();

  const [isLoading, setIsLoading] = useState(false);
  const [webSearchActive, setWebSearchActive] = useState(false);
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [isOnline, setIsOnline] = useState(true);
  const messagesEndRef = useRef<HTMLDivElement>(null);
  const messagePaneRef = useRef<HTMLDivElement>(null);
  const followScroll = useRef(true);
  const [showLatest, setShowLatest] = useState(false);
  const abortControllerRef = useRef<AbortController | null>(null);

  const { data: session } = useSession();

  const messages: MessageProps[] = activeConversation?.messages ?? [];

  const scrollToBottom = (behavior: ScrollBehavior = "smooth") => {
    messagesEndRef.current?.scrollIntoView({ behavior });
  };
  
  useEffect(() => {
    if (followScroll.current) scrollToBottom("auto");
  }, [messages, isLoading]);

  // Online / Offline Status Detection
  useEffect(() => {
    if (typeof window !== "undefined") {
      setIsOnline(navigator.onLine);
      const goOnline = () => setIsOnline(true);
      const goOffline = () => setIsOnline(false);
      window.addEventListener("online", goOnline);
      window.addEventListener("offline", goOffline);
      return () => {
        window.removeEventListener("online", goOnline);
        window.removeEventListener("offline", goOffline);
      };
    }
  }, []);

  // Keyboard shortcuts (Cmd+K / Ctrl+K for a new chat)
  useEffect(() => {
    const handleGlobalKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key === "k") {
        e.preventDefault();
        handleNew();
      }
    };
    window.addEventListener("keydown", handleGlobalKeyDown);
    return () => window.removeEventListener("keydown", handleGlobalKeyDown);
  }, [conversations]);

  // Local Offline Scoring and Search Handler
  const performOfflineSearch = async (queryText: string): Promise<string> => {
    try {
      const { getAllMaterials, getAllConversations } = await import("@/lib/db");
      const queryTokens = queryText.toLowerCase().split(/\W+/).filter(Boolean);
      if (queryTokens.length === 0) return "Please enter a valid search query.";

      const [materials, localConvs] = await Promise.all([
        getAllMaterials(),
        getAllConversations()
      ]);

      interface ScoredItem {
        title: string;
        content: string;
        source: string;
        score: number;
      }

      const scoredItems: ScoredItem[] = [];

      // Score cached study materials / sources
      for (const m of materials) {
        let score = 0;
        const contentLower = m.content.toLowerCase();
        const titleLower = m.title.toLowerCase();

        for (const token of queryTokens) {
          if (titleLower.includes(token)) score += 12; // massive boost for title match
          const count = contentLower.split(token).length - 1;
          score += count * 2; // term frequency boost
        }

        if (score > 0) {
          scoredItems.push({
            title: m.title,
            content: m.content,
            source: m.source,
            score: score
          });
        }
      }

      // Score cached historical chats
      for (const c of localConvs) {
        if (c.id === activeId) continue; // Skip active conversation content
        for (const msg of c.messages) {
          if (msg.role !== "assistant") continue;
          let score = 0;
          const contentLower = msg.content.toLowerCase();

          for (const token of queryTokens) {
            const count = contentLower.split(token).length - 1;
            score += count * 1.5; // score boost for chat matching
          }

          if (score > 0) {
            scoredItems.push({
              title: `Historical Chat: ${c.title}`,
              content: msg.content,
              source: "chat_history",
              score: score
            });
          }
        }
      }

      // Sort by score descending
      scoredItems.sort((a, b) => b.score - a.score);

      if (scoredItems.length === 0) {
        return "No matching offline documents or historical chats were found in your local database cache.\n\nPlease connect to the campus Wi-Fi network to query the complete knowledge base!";
      }

      let responseText = "📶 **[Offline Retrieval]** You are currently disconnected from the campus network. SNUGPT searched your browser's offline IndexedDB cache and retrieved the most relevant matching sections:\n\n";

      // Select top 3 items
      const topItems = scoredItems.slice(0, 3);
      for (const item of topItems) {
        responseText += `### 📚 ${item.title}\n`;
        responseText += `*Cached from: ${item.source}*\n\n`;
        responseText += `${item.content}\n\n---\n\n`;
      }

      return responseText;
    } catch (e) {
      console.error("Local search failed:", e);
      return "I encountered an error searching the local database cache. Please check your connection and try again.";
    }
  };

  const handleSubmit = async (
    e?: React.FormEvent,
    customQuery?: string,
    historyOverride?: MessageProps[],
    isRegenerate?: boolean,
    previousResponse?: string,
    isWebSearch: boolean = false
  ) => {
    e?.preventDefault();
    const queryText = (customQuery || "").trim();
    if (!queryText || isLoading) return;

    let convId = activeId;
    if (!convId) convId = createNew();

    const userMsg: MessageProps = { role: "user", content: queryText };
    const placeholderMsg: MessageProps = { role: "assistant", content: "", sources: [] };
    const baseMessages = historyOverride !== undefined ? historyOverride : messages;
    const nextMessages: MessageProps[] = [...baseMessages, userMsg, placeholderMsg];

    updateMessages(convId, nextMessages);
    setIsLoading(true);

    const abortController = new AbortController();
    abortControllerRef.current = abortController;

    // ── Local Interceptor for Offline Mode ──
    if (!isOnline) {
      try {
        const offlineMsg = await performOfflineSearch(queryText);
        const updated = [...nextMessages];
        updated[updated.length - 1] = {
          role: "assistant",
          content: abortController.signal.aborted ? "This response was stopped." : offlineMsg,
          sources: []
        };
        updateMessages(convId, updated);
      } catch (offlineErr) {
        console.error("Offline execution failure:", offlineErr);
      } finally {
        setIsLoading(false);
        abortControllerRef.current = null;
      }
      return;
    }

    let current = [...nextMessages];
    try {
      // Bypass Next.js Edge proxy to prevent "Network connection lost" timeouts on slow LLM TTFB.
      // Connect directly to the FastAPI backend (local or production).
      let endpoint = process.env.NEXT_PUBLIC_BACKEND_URL 
        ? `${process.env.NEXT_PUBLIC_BACKEND_URL}/api/chat`
        : "/_/backend/api/chat";
        
      let res = await fetch(endpoint, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        signal: abortController.signal,
        body: JSON.stringify({
          query: queryText,
          session_id: convId,
          history: baseMessages.slice(-10).map((m) => ({ role: m.role, content: m.content })),
          regenerate: !!isRegenerate,
          previous_response: previousResponse || undefined,
          web_search: isWebSearch,
          user_email: session?.user?.email || undefined,
        }),
      });

      if (!res.ok) {
        const rawText = await res.text();
        console.error("DEBUG: Raw Backend Response:", rawText);
        let errorData;
        try {
          errorData = JSON.parse(rawText);
        } catch (e) {
          errorData = { error: rawText };
        }
        const isHtml = rawText.trimStart().startsWith("<!");
        throw new Error(
          isHtml
            ? "Chat API is unavailable. Redeploy the latest version and try again."
            : errorData.error || errorData.detail || `Backend error: ${res.status}`
        );
      }
      if (!res.body) throw new Error("No response body");

      const reader = res.body.getReader();
      const decoder = new TextDecoder();
      let buffer = "";
      let streamDone = false;
      current = [...nextMessages];

      while (!streamDone) {
        const { value, done } = await reader.read();
        if (done) break;

        if (value) {
          buffer += decoder.decode(value, { stream: true });
          const lines = buffer.split("\n");
          buffer = lines.pop() ?? "";

          let shouldUpdate = false;
          for (const line of lines) {
            if (!line.startsWith("data: ")) continue;
            const dataStr = line.slice(6).trim();
            if (!dataStr) continue;

            try {
              const data = JSON.parse(dataStr);
              if (data.type === "done") { streamDone = true; break; }

              const updated = [...current];
              const last = updated[updated.length - 1];
              if (!last || last.role !== "assistant") continue;

              if (data.type === "message_id") last.id = data.id;
              else if (data.type === "sources") last.sources = data.data;
              else if (data.type === "chunk" && data.text) last.content += data.text;
              else if (data.type === "follow_ups") {
                last.follow_ups = data.data;
                last.groundedFollowups = data.grounded === true;
              }

              current = updated;
              shouldUpdate = true;
            } catch { /* skip malformed */ }
          }
          // Coalesce all SSE events from this network read into one state/IndexedDB write.
          if (shouldUpdate) updateMessages(convId!, current);
        }
      }

      // Fallback if no content streamed
      const finalMsgs = [...current];
      const last = finalMsgs[finalMsgs.length - 1];
      if (last?.role === "assistant" && !last.content.trim()) {
        last.content = "I'm having trouble generating a response right now. Please try again.";
        updateMessages(convId!, finalMsgs);
      }

      // ── Auto-Caching Retrieved Sources into Offline Library ──
      if (last && last.role === "assistant" && last.sources && last.sources.length > 0) {
        try {
          const { saveMaterial } = await import("@/lib/db");
          for (const src of last.sources) {
            const title = src.metadata?.source?.split("/")?.pop()?.split("\\")?.pop() || "Handbook Document";
            const id = src.metadata?.id || `${Date.now()}-${Math.random()}`;
            await saveMaterial({
              id: String(id),
              title: title,
              content: src.content || "",
              source: src.metadata?.source || "snu_knowledge",
              timestamp: Date.now()
            });
          }
          console.info(`Auto-cached ${last.sources.length} sources to IndexedDB offline storage.`);
        } catch (cacheErr) {
          console.error("Auto-caching failed:", cacheErr);
        }
      }

    } catch (err: any) {
      if (err.name === "AbortError") {
        console.log("Generation stopped by user.");
        const updated = [...current];
        const last = updated[updated.length - 1];
        if (last && last.role === "assistant") {
          last.content = "This response was stopped.";
        }
        updateMessages(convId!, updated);
      } else {
        console.error("Chat error:", err);
        const errMsgs = [...baseMessages, userMsg, {
          role: "assistant" as const,
          content: "I encountered a connection error. Please try again.",
        }];
        updateMessages(convId!, errMsgs);
      }
    } finally {
      setIsLoading(false);
      abortControllerRef.current = null;
    }
  };

  const handleStop = () => {
    if (abortControllerRef.current) {
      abortControllerRef.current.abort();
    }
  };

  const handleNew = () => {
    followScroll.current = true;
    setShowLatest(false);
    createNew();
    setSidebarOpen(false);
  };

  const handleSendMessage = ({ input: queryText, webSearch: isWebSearch }: { input: string; webSearch: boolean }) => {
    handleSubmit(undefined, queryText, undefined, false, undefined, isWebSearch);
  };

  const handleSelect = (id: string) => {
    followScroll.current = true;
    setShowLatest(false);
    setActiveId(id);
    setSidebarOpen(false);
  };

  return (
    <div className="flex h-screen h-[100dvh] w-full overflow-hidden" style={{ background: "var(--color-bg)" }}>

      {/* ── Desktop Sidebar ── */}
      <div className="hidden md:flex flex-shrink-0 border-r" style={{ borderColor: "var(--color-border)" }}>
        <Sidebar
          conversations={conversations}
          activeId={activeId}
          onSelect={handleSelect}
          onNew={handleNew}
          onDelete={deleteConversation}
        />
      </div>

      {/* ── Mobile Sidebar Overlay ── */}
      <AnimatePresence>
        {sidebarOpen && (
          <>
            <motion.div
              initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}
              className="fixed inset-0 z-40 md:hidden"
              style={{ background: "rgba(0,0,0,0.6)" }}
              onClick={() => setSidebarOpen(false)}
            />
            <motion.div
              initial={{ x: -280 }} animate={{ x: 0 }} exit={{ x: -280 }}
              transition={{ type: "spring", stiffness: 300, damping: 30 }}
              className="fixed left-0 top-0 bottom-0 z-50 md:hidden w-72"
            >
              <Sidebar
                conversations={conversations}
                activeId={activeId}
                onSelect={handleSelect}
                onNew={handleNew}
                onDelete={deleteConversation}
                mobile
                onClose={() => setSidebarOpen(false)}
              />
            </motion.div>
          </>
        )}
      </AnimatePresence>

      {/* ── Main Chat Area ── */}
      <div className="flex flex-col flex-1 min-w-0">

        {/* Topbar */}
        <div className="flex min-h-16 items-center gap-3 px-4 border-b flex-shrink-0 sm:px-6"
          style={{ borderColor: "var(--color-border)" }}>
          {/* Mobile hamburger */}
          <button
            type="button"
            aria-label="Open conversation history"
            className="md:hidden p-1.5 rounded-lg hover:bg-color-surface-hover transition-all active:scale-90 text-color-muted hover:text-color-text"
            onClick={() => setSidebarOpen(true)}
          >
            <Menu className="size-5" aria-hidden="true" />
          </button>

          {/* Mobile logo (visible when sidebar hidden) */}
          <Link href="/" className="md:hidden flex items-center gap-2 hover:opacity-85 transition-opacity">
            <div className="w-6 h-6 rounded-full overflow-hidden border" style={{ borderColor: "rgba(242,169,0,0.3)", background: "#fff" }}>
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src="/avatar.svg" alt="SNUGPT" className="w-full h-full object-cover" />
            </div>
            <span className="text-sm font-semibold text-color-text">SNUGPT</span>
          </Link>

          {/* Offline Pill Indicator */}
          {!isOnline && (
            <motion.div
              initial={{ opacity: 0, scale: 0.9 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 0.9 }}
              className="flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[10px] font-semibold border shadow-sm select-none"
              style={{
                background: "rgba(242, 169, 0, 0.08)",
                borderColor: "rgba(242, 169, 0, 0.3)",
                color: "var(--color-text-warning, #f2a900)"
              }}
            >
              <span className="relative flex h-1.5 w-1.5">
                <span className="animate-ping absolute inline-flex h-full w-full rounded-full opacity-75" style={{ background: "#f2a900" }}></span>
                <span className="relative inline-flex rounded-full h-1.5 w-1.5" style={{ background: "#f2a900" }}></span>
              </span>
              Offline Mode • Local DB
            </motion.div>
          )}

          <div className="hidden min-w-0 md:block">
            <p className="truncate text-sm font-semibold">{activeConversation?.title || "Campus chat"}</p>
            <p className="text-xs text-color-muted">Shiv Nadar University · Delhi NCR</p>
          </div>
          <div className="flex-1" />
          <ChatTools messages={messages} />

          <button
            onClick={handleNew}
            title="New chat"
            aria-label="New chat"
            className="p-1.5 rounded-lg transition-all active:scale-90 hover:bg-color-surface-hover text-color-muted hover:text-color-text"
          >
            <SquarePen className="w-4 h-4" />
          </button>
        </div>

        {/* Messages */}
        <div ref={messagePaneRef} className="flex-1 overflow-y-auto" onScroll={() => {
          const pane = messagePaneRef.current;
          if (!pane) return;
          followScroll.current = pane.scrollHeight - pane.scrollTop - pane.clientHeight < 100;
          setShowLatest(!followScroll.current);
        }}>
          <div className="max-w-4xl mx-auto w-full px-4 sm:px-8 pb-8 md:pb-12">
            <AnimatePresence mode="wait">
              {messages.length === 0 ? (
                <motion.div
                  key="empty"
                  initial={reduceMotion ? false : { opacity: 0, y: 12 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0 }}
                  className="mx-auto max-w-3xl py-8 sm:py-14"
                >
                  <h2 className="font-serif text-4xl tracking-tight sm:text-6xl">
                    What do you need to find?
                  </h2>
                  <p className="mt-3 max-w-xl text-sm leading-6 text-color-muted">
                    Ask about a campus rule or find the right document. Include your program and cohort if they affect the answer.
                  </p>
                  <ul className="mt-7 grid gap-2 sm:grid-cols-2 sm:gap-3">
                    {campusTopics.map((topic, index) => {
                      const Icon = topicIcons[index] ?? BookOpen;
                      return (
                      <li key={topic.name} className="campus-enter">
                        <button type="button" disabled={isLoading} onClick={() => handleSendMessage({ input: topic.question, webSearch: webSearchActive })}
                          className="group flex h-full w-full items-center gap-3 rounded-xl border border-color-border bg-color-surface p-3 text-left transition-colors hover:border-amber-500/40 focus-visible:outline-amber-400 sm:p-4">
                          <Icon aria-hidden="true" strokeWidth={1.65} className="size-5 shrink-0 text-amber-400" />
                          <span className="min-w-0 flex-1">
                            <span className="block text-sm font-semibold">{topic.name}</span>
                            <span className="mt-0.5 block text-xs text-color-muted">{topic.detail}</span>
                          </span>
                          <ArrowUpRight className="campus-arrow size-4 shrink-0 text-color-muted group-hover:text-color-text" aria-hidden="true" />
                        </button>
                      </li>
                      );
                    })}
                  </ul>
                </motion.div>
              ) : (
                <motion.div key="messages" initial={{ opacity: 0 }} animate={{ opacity: 1 }}>
                  {messages.map((msg, i) => (
                    <MessageBubble
                      key={i}
                      message={msg}
                      chatId={activeId || undefined}
                      isLast={i === messages.length - 1}
                      isTyping={isLoading && i === messages.length - 1}
                      onFollowUpClick={(text) => handleSendMessage({ input: text, webSearch: webSearchActive })}
                      onRegenerate={
                        msg.role === "assistant" && i > 0
                          ? () => {
                              const userPrompt = messages[i - 1];
                              if (userPrompt && userPrompt.role === "user") {
                                const baseHistory = messages.slice(0, i - 1);
                                handleSubmit(undefined, userPrompt.content, baseHistory, true, msg.content, webSearchActive);
                              }
                            }
                          : undefined
                      }
                    />
                  ))}
                  <div ref={messagesEndRef} />
                </motion.div>
              )}
            </AnimatePresence>
          </div>
        </div>


        {/* ── Input bar ── */}
        <div className="flex-shrink-0 px-2 sm:px-4 pb-3 sm:pb-4 pt-1.5 sm:pt-2 relative"
          style={{ background: "linear-gradient(to top, var(--color-bg) 70%, transparent)" }}>
          <div className="max-w-4xl mx-auto relative sm:px-4">
            {showLatest && messages.length > 0 && (
              <button type="button" className="absolute -top-10 left-1/2 z-10 flex -translate-x-1/2 items-center gap-1.5 rounded-full border border-color-border bg-color-surface px-3 py-1.5 text-xs shadow"
                onClick={() => { followScroll.current = true; setShowLatest(false); scrollToBottom("auto"); }}>
                <ArrowDown className="size-3.5" aria-hidden="true" /> Latest message
              </button>
            )}
            <PureMultimodalInput
              initialDraft={initialDraft}
              hideSuggestions
              chatId={activeId || "new-chat"}
              messages={messages.map((m, i) => ({ id: `${i}`, content: m.content, role: m.role }))}
              webSearchActive={webSearchActive}
              setWebSearchActive={setWebSearchActive}
              onSendMessage={handleSendMessage}
              onStopGenerating={handleStop}
              isGenerating={isLoading}
              canSend={!isLoading}
              selectedVisibilityType="private"
            />
            <p className="text-center text-[10px] mt-2" style={{ color: "var(--color-muted)" }}>
              SNUGPT is an unofficial student assistant and can make mistakes. Verify critical info on{" "}
              <a href="https://snu.edu.in" target="_blank" rel="noopener noreferrer"
                className="underline underline-offset-2 hover:text-color-text transition-colors">
                snu.edu.in
              </a>
            </p>
          </div>
        </div>
      </div>
    </div>
  );
}
