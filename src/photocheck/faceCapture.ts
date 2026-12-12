// On-device auto-capture: the front camera, MediaPipe Face Detector (loaded only when a check is due, from our own
// /mediapipe/ files, no third-party CDN, no server AI), and a ring that fills while exactly one face is centred in the
// oval and steady for HOLD_MS. Nothing leaves the device until the photo is taken.
import { useCallback, useEffect, useRef, useState, type RefObject } from "react";
import type { FaceDetector } from "@mediapipe/tasks-vision";

export const HOLD_MS = 500;
/** off: the camera waits for the person to tap "Turn on camera" (never starts by itself). */
export type CameraState = "off" | "starting" | "live" | "denied" | "nocamera" | "busy" | "error";
export type Hint = "starting" | "center" | "closer" | "farther" | "none" | "multi" | "covered" | "lock" | "manual";
export const HINT_TEXT: Record<Hint, string> = {
  starting: "Starting the camera…", center: "Center your face in the oval", closer: "Move a little closer", farther: "Move back a little",
  none: "No face found", multi: "Only one person please", covered: "Camera covered", lock: "Face found · hold steady", manual: "Press the round button to take the photo",
};
export const WARN_HINTS: Hint[] = ["none", "multi", "covered"];
export type Shot = { photo: string; thumb: string; canvas: HTMLCanvasElement };
type Box = { x: number; y: number; w: number; h: number };

let detectorPromise: Promise<FaceDetector> | null = null;
/** One detector per page; GPU first, CPU if the GPU path is not available. */
function loadDetector() {
  detectorPromise ||= (async () => {
    const { FaceDetector, FilesetResolver } = await import("@mediapipe/tasks-vision");
    const files = await FilesetResolver.forVisionTasks("/mediapipe/wasm");
    const make = (delegate: "GPU" | "CPU") => FaceDetector.createFromOptions(files, { baseOptions: { modelAssetPath: "/mediapipe/blaze_face_short_range.tflite", delegate }, runningMode: "VIDEO", minDetectionConfidence: 0.55 });
    try { return await make("GPU"); } catch { return make("CPU"); }
  })();
  detectorPromise.catch(() => { detectorPromise = null; });
  return detectorPromise;
}

/** Where a face box (video pixels) falls in the mirrored, object-fit: cover card, relative to the oval. */
function placeInOval(box: Box, video: HTMLVideoElement, card: DOMRect, oval: DOMRect) {
  const vw = video.videoWidth, vh = video.videoHeight;
  const scale = Math.max(card.width / vw, card.height / vh);
  const ox = (card.width - vw * scale) / 2, oy = (card.height - vh * scale) / 2;
  const cx = card.width - (ox + (box.x + box.w / 2) * scale);
  const cy = oy + (box.y + box.h * 0.45) * scale;
  const rx = oval.width / 2, ry = oval.height / 2;
  const ocx = oval.left - card.left + rx, ocy = oval.top - card.top + ry;
  const off = ((cx - ocx) / rx) ** 2 + ((cy - ocy) / ry) ** 2;
  return { off, size: (box.h * scale * 1.45) / oval.height, cx: cx / rx, cy: cy / ry };
}

function brightness(video: HTMLVideoElement, canvas: HTMLCanvasElement) {
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  if (!ctx || !video.videoWidth) return { mean: 128, spread: 50 };
  ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
  const { data } = ctx.getImageData(0, 0, canvas.width, canvas.height);
  let sum = 0, sq = 0; const n = data.length / 4;
  for (let i = 0; i < data.length; i += 4) { const l = 0.2126 * data[i] + 0.7152 * data[i + 1] + 0.0722 * data[i + 2]; sum += l; sq += l * l; }
  const mean = sum / n;
  return { mean, spread: Math.sqrt(Math.max(0, sq / n - mean * mean)) };
}

/** The photo as stored: not mirrored, 3:4, 600×800 JPEG, plus a 160px square thumbnail around the face. */
export function takeShot(video: HTMLVideoElement, face: Box | null): Shot {
  const vw = video.videoWidth, vh = video.videoHeight;
  const cropH = Math.min(vh, (vw * 4) / 3), cropW = (cropH * 3) / 4;
  const centre = face ? face.x + face.w / 2 : vw / 2;
  const sx = Math.min(Math.max(0, centre - cropW / 2), vw - cropW), sy = (vh - cropH) / 2;
  const big = document.createElement("canvas"); big.width = 600; big.height = 800;
  big.getContext("2d")!.drawImage(video, sx, sy, cropW, cropH, 0, 0, 600, 800);
  const side = Math.min(vw, vh, face ? Math.max(face.w, face.h) * 1.9 : Math.min(vw, vh));
  const tx = Math.min(Math.max(0, (face ? face.x + face.w / 2 : vw / 2) - side / 2), vw - side);
  const ty = Math.min(Math.max(0, (face ? face.y + face.h / 2 : vh / 2) - side / 2), vh - side);
  const small = document.createElement("canvas"); small.width = 160; small.height = 160;
  small.getContext("2d")!.drawImage(video, tx, ty, side, side, 0, 0, 160, 160);
  const strip = (url: string) => url.slice(url.indexOf(",") + 1);
  return { photo: strip(big.toDataURL("image/jpeg", 0.82)), thumb: strip(small.toDataURL("image/jpeg", 0.72)), canvas: big };
}

