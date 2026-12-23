// Hivora — Send to partner: push one nudge (or its answer) to the other circle member's devices.
// Called by the app right after nudge_send / nudge_answer (migration 036) with { id }.
// - The caller is identified from their own JWT, never from the request body.
// - A new nudge goes to to_user, and only from_user may ask for that push.
// - An answer goes back to from_user, and only to_user may ask. Info-only answers ('ok') send nothing.
// Secrets: VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY, VAPID_SUBJECT (shared with send-due-notifications)
import { createClient } from "npm:@supabase/supabase-js@2";
import webpush from "npm:web-push@3.6.7";
// (CORS headers are inlined so this file can be pasted on its own into the Supabase dashboard editor.)
const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const json = (b: unknown, status = 200) =>
  new Response(JSON.stringify(b), { status, headers: { ...corsHeaders, "Content-Type": "application/json" } });

// Keep in step with app/js/nudge-logic.js
const MSG: Record<string, string> = {
  grab: "Can you grab this?", out: "We've run out", passing: "Get it if you're passing", have: "I've got it, don't worry",
  forget: "Don't forget", do: "Can you do this one?", late: "I'll be late", fyi: "Just so you know",
  help: "Can you help me with this?", turn: "It's your turn", did: "I've done it",   // 037: tasks and chores
};
const AREA: Record<string, string> = { shopping: "Shopping", reminder: "Calendar", task: "Tasks", chore: "Chores" };
const ANSWER: Record<string, string> = { on_it: "'s on it", got_it: " got it", cant: " can't today" };
const firstName = (s: string) => (s || "").trim().split(/\s+/)[0] || "Your partner";

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method !== "POST") return json({ error: "method not allowed" }, 405);

  const url = Deno.env.get("SUPABASE_URL") ?? "";
  const anon = Deno.env.get("SUPABASE_ANON_KEY") ?? "";
  const service = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";
  const pub = Deno.env.get("VAPID_PUBLIC_KEY") ?? "";
  const priv = Deno.env.get("VAPID_PRIVATE_KEY") ?? "";
  const subject = Deno.env.get("VAPID_SUBJECT") ?? "";
  if (!url || !anon || !service || !pub || !priv || !subject) return json({ error: "not configured" }, 500);

  const authHeader = req.headers.get("Authorization") ?? "";
  const asUser = createClient(url, anon, { global: { headers: { Authorization: authHeader } }, auth: { persistSession: false } });
  const { data: u, error: uErr } = await asUser.auth.getUser();
  if (uErr || !u?.user) return json({ error: "unauthorised" }, 401);
  const me = u.user.id;

  let body: { id?: string } = {};
  try { body = await req.json(); } catch { return json({ error: "bad request" }, 400); }
  const id = String(body.id ?? "");
  if (!/^[0-9a-f-]{36}$/i.test(id)) return json({ error: "bad request" }, 400);

  const admin = createClient(url, service, { auth: { persistSession: false } });
  const { data: n } = await admin.from("nudges").select("id, from_user, to_user, kind, item_title, msg, note, answer").eq("id", id).maybeSingle();
  if (!n) return json({ error: "not found" }, 404);

  let to = "", payload = "";
  const nameOf = async (uid: string) => {
    const { data: p } = await admin.from("profiles").select("display_name").eq("id", uid).maybeSingle();
    return firstName(p?.display_name ?? "");
  };
  if (me === n.from_user && !n.answer) {
    // A new nudge → the partner
    to = n.to_user;
    const who = await nameOf(me);
    const title = `${who} · ${AREA[n.kind] ?? "Hivora"}`;
    const text = `${MSG[n.msg] ?? "From your partner"} ${n.item_title}${n.note ? ` · ${n.note}` : ""}`;
    payload = JSON.stringify({ title, body: text.slice(0, 220), tag: `nudge-${n.id}`, url: "./#/home", type: "nudge", nudgeId: n.id });
  } else if (me === n.to_user && n.answer && ANSWER[n.answer]) {
    // An answer → back to the sender
    to = n.from_user;
    const who = await nameOf(me);
    payload = JSON.stringify({ title: `${who}${ANSWER[n.answer]}`, body: n.item_title, tag: `nudge-${n.id}-a`, url: "./#/home", type: "nudge-answer", nudgeId: n.id });
  } else {
    return json({ sent: 0, skipped: true });
  }

  webpush.setVapidDetails(subject, pub, priv);
  const { data: subs } = await admin.from("push_subscriptions").select("id, endpoint, p256dh, auth").eq("user_id", to);
  let sent = 0, removed = 0, failed = 0;
  for (const s of subs ?? []) {
    try {
      await webpush.sendNotification({ endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } }, payload, { TTL: 3600, urgency: "high" });
      sent++;
    } catch (err: any) {
      if (err?.statusCode === 404 || err?.statusCode === 410) { await admin.from("push_subscriptions").delete().eq("id", s.id); removed++; }
      else { failed++; console.error("nudge push failed", err?.statusCode, err?.body ?? err?.message); }
    }
  }
  return json({ sent, removed, failed });
});
