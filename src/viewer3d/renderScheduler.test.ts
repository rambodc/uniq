import { describe, expect, it } from "vitest";
import { cappedPixelRatio, createRenderScheduler, decideFrame, idleSleepMsFromSearch, type SceneActivity } from "./renderScheduler";

/** Deterministic fake clock + rAF + timers. */
function harness(opts: { activity?: Partial<SceneActivity>; idleSleepMs?: number; refreshHz?: number } = {}) {
  let t = 0;
  let nextId = 1;
  const rafs = new Map<number, (t: number) => void>();
  const timers = new Map<number, { at: number; cb: () => void }>();
  const act: SceneActivity = { playback: false, interactive: false, ambient: false, ...opts.activity };
  let sig = 0;
  let renders = 0;
  const s = createRenderScheduler({
    render: () => { renders++; },
    activity: () => ({ ...act }),
    signature: () => String(sig),
    dpr: () => 1,
    idleSleepMs: opts.idleSleepMs ?? 30_000,
    now: () => t,
    raf: (cb) => { const id = nextId++; rafs.set(id, cb); return id; },
    caf: (id) => { rafs.delete(id); },
    setTimer: (cb, ms) => { const id = nextId++; timers.set(id, { at: t + ms, cb }); return id; },
    clearTimer: (id) => { timers.delete(id); },
  });
  const step = 1000 / (opts.refreshHz ?? 60);
  const advance = (ms: number) => {
    const end = t + ms;
    for (;;) {
      // next timer or next vsync
      let nextTimer = Infinity;
      for (const v of timers.values()) nextTimer = Math.min(nextTimer, v.at);
      const nextVsync = (Math.floor(t / step + 1e-9) + 1) * step;
      const next = Math.min(nextTimer, nextVsync);
      if (next > end + 1e-9) break;
      t = next;
      if (nextTimer <= nextVsync) {
        for (const [id, v] of [...timers]) if (v.at <= t + 1e-9) { timers.delete(id); v.cb(); }
      }
      if (Math.abs(nextVsync - next) < 1e-6) {
        const cbs = [...rafs.values()]; rafs.clear();
        for (const cb of cbs) cb(t);
      }
    }
    t = end;
  };
  return { s, act, advance, renders: () => renders, pending: () => rafs.size + timers.size, change: () => { sig++; }, time: () => t };
}

describe("render scheduler decisions", () => {
  const base = { now: 0, idleMs: 0, pointerDown: false, hidden: false, covered: false, playback: false, interactive: false, ambient: false };
  it("sleeps when hidden or covered by the 2D map, even during playback", () => {
    expect(decideFrame({ ...base, hidden: true, playback: true }, 30_000).state).toBe("sleeping");
    expect(decideFrame({ ...base, covered: true }, 30_000).nextDelayMs).toBeNull();
  });
  it("sleeps after the idle timeout unless Downhole playback is running", () => {
    expect(decideFrame({ ...base, idleMs: 30_000, ambient: true }, 30_000).state).toBe("sleeping");
    expect(decideFrame({ ...base, idleMs: 29_999, ambient: true }, 30_000).state).toBe("ambient-30fps");
    expect(decideFrame({ ...base, idleMs: 120_000, playback: true }, 30_000).state).toBe("active");
  });
  it("uses full rate for interaction and 30 fps for ambient-only motion", () => {
    expect(decideFrame({ ...base, idleMs: 100 }, 30_000).state).toBe("active");
    expect(decideFrame({ ...base, idleMs: 5000, interactive: true }, 30_000).state).toBe("active");
    const amb = decideFrame({ ...base, idleMs: 5000, ambient: true }, 30_000);
    expect(amb.state).toBe("ambient-30fps");
    expect(amb.nextDelayMs).toBeCloseTo(33.333, 2);
    expect(decideFrame({ ...base, idleMs: 5000 }, 30_000).state).toBe("on-demand");
  });
});

describe("pixel ratio cap", () => {
  it("caps mobile/touch at 1.5 and desktop at 2", () => {
    expect(cappedPixelRatio(3, true)).toBe(1.5);
    expect(cappedPixelRatio(2, true)).toBe(1.5);
    expect(cappedPixelRatio(1, true)).toBe(1);
    expect(cappedPixelRatio(3, false)).toBe(2);
    expect(cappedPixelRatio(1.25, false)).toBe(1.25);
    expect(cappedPixelRatio(3, false, 1)).toBe(1);
    expect(cappedPixelRatio(3, true, 2)).toBe(1.5);
  });
});

