import { normalizePhone } from "./phone";

/**
 * Visiting-card OCR: Gemini's vision model reads the card and extracts the
 * fields directly (one call — far more reliable on real card layouts than
 * transcribing text and regex-parsing it). Falls back to tesseract.js (local,
 * no vendor key) plus the regex/line-heuristic extractor below when
 * GEMINI_API_KEY isn't set or the Gemini call fails, so the bot keeps working
 * with zero config. Per the business requirement "do not assume OCR results
 * are always accurate," low-confidence extractions are flagged NEEDS_REVIEW
 * rather than silently populating the MR profile.
 */

export interface ExtractedFields {
  company: string | null;
  address: string | null;
  division: string | null;
  altContactPhone: string | null;
  altContactEmail: string | null;
  other: string | null;
  confident: boolean;
}

export interface CardOcrResult {
  rawText: string;
  fields: ExtractedFields;
}

function sniffMimeType(buffer: Buffer): string {
  if (buffer[0] === 0x89 && buffer[1] === 0x50) return "image/png";
  if (buffer.subarray(8, 12).toString("ascii") === "WEBP") return "image/webp";
  return "image/jpeg";
}

const GEMINI_SCHEMA = {
  type: "OBJECT",
  properties: {
    rawText: { type: "STRING", description: "Every line of text visible on the card, in reading order." },
    company: { type: "STRING", description: "Company/organization name, or empty string if absent." },
    address: { type: "STRING", description: "Postal address, or empty string if absent." },
    division: { type: "STRING", description: "Department/division (e.g. Cardiology), or empty string if absent." },
    phone: { type: "STRING", description: "Best single contact phone number, or empty string if absent." },
    email: { type: "STRING", description: "Email address, or empty string if absent." },
  },
  required: ["rawText", "company", "address", "division", "phone", "email"],
};

const GEMINI_PROMPT =
  "This image is a business/visiting card photographed for a pharma CRM. Transcribe all visible " +
  "text, then extract: company name, postal address, department/division, the best contact phone " +
  "number, and email address. Use an empty string for any field not present on the card. Do not guess.";

// Google retires/renames Gemini model ids over time (e.g. gemini-2.0-flash and
// then gemini-2.5-flash both went away within this project's lifetime). Rather
// than hardcode one id, ask the API what this key can actually use right now
// and try candidates in preference order, so a retirement never breaks OCR —
// it just silently picks the next-best model. Cached in-process for an hour
// so most calls skip the extra round-trip.
let modelListCache: { models: string[]; fetchedAt: number } | null = null;
const MODEL_LIST_TTL_MS = 60 * 60 * 1000;

const UNSUITABLE_MODEL_RE = /tts|image|audio|embed|live|transcribe|computer-use|customtools/i;

function rankModel(name: string): number {
  let score = 0;
  if (/preview|exp/i.test(name)) score += 10; // prefer stable releases
  if (/lite/i.test(name)) score -= 3; // cheapest/fastest first
  else if (/flash/i.test(name)) score -= 2;
  else if (/pro/i.test(name)) score -= 1;
  return score;
}

async function listGeminiModels(apiKey: string): Promise<string[]> {
  if (modelListCache && Date.now() - modelListCache.fetchedAt < MODEL_LIST_TTL_MS) return modelListCache.models;

  const res = await fetch(`https://generativelanguage.googleapis.com/v1beta/models?key=${apiKey}`);
  if (!res.ok) throw new Error(`Gemini model list failed (${res.status}): ${await res.text()}`);
  const json = await res.json();

  const models = (json.models as Array<{ name: string; supportedGenerationMethods?: string[] }>)
    .filter((m) => m.supportedGenerationMethods?.includes("generateContent"))
    .map((m) => m.name.replace(/^models\//, ""))
    .filter((name) => /flash|pro/i.test(name) && !UNSUITABLE_MODEL_RE.test(name))
    .sort((a, b) => rankModel(a) - rankModel(b));

  modelListCache = { models, fetchedAt: Date.now() };
  return models;
}

async function callGeminiModel(model: string, apiKey: string, buffer: Buffer): Promise<CardOcrResult> {
  const res = await fetch(
    `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${apiKey}`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        contents: [
          {
            parts: [
              { text: GEMINI_PROMPT },
              { inline_data: { mime_type: sniffMimeType(buffer), data: buffer.toString("base64") } },
            ],
          },
        ],
        generationConfig: { responseMimeType: "application/json", responseSchema: GEMINI_SCHEMA },
      }),
    },
  );
  if (!res.ok) throw new Error(`Gemini model "${model}" failed (${res.status}): ${await res.text()}`);

  const json = await res.json();
  const text = json?.candidates?.[0]?.content?.parts?.[0]?.text;
  if (!text) throw new Error(`Gemini model "${model}" returned no content`);
  const parsed = JSON.parse(text) as Record<string, string>;

  const clean = (v: string | undefined) => (v && v.trim() ? v.trim() : null);
  const company = clean(parsed.company);
  const address = clean(parsed.address);
  const division = clean(parsed.division);
  const altContactEmail = clean(parsed.email)?.toLowerCase() ?? null;
  const phoneRaw = clean(parsed.phone);
  const altContactPhone = phoneRaw ? normalizePhone(phoneRaw) : null;
  const rawText = parsed.rawText?.trim() || "";

  return {
    rawText,
    fields: {
      company,
      address,
      division,
      altContactPhone,
      altContactEmail,
      other: rawText || null,
      confident: Boolean(altContactEmail && altContactPhone && company),
    },
  };
}

