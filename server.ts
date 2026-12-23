import express, { type Request, type Response } from "express";
import dotenv from "dotenv";
import http from "http";
import path from "path";
import fs from "fs";
import { fileURLToPath } from "url";
import { GoogleGenAI, Modality, type LiveServerMessage } from "@google/genai";
import { WebSocketServer, type WebSocket } from "ws";

dotenv.config();

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const app = express();
const PORT = Number(process.env.PORT) || 3000;

app.use(express.json({ limit: "25mb" }));

// Shared Gemini client (default API version)
const ai = new GoogleGenAI({
  apiKey: process.env.GEMINI_API_KEY,
  httpOptions: { headers: { "User-Agent": "aistudio-build" } },
});

// Dedicated v1beta client for gemini-3.5-transcribe audio transcription
const audioAi = new GoogleGenAI({
  apiKey: process.env.GEMINI_API_KEY,
  apiVersion: "v1beta",
  httpOptions: { headers: { "User-Agent": "aistudio-build" } },
});

// Dedicated v1beta client for Live API streaming transcription (BidiGenerateContent)
const liveAi = new GoogleGenAI({
  apiKey: process.env.GEMINI_API_KEY,
  apiVersion: "v1beta",
  httpOptions: { headers: { "User-Agent": "aistudio-build" } },
});

function requireApiKey(res: Response): boolean {
  if (!process.env.GEMINI_API_KEY) {
    res.status(503).json({
      error: "GEMINI_API_KEY is not configured on the server. Please check Settings > Secrets.",
    });
    return false;
  }
  return true;
}

function normalizeAudioMime(mime: string, fileName?: string): string {
  const lower = (mime || "").toLowerCase().split(";")[0].trim();
  const ext = (fileName || "").toLowerCase().split(".").pop() || "";

  const extMap: Record<string, string> = {
    wav: "audio/wav",
    mp3: "audio/mp3",
    m4a: "audio/mp4",
    mp4: "audio/mp4",
    webm: "audio/webm",
    ogg: "audio/ogg",
    oga: "audio/ogg",
    opus: "audio/ogg",
    flac: "audio/flac",
    aac: "audio/aac",
  };

  if (lower === "audio/mpeg" || lower === "audio/mp3") return "audio/mp3";
  if (lower === "audio/x-wav" || lower === "audio/wave" || lower === "audio/wav") return "audio/wav";
  if (lower === "audio/x-m4a" || lower === "audio/m4a" || lower === "audio/mp4" || lower === "video/mp4") {
    return "audio/mp4";
  }
  if (lower === "video/webm" || lower === "audio/webm") return "audio/webm";
  if (lower === "audio/ogg" || lower === "audio/opus") return "audio/ogg";
  if (lower === "audio/flac") return "audio/flac";
  if (lower === "audio/aac") return "audio/aac";

  if (extMap[ext]) return extMap[ext];
  return "audio/webm";
}

function extractInteractionText(interaction: {
  output_text?: string;
  steps?: Array<{ type?: string; content?: Array<{ type?: string; text?: string }> }>;
}): string {
  const direct = (interaction.output_text ?? "").trim();
  if (direct) return direct;
  if (Array.isArray(interaction.steps)) {
    const pieces: string[] = [];
    for (const step of interaction.steps) {
      if (step?.type === "model_output" && Array.isArray(step.content)) {
        for (const block of step.content) {
          if (block?.type === "text" && block.text) pieces.push(block.text);
        }
      }
    }
    return pieces.join("\n").trim();
  }
  return "";
}

function formatGeminiError(err: unknown): { status: number; message: string } {
  const msg = err instanceof Error ? err.message : String(err);
  if (/API_KEY_INVALID|PERMISSION_DENIED|403/i.test(msg)) {
    return {
      status: 403,
      message: "API key permission error. Please verify your key in Settings > Secrets.",
    };
  }
  if (/RESOURCE_EXHAUSTED|429/i.test(msg)) {
    return {
      status: 429,
      message: "API quota exceeded. Please try again shortly or review your quota in Settings > Secrets.",
    };
  }
  return {
    status: 500,
    message: msg || "An unexpected AI service error occurred.",
  };
}

