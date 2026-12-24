// Hivora assistant — 0.99.2: reading a shop receipt from a photo (Premium).
// Pure functions, unit-tested in tests/receipt_logic_test.mjs. What the AI returns is untrusted and is checked here.

export const RECEIPT_MAX_ITEMS = 80;
export const RECEIPT_IMAGE_TYPES = ["image/jpeg", "image/png", "image/webp"] as const;
/** Base64 length cap (≈ 3 MB of picture). The app shrinks photos to about 1600 px first, so real ones are far smaller. */
export const RECEIPT_MAX_B64 = 4_000_000;

export const RECEIPT_SCHEMA = {
  type: "OBJECT",
  properties: {
    is_receipt: { type: "BOOLEAN" },
    store: { type: "STRING", nullable: true },
    total: { type: "NUMBER", nullable: true },
    items: {
      type: "ARRAY",
      items: {
        type: "OBJECT",
        properties: { name: { type: "STRING" }, quantity: { type: "INTEGER", nullable: true }, amount: { type: "NUMBER", nullable: true } },
        required: ["name"],
      },
    },
  },
  required: ["is_receipt", "items"],
};

export function receiptPrompt(): string {
  return `You read a photo of a UK shop receipt and list what was bought, for a shopping-list app.
Reply as JSON only, matching the schema.
- is_receipt: false if the photo is not a shop receipt (then items is []).
- store: the shop's name as a person would say it ("Morrisons", "Tesco"), or null.
- total: the amount paid in pounds as a number (e.g. 39.97), from the TOTAL / BALANCE / amount paid line, or null if you can't see it.
- items: one entry per product line, in receipt order. name = a tidy everyday name: fix obvious typos and expand shop abbreviations ("DR OETKER FALVOURING" -> "Dr Oetker flavouring", "M FREE RANGE EGGS" -> "Free range eggs" where "M" is the shop's own brand, "PHILADELPHIA CHEESE" -> "Philadelphia cheese"); keep brand names; sentence case. quantity = how many were bought (the QTY column, or "2 @" style lines; 1 if not shown). amount = that line's total in pounds.
- Leave out everything that is not a product: totals, subtotals, VAT, card and payment lines, savings, multibuy or promotion lines, bag charges only if clearly a carrier bag, loyalty points, addresses, staff names, emails, phone numbers, card numbers and codes.
- Never invent items or prices. If a line can't be read, leave it out.`;
}

export type ReceiptItem = { name: string; quantity: number; pence: number | null };
export type Receipt = { isReceipt: boolean; store: string; totalPence: number | null; items: ReceiptItem[] };

const clipText = (v: unknown, n: number) => (typeof v === "string" ? v.replace(/\s+/g, " ").trim().slice(0, n) : "");
const toPence = (v: unknown): number | null => {
  const n = typeof v === "number" ? v : typeof v === "string" ? Number(v.replace(/[£,\s]/g, "")) : NaN;
  if (!isFinite(n) || n < 0 || n > 10000) return null;
  return Math.round(n * 100);
};
// Lines that are never products, even if the model lists them.
const NOT_ITEM = /^(?:sub ?total|total|balance|vat|card|visa|mastercard|debit|credit|cash|change|savings?|you saved|multi ?buy|promo(?:tion)?|points|clubcard|nectar|more card|amount due|contactless|aid|pan|auth)\b/i;
// Anything that looks like personal or card data never gets through as an item name.
const LOOKS_PRIVATE = /@|\*{3,}|\b\d{6,}\b|https?:|www\./i;

export function sanitizeReceipt(raw: unknown): Receipt {
  const o = raw && typeof raw === "object" ? raw as Record<string, unknown> : {};
  const isReceipt = o.is_receipt !== false;
  const items: ReceiptItem[] = [];
  if (isReceipt && Array.isArray(o.items)) {
    for (const r of o.items) {
      if (items.length >= RECEIPT_MAX_ITEMS) break;
      if (!r || typeof r !== "object") continue;
      const it = r as Record<string, unknown>;
      const name = clipText(it.name, 60);
      if (name.length < 2 || NOT_ITEM.test(name) || LOOKS_PRIVATE.test(name) || !/[a-z]/i.test(name)) continue;
      const q = typeof it.quantity === "number" && Number.isInteger(it.quantity) && it.quantity >= 1 && it.quantity <= 99 ? it.quantity : 1;
      items.push({ name: name[0].toUpperCase() + name.slice(1), quantity: q, pence: toPence(it.amount) });
    }
  }
  const store = LOOKS_PRIVATE.test(clipText(o.store, 40)) ? "" : clipText(o.store, 40);
  return { isReceipt, store, totalPence: isReceipt ? toPence(o.total) : null, items };
}

/** Pulls the JSON object out of a reply (tolerates ```json fences). */
export function parseReceiptJson(text: string): unknown {
  const t = String(text || "").trim().replace(/^```(?:json)?\s*/i, "").replace(/```\s*$/, "");
  const a = t.indexOf("{"), b = t.lastIndexOf("}");
  if (a < 0 || b <= a) return null;
  try { return JSON.parse(t.slice(a, b + 1)); } catch (_) { return null; }
}

/** The picture the app sent, checked: data is plain base64, type is one we accept. */
export function checkImage(image: unknown, mime: unknown): { data: string; mime: string } | null {
  if (typeof image !== "string" || typeof mime !== "string") return null;
  if (!(RECEIPT_IMAGE_TYPES as readonly string[]).includes(mime)) return null;
  const data = image.replace(/^data:[^,]*,/, "");
  if (data.length < 200 || data.length > RECEIPT_MAX_B64 || !/^[A-Za-z0-9+/]+=*$/.test(data)) return null;
  return { data, mime };
}
