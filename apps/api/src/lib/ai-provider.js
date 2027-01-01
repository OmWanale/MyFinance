import { GoogleGenAI } from "@google/genai";

const SUPPORTED_PROVIDERS = new Set(["gemini", "openai"]);
const DEFAULT_GEMINI_MODEL = "gemini-3.5-flash-lite";
const DEFAULT_OPENAI_MODEL = "gpt-4o-mini";
const DEFAULT_TIMEOUT_MS = 15_000;

function getProviderConfig() {
  const provider = process.env.AI_PROVIDER?.trim().toLowerCase() || null;
  if (provider === "gemini") {
    const apiKey = process.env.GEMINI_API_KEY?.trim() || "";
    const model = process.env.AI_MODEL?.trim() || DEFAULT_GEMINI_MODEL;
    return { provider, apiKey, model, isSupported: true };
  }
  if (provider === "openai") {
    const apiKey = process.env.AI_API_KEY?.trim() || "";
    const model = process.env.AI_MODEL?.trim() || DEFAULT_OPENAI_MODEL;
    return { provider, apiKey, model, isSupported: true };
  }
  return {
    provider,
    apiKey: "",
    model: null,
    isSupported: Boolean(provider && SUPPORTED_PROVIDERS.has(provider))
  };
}

/**
 * Server-side AI provider abstraction.
 * Credentials are read strictly from environment variables and never sent to the client or logs.
 * When no supported API key is configured, reports `configured: false` honestly.
 */
export function getAiProviderStatus() {
  const { provider, apiKey, model, isSupported } = getProviderConfig();
  const configured = Boolean(isSupported && apiKey.length > 0);
  return {
    configured,
    provider: configured ? provider : null,
    model: configured ? model : null,
    ...(provider && !isSupported ? { unsupportedProvider: provider } : {})
  };
}

async function withTimeout(promise, timeoutMs) {
  let timerId;
  try {
    return await Promise.race([
      promise,
      new Promise((_, reject) => {
        timerId = setTimeout(() => {
          const err = new Error("AI provider request timed out.");
          err.name = "TimeoutError";
          reject(err);
        }, timeoutMs);
      })
    ]);
  } finally {
    clearTimeout(timerId);
  }
}

export async function generateAiExplanation(
  { systemPrompt, userQuestion, facts },
  options = {}
) {
  const { provider, apiKey, model, isSupported } = getProviderConfig();
  if (!isSupported || apiKey.length === 0) {
    return {
      isAiGenerated: false,
      provider: null,
      text: null
    };
  }

  const timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  const userPrompt = `Verified user financial facts (JSON):\n${JSON.stringify(facts)}\n\nQuestion: ${userQuestion}`;

  if (provider === "gemini") {
    const createClient =
      options.geminiClientFactory ??
      ((key) => new GoogleGenAI({ apiKey: key, apiVersion: "v1beta" }));
    const ai = createClient(apiKey);
    const config = {
      systemInstruction: systemPrompt,
      temperature: 0.2,
      abortSignal: AbortSignal.timeout(timeoutMs)
    };
    if (model.startsWith("gemini-4") || model.startsWith("gemini-2.5")) {
      config.thinkingConfig = { thinkingBudget: 0 };
    }
    const response = await withTimeout(
      ai.models.generateContent({
        model,
        contents: userPrompt,
        config
      }),
      timeoutMs
    );

    const text =
      typeof response?.text === "string" ? response.text.trim() : "";
    if (!text) {
      return {
        isAiGenerated: false,
        provider: null,
        text: null
      };
    }

    return {
      isAiGenerated: true,
      provider: "gemini",
      text
    };
  }

  if (provider === "openai") {
    const res = await fetch("https://api.openai.com/v1/chat/completions", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${apiKey}`
      },
      body: JSON.stringify({
        model,
        messages: [
          { role: "system", content: systemPrompt },
          { role: "user", content: userPrompt }
        ]
      }),
      signal: AbortSignal.timeout(timeoutMs)
    });
    if (!res.ok) {
      throw new Error(`AI provider returned HTTP ${res.status}`);
    }
    const json = await res.json();
    const text =
      typeof json.choices?.[0]?.message?.content === "string"
        ? json.choices[0].message.content.trim()
        : "";
    if (!text) {
      return {
        isAiGenerated: false,
        provider: null,
        text: null
      };
    }
    return {
      isAiGenerated: true,
      provider: "openai",
      text
    };
  }

  return {
    isAiGenerated: false,
    provider: null,
    text: null
  };
}