function isTransientError(err: unknown): boolean {
  const msg = err instanceof Error ? err.message : String(err);
  return /503|500|504|service_unavailable|overloaded|high demand|UNAVAILABLE|DEADLINE_EXCEEDED|timeout|fetch failed/i.test(
    msg
  );
}

async function withRetry<T>(fn: () => Promise<T>, maxRetries = 2): Promise<T> {
  let lastErr: unknown;
  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    try {
      return await fn();
    } catch (err) {
      lastErr = err;
      if (attempt < maxRetries && isTransientError(err)) {
        await new Promise((r) => setTimeout(r, 700 * (attempt + 1)));
        continue;
      }
      throw err;
    }
  }
  throw lastErr;
}

/** Run text/JSON generation with automatic instant fallback on 503 spikes */
async function generateTextWithFallback(params: {
  systemInstruction: string;
  input: string | Array<{ type: "text"; text: string } | { type: "audio"; data: string; mime_type: string }>;
  jsonSchema?: Record<string, unknown>;
  thinkingLevel?: "minimal" | "low" | "medium";
  preferFast?: boolean;
}): Promise<string> {
  const candidates: Array<{ model: string; thinking?: "minimal" | "low" | "medium" }> =
    params.preferFast
      ? [
          { model: "gemini-3.5-flash-lite", thinking: "minimal" },
          { model: "gemini-helium", thinking: params.thinkingLevel ?? "low" },
        ]
      : [
          { model: "gemini-helium", thinking: params.thinkingLevel ?? "low" },
          { model: "gemini-3.5-flash-lite", thinking: "minimal" },
        ];

  let lastErr: unknown;
  for (const cand of candidates) {
    try {
      const interaction = await ai.interactions.create({
        model: cand.model,
        system_instruction: params.systemInstruction,
        input: params.input,
        store: false,
        ...(cand.thinking ? { generation_config: { thinking_level: cand.thinking } } : {}),
        ...(params.jsonSchema
          ? {
              response_format: {
                type: "text",
                mime_type: "application/json",
                schema: params.jsonSchema,
              },
            }
          : {}),
      });
      const out = extractInteractionText(interaction as never);
      if (out) return out;
    } catch (err) {
      lastErr = err;
      if (isTransientError(err)) {
        console.warn(`Model ${cand.model} unavailable/busy, switching immediately to fallback...`);
        continue;
      }
      throw err;
    }
  }
  if (lastErr) throw lastErr;
  return "";
}

