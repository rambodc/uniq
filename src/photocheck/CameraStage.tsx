import { useCallback, useEffect, useRef, useState } from "react";
import { Smartphone } from "lucide-react";
import { messageOf, photoCheckSubmit } from "../core/api";
import type { MiniAppId } from "../auth/miniApps";
import { describeFace, loadFaceMatcher } from "./faceMatch";
import { useFaceCapture, useGeo, type CameraState, type Shot } from "./faceCapture";
import { CameraCard, Fine, LocNote, Stepper, StatusList, at, type Phase } from "./parts";

const FLASH_MS = 620, VERIFY_MS = 1750;
const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/** Camera + location → photoCheckSubmit. Calls `onPassed` when the server has logged the check (the parent runs the unlock). */
export default function CameraStage({ app, appName, qrToken, phase, setPhase, onPassed, onCameraProblem, onUsePhone }: {
  app: MiniAppId; appName: string; qrToken?: string; phase: Phase; setPhase: (phase: Phase) => void;
  onPassed: (result: { validUntil: string | null }, from: Element | null) => void; onCameraProblem: (state: CameraState) => void;
  /** Computers: switch to the QR phone handoff. */ onUsePhone?: () => void;
}) {
  const cardRef = useRef<HTMLDivElement | null>(null);
  const ovalRef = useRef<HTMLDivElement | null>(null);
  const [still, setStill] = useState<string | null>(null);
  const [failure, setFailure] = useState("");
  // The camera never starts by itself: it waits for "Turn on camera" (and waits again after the tab was hidden, 60 s idle, or Try again).
  const [armed, setArmed] = useState(false);
  const geo = useGeo(true);
  // Start the face-match download with the camera, so it is usually ready when the photo is taken.
  useEffect(() => { loadFaceMatcher().catch(() => undefined); }, []);
  const onShot = useCallback((shot: Shot) => {
    setStill(shot.photo);
    setPhase("flash");
    const started = performance.now();
    const face = describeFace(shot.canvas).catch(() => { throw new Error("Face matching could not load. Check your connection and try again."); }).then((found) => {
      if ("problem" in found) throw new Error(found.problem === "multi" ? "More than one face was in the photo. Only you, please, then try again." : "Your face could not be read clearly. Look straight at the camera in good light and try again.");
      return found.descriptor;
    });
    const job = Promise.all([geo.wait(), face]).then(([point, descriptor]) => photoCheckSubmit({ app, photo: shot.photo, thumb: shot.thumb, descriptor, geo: point, ...(qrToken ? { qrToken } : {}) }));
    window.setTimeout(() => setPhase("verify"), FLASH_MS);
    job.then(async (result) => {
      await wait(Math.max(0, FLASH_MS + VERIFY_MS - (performance.now() - started)));
      onPassed(result, cardRef.current?.querySelector(".pc-lockdisc") ?? cardRef.current);
    }, (error: unknown) => { setPhase("verify"); setFailure(messageOf(error, "The check could not be saved. Try again.")); });
  }, [app, qrToken, geo, setPhase, onPassed]);
  const capture = useFaceCapture({ active: armed && phase === "preview", cardRef, ovalRef, onShot });
  useEffect(() => { if (["denied", "nocamera"].includes(capture.camera)) onCameraProblem(capture.camera); }, [capture.camera, onCameraProblem]);
  const retry = () => { setFailure(""); setStill(null); setPhase("preview"); setArmed(true); capture.retry(); };
  const turnOn = () => { setFailure(""); setArmed(true); capture.retry(); };
  const cameraFailed = capture.camera === "busy" || capture.camera === "error";

  return <div className="pc-grid pc-rise">
    <div className="pc-left">
      <Stepper phase={phase} />
      <CameraCard phase={phase} camera={capture.camera} hint={capture.hint} still={still} videoRef={capture.videoRef} cardRef={cardRef} ovalRef={ovalRef} appName={appName}
        onShoot={capture.shoot} onTurnOn={turnOn} failure={failure || (cameraFailed ? (capture.camera === "busy" ? "The camera is in use by another app. Close it and try again." : "The camera could not be started.") : "")} onRetry={retry} />
    </div>
    <aside className="pc-side">
      <h2>{failure.startsWith("Face doesn't match") ? "Face doesn't match" : phase === "preview" ? (capture.hint === "lock" ? "Hold steady" : "Look at the camera") : phase === "flash" || phase === "verify" ? "Checking in…" : "You are in"}</h2>
      <p className="pc-lede">{failure.startsWith("Face doesn't match") ? `This photo was logged for the super admins and ${appName} stays locked. Try again yourself, or ask a super admin if your look has changed.` : phase === "preview" ? (capture.camera === "off" ? "Press Turn on camera when you are ready. The camera turns itself off after the photo, if you leave this tab, or after a minute." : "Keep one face in the oval. When it is centred and steady, the photo is taken for you.") : at(phase, "success") ? `Access logged. Opening ${appName}.` : "Saving your photo, location and the log entry."}</p>
      <LocNote status={geo.status} accuracy={geo.geo?.accuracy ?? null} />
      <StatusList camera={capture.camera} location={geo.status} logged={at(phase, "success")} />
      {onUsePhone && <button type="button" className="pc-btn pc-phone-btn" onClick={onUsePhone}><Smartphone size={18} aria-hidden="true" />Use my phone instead</button>}
      <Fine>Face detection and matching run on your device; your face must match the one on file. Photos are deleted automatically after 90 days; only super admins can see the log.</Fine>
    </aside>
  </div>;
}
