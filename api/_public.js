// Shared helpers for the public endpoints the SADEX website calls
// (/api/public-track and /api/public-book). Nothing here needs a login,
// so every route that uses it must only expose the minimum.
import { clientIp } from "./_auth.js";

export const NOTION_VERSION = "2022-06-28";
const DEFAULT_DATABASE_ID = "3c1c21a6f4768049a840d9ed8972b630";
const DEFAULT_ORIGINS = ["https://sadex-express.vercel.app", "http://localhost:8765"];

export const normId = id => String(id || "").replace(/-/g, "").toLowerCase();
export const databaseId = () => normId(process.env.NOTION_DATABASE_ID || DEFAULT_DATABASE_ID);

// Short code customers see, e.g. SDX-4F2A9C (last 6 hex chars of the Notion page id).
export const trackingCode = pageId => `SDX-${normId(pageId).slice(-6).toUpperCase()}`;

// Allow only the SADEX website (plus any extra origins in ALLOWED_ORIGINS, comma-separated).
// Returns false when the request was a preflight that has now been answered.
export function cors(req, res, methods) {
  const extra = String(process.env.ALLOWED_ORIGINS || "").split(",").map(s => s.trim()).filter(Boolean);
  const allowed = [...DEFAULT_ORIGINS, ...extra];
  const origin = req.headers?.origin;
  if (origin && allowed.includes(origin)) {
    res.setHeader("Access-Control-Allow-Origin", origin);
    res.setHeader("Vary", "Origin");
    res.setHeader("Access-Control-Allow-Methods", `${methods}, OPTIONS`);
    res.setHeader("Access-Control-Allow-Headers", "Content-Type");
  }
  if (req.method === "OPTIONS") {
    res.status(204).end();
    return false;
  }
  return true;
}

// Simple per-IP limiter (per server instance, like the login limiter).
const buckets = new Map();
export function rateLimited(req, name, max, windowMs) {
  const key = `${name}:${clientIp(req)}`;
  const now = Date.now();
  const hits = (buckets.get(key) || []).filter(t => now - t < windowMs);
  hits.push(now);
  buckets.set(key, hits);
  if (buckets.size > 5000) buckets.clear();
  return hits.length > max;
}

export async function notion(path, method, body) {
  const key = process.env.NOTION_API_KEY;
  if (!key) throw Object.assign(new Error("Tracking is not set up yet"), { status: 503 });
  const res = await fetch(`https://api.notion.com/${path}`, {
    method,
    headers: {
      Authorization: `Bearer ${key}`,
      "Content-Type": "application/json",
      "Notion-Version": NOTION_VERSION
    },
    body: body ? JSON.stringify(body) : undefined
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw Object.assign(new Error("Order system is unavailable, please try again"), { status: 502 });
  return data;
}

export function sendError(res, error) {
  const status = error.status && error.status >= 400 && error.status < 600 ? error.status : 500;
  return res.status(status).json({ success: false, message: status === 500 ? "Something went wrong" : error.message });
}
