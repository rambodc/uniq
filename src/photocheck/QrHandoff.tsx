import { useEffect, useRef, useState } from "react";
import { Clock3, Monitor, RefreshCw } from "lucide-react";
import { getPhotoCheckQr, messageOf, photoCheckQrStart } from "../core/api";
import { miniAppById, type MiniAppId } from "../auth/miniApps";
import { Fine, UnlockLock } from "./parts";

type QrState = "making" | "waiting" | "linked" | "done" | "expired" | "error";

/** Computer without a camera: a single-use, 5-minute code for the same person's phone. Unlocks by itself when the phone is done. */
export default function QrHandoff({ app, onDone }: { app: MiniAppId; onDone: (from: Element | null) => void }) {
  const mini = miniAppById(app);
  const [state, setState] = useState<QrState>("making");
  const [svg, setSvg] = useState("");
  const [token, setToken] = useState("");
  const [expiresAt, setExpiresAt] = useState(0);
  const [now, setNow] = useState(() => Date.now());
  const [failure, setFailure] = useState("");
  const tile = useRef<HTMLDivElement>(null);
  const finished = useRef(false);

  const [round, setRound] = useState(0);
  useEffect(() => {
    let on = true;
    Promise.all([photoCheckQrStart(app), import("qrcode")])
      .then(async ([{ token: next, expiresAt: until }, QR]) => {
        const url = `${window.location.origin}${mini.route}/phone-check/${next}`;
        const drawn = await QR.toString(url, { type: "svg", margin: 0, errorCorrectionLevel: "M", color: { dark: "#06202b", light: "#ffffff" } });
        if (!on) return;
        setSvg(drawn); setToken(next); setExpiresAt(Date.parse(until)); setState("waiting");
      })
      .catch((error) => { if (on) { setFailure(messageOf(error, "The code could not be made.")); setState("error"); } });
    return () => { on = false; };
  }, [app, mini.route, round]);
  const make = () => { setState("making"); setFailure(""); setSvg(""); setToken(""); setRound((n) => n + 1); };
  useEffect(() => { const t = window.setInterval(() => setNow(Date.now()), 1000); return () => window.clearInterval(t); }, []);
  useEffect(() => {
    if (!token || (state !== "waiting" && state !== "linked")) return;
    let active = true;
    const poll = window.setInterval(async () => {
      try {
        const { status } = await getPhotoCheckQr(app, token);
        if (!active) return;
        if (status === "done" && !finished.current) { finished.current = true; setState("done"); window.setTimeout(() => onDone(tile.current), 650); }
        else if (status === "linked" || status === "expired") setState(status);
      } catch { /* keep polling; a network blip is not the end */ }
    }, 1500);
    return () => { active = false; window.clearInterval(poll); };
  }, [app, token, state, onDone]);
  const left = Math.max(0, Math.round((expiresAt - now) / 1000));
  const shown = state === "waiting" && expiresAt && left === 0 ? "expired" : state;

  return <div className="pc-nocam pc-rise">
    <div className="pc-nocam-copy">
      <span className="pc-hero-badge is-blue"><Monitor size={28} aria-hidden="true" /></span>
      <h2>No camera on this computer</h2>
      <p className="pc-lede">Use your phone to take the photo. This screen unlocks by itself when it is done.</p>
      <ol className="pc-howto">
        <li><span>1</span>Open your phone’s camera and scan the code.</li>
        <li><span>2</span>Sign in as yourself if asked, then take the photo.</li>
        <li><span>3</span>{mini.name} opens here on its own.</li>
      </ol>
      <Fine>The code works once, only for you, and expires in 5 minutes. You stay signed in on this computer.</Fine>
    </div>
    <div className={`pc-qr is-${shown === "done" ? "ok" : shown === "linked" ? "linked" : shown === "expired" ? "expired" : "wait"}`}>
      <div className="pc-qr-tile" ref={tile}>
        {svg ? <div className="pc-qr-svg" role="img" aria-label="QR code for your phone" dangerouslySetInnerHTML={{ __html: svg }} /> : <span className="pc-dots" aria-hidden="true"><i /><i /><i /></span>}
        <i className="pc-scan" /><i className="pc-corner tl" /><i className="pc-corner tr" /><i className="pc-corner bl" /><i className="pc-corner br" />
        <div className="pc-qr-ok"><UnlockLock open /></div>
      </div>
      {(shown === "waiting" || shown === "linked") && <div className="pc-qr-meta"><span className="pc-qr-exp"><Clock3 size={14} aria-hidden="true" />Expires in {Math.floor(left / 60)}:{String(left % 60).padStart(2, "0")}</span></div>}
      {shown === "expired" || shown === "error"
        ? <div className="pc-actions">{failure && <p className="pc-wait">{failure}</p>}<button type="button" className="pc-btn is-primary" onClick={make}><RefreshCw size={18} aria-hidden="true" />{shown === "expired" ? "That code expired. Make a new one" : "Try again"}</button></div>
        : <p className="pc-wait" role="status"><span className="pc-dots"><i /><i /><i /></span>{shown === "making" ? "Making your code…" : shown === "waiting" ? "Waiting for your phone…" : shown === "linked" ? "Phone connected. Waiting for the photo…" : "Photo received. Unlocking…"}</p>}
    </div>
  </div>;
}
