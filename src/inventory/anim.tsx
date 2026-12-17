import { useEffect, useRef, useState, type ReactNode } from "react";

const reduced = () => typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches;

/** Counts a total up from 0 the first time it shows (about 0.7 s), then follows later changes straight away. */
export function CountUp({ value, format }: { value: number; format: (n: number) => string }) {
  const [shown, setShown] = useState(() => (reduced() ? value : 0));
  const done = useRef(reduced());
  useEffect(() => {
    if (done.current || !Number.isFinite(value)) { setShown(value); return; }
    done.current = true;
    const t0 = performance.now(), dur = 700;
    let raf = 0;
    const step = (t: number) => {
      const k = Math.min(1, (t - t0) / dur);
      const e = 1 - Math.pow(1 - k, 3);
      setShown(k < 1 ? value * e : value);
      if (k < 1) raf = requestAnimationFrame(step);
    };
    raf = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf);
  }, [value]);
  const v = Number.isInteger(value) ? Math.round(shown) : shown;
  return <>{format(v)}</>;
}

/** A formatted total ("1,234", "12.5") that counts up. Text that is not a number is shown as is. */
export function CountText({ text, format }: { text: string; format?: (n: number) => string }) {
  const n = Number(text.replace(/,/g, ""));
  if (!Number.isFinite(n) || !/\d/.test(text)) return <>{text}</>;
  const dec = /\.(\d+)/.exec(text)?.[1].length || 0;
  return <CountUp value={n} format={format || ((x) => x.toLocaleString("en-US", { maximumFractionDigits: dec, minimumFractionDigits: dec }))} />;
}
export type { ReactNode };
