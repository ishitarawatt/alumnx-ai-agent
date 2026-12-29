import { ApiError, GoogleGenAI, ThinkingLevel, type Content, type GenerateContentConfig, type GenerateContentResponse } from "@google/genai";
import { config } from "./config";
import { query } from "./db";
import { costUsd } from "./pricing";
import type { MessageUsage, Stage, UsageEvent } from "./types";

let client: GoogleGenAI | undefined;
function gemini() {
  if (!config.geminiKey) throw new Error("GEMINI_API_KEY is not set");
  client ??= new GoogleGenAI({
    apiKey: config.geminiKey,
    httpOptions: { baseUrl: config.geminiBaseUrl, timeout: 45_000 },
  });
  return client;
}

/** Collects every model call made for one user message, then saves them in one go. */
export class UsageMeter {
  readonly events: UsageEvent[] = [];

  add(stage: Stage, model: string, startedAt: number, input: number, cached: number, output: number) {
    const tokens = { inputTokens: input, cachedTokens: cached, outputTokens: output };
    this.events.push({ stage, model, ...tokens, costUsd: costUsd(model, tokens), latencyMs: Date.now() - startedAt });
  }

  /** The first model call of a turn only becomes "plan" or "answer" once we see what it returned. */
  relabelLast(stage: Stage) {
    const last = this.events.at(-1);
    if (last) last.stage = stage;
  }

  total(): MessageUsage {
    return totalUsage(this.events);
  }

  async save(conversationId: string, messageId: string) {
    const pending = this.events.splice(0);
    for (const e of pending) {
      await query(
        `INSERT INTO usage_events
           (conversation_id, message_id, stage, model, input_tokens, cached_tokens, output_tokens, cost_usd, latency_ms)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)`,
        [conversationId, messageId, e.stage, e.model, e.inputTokens, e.cachedTokens, e.outputTokens, e.costUsd, e.latencyMs],
      );
    }
  }
}

export function totalUsage(stages: UsageEvent[]): MessageUsage {
  return {
    inputTokens: stages.reduce((n, e) => n + e.inputTokens, 0),
    outputTokens: stages.reduce((n, e) => n + e.outputTokens, 0),
    costUsd: stages.reduce((n, e) => n + (e.costUsd ?? 0), 0),
    stages: [...stages],
  };
}

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
const isBusy = (error: unknown) => error instanceof ApiError && [429, 500, 503, 504].includes(error.status);

type GenerateOptions = {
  stage: Stage;
  model: string;
  contents: Content[] | string;
  settings?: GenerateContentConfig;
  usage: UsageMeter;
};

/** One Gemini call: metered, retried once when the service is busy, then tried on the smaller model. */
export async function generate({ stage, model, contents, settings, usage }: GenerateOptions): Promise<GenerateContentResponse> {
  const attempts = [model, model, ...(model === config.fastModel ? [] : [config.fastModel])];
  for (const [i, name] of attempts.entries()) {
    const startedAt = Date.now();
    try {
      const response = await gemini().models.generateContent({ model: name, contents, config: settings });
      const u = response.usageMetadata;
      usage.add(
        stage,
        name,
        startedAt,
        (u?.promptTokenCount ?? 0) + (u?.toolUsePromptTokenCount ?? 0),
        u?.cachedContentTokenCount ?? 0,
        (u?.candidatesTokenCount ?? 0) + (u?.thoughtsTokenCount ?? 0),
      );
      return response;
    } catch (error) {
      if (!isBusy(error) || i === attempts.length - 1) throw error;
      await wait(600 * (i + 1));
    }
  }
  throw new Error("unreachable");
}

/** A Gemini call that must return JSON matching a schema. The caller still validates the result. */
export async function generateJson(options: GenerateOptions & { schema: unknown }): Promise<unknown> {
  const response = await generate({
    ...options,
    settings: {
      ...options.settings,
      responseMimeType: "application/json",
      responseJsonSchema: options.schema,
    },
  });
  return JSON.parse(response.text ?? "");
}

export const LOW_THINKING = { thinkingLevel: ThinkingLevel.LOW };

/** Embeds each text separately. A plain string array would come back as one blended vector. */
export async function embed(texts: string[], usage?: UsageMeter): Promise<number[][]> {
  const startedAt = Date.now();
  const response = await gemini().models.embedContent({
    model: config.embedModel,
    contents: texts.map((text) => ({ parts: [{ text }] })),
    config: { outputDimensionality: 768 },
  });
  const vectors = (response.embeddings ?? []).map((e) => e.values ?? []);
  if (vectors.length !== texts.length) throw new Error("Embedding count does not match the input");
  // The embedding endpoint does not report tokens, so this one stage is an estimate (4 characters a token).
  const tokens = Math.ceil(texts.join("").length / 4);
  usage?.add("retrieve", config.embedModel, startedAt, tokens, 0, 0);
  return vectors;
}