/** How long the camera may stay on without a photo before it switches itself off (it then waits for a tap). */
export const CAMERA_IDLE_MS = 60_000;

/** Stops every track of a stream and detaches it from its video element. Safe to call twice. */
function release(stream: MediaStream | null, video: HTMLVideoElement | null) {
  stream?.getTracks().forEach((track) => { try { track.stop(); } catch { /* already stopped */ } });
  if (video && video.srcObject === stream) video.srcObject = null;
}

/** Runs the camera and the detector only while `active` is true (the person tapped to turn it on); calls `onShot` once when the ring completes (or the shutter is pressed). */
export function useFaceCapture({ active, cardRef, ovalRef, onShot }: { active: boolean; cardRef: RefObject<HTMLDivElement | null>; ovalRef: RefObject<HTMLDivElement | null>; onShot: (shot: Shot) => void }) {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const [camera, setCamera] = useState<CameraState>("off");
  const [hint, setHint] = useState<Hint>("starting");
  const [attempt, setAttempt] = useState(0);
  const shotTaken = useRef(false);
  const lastFace = useRef<Box | null>(null);
  const onShotRef = useRef(onShot);
  useEffect(() => { onShotRef.current = onShot; }, [onShot]);

  const fire = useCallback(() => {
    const video = videoRef.current;
    if (shotTaken.current || !video || !video.videoWidth) return;
    shotTaken.current = true;
    cardRef.current?.style.setProperty("--fill", "1");
    const shot = takeShot(video, lastFace.current);
    // The photo is taken: switch the camera off now instead of waiting for the next render.
    (video.srcObject as MediaStream | null)?.getTracks().forEach((track) => track.stop());
    video.srcObject = null;
    onShotRef.current(shot);
  }, [cardRef]);

  useEffect(() => {
    if (!active) return;
    shotTaken.current = false;
    let stopped = false, raf = 0, stream: MediaStream | null = null, detector: FaceDetector | null = null, detectorFailed = false;
    let held = 0, lastT = 0, lastSeenFace = performance.now(), lastBright = 0, covered = false, prev: { cx: number; cy: number } | null = null, shown: Hint = "starting";
    const video = videoRef.current;
    const canvas = document.createElement("canvas"); canvas.width = 24; canvas.height = 18;
    const show = (next: Hint) => { if (next !== shown) { shown = next; setHint(next); } };
    const setFill = (value: number) => cardRef.current?.style.setProperty("--fill", value.toFixed(3));

    const loop = (t: number) => {
      if (stopped || shotTaken.current) return;
      raf = requestAnimationFrame(loop);
      const video = videoRef.current, card = cardRef.current, oval = ovalRef.current;
      if (!video || !card || !oval || video.readyState < 2 || t - lastT < 50) return;
      const dt = lastT ? Math.min(t - lastT, 120) : 0; lastT = t;
      if (t - lastBright > 400) { lastBright = t; const b = brightness(video, canvas); covered = b.mean < 24 && b.spread < 12; }
      if (covered) { held = 0; setFill(0); show("covered"); return; }
      if (!detector) { show(detectorFailed ? "manual" : "center"); return; }
      let faces: Box[] = [];
      try {
        faces = detector.detectForVideo(video, t).detections
          .filter((d) => (d.categories?.[0]?.score ?? 1) >= 0.55 && d.boundingBox)
          .map((d) => ({ x: d.boundingBox!.originX, y: d.boundingBox!.originY, w: d.boundingBox!.width, h: d.boundingBox!.height }));
      } catch { return; }
      if (faces.length === 0) { held = 0; setFill(0); prev = null; if (t - lastSeenFace > 700) show("none"); else show("center"); return; }
      lastSeenFace = t;
      if (faces.length > 1) { held = 0; setFill(0); prev = null; show("multi"); return; }
      const face = faces[0]; lastFace.current = face;
      const at = placeInOval(face, video, card.getBoundingClientRect(), oval.getBoundingClientRect());
      const moved = prev ? Math.hypot(at.cx - prev.cx, at.cy - prev.cy) : 0; prev = { cx: at.cx, cy: at.cy };
      let next: Hint = "lock";
      if (at.size < 0.42) next = "closer"; else if (at.size > 1.25) next = "farther"; else if (at.off > 0.2) next = "center";
      if (next === "lock" && moved < 0.06) held += dt; else held = Math.max(0, held - dt * 3);
      if (next !== "lock") held = 0;
      show(next === "lock" ? "lock" : next);
      setFill(Math.min(1, held / HOLD_MS));
      if (held >= HOLD_MS) fire();
    };

    const stopAll = () => { stopped = true; cancelAnimationFrame(raf); release(stream, videoRef.current ?? video); stream = null; };
    // Leaving the tab/window, or the page going into the back/forward cache, switches the camera off; coming back needs a new tap.
    const onVisibility = () => { if (document.visibilityState === "hidden") { stopAll(); setCamera("off"); } };
    const onPageHide = () => { stopAll(); setCamera("off"); };
    document.addEventListener("visibilitychange", onVisibility);
    window.addEventListener("pagehide", onPageHide);
    const idle = window.setTimeout(() => { stopAll(); setCamera("off"); }, CAMERA_IDLE_MS);

    (async () => {

      setCamera("starting"); setHint("starting"); setFill(0);
      if (!navigator.mediaDevices?.getUserMedia) { setCamera("nocamera"); return; }
      let got: MediaStream;
      try {
        got = await navigator.mediaDevices.getUserMedia({ video: { facingMode: "user", width: { ideal: 1280 }, height: { ideal: 960 } }, audio: false });
      } catch (error) {
        if (stopped) return;
        const name = (error as { name?: string })?.name || "";
        setCamera(name === "NotAllowedError" || name === "SecurityError" ? "denied" : name === "NotFoundError" || name === "OverconstrainedError" || name === "DevicesNotFoundError" ? "nocamera" : name === "NotReadableError" || name === "AbortError" ? "busy" : "error");
        return;
      }
      // Stopped (left, hidden, idle) while the browser was still opening the camera: release it at once, never keep it.
      if (stopped) { release(got, null); return; }
      stream = got;
      const target = videoRef.current ?? video;
      if (!target) { stopAll(); setCamera("error"); return; }
      const ended = () => { if (!stopped && !shotTaken.current) { stopAll(); setCamera("error"); } };
      stream.getVideoTracks().forEach((track) => track.addEventListener("ended", ended));
      target.srcObject = stream;
      await target.play().catch(() => undefined);
      if (stopped) { release(got, target); return; }
      setCamera("live"); show("center");
      raf = requestAnimationFrame(loop);
      loadDetector().then((d) => { if (!stopped) detector = d; }, () => { detectorFailed = true; });
    })();
    return () => { stopAll(); window.clearTimeout(idle); document.removeEventListener("visibilitychange", onVisibility); window.removeEventListener("pagehide", onPageHide); };
  }, [active, attempt, cardRef, ovalRef, fire]);

  const retry = useCallback(() => setAttempt((n) => n + 1), []);
  return { videoRef, camera, hint, shoot: fire, retry };
}

