// Hivora assistant — AI provider adapters.
// The rest of the app only ever talks to `complete()`. To switch provider, change the
// AI_PROVIDER / AI_MODEL / AI_API_KEY secrets — no app code changes.
//   gemini            (default)  secret GEMINI_API_KEY or AI_API_KEY
//   anthropic                    secret ANTHROPIC_API_KEY or AI_API_KEY
//   openai-compatible            secret AI_API_KEY, optional AI_BASE_URL (OpenAI, OpenRouter, Groq, local servers…)
import { RESPONSE_SCHEMA, RESPONSE_SCHEMA_WITH_MEMORY } from "./logic.ts";

export type Msg = { role: "user" | "assistant"; content: string };
// 0.99.2: image (receipt photo, attached to the last message) and schema/jsonShape (a different reply shape) are optional.
export type CompleteArgs = { system: string; messages: Msg[]; signal?: AbortSignal; withMemory?: boolean; maxOutputTokens?: number; image?: { mime: string; data: string }; schema?: unknown; jsonShape?: string; onUsage?: (u: { input: number; output: number }) => void; onFinish?: (f: { truncated: boolean }) => void };
export type Provider = { name: string; model: string; complete: (a: CompleteArgs) => Promise<string> };
export class ProviderError extends Error {
  status: number; retryable: boolean;
  constructor(message: string, status = 0, retryable = false) { super(message); this.status = status; this.retryable = retryable; }
}

type Env = { get: (k: string) => string | undefined };

async function post(url: string, headers: Record<string, string>, body: unknown, signal?: AbortSignal) {
  let res: Response;
  try { res = await fetch(url, { method: "POST", headers: { "Content-Type": "application/json", ...headers }, body: JSON.stringify(body), signal }); }
  catch (e) { throw new ProviderError(`network: ${(e as Error).message}`, 0, true); }
  if (!res.ok) {
    const txt = (await res.text().catch(() => "")).slice(0, 300);   // never logged with user content
    throw new ProviderError(`provider ${res.status}: ${txt}`, res.status, res.status === 429 || res.status >= 500);
  }
  return res.json();
}

function gemini(key: string, model: string): Provider {
  return {
    name: "gemini", model,
    async complete({ system, messages, signal, withMemory, maxOutputTokens, onUsage, onFinish, image, schema }) {
      const last = messages.length - 1;
      const j = await post(`https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`,
        { "x-goog-api-key": key },
        {
          systemInstruction: { parts: [{ text: system }] },
          contents: messages.map((m, i) => ({ role: m.role === "assistant" ? "model" : "user", parts: i === last && image ? [{ inlineData: { mimeType: image.mime, data: image.data } }, { text: m.content }] : [{ text: m.content }] })),
          generationConfig: { responseMimeType: "application/json", responseSchema: schema ?? (withMemory ? RESPONSE_SCHEMA_WITH_MEMORY : RESPONSE_SCHEMA), temperature: 0.3, maxOutputTokens: maxOutputTokens ?? 1000 },
        }, signal);
      const um = j?.usageMetadata;
      if (um && onUsage) onUsage({ input: Number(um.promptTokenCount) || 0, output: (Number(um.candidatesTokenCount) || 0) + (Number(um.thoughtsTokenCount) || 0) });
      onFinish?.({ truncated: j?.candidates?.[0]?.finishReason === "MAX_TOKENS" });
      const text = j?.candidates?.[0]?.content?.parts?.map((p: { text?: string }) => p.text ?? "").join("") ?? "";
      if (!text) throw new ProviderError(`empty response (${j?.candidates?.[0]?.finishReason ?? j?.promptFeedback?.blockReason ?? "unknown"})`, 200, false);
      return text;
    },
  };
}

function anthropic(key: string, model: string): Provider {
  return {
    name: "anthropic", model,
    async complete({ system, messages, signal, maxOutputTokens, onUsage, onFinish, image, jsonShape }) {
      const last = messages.length - 1;
      const msgs = messages.map((m, i) => (i === last && image ? { role: m.role, content: [{ type: "image", source: { type: "base64", media_type: image.mime, data: image.data } }, { type: "text", text: m.content }] } : m));
      const j = await post("https://api.anthropic.com/v1/messages",
        { "x-api-key": key, "anthropic-version": "2023-06-01" },
        { model, max_tokens: maxOutputTokens ?? 1000, temperature: 0.3, system: `${system}\n\nRespond with a single JSON object only: ${jsonShape ?? '{"reply": string, "proposals": [...], "memory_suggestions": [...]}'}.`, messages: msgs }, signal);
      if (j?.usage && onUsage) onUsage({ input: Number(j.usage.input_tokens) || 0, output: Number(j.usage.output_tokens) || 0 });
      onFinish?.({ truncated: j?.stop_reason === "max_tokens" });
      const text = (j?.content ?? []).map((c: { text?: string }) => c.text ?? "").join("");
      if (!text) throw new ProviderError("empty response", 200, false);
      return text;
    },
  };
}

function openaiCompatible(key: string, model: string, base: string): Provider {
  return {
    name: "openai-compatible", model,
    async complete({ system, messages, signal, maxOutputTokens, onUsage, onFinish, image, jsonShape }) {
      const last = messages.length - 1;
      const msgs = messages.map((m, i) => (i === last && image ? { role: m.role, content: [{ type: "image_url", image_url: { url: `data:${image.mime};base64,${image.data}` } }, { type: "text", text: m.content }] } : m));
      const j = await post(`${base.replace(/\/+$/, "")}/chat/completions`, { Authorization: `Bearer ${key}` },
        { model, temperature: 0.3, max_tokens: maxOutputTokens ?? 1000, response_format: { type: "json_object" },
          messages: [{ role: "system", content: `${system}\n\nRespond with a single JSON object only: ${jsonShape ?? '{"reply": string, "proposals": [...], "memory_suggestions": [...]}'}.` }, ...msgs] }, signal);
      if (j?.usage && onUsage) onUsage({ input: Number(j.usage.prompt_tokens) || 0, output: Number(j.usage.completion_tokens) || 0 });
      onFinish?.({ truncated: j?.choices?.[0]?.finish_reason === "length" });
      const text = j?.choices?.[0]?.message?.content ?? "";
      if (!text) throw new ProviderError("empty response", 200, false);
      return text;
    },
  };
}

export const DEFAULT_MODELS: Record<string, string> = {
  gemini: "gemini-3.5-flash-lite",
  anthropic: "claude-haiku-4-5",
  "openai-compatible": "gpt-4o-mini",
};

/** Returns null when no key is configured (the function then reports "AI not set up yet"). */
/** forReceipt: 0.99.2, optional secret AI_RECEIPT_MODEL picks a stronger model for reading receipt photos only. */
export function getProvider(env: Env, forReceipt = false): Provider | null {
  const name = (env.get("AI_PROVIDER") || "gemini").toLowerCase();
  const model = (forReceipt && env.get("AI_RECEIPT_MODEL")) || env.get("AI_MODEL") || DEFAULT_MODELS[name] || "";
  if (name === "gemini") { const k = env.get("GEMINI_API_KEY") || env.get("AI_API_KEY"); return k ? gemini(k, model) : null; }
  if (name === "anthropic") { const k = env.get("ANTHROPIC_API_KEY") || env.get("AI_API_KEY"); return k ? anthropic(k, model) : null; }
  if (name === "openai-compatible") { const k = env.get("AI_API_KEY"); return k ? openaiCompatible(k, model, env.get("AI_BASE_URL") || "https://api.openai.com/v1") : null; }
  return null;
}
