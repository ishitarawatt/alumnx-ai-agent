"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import { day, time, tokens, usd } from "@/lib/format";
import type { ChatEvent, ChatMessage, ConversationSummary, Rating } from "@/lib/types";
import { BackIcon, ClipIcon, CloseIcon, FileIcon, PersonIcon, PlusIcon, SendIcon, TrashIcon } from "./icons";
import { MemorySheet } from "./MemorySheet";
import { Message } from "./Message";
import { Sheet } from "./Sheet";
import { UsageTable } from "./UsageTable";

const STARTERS = [
  "What does the FDE Accelerator cost?",
  "Which program suits a fresher?",
  "What does a week in the Accelerator look like?",
  "How do I join the FDE Talent Hunt?",
];

const MAX_FILE = 4 * 1024 * 1024;

const setUrl = (id: string | null) => window.history.replaceState(null, "", id ? `/?c=${id}` : "/");

export function ChatApp() {
  const [chats, setChats] = useState<ConversationSummary[]>([]);
  const [activeId, setActiveId] = useState<string | null>(null);
  const [title, setTitle] = useState("");
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [status, setStatus] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [draft, setDraft] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const [showList, setShowList] = useState(false);
  const [sheet, setSheet] = useState<"memory" | { usageOf: string } | null>(null);
  const [removing, setRemoving] = useState<string | null>(null);

  const scroller = useRef<HTMLDivElement>(null);
  const picker = useRef<HTMLInputElement>(null);
  const input = useRef<HTMLTextAreaElement>(null);
  const activeRef = useRef<string | null>(null);

  const activate = useCallback((id: string | null) => {
    activeRef.current = id;
    setActiveId(id);
    setUrl(id);
  }, []);

  const loadChats = useCallback(async () => setChats(await (await fetch("/api/conversations")).json()), []);

  const openChat = useCallback(async (id: string) => {
    activate(id);
    setShowList(false);
    setError(null);
    setStatus(null);
    const response = await fetch(`/api/conversations/${id}`);
    if (!response.ok) return activate(null);
    const chat = await response.json();
    if (activeRef.current !== id) return;
    setTitle(chat.title);
    setMessages(chat.messages);
  }, [activate]);

  const newChat = useCallback(() => {
    activate(null);
    setTitle("");
    setMessages([]);
    setError(null);
    setStatus(null);
    setShowList(false);
    input.current?.focus();
  }, [activate]);

  useEffect(() => {
    loadChats();
    const id = new URLSearchParams(window.location.search).get("c");
    if (id) openChat(id);
  }, [loadChats, openChat]);

  useEffect(() => {
    const box = scroller.current;
    if (!box) return;
    const behavior = messages.length > 2 ? "smooth" : "auto";
    const last = box.querySelector<HTMLElement>(".thread > .row:last-child");
    // A reply taller than the screen opens at its first line, so nobody has to scroll up to start reading.
    if (last?.classList.contains("theirs") && last.offsetHeight > box.clientHeight) last.scrollIntoView({ block: "start", behavior });
    else box.scrollTo({ top: box.scrollHeight, behavior });
  }, [messages.length, status, error]);

  useEffect(() => {
    const el = input.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${Math.min(el.scrollHeight, 130)}px`;
  }, [draft]);

  const chooseFile = (f: File | undefined) => {
    if (!f) return;
    if (!/\.(pdf|docx)$/i.test(f.name)) return setError("Please attach a PDF or Word (.docx) resume.");
    if (f.size > MAX_FILE) return setError("That file is over 4 MB. Please attach a smaller one.");
    setError(null);
    setFile(f);
    input.current?.focus();
  };

  const send = async (text: string, attached: File | null) => {
    if ((!text && !attached) || status) return;
    const mine: ChatMessage = {
      id: crypto.randomUUID(),
      role: "user",
      content: text,
      createdAt: new Date().toISOString(),
      attachment: attached ? { name: attached.name, kind: /\.pdf$/i.test(attached.name) ? "pdf" : "docx" } : undefined,
    };
    setMessages((m) => [...m, mine]);
    setDraft("");
    setFile(null);
    setError(null);
    setStatus("typing");

    const undo = (reason: string) => {
      setMessages((m) => m.filter((x) => x.id !== mine.id));
      setDraft(text);
      setFile(attached);
      setError(reason);
    };

    let chatId = activeRef.current;
    const isOpen = () => activeRef.current === chatId;
    try {
      const body = new FormData();
      body.set("message", text);
      if (chatId) body.set("conversationId", chatId);
      if (attached) body.set("file", attached);
      const response = await fetch("/api/chat", { method: "POST", body });
      if (!response.ok || !response.body) {
        undo((await response.json().catch(() => null))?.error ?? "Couldn't send that. Please try again.");
        return;
      }
      const reader = response.body.pipeThrough(new TextDecoderStream()).getReader();
      let buffer = "";
      for (;;) {
        const { value, done } = await reader.read();
        if (done) break;
        buffer += value;
        const lines = buffer.split("\n");
        buffer = lines.pop()!;
        for (const line of lines.filter(Boolean)) {
          const event = JSON.parse(line) as ChatEvent;
          if (event.type === "start") {
            if (isOpen()) {
              chatId = event.conversationId;
              activate(chatId);
              setTitle(event.title);
            } else chatId = event.conversationId;
          } else if (!isOpen()) continue;
          else if (event.type === "status") setStatus(event.text);
          else if (event.type === "done") setMessages((m) => [...m, event.message]);
          else setError(event.text);
        }
      }
    } catch {
      if (isOpen()) undo("You seem to be offline. Your message is still here, so try again.");
    } finally {
      if (isOpen()) setStatus(null);
      loadChats();
    }
  };

  const rate = async (id: string, rating: Rating | null) => {
    const before = messages.find((m) => m.id === id)?.rating ?? null;
    const apply = (value: Rating | null) => setMessages((all) => all.map((m) => (m.id === id ? { ...m, rating: value } : m)));
    apply(rating);
    const response = await fetch("/api/feedback", { method: "POST", body: JSON.stringify({ messageId: id, rating }) }).catch(() => null);
    if (!response?.ok) apply(before);
  };

  const removeChat = async (id: string) => {
    await fetch(`/api/conversations/${id}`, { method: "DELETE" });
    setRemoving(null);
    if (id === activeId) newChat();
    loadChats();
  };

  /** The topic and sentiment step runs after the reply, so the sheet reads the latest numbers. */
  const openUsage = async (id: string) => {
    setSheet({ usageOf: id });
    if (!activeId) return;
    const chat = await (await fetch(`/api/conversations/${activeId}`)).json();
    if (activeRef.current === activeId && chat.messages) setMessages(chat.messages);
  };

  const total = messages.reduce(
    (sum, m) => ({ tokens: sum.tokens + (m.usage ? m.usage.inputTokens + m.usage.outputTokens : 0), usd: sum.usd + (m.usage?.costUsd ?? 0) }),
    { tokens: 0, usd: 0 },
  );
  const usageMessage = sheet && sheet !== "memory" ? messages.find((m) => m.id === sheet.usageOf) : undefined;

  return (
    <div className={`app ${showList ? "show-list" : ""}`}>
      <aside aria-label="Your chats">
        <header className="bar">
          <h1>Chats</h1>
          <button className="icon" onClick={newChat} aria-label="New chat"><PlusIcon /></button>
        </header>
        {chats.length === 0 && <p className="muted pad">Your chats will be saved here.</p>}
        <ul className="chats">
          {chats.map((c) => (
            <li key={c.id} className={c.id === activeId ? "active" : ""}>
              <button className="chat" onClick={() => openChat(c.id)}>
                <span className="chat-top"><b>{c.title}</b><time>{day(c.updatedAt) === "Today" ? time(c.updatedAt) : day(c.updatedAt)}</time></span>
                <span className="chat-preview">{c.preview.replace(/[*_]/g, "")}</span>
              </button>
              {removing === c.id
                ? <button className="delete-now" onClick={() => removeChat(c.id)} onBlur={() => setRemoving(null)} autoFocus>Delete?</button>
                : <button className="icon delete" onClick={() => setRemoving(c.id)} aria-label={`Delete chat: ${c.title}`}><TrashIcon /></button>}
            </li>
          ))}
        </ul>
        <footer>Built by Ishita Rawat for the FDE Talent Hunt. <a href="/dashboard">Dashboard</a></footer>
      </aside>

      <main
        onDragOver={(e) => e.preventDefault()}
        onDrop={(e) => {
          e.preventDefault();
          chooseFile(e.dataTransfer.files[0]);
        }}
      >
        <header className="bar">
          <button className="icon back" onClick={() => setShowList(true)} aria-label="All chats"><BackIcon /></button>
          <span className="avatar" aria-hidden="true">A</span>
          <div className="who">
            <h2>Alumnx AI Agent</h2>
            <p aria-live="polite">{status ? "typing…" : title || "online"}</p>
          </div>
          {total.tokens > 0 && (
            <p className="total" title="Total for this chat">{usd(total.usd)}<small>{tokens(total.tokens)} tokens</small></p>
          )}
          <button className="icon" onClick={() => setSheet("memory")} aria-label="What I remember about you"><PersonIcon /></button>
        </header>

        <div className="scroller" ref={scroller}>
          <ul className="thread">
            {messages.length === 0 && (
              <li className="row theirs">
                <div className="bubble">
                  <div className="rich">
                    <p>Hi! Ask me anything about Alumnx AI Labs: programs, fees, dates or the FDE Talent Hunt.</p>
                    <p>Send your resume and I'll find jobs that fit you.</p>
                  </div>
                </div>
                <div className="starters">
                  <button className="primary" onClick={() => picker.current?.click()}>Send my resume</button>
                  {STARTERS.map((s) => <button key={s} onClick={() => send(s, null)}>{s}</button>)}
                </div>
              </li>
            )}
            {messages.map((m, i) => {
              const newDay = i === 0 || day(messages[i - 1].createdAt) !== day(m.createdAt);
              return [
                newDay && <li key={`day-${m.id}`} className="day"><span>{day(m.createdAt)}</span></li>,
                <Message
                  key={m.id}
                  message={m}
                  read={i < messages.length - 1 || status !== null}
                  onRate={(r) => rate(m.id, r)}
                  onUsage={() => openUsage(m.id)}
                />,
              ];
            })}
            {status && (
              <li className="row theirs">
                <div className="bubble typing">
                  <span className="dots" aria-hidden="true"><i /><i /><i /></span>
                  {status !== "typing" && <span>{status}</span>}
                </div>
              </li>
            )}
            {error && <li className="notice" role="alert">{error}</li>}
          </ul>
        </div>

        <form
          className="composer"
          onSubmit={(e) => {
            e.preventDefault();
            send(draft.trim(), file);
          }}
        >
          {file && (
            <div className="pending">
              <FileIcon />
              <span>{file.name}<small>Contact details are removed before the AI reads it. The file isn't stored.</small></span>
              <button type="button" className="icon" onClick={() => setFile(null)} aria-label="Remove file"><CloseIcon /></button>
            </div>
          )}
          <div className="write">
            <button type="button" className="icon" onClick={() => picker.current?.click()} aria-label="Attach your resume"><ClipIcon /></button>
            <textarea
              ref={input}
              rows={1}
              value={draft}
              maxLength={2000}
              placeholder={file ? "Add a message (optional)" : "Message"}
              aria-label="Message"
              onChange={(e) => setDraft(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing && window.matchMedia("(pointer: fine)").matches) {
                  e.preventDefault();
                  send(draft.trim(), file);
                }
              }}
            />
            <button className="send" disabled={(!draft.trim() && !file) || status !== null} aria-label="Send"><SendIcon /></button>
          </div>
          <input
            ref={picker}
            type="file"
            hidden
            accept=".pdf,.docx,application/pdf,application/vnd.openxmlformats-officedocument.wordprocessingml.document"
            onChange={(e) => {
              chooseFile(e.target.files?.[0]);
              e.target.value = "";
            }}
          />
        </form>
      </main>

      {sheet === "memory" && <MemorySheet onClose={() => setSheet(null)} onErased={() => { setSheet(null); newChat(); loadChats(); }} />}
      {usageMessage?.usage && (
        <Sheet title="Tokens and cost" onClose={() => setSheet(null)}>
          <h3>This reply</h3>
          <UsageTable usage={usageMessage.usage} />
          <h3>This chat</h3>
          <p>{tokens(total.tokens)} tokens, {usd(total.usd)}</p>
          <p className="muted note">Estimated from Gemini list prices. Output includes thinking tokens.</p>
        </Sheet>
      )}
    </div>
  );
}