describe("idle timeout query override", () => {
  it("defaults to 30 s and only allows shortening for tests", () => {
    expect(idleSleepMsFromSearch("")).toBe(30_000);
    expect(idleSleepMsFromSearch("?idleSleepMs=2500")).toBe(2500);
    expect(idleSleepMsFromSearch("?idleSleepMs=999999")).toBe(30_000);
    expect(idleSleepMsFromSearch("?idleSleepMs=abc")).toBe(30_000);
    expect(idleSleepMsFromSearch("?idleSleepMs=10")).toBe(500);
  });
});

describe("render scheduler loop", () => {
  it("auto-sleeps after 30 s idle (ambient auto-orbit), renders 0 frames while asleep, wakes on input", () => {
    const h = harness({ activity: { ambient: true }, refreshHz: 120 });
    h.s.start();
    h.advance(2000);
    expect(h.s.stats().state).toBe("ambient-30fps"); // no input for 2 s: ambient auto-orbit at 30 fps
    h.advance(5000);
    const st = h.s.stats();
    expect(st.state).toBe("ambient-30fps");
    const before = h.renders();
    h.advance(2000);
    const ambientFrames = h.renders() - before;
    expect(ambientFrames).toBeGreaterThanOrEqual(55);
    expect(ambientFrames).toBeLessThanOrEqual(64); // ~30 fps, not 120
    h.advance(22_000);
    expect(h.s.stats().state).toBe("sleeping");
    expect(h.s.stats().rafScheduled).toBe(false);
    expect(h.pending()).toBe(0);
    const asleep = h.renders();
    h.advance(5000);
    expect(h.renders() - asleep).toBe(0);
    h.s.noteInput();
    h.advance(50);
    expect(h.renders()).toBeGreaterThan(asleep);
    expect(h.s.stats().state).not.toBe("sleeping");
  });

  it("honours a shortened idle timeout", () => {
    const h = harness({ activity: { ambient: true }, idleSleepMs: 2500 });
    h.s.start();
    h.advance(3000);
    expect(h.s.stats().state).toBe("sleeping");
  });

  it("stops rAF immediately when the tab is hidden and resumes when visible", () => {
    const h = harness({ activity: { ambient: true } });
    h.s.start();
    h.advance(1000);
    h.s.setHidden(true);
    expect(h.s.stats().rafScheduled).toBe(false);
    expect(h.pending()).toBe(0);
    const hid = h.renders();
    h.advance(3000);
    expect(h.renders() - hid).toBe(0);
    expect(h.s.stats().state).toBe("sleeping");
    h.s.setHidden(false);
    h.advance(100);
    expect(h.renders()).toBeGreaterThan(hid);
  });

  it("pauses while the 2D Map picker covers the canvas and wakes when it leaves", () => {
    const h = harness({ activity: { ambient: true } });
    h.s.start();
    h.advance(1000);
    h.s.setCovered(true);
    const c = h.renders();
    h.advance(3000);
    expect(h.renders() - c).toBe(0);
    expect(h.s.stats().rafScheduled).toBe(false);
    h.s.setCovered(false);
    h.advance(100);
    expect(h.renders()).toBeGreaterThan(c);
  });

  it("on-demand: stops once the scene settles and wakes on a change", () => {
    const h = harness();
    h.s.start();
    h.advance(3000);
    expect(h.s.stats().state).toBe("on-demand");
    expect(h.s.stats().rafScheduled).toBe(false);
    const settled = h.renders();
    h.advance(3000);
    expect(h.renders() - settled).toBe(0);
    h.change();
    h.s.invalidate();
    h.advance(100);
    expect(h.renders()).toBeGreaterThan(settled);
  });

  it("full rate while interacting (120 Hz display)", () => {
    const h = harness({ activity: { ambient: true }, refreshHz: 120 });
    h.s.start();
    h.advance(1000);
    h.s.setPointerDown(true);
    const b = h.renders();
    h.advance(1000);
    expect(h.renders() - b).toBeGreaterThanOrEqual(115);
    h.s.setPointerDown(false);
  });

  it("Downhole playback keeps rendering past the idle timeout and never sleeps mid-run", () => {
    const h = harness({ activity: { playback: true, ambient: true } });
    h.s.start();
    h.advance(90_000);
    expect(h.s.stats().state).toBe("active");
    const b = h.renders();
    h.advance(1000);
    expect(h.renders() - b).toBeGreaterThanOrEqual(55);
    h.act.playback = false; // playback finished / paused
    h.advance(1000);
    expect(h.s.stats().state).toBe("sleeping");
  });

  it("forceIdleSleepForTest sleeps until the next input", () => {
    const h = harness({ activity: { ambient: true } });
    h.s.start();
    h.advance(500);
    h.s.forceIdleSleep();
    const b = h.renders();
    h.advance(2000);
    expect(h.renders()).toBe(b);
    expect(h.s.stats().state).toBe("sleeping");
    h.s.noteInput();
    h.advance(100);
    expect(h.renders()).toBeGreaterThan(b);
  });
});
