import type { Block, Message } from "../data";

const FINAL = ["done", "refused", "failed", "cancelled"];
export const isFinal = (message?: Message | null) => !!message && FINAL.includes(String(message.status));

/** What the voice model hears back from ask_aer: the written answer, small table excerpts and the files added to the chat. */
export function answerSummary(message: Message, max = 3500) {
  if (message.status === "refused") return `AER cannot answer that: ${message.refusal || "it is outside what AER covers."}`;
  if (message.status === "failed") return `AER could not finish this answer: ${message.error || "something went wrong."} Suggest trying again.`;
  if (message.status === "cancelled") return "The answer was stopped.";
  const blocks: Block[] = message.blocks || [];
  const parts: string[] = [];
  for (const b of blocks) if (b.type === "text") parts.push(b.text);
  for (const b of blocks) if (b.type === "table") {
    const rows = b.rows.slice(0, 6).map((r) => r.map((c) => (c == null ? "-" : String(c))).join(" | "));
    parts.push(`Table${b.title ? ` "${b.title}"` : ""} (${b.rows.length} rows, shown in the chat): ${b.columns.join(" | ")}; ${rows.join("; ")}`);
  }
  const files = blocks.filter((b) => b.type === "file" || b.type === "image").map((b) => ("name" in b ? b.name : ""));
  parts.push(files.length ? `Files added to the chat: ${files.join(", ")}.` : "No file was added to the chat. If the person asked for a file, say it could not be made.");
  const text = parts.join("\n");
  return text.length > max ? `${text.slice(0, max)}…` : text || "AER answered in the chat.";
}
