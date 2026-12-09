import { aerVoiceToken } from "../../core/api";
import { SAMPLE_RATE, VOICE_SOCKET, base64ToPcm16, downsample, floatToPcm16, pcm16ToBase64, pcm16ToFloat, rmsLevel, sessionUpdate, toolOutput, voiceEvent } from "./pcm";

export const MIC_MESSAGE = "Microphone access was blocked. Allow the microphone and try again.";
export const CONNECT_MESSAGE = "Voice could not connect. Try again in a moment.";
export const DROPPED_MESSAGE = "Voice disconnected. Tap the mic to start again.";

/** connecting: opening; listening: waiting for you; user: you are speaking; working: AER is looking it up; speaking: AER is talking. */
export type VoicePhase = "connecting" | "listening" | "user" | "working" | "speaking";

type Handlers = {
  onPhase: (phase: VoicePhase) => void;
  /** 0..1, from the microphone while you talk and from playback while AER talks. */
  onLevel: (level: number, who: "you" | "aer") => void;
  onUserText: (text: string) => void;
  onBotText: (text: string) => void;
  /** Runs a tool call (ask_aer) and returns the text sent back to the voice model. */
  onTool: (name: string, args: Record<string, unknown>) => Promise<string>;
  onError: (message: string) => void;
};

export type VoiceSession = { stop: () => void; setMuted: (muted: boolean) => void };

const WORKLET = `
class UniqVoiceCapture extends AudioWorkletProcessor {
  process(inputs) {
    const channel = inputs[0] && inputs[0][0];
    if (channel && channel.length) this.port.postMessage(channel.slice(0));
    return true;
  }
}
registerProcessor("uniq-voice-capture", UniqVoiceCapture);
`;

function micFailed(error: unknown) {
  const name = error instanceof DOMException ? error.name : "";
  return name === "NotAllowedError" || name === "NotFoundError" || name === "SecurityError" || name === "NotReadableError";
}

export async function connectVoice(handlers: Handlers): Promise<VoiceSession> {
  let stream: MediaStream;
  try {
    stream = await navigator.mediaDevices.getUserMedia({ audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true } });
  } catch (error) {
    throw new Error(micFailed(error) ? MIC_MESSAGE : CONNECT_MESSAGE);
  }

  let token: string;
  try {
    token = (await aerVoiceToken()).token;
  } catch {
    stream.getTracks().forEach((track) => track.stop());
    throw new Error(CONNECT_MESSAGE);
  }

  const context = new AudioContext();
  await context.resume();
  let phase: VoicePhase = "connecting";
  let tools = 0;
  const setPhase = (next: VoicePhase) => { if (tools > 0 && next === "listening") next = "working"; phase = next; handlers.onPhase(next); };
  const player = createPlayer(context, { onLevel: (level) => handlers.onLevel(level, "aer"), onIdle: () => { if (phase === "speaking") setPhase("listening"); } });
  let muted = false;
  let closed = false;
  let captureStop = () => {};
  const socket = new WebSocket(VOICE_SOCKET, [`xai-client-secret.${token}`]);
  const send = (message: unknown) => { if (!closed && socket.readyState === WebSocket.OPEN) socket.send(JSON.stringify(message)); };

  const stop = () => {
    if (closed) return;
    closed = true;
    captureStop();
    player.stop();
    stream.getTracks().forEach((track) => track.stop());
    if (socket.readyState === WebSocket.OPEN || socket.readyState === WebSocket.CONNECTING) socket.close();
    void context.close();
  };

  let levelAt = 0;
  const sendAudio = (pcm: Int16Array) => {
    if (closed || pcm.length === 0) return;
    const at = performance.now();
    if (at - levelAt > 60 && phase !== "speaking") { levelAt = at; handlers.onLevel(muted ? 0 : rmsLevel(pcm), "you"); }
    if (muted || socket.readyState !== WebSocket.OPEN) return;
    send({ type: "input_audio_buffer.append", audio: pcm16ToBase64(pcm) });
  };

  const runTool = async (name: string, callId: string, args: Record<string, unknown>) => {
    tools++;
    setPhase("working");
    let output: string;
    try { output = await handlers.onTool(name, args); } catch (error) { output = `AER could not answer: ${error instanceof Error ? error.message : "error"}`; }
    tools--;
    if (closed) return;
    for (const message of toolOutput(callId, output)) send(message);
    if (tools === 0 && phase === "working") setPhase("listening");
  };

  socket.addEventListener("open", () => {
    if (closed) return;
    send(sessionUpdate());
    startCapture(context, stream, sendAudio).then((stopCapture) => { captureStop = stopCapture; }).catch(() => {
      if (closed) return;
      stop();
      handlers.onError(CONNECT_MESSAGE);
    });
    setPhase("listening");
  });

  socket.addEventListener("message", (event) => {
    if (closed || typeof event.data !== "string") return;
    let message: Record<string, unknown>;
    try { message = JSON.parse(event.data) as Record<string, unknown>; } catch { return; }
    const e = voiceEvent(message);
    switch (e.kind) {
      case "speech-start": player.stop(); setPhase("user"); break;
      case "speech-stop": if (phase === "user") setPhase("listening"); break;
      case "audio": setPhase("speaking"); player.play(base64ToPcm16(e.delta)); break;
      case "audio-done": player.finish(); break;
      case "user-text": handlers.onUserText(e.text); break;
      case "bot-text": handlers.onBotText(e.text); break;
      case "tool": void runTool(e.name, e.callId, e.args); break;
      case "error": console.warn("AER voice error event", e.message.slice(0, 200)); break;
      default: break;
    }
  });

  try {
    await new Promise<void>((resolve, reject) => {
      const timer = window.setTimeout(() => reject(new Error(CONNECT_MESSAGE)), 8000);
      socket.addEventListener("open", () => { window.clearTimeout(timer); resolve(); }, { once: true });
      socket.addEventListener("error", () => { window.clearTimeout(timer); reject(new Error(CONNECT_MESSAGE)); }, { once: true });
    });
  } catch (error) {
    stop();
    throw error instanceof Error ? error : new Error(CONNECT_MESSAGE);
  }
  socket.addEventListener("close", () => {
    if (closed) return;
    stop();
    handlers.onError(DROPPED_MESSAGE);
  });

  return { stop, setMuted: (value) => { muted = value; if (value) handlers.onLevel(0, "you"); } };
}