async function transcribeAudioCore(params: {
  cleanBase64: string;
  normalizedMime: string;
  languageHint?: string;
  fieldHints?: string[];
  mode?: "standard" | "accurate";
  liveDraft?: string;
}): Promise<{ transcript: string; rawTranscript: string; engine: string }> {
  const { cleanBase64, normalizedMime, languageHint, fieldHints, mode = "standard", liveDraft } = params;
  const audioBlock = {
    type: "audio" as const,
    data: cleanBase64,
    mime_type: normalizedMime,
  };

  const hintContext =
    fieldHints && fieldHints.length > 0
      ? ` Domain terms that may appear: ${fieldHints.slice(0, 20).join(", ")}.`
      : "";

  const draftHint =
    liveDraft && liveDraft.trim().length > 0
      ? `\n\nRough live preview (for context only — TRUST THE ACTUAL AUDIO over this preview whenever they differ):\n"${liveDraft.trim().slice(0, 2500)}"`
      : "";

  const systemPrompt =
    languageHint === "en"
      ? `You are a verbatim mortgage meeting transcriptionist. Listen directly to the audio and transcribe every word accurately with proper punctuation, speaker labels (Adviser:, Client:) when clearly distinct, and clear digit formatting for money, percentages, and years (e.g., $450,000, 25 years, 5.25%). Output ONLY the transcript — no commentary, no markdown.`
      : `You are a native Ethiopian Amharic mortgage transcriptionist. Listen DIRECTLY to the audio and produce a spotless, verbatim transcript in standard Amharic Ethiopic script (keeping English financial terms when spoken in English).
Rules:
1. Trust what you HEAR accurately — pay special attention to Ethiopian personal names, sub-cities/areas (ቦሌ, ሲኤምሲ, የካ, ቂርቆስ, ንፋስ ስልክ, ለሚ ኩራ, ሰሚት, አያት, ሳርቤት), and mortgage terms (ዓመታዊ, ዓመት, ወርሃዊ ገቢ, ቅድሚያ ክፍያ, የብድር መጠን, የቤቱ ዋጋ, ካርታ, ፋይዳ, ወለድ, ተቀጣሪ, የንግድ ፈቃድ).
2. Always use proper Ethiopic punctuation (። ፣ ፤).
3. Format monetary values, loan terms, and percentages clearly with digits (e.g., 12,500,000 ብር, 3,000,000 ብር, 20 ዓመት, 11.5%).
4. Add speaker labels (አማካሪ:, ደንበኛ:) only when two distinct voices are clearly speaking.
5. Output ONLY the final transcript text — no commentary, no markdown, no invented sentences.`;

  const userText = `Transcribe this mortgage meeting audio cleanly.${hintContext}${draftHint}`;

  // Order models so audio is ALWAYS heard directly:
  // - "standard": gemini-3.5-flash-lite first (~1.1s, great Amharic punctuation + digits + audio-grounded)
  // - "accurate": gemini-helium first (highest Amharic comprehension on noisy/complex audio), instant fallback to flash-lite
  const multimodalCandidates: Array<{ model: string; thinking: "low" | "minimal" }> =
    mode === "accurate"
      ? [
          { model: "gemini-helium", thinking: "low" },
          { model: "gemini-3.5-flash-lite", thinking: "low" },
        ]
      : [
          { model: "gemini-3.5-flash-lite", thinking: "low" },
          { model: "gemini-helium", thinking: "low" },
        ];

  let rawTranscript = liveDraft?.trim() || "";
  for (const cand of multimodalCandidates) {
    try {
      const interaction = await ai.interactions.create({
        model: cand.model,
        system_instruction: systemPrompt,
        input: [audioBlock, { type: "text", text: userText }],
        generation_config: { thinking_level: cand.thinking },
        store: false,
      });
      const out = extractInteractionText(interaction as never).trim();
      if (out) {
        return {
          transcript: out,
          rawTranscript: rawTranscript || out,
          engine: cand.model,
        };
      }
    } catch (err) {
      console.warn(`Direct audio transcription failed on ${cand.model}, trying next engine:`, err);
      if (!isTransientError(err)) {
        // Non-transient errors (e.g. bad format) should still attempt gemini-3.5-transcribe fallback
        break;
      }
    }
  }

  // Fallback: specialized v1beta gemini-3.5-transcribe
  try {
    const tr = await withRetry(
      () =>
        audioAi.interactions.create({
          model: "gemini-3.5-transcribe",
          input: [audioBlock, { type: "text", text: `${userText} Output only the transcript.` }],
          store: false,
        }),
      1
    );
    const out = extractInteractionText(tr as never).trim();
    if (out) {
      return {
        transcript: out,
        rawTranscript: out,
        engine: "gemini-3.5-transcribe",
      };
    }
  } catch (err) {
    console.warn("gemini-3.5-transcribe fallback failed:", err);
    throw err;
  }

  return {
    transcript: rawTranscript,
    rawTranscript,
    engine: rawTranscript ? "live-draft-only" : "empty",
  };
}

