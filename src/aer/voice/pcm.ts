export const SAMPLE_RATE = 24000;
export const VOICE_SOCKET = "wss://api.x.ai/v1/realtime?model=grok-voice-latest";

export const VOICE_INSTRUCTIONS = [
  "You are AER, UniqEnergy's research assistant, talking with a staff member. Speak in short, natural sentences.",
  "For any question about wells, licences, production, locations, our app's wells, reports, products or documents, call ask_aer with the question in clear words (keep well names, licence numbers and locations exactly as said).",
  "While ask_aer works, say one short line such as 'Let me look that up.' When it returns, give a brief spoken summary: the main numbers and what files were added to the chat. Do not read long tables aloud; say they are in the chat.",
  "If the person wants a PDF, Excel, CSV, chart or map, call ask_aer and say so in the question (for example 'make a PDF of ...'). The files are made by that answer and appear in the chat.",
  "Only say a file is ready or attached when the ask_aer result lists it under 'Files added to the chat'. If it says no file was added, say the file could not be made. Never claim a file yourself.",
  "Never say prices, costs or dollar figures. Do not make up data; if ask_aer could not answer, say so.",
].join(" ");

export const ASK_TOOL = {
  type: "function",
  name: "ask_aer",
  description: "Ask AER a data question. AER reads public AER/Petrinex data (Alberta and Saskatchewan) and, for staff with Wells, our app's wells, reports, products and documents, and can attach CSV, Excel, PDF, charts and maps to the chat. Returns the written answer and the list of files.",
  parameters: { type: "object", properties: { question: { type: "string", description: "The full question, including any file or map the person asked for." } }, required: ["question"] },
} as const;

export const KEYTERMS = ["AER", "Petrinex", "licence", "LSD", "UWI", "SRLMEOTA", "Meota", "Strathcona", "CNRL", "Lindbergh", "Lloydminster", "barite", "Excel", "CSV", "PDF"];

/** Session settings for AER voice: speech in and out, one tool (ask_aer) that goes through the same AER answer pipeline. */
export function sessionUpdate() {
  return {
    type: "session.update",
    session: {
      voice: "eve",
      instructions: VOICE_INSTRUCTIONS,
      reasoning: { effort: "none" },
      turn_detection: { type: "server_vad" },
      tools: [ASK_TOOL],
      audio: {
        input: { format: { type: "audio/pcm", rate: SAMPLE_RATE }, transcription: { keyterms: KEYTERMS } },
        output: { format: { type: "audio/pcm", rate: SAMPLE_RATE } },
      },
    },
  };
}

export function floatToPcm16(input: Float32Array) {
  const pcm = new Int16Array(input.length);
  for (let index = 0; index < input.length; index += 1) {
    const sample = Math.max(-1, Math.min(1, input[index] || 0));
    pcm[index] = sample < 0 ? sample * 0x8000 : sample * 0x7fff;
  }
  return pcm;
}

export function pcm16ToFloat(pcm: Int16Array) {
  const floats = new Float32Array(pcm.length);
  for (let index = 0; index < pcm.length; index += 1) floats[index] = (pcm[index] || 0) / 0x8000;
  return floats;
}

export function downsample(input: Float32Array, fromRate: number, toRate: number) {
  if (fromRate === toRate || input.length === 0) return input;
  const ratio = fromRate / toRate;
  const length = Math.max(1, Math.floor(input.length / ratio));
  const out = new Float32Array(length);
  for (let index = 0; index < length; index += 1) {
    const position = index * ratio;
    const left = Math.floor(position);
    const fraction = position - left;
    const start = input[left] || 0;
    const end = input[Math.min(left + 1, input.length - 1)] || start;
    out[index] = start + (end - start) * fraction;
  }
  return out;
}

export function rmsLevel(pcm: Int16Array) {
  if (!pcm.length) return 0;
  let sum = 0;
  for (let index = 0; index < pcm.length; index += 1) {
    const sample = (pcm[index] || 0) / 0x8000;
    sum += sample * sample;
  }
  return Math.max(0, Math.min(1, Math.sqrt(sum / pcm.length) * 4));
}

export function pcm16ToBase64(pcm: Int16Array) {
  const bytes = new Uint8Array(pcm.buffer, pcm.byteOffset, pcm.byteLength);
  let binary = "";
  for (let index = 0; index < bytes.length; index += 1) binary += String.fromCharCode(bytes[index] || 0);
  return btoa(binary);
}

export function base64ToPcm16(value: string) {
  const binary = atob(value);
  const bytes = new Uint8Array(binary.length);
  for (let index = 0; index < binary.length; index += 1) bytes[index] = binary.charCodeAt(index);
  return new Int16Array(bytes.buffer);
}

export function audioDelta(message: { delta?: unknown; audio?: unknown }) {
  if (typeof message.delta === "string") return message.delta;
  if (typeof message.audio === "string") return message.audio;
  return "";
}

export type VoiceEvent =
  | { kind: "speech-start" } | { kind: "speech-stop" }
  | { kind: "audio"; delta: string } | { kind: "audio-done" }
  | { kind: "user-text"; text: string } | { kind: "bot-text"; text: string }
  | { kind: "tool"; name: string; callId: string; args: Record<string, unknown> }
  | { kind: "error"; message: string } | { kind: "other" };

/** Reads one xAI realtime server event into what the talk bar needs. */
export function voiceEvent(message: Record<string, unknown>): VoiceEvent {
  const type = String(message.type || "");
  if (type === "input_audio_buffer.speech_started") return { kind: "speech-start" };
  if (type === "input_audio_buffer.speech_stopped") return { kind: "speech-stop" };
  if (type === "response.output_audio.delta" || type === "response.audio.delta") { const delta = audioDelta(message); return delta ? { kind: "audio", delta } : { kind: "other" }; }
  if (type === "response.done" || type === "response.audio.done" || type === "response.output_audio.done") return { kind: "audio-done" };
  if (type === "conversation.item.input_audio_transcription.completed") { const text = String(message.transcript || "").trim(); return text ? { kind: "user-text", text } : { kind: "other" }; }
  if (type === "response.output_audio_transcript.done" || type === "response.audio_transcript.done") { const text = String(message.transcript || "").trim(); return text ? { kind: "bot-text", text } : { kind: "other" }; }
  if (type === "response.function_call_arguments.done") {
    let args: Record<string, unknown> = {};
    try { args = JSON.parse(String(message.arguments || "{}")) as Record<string, unknown>; } catch { args = {}; }
    return { kind: "tool", name: String(message.name || ""), callId: String(message.call_id || ""), args };
  }
  if (type === "error") { const error = message.error as { message?: string } | undefined; return { kind: "error", message: String(error?.message || "error") }; }
  return { kind: "other" };
}

/** The tool result and the follow-up request sent back to xAI after ask_aer finishes. */
export function toolOutput(callId: string, output: string) {
  return [
    { type: "conversation.item.create", item: { type: "function_call_output", call_id: callId, output } },
    { type: "response.create" },
  ];
}
