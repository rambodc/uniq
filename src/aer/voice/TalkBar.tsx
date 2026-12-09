import { useEffect, useRef, useState } from "react";
import { AudioLines, Mic, MicOff, PhoneOff, X } from "lucide-react";
import { useVoice } from "./VoiceContext";
import type { VoicePhase } from "./session";

const BARS = 28;
const LABEL: Record<VoicePhase, string> = { connecting: "Connecting…", listening: "Listening", user: "You're speaking", working: "AER is looking it up…", speaking: "AER is speaking" };

/** Live waveform: a rolling strip of recent levels, coloured by who is talking. */
function Waveform({ phase }: { phase: VoicePhase }) {
  const voice = useVoice();
  const [bars, setBars] = useState<number[]>(() => Array(BARS).fill(0));
  const last = useRef(0);
  useEffect(() => {
    let frame = 0;
    const tick = (t: number) => {
      frame = requestAnimationFrame(tick);
      if (t - last.current < 70) return;
      last.current = t;
      const value = voice?.level.current.value ?? 0;
      const idle = phase === "working" || phase === "connecting" ? 0.12 + 0.1 * Math.abs(Math.sin(t / 260)) : 0;
      setBars((prev) => [...prev.slice(1), Math.max(idle, Math.min(1, value))]);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [voice, phase]);
  return <span className={`aer-wave ${phase}`} aria-hidden="true">{bars.map((v, i) => <i key={i} style={{ transform: `scaleY(${(0.08 + v * 0.92).toFixed(3)})` }} />)}</span>;
}

/** The talk bar across the top of the chat while voice is on: who is speaking, the waveform, mute and end. */
export function TalkBar() {
  const voice = useVoice();
  if (!voice) return null;
  if (!voice.active) return voice.error ? <div className="aer-talkbar aer-talkbar-error" role="alert"><span className="aer-talk-text">{voice.error}</span><button type="button" className="aer-talk-btn" onClick={voice.clearError} aria-label="Dismiss"><X size={18} aria-hidden="true" /></button></div> : null;
  const who = voice.phase === "user" ? "you" : voice.phase === "speaking" || voice.phase === "working" ? "aer" : "idle";
  return <div className="aer-talkbar" role="region" aria-label="Voice conversation with AER">
    <span className={`aer-talk-who ${who}`}><AudioLines size={16} aria-hidden="true" /><span className="aer-talk-text" aria-live="polite">{voice.muted && voice.phase !== "speaking" ? "Muted" : LABEL[voice.phase]}</span></span>
    <Waveform phase={voice.phase} />
    <span className="aer-talk-actions">
      <button type="button" className={voice.muted ? "aer-talk-btn on" : "aer-talk-btn"} aria-pressed={voice.muted} aria-label={voice.muted ? "Unmute microphone" : "Mute microphone"} onClick={voice.toggleMute}>{voice.muted ? <MicOff size={18} aria-hidden="true" /> : <Mic size={18} aria-hidden="true" />}</button>
      <button type="button" className="aer-talk-end" onClick={voice.end}><PhoneOff size={17} aria-hidden="true" /> End</button>
    </span>
  </div>;
}

/** Round voice button next to Send (Grok style). Starts voice, or ends it when voice is on. */
export function VoiceButton({ disabled }: { disabled?: boolean }) {
  const voice = useVoice();
  if (!voice) return null;
  return <button type="button" className={voice.active ? "aer-voice-btn on" : "aer-voice-btn"} disabled={disabled && !voice.active} aria-pressed={voice.active}
    aria-label={voice.active ? "End voice" : "Talk to AER"} title={voice.active ? "End voice" : "Talk to AER"} onClick={voice.active ? voice.end : voice.start}>
    {voice.active ? <PhoneOff size={19} aria-hidden="true" /> : <AudioLines size={20} aria-hidden="true" />}
  </button>;
}
