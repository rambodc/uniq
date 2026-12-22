import { Fragment, type ReactNode } from "react";

/** Safe lightweight Markdown for Grok chat replies. Builds React nodes only (never innerHTML), so text is always escaped. */

const INLINE = /(`[^`\n]+`)|\*\*([^*\n]+)\*\*|__([^_\n]+)__|(^|[^*\w])\*([^*\n]+)\*(?!\*)|(^|[^_\w])_([^_\n]+)_(?![\w_])/g;

function inline(text: string, keyBase: string): ReactNode[] {
  const out: ReactNode[] = [];
  let last = 0;
  let i = 0;
  for (const m of text.matchAll(INLINE)) {
    const start = m.index ?? 0;
    const lead = m[4] ?? m[6] ?? "";
    const tokenStart = start + lead.length;
    if (tokenStart > last) out.push(text.slice(last, tokenStart));
    const key = keyBase + "-" + i++;
    if (m[1]) out.push(<code key={key}>{m[1].slice(1, -1)}</code>);
    else if (m[2] !== undefined) out.push(<strong key={key}>{inline(m[2], key)}</strong>);
    else if (m[3] !== undefined) out.push(<strong key={key}>{inline(m[3], key)}</strong>);
    else if (m[5] !== undefined) out.push(<em key={key}>{inline(m[5], key)}</em>);
    else if (m[7] !== undefined) out.push(<em key={key}>{inline(m[7], key)}</em>);
    last = start + m[0].length;
  }
  if (last < text.length) out.push(text.slice(last));
  return out;
}

function lines(block: string[], keyBase: string): ReactNode {
  return block.map((l, i) => (
    <Fragment key={keyBase + "-l" + i}>
      {i > 0 && <br />}
      {inline(l, keyBase + "-l" + i)}
    </Fragment>
  ));
}

const BULLET = /^\s*[-*•]\s+(.*)$/;
const NUMBERED = /^\s*\d+[.)]\s+(.*)$/;
const HEADING = /^\s*#{1,6}\s+(.*)$/;

export default function RecapMarkdown({ text }: { text: string }) {
  const src = String(text || "").replace(/\r\n?/g, "\n").split("\n");
  const blocks: ReactNode[] = [];
  let i = 0;
  while (i < src.length) {
    const line = src[i];
    if (!line.trim()) { i++; continue; }
    const key = "b" + blocks.length;
    if (BULLET.test(line)) {
      const items: string[] = [];
      while (i < src.length && BULLET.test(src[i])) items.push(src[i++].match(BULLET)![1]);
      blocks.push(<ul key={key}>{items.map((it, j) => <li key={j}>{inline(it, key + "-" + j)}</li>)}</ul>);
      continue;
    }
    if (NUMBERED.test(line)) {
      const items: string[] = [];
      while (i < src.length && NUMBERED.test(src[i])) items.push(src[i++].match(NUMBERED)![1]);
      blocks.push(<ol key={key}>{items.map((it, j) => <li key={j}>{inline(it, key + "-" + j)}</li>)}</ol>);
      continue;
    }
    const h = line.match(HEADING);
    if (h) {
      blocks.push(<p key={key} className="rc-md-heading"><strong>{inline(h[1], key)}</strong></p>);
      i++;
      continue;
    }
    const para: string[] = [];
    while (i < src.length && src[i].trim() && !BULLET.test(src[i]) && !NUMBERED.test(src[i]) && !HEADING.test(src[i])) para.push(src[i++]);
    blocks.push(<p key={key}>{lines(para, key)}</p>);
  }
  return <div className="rc-md">{blocks}</div>;
}
