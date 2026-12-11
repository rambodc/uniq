// Face match, on the device: face-api.js (@vladmandic/face-api, TensorFlow.js bundled) turns the captured photo into a
// 128-number descriptor that goes to photoCheckSubmit with the photo. The server keeps the person's reference descriptor
// and decides match / mismatch; the reference never comes back to the browser.
// Loaded only when a check is due (dynamic import), models from our own /face-api/ files (no CDN):
// tiny face detector (190 KB) + tiny 68-point landmarks (76 KB) + FaceRecognitionNet (6.2 MB).
type FaceApi = typeof import("@vladmandic/face-api");
const MODELS = "/face-api";

let loader: Promise<FaceApi> | null = null;
/** One copy per page; WebGL first, the CPU backend if WebGL is not available. */
export function loadFaceMatcher() {
  loader ||= (async () => {
    const faceapi = await import("@vladmandic/face-api");
    // face-api's bundled TensorFlow.js; its .d.ts leaves out the engine calls.
    const tf = faceapi.tf as unknown as { setBackend: (name: string) => Promise<boolean>; ready: () => Promise<void> };
    try { if (!(await tf.setBackend("webgl"))) throw new Error("no webgl"); } catch { await tf.setBackend("cpu"); }
    await tf.ready();
    await Promise.all([
      faceapi.nets.tinyFaceDetector.loadFromUri(MODELS),
      faceapi.nets.faceLandmark68TinyNet.loadFromUri(MODELS),
      faceapi.nets.faceRecognitionNet.loadFromUri(MODELS),
    ]);
    return faceapi;
  })();
  loader.catch(() => { loader = null; });
  return loader;
}

export type Described = { descriptor: number[] } | { problem: "none" | "multi" };
/** The descriptor of the one face in the photo (the largest, if a small second face is in the background). */
export async function describeFace(photo: HTMLCanvasElement): Promise<Described> {
  const faceapi = await loadFaceMatcher();
  const found = await faceapi.detectAllFaces(photo, new faceapi.TinyFaceDetectorOptions({ inputSize: 416, scoreThreshold: 0.4 })).withFaceLandmarks(true).withFaceDescriptors();
  if (found.length === 0) return { problem: "none" };
  const sorted = [...found].sort((a, b) => b.detection.box.area - a.detection.box.area);
  if (sorted.length > 1 && sorted[1].detection.box.area > sorted[0].detection.box.area * 0.35) return { problem: "multi" };
  return { descriptor: Array.from(sorted[0].descriptor, (v) => Math.round(v * 1e6) / 1e6) };
}
