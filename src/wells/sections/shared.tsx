import { SkelCard } from "../../core/loaders";
import type { DetailRequest } from "../data";

export type Well = Record<string, unknown>;

export function DetailWaiting({ well, request }: { well: Well | null | undefined; request: DetailRequest | null }) {
  if (well === undefined) return <SkelCard label="Loading well…" cards={2} lines={4} />;
  if (request?.status === "error") return <section className="wx-card"><h2>Details not loaded</h2><p className="wx-note">The mud man app copy failed. Use Refresh this well to try again.</p></section>;
  return <section className="wx-card" aria-live="polite"><h2>Loading this well&apos;s full details</h2><p className="wx-note">This is the first time anyone opened this well, so its reports are being copied from the mud man app. It usually takes about a minute; this page updates by itself.</p></section>;
}

export function Kv({ label, value }: { label: string; value: unknown }) {
  const text = value == null || value === "" ? "—" : String(value);
  return <div><dt>{label}</dt><dd>{text}</dd></div>;
}