function createPlayer(context: AudioContext, handlers: { onLevel: (level: number) => void; onIdle: () => void }) {
  let sources: AudioBufferSourceNode[] = [];
  let nextTime = 0;
  let responding = false;
  const play = (pcm: Int16Array) => {
    responding = true;
    const buffer = context.createBuffer(1, pcm.length, SAMPLE_RATE);
    buffer.copyToChannel(pcm16ToFloat(pcm), 0);
    const source = context.createBufferSource();
    source.buffer = buffer;
    source.connect(context.destination);
    const start = Math.max(context.currentTime, nextTime);
    source.start(start);
    nextTime = start + buffer.duration;
    sources.push(source);
    handlers.onLevel(rmsLevel(pcm));
    source.onended = () => {
      sources = sources.filter((item) => item !== source);
      if (!responding && sources.length === 0) { handlers.onLevel(0); handlers.onIdle(); }
    };
  };
  return {
    play,
    finish() {
      responding = false;
      if (sources.length === 0) { handlers.onLevel(0); handlers.onIdle(); }
    },
    stop() {
      responding = false;
      for (const source of sources) {
        source.onended = null;
        try { source.stop(); } catch { /* already ended */ }
      }
      sources = [];
      nextTime = 0;
      handlers.onLevel(0);
    },
  };
}

async function startCapture(context: AudioContext, stream: MediaStream, onPcm: (pcm: Int16Array) => void) {
  const source = context.createMediaStreamSource(stream);
  const silent = context.createGain();
  silent.gain.value = 0;
  silent.connect(context.destination);
  try {
    const url = URL.createObjectURL(new Blob([WORKLET], { type: "application/javascript" }));
    await context.audioWorklet.addModule(url);
    URL.revokeObjectURL(url);
    const node = new AudioWorkletNode(context, "uniq-voice-capture");
    node.port.onmessage = (event: MessageEvent<Float32Array>) => onPcm(floatToPcm16(downsample(event.data, context.sampleRate, SAMPLE_RATE)));
    source.connect(node);
    node.connect(silent);
    return () => { source.disconnect(); node.disconnect(); silent.disconnect(); };
  } catch {
    const processor = context.createScriptProcessor(4096, 1, 1);
    processor.onaudioprocess = (event) => onPcm(floatToPcm16(downsample(event.inputBuffer.getChannelData(0), context.sampleRate, SAMPLE_RATE)));
    source.connect(processor);
    processor.connect(silent);
    return () => { source.disconnect(); processor.disconnect(); silent.disconnect(); };
  }
}
