import { useCallback, useEffect, useRef, useState } from "react";
import { messageOf, photoCheckSubmit } from "../core/api";
import type { MiniAppId } from "../auth/miniApps";
import { useFaceCapture, useGeo, type CameraState, type Shot } from "./faceCapture";
import { CameraCard, Fine, LocNote, Stepper, StatusList, at, type Phase } from "./parts";

const FLASH_MS = 620, VERIFY_MS = 1750;
const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/** Camera + location → photoCheckSubmit. Calls `onPassed` when the server has logged the check (the parent runs the unlock). */
export default function CameraStage({ app, appName, qrToken, phase, setPhase, onPassed, onCameraProblem }: {
  app: MiniAppId; appName: string; qrToken?: string; phase: Phase; setPhase: (phase: Phase) => void;
  onPassed: (result: { validUntil: string | null }, from: Element | null) => void; onCameraProblem: (state: CameraState) => void;
}) {
  const cardRef = useRef<HTMLDivElement | null>(null);
  const ovalRef = useRef<HTMLDivElement | null>(null);
  const [still, setStill] = useState<string | null>(null);
  const [failure, setFailure] = useState("");
  const geo = useGeo(true);
  const onShot = useCallback((shot: Shot) => {
    setStill(shot.photo);
    setPhase("flash");
    const started = performance.now();
    const job = geo.wait().then((point) => photoCheckSubmit({ app, photo: shot.photo, thumb: shot.thumb, geo: point, ...(qrToken ? { qrToken } : {}) }));
    window.setTimeout(() => setPhase("verify"), FLASH_MS);
    job.then(async (result) => {
      await wait(Math.max(0, FLASH_MS + VERIFY_MS - (performance.now() - started)));
      onPassed(result, cardRef.current?.querySelector(".pc-lockdisc") ?? cardRef.current);
    }, (error: unknown) => { setPhase("verify"); setFailure(messageOf(error, "The check could not be saved. Try again.")); });
  }, [app, qrToken, geo, setPhase, onPassed]);
  const capture = useFaceCapture({ active: phase === "preview", cardRef, ovalRef, onShot });
  useEffect(() => { if (["denied", "nocamera"].includes(capture.camera)) onCameraProblem(capture.camera); }, [capture.camera, onCameraProblem]);
  const retry = () => { setFailure(""); setStill(null); setPhase("preview"); capture.retry(); };
  const cameraFailed = capture.camera === "busy" || capture.camera === "error";

  return <div className="pc-grid pc-rise">
    <div className="pc-left">
      <Stepper phase={phase} />
      <CameraCard phase={phase} camera={capture.camera} hint={capture.hint} still={still} videoRef={capture.videoRef} cardRef={cardRef} ovalRef={ovalRef} appName={appName}
        onShoot={capture.shoot} failure={failure || (cameraFailed ? (capture.camera === "busy" ? "The camera is in use by another app. Close it and try again." : "The camera could not be started.") : "")} onRetry={retry} />
    </div>
    <aside className="pc-side">
      <h2>{phase === "preview" ? (capture.hint === "lock" ? "Hold steady" : "Look at the camera") : phase === "flash" || phase === "verify" ? "Checking in…" : "You are in"}</h2>
      <p className="pc-lede">{phase === "preview" ? "Keep one face in the oval. When it is centred and steady, the photo is taken for you." : at(phase, "success") ? `Access logged. Opening ${appName}.` : "Saving your photo, location and the log entry."}</p>
      <LocNote status={geo.status} accuracy={geo.geo?.accuracy ?? null} />
      <StatusList camera={capture.camera} location={geo.status} logged={at(phase, "success")} />
      <Fine>Face detection runs on your device. Photos are deleted automatically after 90 days; only super admins can see the log.</Fine>
    </aside>
  </div>;
}
