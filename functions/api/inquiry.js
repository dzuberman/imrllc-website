/**
 * IRM — inquiry endpoint (Cloudflare Pages Function)
 * POST /api/inquiry   multipart/form-data from the site's inquiry form
 *
 * Delivers each inquiry, with its photos, by email and/or as a Zoho CRM lead.
 * Set at least one of the two in Cloudflare Pages → Settings → Variables and Secrets:
 *
 *   Email (Resend, https://resend.com)
 *     RESEND_API_KEY       API key (secret)
 *     INQUIRY_TO           optional, default info@irmllc.co (comma-separated for several)
 *     INQUIRY_FROM         optional, default "IRM website <website@irmllc.co>"; its domain must be verified at Resend
 *   Zoho CRM
 *     ZOHO_CLIENT_ID, ZOHO_CLIENT_SECRET, ZOHO_REFRESH_TOKEN (secrets; scopes ZohoCRM.modules.leads.CREATE, ZohoCRM.modules.attachments.CREATE)
 *     ZOHO_ACCOUNTS_URL    optional, default https://accounts.zoho.com (.eu, .in … for other data centers)
 *     ZOHO_API_URL         optional, default https://www.zohoapis.com
 *     ZOHO_LEAD_SOURCE, ZOHO_OWNER_ID   optional
 *   Spam check
 *     TURNSTILE_SECRET     optional; also set turnstile_site_key in src/data/site.yaml
 *
 * Until one channel is configured the function answers 503 and the page opens the visitor's own
 * mail program with the message filled in, so no inquiry is lost silently.
 */

const MAX_FILES = 8;
const MAX_TOTAL_BYTES = 22 * 1024 * 1024;
const ALLOWED_TYPES = /^(image\/(jpeg|png|webp|heic|heif)|application\/pdf)$/i;
const ALLOWED_NAMES = /\.(jpe?g|png|webp|hei[cf]|pdf)$/i;
const LIMITS = { name: 120, company: 160, email: 160, country: 120, inquiry_type: 40, material: 200, quantity: 160, message: 5000, lang: 8, source_page: 200 };
const TOPICS = { sell: "Sell scrap", buy: "Buy material", compound: "Compounding", other: "Other" };

let cachedToken = null; // reused while the worker stays warm

const clean = (v, max) => String(v || "").replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, "").trim().slice(0, max);
const oneLine = (v) => v.replace(/[\r\n]+/g, " ");

function respond(request, status, body) {
  if ((request.headers.get("Accept") || "").includes("application/json")) {
    return new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" } });
  }
  if (body.ok) return Response.redirect(new URL("/contact/thanks/", request.url).toString(), 303);
  const msg = body.error === "files" ? "The attachments are too large or of an unsupported type."
    : body.error === "required" ? "Please go back and fill in your name and a valid email address." : "The form could not be sent.";
  return new Response(`<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>IRM</title><p>${msg} You can also write to <a href="mailto:info@irmllc.co">info@irmllc.co</a>.</p><p><a href="/contact/">Back to the form</a></p>`,
    { status, headers: { "Content-Type": "text/html; charset=utf-8" } });
}

async function human(env, token, ip) {
  if (!env.TURNSTILE_SECRET) return true;
  if (!token) return false;
  const form = new FormData();
  form.append("secret", env.TURNSTILE_SECRET);
  form.append("response", token);
  if (ip) form.append("remoteip", ip);
  const r = await fetch("https://challenges.cloudflare.com/turnstile/v0/siteverify", { method: "POST", body: form });
  return (await r.json().catch(() => ({}))).success === true;
}

async function base64(file) {
  const bytes = new Uint8Array(await file.arrayBuffer());
  const parts = [];
  for (let i = 0; i < bytes.length; i += 0x6000) parts.push(btoa(String.fromCharCode.apply(null, bytes.subarray(i, i + 0x6000))));
  return parts.join("");
}

async function sendEmail(env, f, text, files) {
  const attachments = [];
  for (const [i, file] of files.entries()) attachments.push({ filename: clean(file.name, 120).replace(/[^\w.\- ]+/g, "_") || `photo-${i + 1}`, content: await base64(file) });
  const subject = oneLine([TOPICS[f.inquiry_type] || "Inquiry", f.material, f.quantity, f.company || f.name].filter(Boolean).join(" · ")).slice(0, 200);
  const r = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: { Authorization: `Bearer ${env.RESEND_API_KEY}`, "Content-Type": "application/json" },
    body: JSON.stringify({
      from: env.INQUIRY_FROM || "IRM website <website@irmllc.co>",
      to: (env.INQUIRY_TO || "info@irmllc.co").split(",").map((s) => s.trim()).filter(Boolean),
      reply_to: f.email, subject, text, attachments,
    }),
  });
  if (!r.ok) throw new Error(`email ${r.status} ${(await r.text()).slice(0, 300)}`);
}