/** Browser location, asked once. Blocked or slow (8 s) = null; the server then logs the network's approximate area. */
export function useGeo(active: boolean) {
  const [state, setState] = useState<{ status: "pending" | "ok" | "blocked"; geo: { lat: number; lon: number; accuracy: number } | null }>({ status: "pending", geo: null });
  const result = useRef<Promise<{ lat: number; lon: number; accuracy: number } | null> | null>(null);
  useEffect(() => {
    if (!active || result.current) return;
    result.current = new Promise((resolve) => {
      if (!navigator.geolocation) { setState({ status: "blocked", geo: null }); resolve(null); return; }
      navigator.geolocation.getCurrentPosition(
        (pos) => { const geo = { lat: pos.coords.latitude, lon: pos.coords.longitude, accuracy: pos.coords.accuracy }; setState({ status: "ok", geo }); resolve(geo); },
        () => { setState({ status: "blocked", geo: null }); resolve(null); },
        { enableHighAccuracy: true, timeout: 8000, maximumAge: 60_000 },
      );
    });
  }, [active]);
  const wait = useCallback(() => result.current ?? Promise.resolve(null), []);
  return { ...state, wait };
}

/** Phones and tablets get the block screen when there is no camera; computers get the QR handoff. */
export const isPhoneLike = () => /iPhone|iPad|Android|Mobile/i.test(navigator.userAgent) || (navigator.maxTouchPoints > 1 && /Macintosh/.test(navigator.userAgent));
