// Public booking intake for the SADEX website.
// POST /api/public-book  { name, phone, pickup, dropoff, item, when, fragile, notes, website }
// Creates a "Pending" order in the Notion orders database so it shows up in the
// CEO console and rider queue straight away. The CEO still confirms the fee.
// "website" is a hidden honeypot field: real visitors leave it empty.
import { parseBody } from "./_auth.js";
import { normalizeNigerianPhone, isAbujaAddress } from "./_validate.js";
import { cors, rateLimited, notion, databaseId, trackingCode, sendError } from "./_public.js";

const ITEMS = ["General parcel", "Cake / bakery", "Skincare / cosmetics", "Apparel / boutique", "Documents", "Other"];
const WHEN = ["As soon as possible", "Later today", "Tomorrow", "Schedule a date"];
const clip = (v, n) => String(v || "").replace(/\s+/g, " ").trim().slice(0, n);
const text = content => ({ rich_text: [{ text: { content } }] });

export default async function handler(req, res) {
  if (!cors(req, res, "POST")) return;
  if (req.method !== "POST") return res.status(405).json({ success: false, message: "Use POST" });

  try {
    if (rateLimited(req, "book", 5, 60 * 60 * 1000)) {
      return res.status(429).json({ success: false, message: "Too many bookings from this device. Please message us on WhatsApp." });
    }

    const b = parseBody(req);
    if (clip(b.website, 100)) return res.status(200).json({ success: true, code: "SDX-000000" }); // bot

    const name = clip(b.name, 60);
    const pickup = clip(b.pickup, 80);
    const dropoff = clip(b.dropoff, 120);
    const notes = clip(b.notes, 200);
    const item = ITEMS.includes(b.item) ? b.item : "General parcel";
    const when = WHEN.includes(b.when) ? b.when : "As soon as possible";
    const phone = normalizeNigerianPhone(b.phone);

    if (name.length < 2) return res.status(400).json({ success: false, message: "Please enter your name" });
    if (!phone) return res.status(400).json({ success: false, message: "Enter a valid Nigerian phone number, e.g. 0803 123 4567" });
    if (pickup.length < 3) return res.status(400).json({ success: false, message: "Please enter the pickup area" });
    if (!isAbujaAddress(dropoff)) {
      return res.status(400).json({ success: false, message: "Drop-off must be in Abuja. Add the district, e.g. 'Wuse 2'." });
    }

    // The console shows "(Landmark: ...)" as a separate line on the stop card,
    // so pickup details go there where the rider will see them.
    const extras = [`PICKUP: ${pickup}`, item, when, notes].filter(Boolean).join(" · ");
    const fragile = b.fragile === true || b.fragile === "Yes" || item === "Cake / bakery";

    const page = await notion("v1/pages", "POST", {
      parent: { database_id: databaseId() },
      properties: {
        "Merchant Name": { title: [{ text: { content: `${name} (website)` } }] },
        "Delivery Address": text(`${dropoff} (Landmark: ${extras})`),
        "Customer Phone": { phone_number: phone },
        "Item Category": { select: { name: fragile ? "Fragile" : "Standard" } },
        "COD Amount": { number: 0 },
        "Status": { status: { name: "Pending" } }
      }
    });

    return res.status(200).json({ success: true, code: trackingCode(page.id) });
  } catch (error) {
    return sendError(res, error);
  }
}