async function zohoToken(env) {
  if (cachedToken && cachedToken.expires > Date.now() + 60_000) return cachedToken.token;
  const r = await fetch(`${env.ZOHO_ACCOUNTS_URL || "https://accounts.zoho.com"}/oauth/v2/token`, {
    method: "POST",
    body: new URLSearchParams({ refresh_token: env.ZOHO_REFRESH_TOKEN, client_id: env.ZOHO_CLIENT_ID, client_secret: env.ZOHO_CLIENT_SECRET, grant_type: "refresh_token" }),
  });
  const j = await r.json().catch(() => ({}));
  if (!r.ok || !j.access_token) throw new Error("zoho token");
  cachedToken = { token: j.access_token, expires: Date.now() + (Number(j.expires_in) || 3600) * 1000 };
  return cachedToken.token;
}

async function createLead(env, f, text, files) {
  const api = env.ZOHO_API_URL || "https://www.zohoapis.com";
  const token = await zohoToken(env);
  const parts = f.name.split(/\s+/);
  const last = parts.length > 1 ? parts.pop() : f.name;
  const lead = { Last_Name: last, First_Name: parts.join(" ") === last ? undefined : parts.join(" ") || undefined, Company: f.company || undefined, Email: f.email, Description: text, Lead_Status: "Not Contacted" };
  if (env.ZOHO_LEAD_SOURCE) lead.Lead_Source = env.ZOHO_LEAD_SOURCE;
  if (env.ZOHO_OWNER_ID) lead.Owner = { id: env.ZOHO_OWNER_ID };
  const r = await fetch(`${api}/crm/v8/Leads`, {
    method: "POST",
    headers: { Authorization: `Zoho-oauthtoken ${token}`, "Content-Type": "application/json" },
    body: JSON.stringify({ data: [lead], trigger: ["workflow"] }),
  });
  const rec = ((await r.json().catch(() => ({}))).data || [])[0];
  if (!r.ok || !rec || rec.code !== "SUCCESS") throw new Error(`zoho lead ${r.status} ${rec ? rec.code : ""}`);
  let missed = 0;
  for (const file of files) {
    const body = new FormData();
    body.append("file", file, file.name || "attachment");
    const a = await fetch(`${api}/crm/v8/Leads/${rec.details.id}/Attachments`, { method: "POST", headers: { Authorization: `Zoho-oauthtoken ${token}` }, body });
    if (!a.ok) missed++;
  }
  // The lead itself is saved. Report lost photos so the page can offer email instead of claiming success.
  if (missed) throw new Error(`zoho attachments: ${missed} of ${files.length} failed`);
}

export async function onRequestPost({ request, env }) {
  const origin = request.headers.get("Origin");
  if (origin && origin !== new URL(request.url).origin) return respond(request, 403, { ok: false, error: "origin" });

  let data;
  try { data = await request.formData(); } catch { return respond(request, 400, { ok: false, error: "bad_request" }); }
  if (clean(data.get("website"), 200)) return respond(request, 200, { ok: true }); // honeypot field, invisible to people

  const f = {};
  for (const [key, max] of Object.entries(LIMITS)) f[key] = clean(data.get(key), max);
  f.name = oneLine(f.name); f.email = oneLine(f.email);
  if (!f.name || !/^[^\s@<>,;]+@[^\s@<>,;]+\.[^\s@<>,;]+$/.test(f.email)) return respond(request, 422, { ok: false, error: "required" });
  if (!(await human(env, data.get("cf-turnstile-response"), request.headers.get("CF-Connecting-IP") || ""))) return respond(request, 403, { ok: false, error: "verification" });

  const files = data.getAll("files").filter((x) => x && typeof x === "object" && x.size > 0);
  const allowed = (x) => ALLOWED_TYPES.test(x.type || "") || ((!x.type || x.type === "application/octet-stream") && ALLOWED_NAMES.test(x.name || ""));
  if (files.length > MAX_FILES || files.reduce((n, x) => n + x.size, 0) > MAX_TOTAL_BYTES || !files.every(allowed)) return respond(request, 413, { ok: false, error: "files" });

  const text = [
    `Topic: ${TOPICS[f.inquiry_type] || f.inquiry_type || "-"}`, `Material: ${f.material || "-"}`, `Quantity: ${f.quantity || "-"}`,
    `Name: ${f.name}`, `Company: ${f.company || "-"}`, `Email: ${f.email}`, `Location: ${f.country || "-"}`,
    `Photos / files: ${files.length}`, `Page: ${f.source_page || "-"} (${f.lang || "en"})`, "", f.message || "(no message)",
  ].join("\n");

  const channels = [];
  if (env.RESEND_API_KEY) channels.push(sendEmail(env, f, text, files));
  if (env.ZOHO_CLIENT_ID && env.ZOHO_CLIENT_SECRET && env.ZOHO_REFRESH_TOKEN) channels.push(createLead(env, f, text, files));
  if (!channels.length) { console.error("inquiry: no delivery channel configured"); return respond(request, 503, { ok: false, error: "not_configured" }); }
  const results = await Promise.allSettled(channels);
  results.filter((r) => r.status === "rejected").forEach((r) => console.error("inquiry:", r.reason && r.reason.message));
  return results.some((r) => r.status === "fulfilled") ? respond(request, 200, { ok: true }) : respond(request, 502, { ok: false, error: "delivery" });
}

export function onRequest() {
  return new Response("Method not allowed", { status: 405, headers: { Allow: "POST" } });
}