async function extractCardWithGemini(buffer: Buffer): Promise<CardOcrResult | null> {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) return null;

  const override = process.env.GEMINI_MODEL;
  let candidates = [override, ...(await listGeminiModels(apiKey))].filter((m): m is string => Boolean(m));

  let lastErr: Error | null = null;
  const tried = new Set<string>();
  for (let pass = 0; pass < 2; pass++) {
    for (const model of candidates) {
      if (tried.has(model)) continue;
      tried.add(model);
      try {
        return await callGeminiModel(model, apiKey, buffer);
      } catch (err) {
        lastErr = err as Error;
        console.warn(`[ocr] ${lastErr.message} — trying next model`);
      }
    }
    // Every cached candidate failed (likely another retirement) — refresh the
    // list once and give it one more pass before giving up on Gemini entirely.
    modelListCache = null;
    candidates = await listGeminiModels(apiKey);
  }
  throw lastErr ?? new Error("No usable Gemini model found for this API key");
}

async function extractCardWithTesseract(buffer: Buffer): Promise<CardOcrResult> {
  const { createWorker } = await import("tesseract.js");
  const worker = await createWorker("eng");
  let rawText: string;
  try {
    const { data } = await worker.recognize(buffer);
    rawText = data.text;
  } finally {
    await worker.terminate();
  }
  return { rawText, fields: extractFields(rawText) };
}

/** OCR a visiting-card photo into raw text plus best-effort structured fields. */
export async function ocrCard(buffer: Buffer): Promise<CardOcrResult> {
  try {
    const gemini = await extractCardWithGemini(buffer);
    if (gemini) return gemini;
  } catch (err) {
    console.warn("[ocr] Gemini extraction failed, falling back to tesseract:", (err as Error).message);
  }
  return extractCardWithTesseract(buffer);
}

const EMAIL_RE = /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/;
const PHONE_RE = /(\+?\d[\d\s-]{8,14}\d)/;
const DIVISION_RE = /\b(division|dept\.?|department)\b[:\s-]*(.*)/i;
const ADDRESS_RE = /\b(address|addr\.?)\b[:\s-]*(.*)/i;
const PIN_RE = /\b\d{6}\b/;
const ADDRESS_HINT_RE = /\b(road|street|st\.?|nagar|floor|building|bldg|colony|sector|lane|marg|city|near|opp\.?|behind)\b/i;

export function extractFields(rawText: string): ExtractedFields {
  const lines = rawText
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);

  const email = rawText.match(EMAIL_RE)?.[0]?.toLowerCase() ?? null;
  const phoneRaw = rawText.match(PHONE_RE)?.[0] ?? null;
  const altContactPhone = phoneRaw ? normalizePhone(phoneRaw) : null;

  const divisionLine = lines.find((l) => DIVISION_RE.test(l));
  let division: string | null = null;
  if (divisionLine) {
    const m = divisionLine.match(DIVISION_RE)!;
    const after = m[2]?.trim();
    // Handles both "Division: Cardiology" and "Cardiology Division" layouts.
    division = after || divisionLine.slice(0, m.index).trim() || null;
  }

  // Address: an explicit "Address:" label, or — failing that — the line with
  // a 6-digit Indian PIN code plus the line just before it (cards usually
  // wrap the street/area across two lines ending in the PIN).
  const addressLine = lines.find((l) => ADDRESS_RE.test(l));
  let address: string | null = null;
  if (addressLine) {
    const m = addressLine.match(ADDRESS_RE)!;
    const after = m[2]?.trim();
    address = after || addressLine.slice(0, m.index).trim() || null;
  } else {
    // No label: a 6-digit PIN code on its own is enough (e.g. "New Delhi -
    // 110001"); only prepend the line before it when that line itself looks
    // like a street/area line, so we don't accidentally swallow the company
    // name line into the address.
    const pinIndex = lines.findIndex((l) => PIN_RE.test(l) && !EMAIL_RE.test(l) && !PHONE_RE.test(l));
    if (pinIndex >= 0) {
      const prev = lines[pinIndex - 1];
      const prevIsStreetLine = pinIndex > 0 && ADDRESS_HINT_RE.test(prev) && !EMAIL_RE.test(prev) && !PHONE_RE.test(prev);
      address = [prevIsStreetLine ? prev : null, lines[pinIndex]].filter(Boolean).join(", ");
    }
  }

  // Best-effort company guess: the longest remaining line, since cards
  // usually give the company its own prominent line.
  const candidates = lines.filter(
    (l) => l !== divisionLine && l !== addressLine && !EMAIL_RE.test(l) && !PHONE_RE.test(l) && l.length >= 3,
  );
  const company = [...candidates].sort((a, b) => b.length - a.length)[0] ?? null;

  const other = lines.length > 0 ? rawText.trim() : null;
  const confident = Boolean(email && altContactPhone && company);

  return { company, address, division, altContactPhone, altContactEmail: email, other, confident };
}
