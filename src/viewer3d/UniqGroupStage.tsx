import { useEffect, useRef, useState } from "react";
import { CENTRE_LOGO_URL, GROUP_LOGOS } from "./groupScene";
import { BrandLoader } from "../core/loaders";

/** Orbit phase (seconds) for the still frame shown when motion is reduced: every logo is clear of the mark. */
const STILL_T = 7.1;

/** Order the companies are listed in (caption and keyboard links); the orbit keeps its own order. */
const LIST_ORDER = ["uniqenergy", "uniquem", "kemko", "alchem", "mudmaster"] as const;
const LISTED = LIST_ORDER.map((id) => GROUP_LOGOS.find((logo) => logo.id === id)!);

function canRenderWebGL() { try { const c = document.createElement("canvas"); return Boolean(c.getContext("webgl2") || c.getContext("webgl")); } catch { return false; } }

/** The Uniq Group scene (black space, orbiting company logos, caption), filling the 3D app's stage.
 * The 3D app draws its own Back and top-left chrome over it. */
export default function UniqGroupStage() {
  const stage = useRef<HTMLDivElement>(null), canvas = useRef<HTMLCanvasElement>(null);
  const [webgl] = useState(() => typeof document === "undefined" || canRenderWebGL()), [ready, setReady] = useState(false);
  useEffect(() => {
    if (!webgl) return;
    let disposed = false, cleanup = () => {};
    import("./groupScene").then(({ createGroupScene }) => {
      if (disposed || !canvas.current || !stage.current) return;
      const el = stage.current;
      const motion = matchMedia("(prefers-reduced-motion: reduce)");
      const scene = createGroupScene(canvas.current, () => setReady(true));
      const sync = () => { if (motion.matches) { scene.stop(); scene.renderAt(STILL_T); } else if (document.hidden) scene.stop(); else scene.start(); };
      const ro = new ResizeObserver(() => scene.resize(el.clientWidth, el.clientHeight));
      ro.observe(el); scene.resize(el.clientWidth, el.clientHeight);
      if (motion.matches) scene.renderAt(STILL_T); sync();
      document.addEventListener("visibilitychange", sync); motion.addEventListener("change", sync);
      cleanup = () => { ro.disconnect(); document.removeEventListener("visibilitychange", sync); motion.removeEventListener("change", sync); scene.dispose(); };
    }).catch(() => undefined);
    return () => { disposed = true; cleanup(); };
  }, [webgl]);
  return <div className="ug-stage" ref={stage}>
    {webgl ? <canvas ref={canvas} className={ready ? "ug-canvas is-ready" : "ug-canvas"} aria-label="The UniqEnergy globe with UniqEnergy, Uniquem, Kemko, Alchem and Mud Master in orbit. Drag to turn the view; click a company logo to open its website." role="img" />
      : <img className="ug-still" src={CENTRE_LOGO_URL} alt="UniqEnergy" />}
    {webgl && !ready && <div className="ug-loading"><BrandLoader label="Preparing the Uniq Group…" /></div>}
    <nav className="ug-sites" aria-label="Uniq Group companies">
      {LISTED.map((logo) => <a key={logo.id} href={logo.site} target="_blank" rel="noopener noreferrer">{logo.name}</a>)}
    </nav>
    <div className="ug-caption" aria-hidden="true"><b>UNIQ GROUP</b><span>UNIQENERGY · UNIQUEM · KEMKO · ALCHEM · MUD MASTER</span></div>
  </div>;
}
