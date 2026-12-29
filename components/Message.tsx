"use client";
import { time, tokens, usd } from "@/lib/format";
import { RATING_LABELS, RATINGS, type ChatMessage, type Rating } from "@/lib/types";
import { FileIcon, Ticks } from "./icons";
import { JobCards } from "./JobCards";
import { RichText } from "./RichText";

const FACES: Record<Rating, string> = { happy: "😊", neutral: "😐", not_happy: "🙁" };

type Props = {
  message: ChatMessage;
  read: boolean;
  onRate: (rating: Rating | null) => void;
  onUsage: () => void;
};

export function Message({ message, read, onRate, onUsage }: Props) {
  const mine = message.role === "user";
  return (
    <li className={`row ${mine ? "mine" : "theirs"}`}>
      <div className="bubble">
        {message.attachment && (
          <div className="file">
            <FileIcon />
            <span>{message.attachment.name}<small>{message.attachment.kind === "pdf" ? "PDF" : "Word"} resume</small></span>
          </div>
        )}
        {message.content && <RichText text={message.content} />}
        {!!message.jobResults?.jobs.length && <JobCards results={message.jobResults} />}
        {!!message.sources?.length && <p className="sources">From: {message.sources.map((s) => s.title).join(" · ")}</p>}
        <p className="stamp">
          {message.usage && (
            <button onClick={onUsage} aria-label="Show token and cost breakdown">
              {tokens(message.usage.inputTokens + message.usage.outputTokens)} tokens · {usd(message.usage.costUsd)}
            </button>
          )}
          <time dateTime={message.createdAt}>{time(message.createdAt)}</time>
          {mine && <Ticks state={read ? "read" : "sent"} />}
        </p>
      </div>
      {!mine && (
        <div className="rate" role="group" aria-label="How do you feel about this reply?">
          {RATINGS.map((r) => (
            <button key={r} aria-pressed={message.rating === r} onClick={() => onRate(message.rating === r ? null : r)}>
              <span aria-hidden="true">{FACES[r]}</span>{RATING_LABELS[r]}
            </button>
          ))}
        </div>
      )}
    </li>
  );
}
