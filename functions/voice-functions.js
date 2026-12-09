// xAI realtime voice: mints the short-lived client secret the browser uses to talk to xAI. Used by AER voice
// (aerVoiceToken in aer-functions.js, AER mini app only). The dashboard voice chat was removed; voice lives in AER.
const TOKEN_URL = "https://api.x.ai/v1/realtime/client_secrets";

/** Ask xAI for a short-lived client secret. The API key stays in this process. */
export async function mintVoiceToken(apiKey, fetchImpl = globalThis.fetch) {
  let response;
  try {
    response = await fetchImpl(TOKEN_URL, {
      method: "POST",
      headers: { Authorization: `Bearer ${apiKey}`, "Content-Type": "application/json" },
      body: JSON.stringify({ expires_after: { seconds: 300 } }),
    });
  } catch {
    throw new Error("xAI token request failed");
  }
  if (!response?.ok) throw new Error("xAI token request failed");
  const data = await response.json();
  if (!data || typeof data.value !== "string" || !data.value) throw new Error("xAI token request failed");
  return { token: data.value, expiresAt: Number.isFinite(data.expires_at) ? data.expires_at : null };
}
