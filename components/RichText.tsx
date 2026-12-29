import type { ReactNode } from "react";

const TOKEN = /(\*[^*\n]+\*|_[^_\n]+_|https?:\/\/[^\s)]+[^\s).,]|[\w.+-]+@[\w-]+\.[\w.]*\w|\+\d{2}[\d ]{9,13}\d|\b(?:www\.)?alumnx\.com(?:\/[\w/-]*)?)/g;

/** WhatsApp-style text. It builds React nodes, never raw HTML, so a reply cannot inject markup. */
function inline(text: string): ReactNode[] {
  return text.split(TOKEN).map((part, i) => {
    if (i % 2 === 0) return part;
    if (part.startsWith("*")) return <strong key={i}>{part.slice(1, -1)}</strong>;
    if (part.startsWith("_")) return <em key={i}>{part.slice(1, -1)}</em>;
    const href = part.includes("@")
      ? `mailto:${part}`
      : part.startsWith("+")
        ? `https://wa.me/${part.replace(/\D/g, "")}`
        : part.startsWith("http") ? part : `https://${part}`;
    return <a key={i} href={href} target="_blank" rel="noopener noreferrer">{part}</a>;
  });
}

export function RichText({ text }: { text: string }) {
  const blocks: ReactNode[] = [];
  let items: string[] = [];
  const flush = () => {
    if (items.length) blocks.push(<ul key={blocks.length}>{items.map((item, i) => <li key={i}>{inline(item)}</li>)}</ul>);
    items = [];
  };
  for (const line of text.replaceAll("**", "*").split("\n")) {
    const bullet = /^\s*[-•*]\s+(.*)$/.exec(line);
    if (bullet) {
      items.push(bullet[1]);
      continue;
    }
    flush();
    if (line.trim()) blocks.push(<p key={blocks.length}>{inline(line)}</p>);
  }
  flush();
  return <div className="rich">{blocks}</div>;
}
