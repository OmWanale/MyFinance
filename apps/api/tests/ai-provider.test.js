import assert from "node:assert/strict";
import { afterEach, describe, test } from "node:test";
import {
  generateAiExplanation,
  getAiProviderStatus
} from "../src/lib/ai-provider.js";

const ORIGINAL_ENV = {
  AI_PROVIDER: process.env.AI_PROVIDER,
  GEMINI_API_KEY: process.env.GEMINI_API_KEY,
  AI_API_KEY: process.env.AI_API_KEY,
  AI_MODEL: process.env.AI_MODEL
};

function restoreEnv() {
  for (const [key, value] of Object.entries(ORIGINAL_ENV)) {
    if (value === undefined) delete process.env[key];
    else process.env[key] = value;
  }
}

describe("AI Provider Abstraction (Google Gemini + Fallback)", () => {
  afterEach(() => {
    restoreEnv();
  });

  test("reports configured: false when GEMINI_API_KEY is missing", async () => {
    process.env.AI_PROVIDER = "gemini";
    delete process.env.GEMINI_API_KEY;
    delete process.env.AI_MODEL;

    const status = getAiProviderStatus();
    assert.deepEqual(status, {
      configured: false,
      provider: null,
      model: null
    });

    let called = false;
    const result = await generateAiExplanation(
      { systemPrompt: "sys", userQuestion: "net worth?", facts: { netWorth: "1000" } },
      {
        geminiClientFactory: () => {
          called = true;
          throw new Error("Should not be called");
        }
      }
    );
    assert.equal(called, false);
    assert.deepEqual(result, {
      isAiGenerated: false,
      provider: null,
      text: null
    });
  });

  test("reports unsupportedProvider honestly for unknown AI_PROVIDER", () => {
    process.env.AI_PROVIDER = "unknown-llm";
    process.env.GEMINI_API_KEY = "dummy-key";

    const status = getAiProviderStatus();
    assert.equal(status.configured, false);
    assert.equal(status.provider, null);
    assert.equal(status.unsupportedProvider, "unknown-llm");
  });

  test("returns grounded Gemini response using configurable model and never exposes key in status", async () => {
    process.env.AI_PROVIDER = "gemini";
    process.env.GEMINI_API_KEY = "test-secret-key-not-exposed";
    delete process.env.AI_MODEL;

    const defaultStatus = getAiProviderStatus();
    assert.deepEqual(defaultStatus, {
      configured: true,
      provider: "gemini",
      model: "gemini-3.5-flash-lite"
    });

    process.env.AI_MODEL = "gemini-3.5-flash-lite";

    const status = getAiProviderStatus();
    assert.deepEqual(status, {
      configured: true,
      provider: "gemini",
      model: "gemini-3.5-flash-lite"
    });
    assert.equal(JSON.stringify(status).includes("test-secret-key"), false);

    let capturedArgs = null;
    let capturedKey = null;
    const result = await generateAiExplanation(
      {
        systemPrompt: "Use only supplied JSON facts.",
        userQuestion: "What is my net worth?",
        facts: { netWorth: { netWorthPaise: "7100000" } }
      },
      {
        geminiClientFactory: (key) => {
          capturedKey = key;
          return {
            models: {
              generateContent: async (args) => {
                capturedArgs = args;
                return { text: "Your verified net worth is ₹71,000.00." };
              }
            }
          };
        }
      }
    );

    assert.equal(capturedKey, "test-secret-key-not-exposed");
    assert.equal(capturedArgs.model, "gemini-3.5-flash-lite");
    assert.equal(capturedArgs.config.systemInstruction, "Use only supplied JSON facts.");
    assert.match(capturedArgs.contents, /7100000/);
    assert.deepEqual(result, {
      isAiGenerated: true,
      provider: "gemini",
      text: "Your verified net worth is ₹71,000.00."
    });
  });

  test("falls back safely when Gemini returns empty text", async () => {
    process.env.AI_PROVIDER = "gemini";
    process.env.GEMINI_API_KEY = "test-key";

    const result = await generateAiExplanation(
      { systemPrompt: "sys", userQuestion: "summary", facts: {} },
      {
        geminiClientFactory: () => ({
          models: { generateContent: async () => ({ text: "   " }) }
        })
      }
    );
    assert.deepEqual(result, {
      isAiGenerated: false,
      provider: null,
      text: null
    });
  });

  test("propagates provider error so assistant route can fall back cleanly", async () => {
    process.env.AI_PROVIDER = "gemini";
    process.env.GEMINI_API_KEY = "test-key";

    await assert.rejects(
      () =>
        generateAiExplanation(
          { systemPrompt: "sys", userQuestion: "summary", facts: {} },
          {
            geminiClientFactory: () => ({
              models: {
                generateContent: async () => {
                  throw new Error("Simulated Gemini 503");
                }
              }
            })
          }
        ),
      /Simulated Gemini 503/
    );
  });

  test("times out when Gemini SDK call exceeds timeoutMs", async () => {
    process.env.AI_PROVIDER = "gemini";
    process.env.GEMINI_API_KEY = "test-key";

    await assert.rejects(
      () =>
        generateAiExplanation(
          { systemPrompt: "sys", userQuestion: "summary", facts: {} },
          {
            timeoutMs: 30,
            geminiClientFactory: () => ({
              models: {
                generateContent: async () =>
                  new Promise((resolve) => setTimeout(() => resolve({ text: "late" }), 200))
              }
            })
          }
        ),
      (err) => err.name === "TimeoutError"
    );
  });
});
