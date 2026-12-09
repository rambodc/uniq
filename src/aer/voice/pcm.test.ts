import { describe, expect, it } from "vitest";
import { audioDelta, base64ToPcm16, downsample, floatToPcm16, pcm16ToBase64, pcm16ToFloat, rmsLevel, sessionUpdate } from "./pcm";

describe("voice audio", () => {
  it("keeps the session as speech with one AER tool", () => {
    const message = sessionUpdate();
    expect(message.session.audio.input.format).toEqual({ type: "audio/pcm", rate: 24000 });
    expect(message.session.audio.output.format).toEqual({ type: "audio/pcm", rate: 24000 });
    expect(message.session.turn_detection.type).toBe("server_vad");
    expect(message.session.tools.map((t) => t.name)).toEqual(["ask_aer"]);
    expect(message.session.instructions).toMatch(/call ask_aer/);
    expect(message.session.instructions).toMatch(/Never say prices/);
  });

  it("round-trips 24 kHz PCM through base64", () => {
    const pcm = floatToPcm16(new Float32Array([0, 0.5, -0.5, 1, -1]));
    const decoded = base64ToPcm16(pcm16ToBase64(pcm));
    expect(Array.from(decoded)).toEqual(Array.from(pcm));
    expect(pcm16ToFloat(pcm)[1]).toBeGreaterThan(0.4);
    expect(rmsLevel(pcm)).toBeGreaterThan(0);
    expect(rmsLevel(new Int16Array())).toBe(0);
  });

  it("downsamples microphone audio to 24 kHz", () => {
    const input = new Float32Array(480);
    input[0] = 1;
    expect(downsample(input, 48000, 24000)).toHaveLength(240);
    expect(downsample(input, 24000, 24000)).toBe(input);
  });

  it("reads audio from either realtime delta field", () => {
    expect(audioDelta({ delta: "abc" })).toBe("abc");
    expect(audioDelta({ audio: "xyz" })).toBe("xyz");
    expect(audioDelta({})).toBe("");
  });
});

describe("voice events", () => {
  it("reads transcripts, tool calls and audio", async () => {
    const { voiceEvent, toolOutput } = await import("./pcm");
    expect(voiceEvent({ type: "conversation.item.input_audio_transcription.completed", transcript: " How many active wells? " })).toEqual({ kind: "user-text", text: "How many active wells?" });
    expect(voiceEvent({ type: "response.output_audio_transcript.done", transcript: "Forty nine." })).toEqual({ kind: "bot-text", text: "Forty nine." });
    expect(voiceEvent({ type: "response.function_call_arguments.done", name: "ask_aer", call_id: "c1", arguments: "{\"question\":\"q\"}" })).toEqual({ kind: "tool", name: "ask_aer", callId: "c1", args: { question: "q" } });
    expect(voiceEvent({ type: "response.output_audio.delta", delta: "AAA" })).toEqual({ kind: "audio", delta: "AAA" });
    expect(voiceEvent({ type: "input_audio_buffer.speech_started" }).kind).toBe("speech-start");
    expect(voiceEvent({ type: "error", error: { message: "bad" } })).toEqual({ kind: "error", message: "bad" });
    expect(toolOutput("c1", "ok")[0]).toEqual({ type: "conversation.item.create", item: { type: "function_call_output", call_id: "c1", output: "ok" } });
  });
});

describe("ask_aer summary", () => {
  it("speaks the answer text, table excerpts and file names, or the refusal", async () => {
    const { answerSummary } = await import("./summary");
    const done = answerSummary({ id: "m", role: "assistant", createdAt: "", status: "done", blocks: [
      { type: "text", text: "49 wells are active." },
      { type: "table", title: "By status", columns: ["status", "wells"], rows: [["active", 36], ["active-pause", 13]] },
      { type: "image", name: "map.png", path: "p" }, { type: "file", name: "wells.csv", path: "p" },
    ] });
    expect(done).toMatch(/49 wells are active/);
    expect(done).toMatch(/active \| 36/);
    expect(done).toMatch(/Files added to the chat: map.png, wells.csv/);
    expect(answerSummary({ id: "m", role: "assistant", createdAt: "", status: "refused", refusal: "Out of scope." })).toMatch(/cannot answer that: Out of scope/);
  });
});