// POST /api/gemini/transcribe — Audio-grounded high-accuracy transcription
app.post("/api/gemini/transcribe", async (req: Request, res: Response) => {
  if (!requireApiKey(res)) return;

  try {
    const { audioBase64, mimeType, fileName, languageHint, fieldHints, mode, liveDraft } =
      req.body ?? {};
    if (!audioBase64 || typeof audioBase64 !== "string") {
      res.status(400).json({ error: "Missing audioBase64 payload." });
      return;
    }

    const cleanBase64 = audioBase64.includes(",")
      ? audioBase64.split(",")[1]
      : audioBase64;
    if (!cleanBase64 || cleanBase64.length < 100) {
      res.status(400).json({
        error: "The recorded audio is empty. Please speak into the microphone and try again.",
      });
      return;
    }

    const normalizedMime = normalizeAudioMime(
      String(mimeType || ""),
      typeof fileName === "string" ? fileName : undefined
    );

    const result = await transcribeAudioCore({
      cleanBase64,
      normalizedMime,
      languageHint: typeof languageHint === "string" ? languageHint : "am",
      fieldHints: Array.isArray(fieldHints) ? fieldHints.map(String) : undefined,
      mode: mode === "accurate" ? "accurate" : "standard",
      liveDraft: typeof liveDraft === "string" ? liveDraft : undefined,
    });

    if (!result.transcript) {
      res.status(422).json({
        error: "No clear speech was detected in this recording. Please speak closer to the microphone or upload a clearer audio clip.",
      });
      return;
    }

    res.json({
      transcript: result.transcript,
      rawTranscript: result.rawTranscript,
      mimeTypeUsed: normalizedMime,
      engine: result.engine,
    });
  } catch (err) {
    console.error("Transcription error:", err);
    const { status, message } = formatGeminiError(err);
    res.status(status).json({ error: message });
  }
});

// POST /api/gemini/extract — Extract structured Fact-Find values from a transcript
interface TemplateFieldInput {
  id: string;
  labelEn: string;
  labelAm: string;
  type: string;
  required: boolean;
  options?: string[];
  section?: string;
}

