// Public order tracking for the SADEX website.
// GET /api/public-track?code=SDX-4F2A9C&phone=4567
// The customer must know BOTH the tracking code and the last 4 digits of the
// receiver's phone. Only status-level details are returned: no full address,
// no phone number, no cash amounts.
import { abujaDistrict } from "./_validate.js";
import { cors, rateLimited, notion, databaseId, trackingCode, sendError } from "./_public.js";

function area(address) {
  const clean = String(address || "").replace(/\(Landmark:.*?\)/i, "").trim();
  return abujaDistrict(clean) || "Abuja";
}

export default async function handler(req, res) {
  if (!cors(req, res, "GET")) return;
  if (req.method !== "GET") return res.status(405).json({ success: false, message: "Use GET" });

  try {
    if (rateLimited(req, "track", 20, 10 * 60 * 1000)) {
      return res.status(429).json({ success: false, message: "Too many lookups. Try again in a few minutes." });
    }

    const code = String(req.query?.code || "").trim().toUpperCase();
    const phone4 = String(req.query?.phone || "").replace(/\D/g, "");
    if (!/^SDX-[0-9A-F]{6}$/.test(code)) {
      return res.status(400).json({ success: false, message: "Enter a tracking code like SDX-4F2A9C" });
    }
    if (!/^\d{4}$/.test(phone4)) {
      return res.status(400).json({ success: false, message: "Enter the last 4 digits of the receiver's phone" });
    }

    const data = await notion(`v1/databases/${databaseId()}/query`, "POST", {
      page_size: 100,
      filter: { property: "Customer Phone", phone_number: { ends_with: phone4 } },
      sorts: [{ timestamp: "created_time", direction: "descending" }]
    });
    const page = (data.results || []).find(p => trackingCode(p.id) === code);
    if (!page) {
      return res.status(404).json({ success: false, message: "No order matches that code and phone number" });
    }

    const props = page.properties || {};
    const addr = props["Delivery Address"]?.rich_text?.map(t => t.plain_text).join("") || "";
    const proof = props["Photo Proof of Delivery URL"]?.url || null;
    const status = props.Status?.status?.name || "Pending";

    res.setHeader("Cache-Control", "no-store");
    return res.status(200).json({
      success: true,
      order: {
        code,
        status,
        category: props["Item Category"]?.select?.name || "Standard",
        area: area(addr),
        createdAt: page.created_time,
        updatedAt: page.last_edited_time,
        proofUrl: status === "Delivered" && /^https:\/\//i.test(proof || "") ? proof : null
      }
    });
  } catch (error) {
    return sendError(res, error);
  }
}
