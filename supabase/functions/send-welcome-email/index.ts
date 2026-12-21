// Supabase Edge Function: send a confirmation email to every new
// `waitlist` signup via Resend.
//
// Trigger: database webhook on INSERT into public.waitlist
// Secrets to set in Supabase dashboard (Edge Function secrets):
//   RESEND_API_KEY   (required) - from resend.com -> API Keys
//   FROM_EMAIL       - verified sender, e.g. notify@yourdomain.com
//                      (default onboarding@resend.dev = test mode, sends
//                       only to the Resend account owner's email)
//   FROM_NAME        - display name (default "Opening Soon")
//   REPLY_TO         - optional reply-to address
//   WEBHOOK_SECRET   - optional; if set, callers must send header
//                      "x-webhook-secret" with this value. If unset, the
//                      service-role Authorization header (sent automatically
//                      by Supabase Edge Function webhooks) is accepted.

const RESEND_API_KEY = Deno.env.get("RESEND_API_KEY") ?? "";
const FROM_NAME = Deno.env.get("FROM_NAME") ?? "Opening Soon";
const FROM_EMAIL = Deno.env.get("FROM_EMAIL") ?? "onboarding@resend.dev";
const REPLY_TO = Deno.env.get("REPLY_TO") ?? "";
const WEBHOOK_SECRET = Deno.env.get("WEBHOOK_SECRET") ?? "";
const SERVICE_ROLE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";

function json(body, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

function authorized(req) {
  if (WEBHOOK_SECRET) {
    return req.headers.get("x-webhook-secret") === WEBHOOK_SECRET;
  }
  const auth = req.headers.get("Authorization") ?? "";
  return Boolean(SERVICE_ROLE_KEY) && auth === `Bearer ${SERVICE_ROLE_KEY}`;
}

const SUBJECT = "You're on the list!";
const TEXT = [
  "Thanks for signing up for early access!",
  "",
  "You'll be the first to know as soon as we open.",
  "",
  "Early access offer: \u20B9399/- OFF on your purchase + FREE shipping",
  "for a few selected customers. T&C applied.",
  "",
  "See you soon!",
].join("\n");

const HTML = `
<div style="font-family:Arial,sans-serif;max-width:520px;margin:0 auto;color:#12241b">
  <h1 style="font-size:24px">You're on the list!</h1>
  <p>Thanks for signing up for early access. You'll be the first to know
     as soon as we open.</p>
  <p style="background:#12241b;color:#f5f1e8;padding:16px;border-radius:12px;text-align:center">
    <strong>Early access offer</strong><br>
    \u20B9399/- OFF on your purchase + FREE shipping<br>
    <span style="font-size:12px;opacity:.75">for a few selected customers &middot; T&amp;C applied</span>
  </p>
  <p>See you soon!</p>
</div>`;

Deno.serve(async (req) => {
  if (req.method !== "POST") return json({ error: "Method not allowed" }, 405);
  if (!authorized(req)) return json({ error: "Unauthorized" }, 401);

  let payload;
  try {
    payload = await req.json();
  } catch {
    return json({ error: "Invalid JSON" }, 400);
  }

  const email = (payload?.record?.email ?? "").trim().toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    return json({ error: "No valid email in payload" }, 400);
  }
  if (!RESEND_API_KEY) {
    console.error("RESEND_API_KEY is not configured");
    return json({ error: "Email provider not configured" }, 500);
  }

  const res = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${RESEND_API_KEY}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      from: `${FROM_NAME} <${FROM_EMAIL}>`,
      to: [email],
      ...(REPLY_TO ? { reply_to: REPLY_TO } : {}),
      subject: SUBJECT,
      text: TEXT,
      html: HTML,
    }),
  });

  if (!res.ok) {
    const detail = await res.text();
    console.error(`Resend failed (${res.status}):`, detail);
    return json({ error: "Email send failed", detail }, 502);
  }

  return json({ ok: true, email });
});