app.post("/api/gemini/extract", async (req: Request, res: Response) => {
  if (!requireApiKey(res)) return;

  try {
    const { transcript, fields, currency, uiLanguage } = req.body as {
      transcript?: string;
      fields?: TemplateFieldInput[];
      currency?: string;
      uiLanguage?: "am" | "en";
    };

    if (!transcript || typeof transcript !== "string" || transcript.trim().length < 3) {
      res.status(400).json({ error: "Please provide a meeting transcript before extracting fields." });
      return;
    }
    if (!Array.isArray(fields) || fields.length === 0) {
      res.status(400).json({ error: "Fact-find template fields are required." });
      return;
    }

    const fieldCatalog = fields.map((f) => ({
      fieldId: f.id,
      labelEn: f.labelEn,
      labelAm: f.labelAm,
      type: f.type,
      required: f.required,
      options: f.options && f.options.length > 0 ? f.options : undefined,
    }));

    const outputLang = uiLanguage === "am" ? "Amharic (አማርኛ)" : "English";

    const systemInstruction = `You are a senior Ethiopian & international mortgage compliance analyst specializing in structured Fact-Find extraction from Amharic, English, or mixed transcripts.
Rules:
1. Only extract facts explicitly stated or unambiguously implied (for example, if property value is 12,500,000 and deposit is 3,125,000 and the client says "the rest as a loan", you may compute loan_amount = "9375000" with confidence "medium").
2. Understand Amharic spoken numbers accurately (e.g., "ሁለት ሚሊዮን አምስት መቶ ሺህ" -> "2500000", "አስራ አምስት ዓመት" -> "15", "አስራ አንድ ነጥብ አምስት ፐርሰንት" -> "11.5").
3. For "number" and "currency" fields, return plain numeric strings without commas or symbols. Default currency context is ${currency || "ETB"}.
4. For "boolean" fields, return strictly "true" or "false".
5. For "select" fields, choose the closest exact match from the provided options array.
6. Provide a short verbatim "sourceQuote" justifying each extracted field.
7. Set "confidence" strictly to "high", "medium", or "low".
8. Write "summary" and each item in "followUpQuestions" in ${outputLang}.`;

    const raw = await generateTextWithFallback({
      systemInstruction,
      input: `Here is the target Fact-Find template schema:\n${JSON.stringify(fieldCatalog, null, 2)}\n\nHere is the meeting transcript:\n"""\n${transcript.trim()}\n"""\n\nExtract all mentioned field values and list follow-up questions for required fields that remain missing or ambiguous.`,
      thinkingLevel: "low",
      preferFast: true,
      jsonSchema: {
        type: "object",
        properties: {
          extractedFields: {
            type: "array",
            items: {
              type: "object",
              properties: {
                fieldId: { type: "string" },
                value: { type: "string" },
                confidence: { type: "string" },
                sourceQuote: { type: "string" },
              },
              required: ["fieldId", "value", "confidence", "sourceQuote"],
            },
          },
          summary: { type: "string" },
          followUpQuestions: {
            type: "array",
            items: { type: "string" },
          },
        },
        required: ["extractedFields", "summary", "followUpQuestions"],
      },
    });

    const parsed = JSON.parse(raw || "{}");
    const validIds = new Set(fields.map((f) => f.id));
    const filtered = Array.isArray(parsed.extractedFields)
      ? parsed.extractedFields.filter(
          (item: { fieldId?: string; value?: string }) =>
            item &&
            typeof item.fieldId === "string" &&
            validIds.has(item.fieldId) &&
            String(item.value ?? "").trim() !== ""
        )
      : [];

    res.json({
      extractedFields: filtered,
      summary: typeof parsed.summary === "string" ? parsed.summary : "",
      followUpQuestions: Array.isArray(parsed.followUpQuestions)
        ? parsed.followUpQuestions.filter((q: unknown) => typeof q === "string")
        : [],
    });
  } catch (err) {
    console.error("Extraction error:", err);
    const { status, message } = formatGeminiError(err);
    res.status(status).json({ error: message });
  }
});

