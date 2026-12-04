// Growfica "push" edge function: sends phone alerts for new notifications.
// Called only by the database (pg_net) with the shared hook secret. Keys are read from the
// database through push_config(), which only the secret key can call.
import { buildRequest, PUSH_HOSTS } from "./webpush.js";

const SB_URL = Deno.env.get("SUPABASE_URL") ?? "";

function adminKey(): string {
  try {
    const keys = JSON.parse(Deno.env.get("SUPABASE_SECRET_KEYS") ?? "{}");
    const k = keys["default"] ?? Object.values(keys)[0];
    if (k) return String(k);
  } catch (_) { /* fall through */ }
  return Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";
}

async function rpc(name: string, args: Record<string, unknown> = {}) {
  const key = adminKey();
  const headers: Record<string, string> = { "Content-Type": "application/json", apikey: key };
  if (!key.startsWith("sb_")) headers.Authorization = "Bearer " + key; // legacy JWT keys
  const r = await fetch(`${SB_URL}/rest/v1/rpc/${name}`, { method: "POST", headers, body: JSON.stringify(args) });
  if (!r.ok) throw new Error(`${name}: ${r.status} ${(await r.text()).slice(0, 200)}`);
  return r.json();
}

type Cfg = { hook_secret?: string; vapid_public?: string; vapid_private?: string; subject?: string };
let cfg: Cfg | null = null;
let cfgAt = 0;
async function config(): Promise<Cfg> {
  if (!cfg || Date.now() - cfgAt > 5 * 60 * 1000) { cfg = await rpc("push_config") as Cfg; cfgAt = Date.now(); }
  return cfg;
}

function same(a: string, b: string) {
  if (a.length !== b.length) return false;
  let d = 0;
  for (let i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return d === 0;
}
const json = (o: unknown, status = 200) => new Response(JSON.stringify(o), { status, headers: { "Content-Type": "application/json" } });

// One-time setup: if the database has no VAPID keys yet, make a pair here and store it through
// push_set_keys (secret key only; it never overwrites existing keys). The private key never leaves Supabase.
async function ensureKeys(c: Cfg): Promise<Cfg> {
  if (c.vapid_public && c.vapid_private) return c;
  const kp = await crypto.subtle.generateKey({ name: "ECDSA", namedCurve: "P-256" }, true, ["sign", "verify"]);
  const pub = new Uint8Array(await crypto.subtle.exportKey("raw", kp.publicKey));
  const jwk = await crypto.subtle.exportKey("jwk", kp.privateKey);
  let s = ""; for (const b of pub) s += String.fromCharCode(b);
  const pubB64 = btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
  await rpc("push_set_keys", { p_public: pubB64, p_private: jwk.d });
  cfg = null;
  return await config();
}

Deno.serve(async (req) => {
  let c: Cfg;
  try { c = await config(); } catch (e) { console.error(e); return json({ error: "config" }, 500); }
  if (req.method !== "POST") {
    try { c = await ensureKeys(c); } catch (e) { console.error(e); return json({ error: "keys" }, 500); }
    return json({ ok: true, service: "growfica-push", vapid_public: c.vapid_public ?? null });
  }
  const hook = req.headers.get("x-growfica-hook") ?? "";
  if (!c.hook_secret || !same(hook, c.hook_secret)) return json({ error: "forbidden" }, 403);
  if (!c.vapid_public || !c.vapid_private) return json({ error: "no keys" }, 500);

  let p: { title?: string; body?: string; link?: string; tag?: string; subs?: { endpoint: string; p256dh: string; auth: string }[] };
  try { p = await req.json(); } catch (_) { return json({ error: "bad body" }, 400); }
  const payload = JSON.stringify({
    title: String(p.title ?? "Growfica").slice(0, 120),
    body: String(p.body ?? "").slice(0, 400),
    link: String(p.link ?? "/").startsWith("/") ? String(p.link) : "/",
    tag: String(p.tag ?? "").slice(0, 64)
  });
  const vapid = { publicKey: c.vapid_public, privateD: c.vapid_private, subject: c.subject || "mailto:hello@growfica.com" };
  const subs = (p.subs ?? []).filter((s) => s && PUSH_HOSTS.test(String(s.endpoint))).slice(0, 10);

  const results = await Promise.all(subs.map(async (s) => {
    try {
      const { url, init } = await buildRequest(s, payload, vapid);
      const r = await fetch(url, init);
      return { endpoint: s.endpoint, status: r.status, text: r.ok ? "" : (await r.text()).slice(0, 160) };
    } catch (e) {
      return { endpoint: s.endpoint, status: 0, text: String(e).slice(0, 160) };
    }
  }));
  const gone = results.filter((r) => r.status === 404 || r.status === 410).map((r) => r.endpoint);
  if (gone.length) { try { await rpc("push_gone", { p_endpoints: gone }); } catch (e) { console.error(e); } }
  const failed = results.filter((r) => r.status < 200 || r.status >= 300);
  if (failed.length) console.warn("push failures", JSON.stringify(failed.map((f) => ({ s: f.status, t: f.text }))));
  return json({ sent: results.length - failed.length, gone: gone.length, failed: failed.length });
});
