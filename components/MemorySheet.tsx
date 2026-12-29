"use client";
import { useEffect, useState } from "react";
import type { ResumeProfile } from "@/lib/types";
import { Sheet } from "./Sheet";

type Memory = { facts: string[]; resume: ResumeProfile | null };

/** Shows people exactly what is stored about them, with a way to remove it. */
export function MemorySheet({ onClose, onErased }: { onClose: () => void; onErased: () => void }) {
  const [memory, setMemory] = useState<Memory | null>(null);
  const [sure, setSure] = useState(false);
  useEffect(() => {
    fetch("/api/me").then((r) => r.json()).then(setMemory);
  }, []);

  const removeResume = async () => {
    await fetch("/api/me?only=resume", { method: "DELETE" });
    setMemory((m) => m && { ...m, resume: null });
  };
  const eraseAll = async () => {
    await fetch("/api/me", { method: "DELETE" });
    onErased();
  };

  return (
    <Sheet title="What I remember" onClose={onClose}>
      {!memory ? <p className="muted">Loading</p> : (
        <>
          <h3>About you</h3>
          {memory.facts.length ? <ul className="facts">{memory.facts.map((f) => <li key={f}>{f}</li>)}</ul> : <p className="muted">Nothing yet. Tell me your goal or experience and I'll remember it next time.</p>}
          <h3>Resume profile</h3>
          {memory.resume ? (
            <>
              <p>{memory.resume.headline}</p>
              <p className="muted">{memory.resume.skills.slice(0, 12).join(", ")}</p>
              <button className="plain" onClick={removeResume}>Remove resume profile</button>
            </>
          ) : <p className="muted">No resume saved.</p>}
          <p className="muted note">Your resume file is never stored. Email, phone and links are removed before the AI reads it, and only this short profile is kept.</p>
          {sure
            ? <div className="confirm"><p>This deletes all your chats, ratings and memory. It can't be undone.</p><button className="danger" onClick={eraseAll}>Delete everything</button><button className="plain" onClick={() => setSure(false)}>Keep it</button></div>
            : <button className="plain danger-text" onClick={() => setSure(true)}>Delete all my data</button>}
        </>
      )}
    </Sheet>
  );
}