// POST /api/gemini/generate-letter — Draft Recommendation Letter or Compliance Note
app.post("/api/gemini/generate-letter", async (req: Request, res: Response) => {
  if (!requireApiKey(res)) return;

  try {
    const {
      docType,
      language,
      clientName,
      caseRef,
      lenderName,
      adviserName,
      currency,
      factFindEntries,
      missingFields,
      metrics,
      transcriptExcerpt,
      customInstructions,
    } = req.body ?? {};

    if (!docType || (docType !== "recommendation" && docType !== "compliance")) {
      res.status(400).json({ error: "docType must be 'recommendation' or 'compliance'." });
      return;
    }

    const langName = language === "am" ? "Amharic (አማርኛ)" : "English";
    const isRec = docType === "recommendation";

    const systemInstruction = isRec
      ? `You are a highly experienced, regulated Mortgage Adviser drafting a formal Client Mortgage Recommendation Letter (የብድር ምክር ደብዳቤ).
Write entirely in fluent, natural, authoritative ${langName}.
Use clean plain-text formatting with clear section headings (no raw Markdown asterisks like **bold**; use clean numbered headings and line spacing so the letter pastes directly into Word/PDF cleanly).
Structure:
- Formal letterhead line, Date, Reference number, Client address/greeting
- 1. Executive Summary of Your Request & Objectives
- 2. Key Financial & Affordability Summary (strictly cite provided numbers including income, property value, deposit, loan amount, LTV, LTI, estimated monthly payment in ${currency || "ETB"})
- 3. Recommended Mortgage Structure & Lender Rationale (mention ${lenderName || "the selected lender"})
- 4. Important Risks, Conditions & Outstanding Information (explicitly flag any missing items listed below — do NOT pretend they are complete)
- 5. Next Steps & Documentation Required
- Formal Risk Warning / Regulatory Notice
- Sign-off from ${adviserName || "Senior Mortgage Adviser"}`
      : `You are a Senior Mortgage Compliance Officer drafting an internal Suitability & File Compliance Note (የሕግ እና የቁጥጥር ማስታወሻ).
Write entirely in fluent, crisp, objective ${langName}.
Use clean plain-text formatting with numbered sections (no raw Markdown ** symbols).
Structure:
- File Header (Case Ref, Client, Lender/Template, Date, Adviser, Review Status)
- 1. Purpose of Advice & Client Circumstances
- 2. Affordability & Quantitative Assessment (LTV, LTI, repayment capacity, stress-test note using provided data)
- 3. Documentation & Fact-Find Completeness Check (explicitly enumerate every missing required field or flag that all required fields are present)
- 4. Risk Factors, Conflicts & Suitability Rationale
- 5. Mandatory Disclosures & Regulatory Attestations
- 6. Compliance Sign-Off & Action Items before Offer Submission`;

    const prompt = `Draft a complete ${isRec ? "Client Mortgage Recommendation Letter" : "Internal Compliance & Suitability Note"} in ${langName}.

Case Details:
- Client: ${clientName || "Client"}
- Case Reference: ${caseRef || "N/A"}
- Lender / Product Template: ${lenderName || "Standard Residential"}
- Adviser: ${adviserName || "Senior Mortgage Adviser"}
- Currency: ${currency || "ETB"}

Computed Metrics:
${JSON.stringify(metrics ?? {}, null, 2)}

Collected Fact-Find Data:
${JSON.stringify(factFindEntries ?? [], null, 2)}

Missing Required Information (must be transparently noted as pending/unverified):
${JSON.stringify(missingFields ?? [], null, 2)}

${transcriptExcerpt ? `Meeting Transcript Context:\n${String(transcriptExcerpt).slice(0, 3000)}\n` : ""}
${customInstructions ? `Additional Adviser Guidance:\n${String(customInstructions).slice(0, 1200)}\n` : ""}

Do not invent specific interest rate quotes or license numbers not supplied above; where a product rate or fee requires final confirmation, write a clear bracketed placeholder like [የመጨረሻ ወለድ መጠን] or [Final Confirmed Rate].`;

    const content = (
      await generateTextWithFallback({
        systemInstruction,
        input: prompt,
        thinkingLevel: "medium",
      })
    ).trim();
    if (!content) {
      res.status(502).json({ error: "AI returned an empty draft. Please try again." });
      return;
    }

    const defaultTitle = isRec
      ? language === "am"
        ? `የብድር ምክር ደብዳቤ — ${clientName || "ደንበኛ"}`
        : `Mortgage Recommendation Letter — ${clientName || "Client"}`
      : language === "am"
        ? `የሕግ እና የቁጥጥር ማስታወሻ — ${clientName || "ደንበኛ"}`
        : `Compliance & Suitability Note — ${clientName || "Client"}`;

    res.json({ title: defaultTitle, content });
  } catch (err) {
    console.error("Letter generation error:", err);
    const { status, message } = formatGeminiError(err);
    res.status(status).json({ error: message });
  }
});

// Health endpoint
app.get("/api/health", (_req: Request, res: Response) => {
  res.json({ ok: true, aiConfigured: Boolean(process.env.GEMINI_API_KEY) });
});

