"use client";
import { useEffect, useState, type FormEvent, type ReactNode } from "react";
import type { ConversationRow, Dashboard as Data, RatingCounts } from "@/lib/analytics";
import { day, time, tokens, usd } from "@/lib/format";
import { RATING_LABELS, RATINGS, STAGE_LABELS, TOPIC_LABELS, type ChatMessage, type Rating, type Topic } from "@/lib/types";
import { RichText } from "./RichText";
import { Sheet } from "./Sheet";
import { UsageTable } from "./UsageTable";

const plural = (n: number, one: string, many = `${one}s`) => `${n.toLocaleString("en-IN")} ${n === 1 ? one : many}`;
const sum = (c: RatingCounts) => c.happy + c.neutral + c.not_happy;
const percent = (part: number, whole: number) => (whole ? `${Math.round((part / whole) * 100)}%` : "–");

export function Dashboard({ initial }: { initial: Data | null }) {
  const [data, setData] = useState(initial);
  const [open, setOpen] = useState<ConversationRow | null>(null);

  const load = async (days: number) => {
    const response = await fetch(`/api/dashboard?days=${days}`);
    setData(response.ok ? await response.json() : null);
  };
  if (!data) return <Login onDone={() => load(7)} />;

  const { totals } = data;
  const topTopic = Math.max(1, ...data.topics.map((t) => t.count));
  return (
    <div className="dash">
      <header>
        <h1>Agent dashboard</h1>
        <div className="range" role="group" aria-label="Time range">
          {[[1, "24 hours"], [7, "7 days"], [30, "30 days"]].map(([days, label]) => (
            <button key={days} aria-pressed={data.days === days} onClick={() => load(Number(days))}>{label}</button>
          ))}
        </div>
        <a href="/">Open chat</a>
      </header>

      <dl className="kpis">
        <Kpi label="Questions" value={totals.questions.toLocaleString("en-IN")} note={`${plural(totals.conversations, "chat")}, ${plural(totals.people, "person", "people")}`} />
        <Kpi label="Happy ratings" value={percent(data.human.happy, sum(data.human))} note={`${plural(sum(data.human), "rating")} from people`} />
        <Kpi label="Not answered" value={totals.unanswered.toLocaleString("en-IN")} note="gaps to fix, listed below" />
        <Kpi label="Tokens" value={tokens(totals.inputTokens + totals.outputTokens)} note={`${tokens(totals.inputTokens)} in, ${tokens(totals.outputTokens)} out`} />
        <Kpi label="Estimated cost" value={usd(totals.costUsd)} note={totals.questions ? `${usd(totals.costUsd / totals.questions)} a question` : "no questions yet"} />
      </dl>

      <div className="grid">
        <Section title="What people ask about" note="Each question is sorted into one topic by the AI.">
          {data.topics.length ? (
            <ul className="hbars">
              {data.topics.map((t) => (
                <li key={t.topic}>
                  <span>{TOPIC_LABELS[t.topic]}</span>
                  <span className="track"><i style={{ width: `${(t.count / topTopic) * 100}%` }} /></span>
                  <b>{t.count}</b>
                </li>
              ))}
            </ul>
          ) : <Empty />}
        </Section>

        <Section title="How people feel" note="What people told us and what the AI inferred are never mixed.">
          <Mood title="Human provided" who="tapped by the user" counts={data.human} />
          <Mood title="AI evaluated" who="inferred from the chat" counts={data.ai} />
          {data.agreement.both > 0 && (
            <p className="muted" style={{ marginTop: 14 }}>
              Where both exist, the AI agrees with the person on {data.agreement.same} of {plural(data.agreement.both, "reply", "replies")}.
            </p>
          )}
        </Section>

        <Section title="Cost by step" note="Where the money goes in each reply.">
          {data.stages.length ? (
            <div className="scroll-x">
              <table className="table">
                <thead><tr><th>Step</th><th className="num">Calls</th><th className="num">In</th><th className="num">Out</th><th className="num">Avg time</th><th className="num">Cost</th></tr></thead>
                <tbody>
                  {data.stages.map((s) => (
                    <tr key={s.stage}>
                      <td>{STAGE_LABELS[s.stage]}</td>
                      <td className="num">{s.calls}</td>
                      <td className="num">{tokens(s.inputTokens)}</td>
                      <td className="num">{tokens(s.outputTokens)}</td>
                      <td className="num">{(s.avgMs / 1000).toFixed(1)}s</td>
                      <td className="num">{usd(s.costUsd)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : <Empty />}
        </Section>

        <Section title="Cost per day" note="India time. Hover or tap a day for the numbers."><Daily rows={data.daily} /></Section>

        <Section wide title="Questions the agent couldn't answer" note="Add these to the knowledge base and the agent will answer them next time.">
          {data.gaps.length ? (
            <ul className="gaps">
              {data.gaps.map((g, i) => <li key={i}>{g.question}<small>{TOPIC_LABELS[g.topic]}, {day(g.at)} {time(g.at)}</small></li>)}
            </ul>
          ) : <p className="muted">None in this period.</p>}
        </Section>

        <Section wide title="Conversations" note="Open one to see the cost and sentiment of every reply.">
          {data.conversations.length ? (
            <div className="scroll-x">
              <table className="table chat-table">
                <thead><tr><th>Chat</th><th className="num">Questions</th><th className="num">Tokens</th><th className="num">Cost</th><th>Human provided</th><th>AI evaluated</th></tr></thead>
                <tbody>
                  {data.conversations.map((c) => (
                    <tr key={c.id}>
                      <td><button onClick={() => setOpen(c)}>{c.title}</button><small>{day(c.updatedAt)} {time(c.updatedAt)}</small></td>
                      <td className="num">{c.questions}</td>
                      <td className="num">{tokens(c.tokens)}</td>
                      <td className="num">{usd(c.costUsd)}</td>
                      <td><Mark rating={c.human} /></td>
                      <td><Mark rating={c.ai} /></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : <Empty />}
        </Section>
      </div>
      {open && <Detail chat={open} onClose={() => setOpen(null)} />}
    </div>
  );
}

const Kpi = ({ label, value, note }: { label: string; value: string; note: string }) => (
  <div><dt>{label}</dt><dd>{value}<small>{note}</small></dd></div>
);

const Section = ({ title, note, wide, children }: { title: string; note: string; wide?: boolean; children: ReactNode }) => (
  <section className={wide ? "wide" : undefined}><h2>{title}</h2><p className="muted">{note}</p>{children}</section>
);

const Empty = () => <p className="muted">Nothing in this period yet.</p>;

const Mark = ({ rating }: { rating: Rating | null }) =>
  rating ? <span className="mark"><span className={`dot ${rating}`} />{RATING_LABELS[rating]}</span> : <span className="muted">None</span>;

function Mood({ title, who, counts }: { title: string; who: string; counts: RatingCounts }) {
  const total = sum(counts);
  return (
    <div className="mood">
      <h3>{title}<span>{who}, {total}</span></h3>
      <div className={`stack ${total ? "" : "none"}`} role="img" aria-label={`${title}: ${RATINGS.map((r) => `${counts[r]} ${RATING_LABELS[r]}`).join(", ")}`}>
        {RATINGS.filter((r) => counts[r]).map((r) => <i key={r} className={r} style={{ flexGrow: counts[r], flexBasis: 0 }} title={`${RATING_LABELS[r]}: ${counts[r]}`} />)}
      </div>
      <ul>{RATINGS.map((r) => <li key={r}><span className={`dot ${r}`} />{RATING_LABELS[r]} {counts[r]} ({percent(counts[r], total)})</li>)}</ul>
    </div>
  );
}

function Daily({ rows }: { rows: Data["daily"] }) {
  const top = Math.max(...rows.map((r) => r.costUsd));
  if (!top) return <Empty />;
  const label = (iso: string) => new Date(`${iso}T00:00:00`).toLocaleDateString("en-IN", { day: "numeric", month: "short" });
  return (
    <>
      <div className="cols">
        {rows.map((r) => (
          <div key={r.day} tabIndex={0} aria-label={`${label(r.day)}: ${usd(r.costUsd)}, ${tokens(r.tokens)} tokens`}>
            <span className="tip">{label(r.day)}: {usd(r.costUsd)}, {tokens(r.tokens)} tokens</span>
            <i style={{ height: r.costUsd ? `${Math.max(2, (r.costUsd / top) * 88)}%` : 0 }} />
          </div>
        ))}
      </div>
      <p className="cols-axis"><span>{label(rows[0].day)}</span>{rows.length > 1 && <span>{label(rows.at(-1)!.day)}</span>}</p>
    </>
  );
}

type LabelledMessage = ChatMessage & { label: { sentiment: Rating; reason: string; topic: Topic; answered: boolean } | null };

function Detail({ chat, onClose }: { chat: ConversationRow; onClose: () => void }) {
  const [messages, setMessages] = useState<LabelledMessage[] | null>(null);
  useEffect(() => {
    fetch(`/api/dashboard/conversations/${chat.id}`).then((r) => r.json()).then((d) => setMessages(d.messages ?? []));
  }, [chat.id]);
  return (
    <Sheet title={chat.title} onClose={onClose}>
      <p className="muted">{plural(chat.questions, "question")}, {tokens(chat.tokens)} tokens, {usd(chat.costUsd)}. Contact details are masked.</p>
      {!messages ? <p className="muted">Loading</p> : messages.map((m) => (
        <div className="turn" key={m.id}>
          <p className="who-said">{m.role === "user" ? "User" : "Agent"}, {time(m.createdAt)}</p>
          {m.attachment && <p>{m.attachment.name}</p>}
          <RichText text={m.content} />
          {!!m.jobResults?.jobs.length && <p className="muted">Showed {plural(m.jobResults.jobs.length, "job")} out of {m.jobResults.found} found</p>}
          {m.role === "assistant" && (
            <>
              <div className="marks">
                <span>Human provided: <Mark rating={m.rating ?? null} /></span>
                <span>AI evaluated: <Mark rating={m.label?.sentiment ?? null} />{m.label?.reason && <span className="muted"> ({m.label.reason})</span>}</span>
              </div>
              {m.usage && <details><summary>{tokens(m.usage.inputTokens + m.usage.outputTokens)} tokens, {usd(m.usage.costUsd)}</summary><UsageTable usage={m.usage} /></details>}
            </>
          )}
        </div>
      ))}
    </Sheet>
  );
}

function Login({ onDone }: { onDone: () => void }) {
  const [error, setError] = useState("");
  const submit = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const password = new FormData(e.currentTarget).get("password");
    const response = await fetch("/api/dashboard/login", { method: "POST", body: JSON.stringify({ password }) });
    if (response.ok) onDone();
    else setError((await response.json()).error);
  };
  return (
    <form className="login" onSubmit={submit}>
      <h1>Agent dashboard</h1>
      <p className="muted">For the Alumnx team.</p>
      <label htmlFor="password">Password</label>
      <input id="password" name="password" type="password" autoComplete="current-password" required autoFocus />
      <button>Open dashboard</button>
      {error && <p className="bad" role="alert">{error}</p>}
    </form>
  );
}