// Attach real-time Gemini Live streaming transcription WebSocket bridge
function setupLiveTranscriptionWs(server: http.Server) {
  const wss = new WebSocketServer({ server, path: "/ws/transcribe" });

  wss.on("connection", (clientWs: WebSocket, req) => {
    if (!process.env.GEMINI_API_KEY) {
      clientWs.send(
        JSON.stringify({ type: "error", message: "GEMINI_API_KEY is not configured on the server." })
      );
      clientWs.close();
      return;
    }

    const reqUrl = new URL(req.url || "/ws/transcribe", `http://localhost:${PORT}`);
    const langParam = reqUrl.searchParams.get("lang") || "am";
    const languageCodes =
      langParam === "am" ? ["am-ET"] : langParam === "en" ? ["en-US"] : [];

    let closed = false;
    let liveSession: Awaited<ReturnType<typeof liveAi.live.connect>> | null = null;
    const pendingChunks: string[] = [];

    const safeSend = (payload: Record<string, unknown>) => {
      if (!closed && clientWs.readyState === clientWs.OPEN) {
        clientWs.send(JSON.stringify(payload));
      }
    };

    const cleanup = () => {
      if (closed) return;
      closed = true;
      pendingChunks.length = 0;
      if (liveSession) {
        try {
          liveSession.close();
        } catch {
          // ignore
        }
        liveSession = null;
      }
    };

    const sessionPromise = liveAi.live.connect({
      model: "gemini-3.5-transcribe-live",
      config: {
        responseModalities: [Modality.TEXT],
        inputAudioTranscription: {
          languageCodes,
        },
      },
      callbacks: {
        onopen: () => {
          safeSend({ type: "ready" });
        },
        onmessage: (message: LiveServerMessage) => {
          const content = message.serverContent;
          if (content?.interimInputTranscription?.text) {
            safeSend({
              type: "interim",
              text: content.interimInputTranscription.text,
            });
          }
          if (content?.inputTranscription?.text) {
            safeSend({
              type: "final",
              text: content.inputTranscription.text,
            });
          }
        },
        onerror: (err: unknown) => {
          const msg = err instanceof Error ? err.message : "Live transcription error";
          console.warn("Live transcription WS error:", msg);
          safeSend({ type: "error", message: msg });
        },
        onclose: () => {
          cleanup();
        },
      },
    });

    sessionPromise
      .then((session) => {
        if (closed) {
          try {
            session.close();
          } catch {
            // ignore
          }
          return;
        }
        liveSession = session;
        while (pendingChunks.length > 0) {
          const b64 = pendingChunks.shift();
          if (b64) {
            session.sendRealtimeInput({
              audio: { data: b64, mimeType: "audio/pcm;rate=16000" },
            });
          }
        }
      })
      .catch((err: unknown) => {
        console.warn("Failed to open gemini-3.5-transcribe-live session:", err);
        safeSend({
          type: "error",
          message: err instanceof Error ? err.message : "Failed to connect live transcription.",
        });
        cleanup();
      });

    clientWs.on("message", (raw) => {
      try {
        const data = JSON.parse(raw.toString()) as { type?: string; audio?: string };
        if (data.type === "stop") {
          cleanup();
          return;
        }
        if (data.audio && typeof data.audio === "string") {
          if (liveSession) {
            liveSession.sendRealtimeInput({
              audio: { data: data.audio, mimeType: "audio/pcm;rate=16000" },
            });
          } else if (pendingChunks.length < 30) {
            pendingChunks.push(data.audio);
          }
        }
      } catch {
        // Ignore malformed client frame
      }
    });

    clientWs.on("close", cleanup);
    clientWs.on("error", cleanup);
  });
}

async function startServer() {
  const isProd = process.env.NODE_ENV === "production";

  if (!isProd) {
    const { createServer: createViteServer } = await import("vite");
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: "spa",
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(__dirname, "dist");
    if (fs.existsSync(distPath)) {
      app.use(express.static(distPath));
      app.get("*", (_req: Request, res: Response) => {
        res.sendFile(path.join(distPath, "index.html"));
      });
    }
  }

  const httpServer = http.createServer(app);
  setupLiveTranscriptionWs(httpServer);

  httpServer.listen(PORT, "0.0.0.0", () => {
    console.log(`BetAmakari server listening on http://localhost:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error("Failed to start server:", err);
  process.exit(1);
});
