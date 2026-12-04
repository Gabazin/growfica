(() => {
"use strict";
const CFG = window.GROWFICA_CONFIG || {};
const BANKS = ["Access Bank", "Ecobank", "Fidelity Bank", "First Bank", "FCMB", "GTBank", "Kuda", "Moniepoint", "OPay", "PalmPay", "Polaris Bank", "Providus Bank", "Stanbic IBTC", "Sterling Bank", "UBA", "Union Bank", "Wema Bank", "Zenith Bank", "Other"];
const SLOTS = { morning: "8am–12pm", afternoon: "12–4pm", evening: "4–7pm" };
const SLOT_NAME = { morning: "Morning", afternoon: "Afternoon", evening: "Evening" };
const KINDS = ["Household", "Office", "Estate", "Shop or restaurant", "School"];
// Lagos's 20 local government areas, with familiar neighbourhoods so people can find theirs.
const LGA_HINTS = {
  "Agege": "Pen Cinema, Dopemu, Oko-Oba", "Ajeromi-Ifelodun": "Ajegunle, Olodi-Apapa", "Alimosho": "Egbeda, Ikotun, Igando, Ipaja",
  "Amuwo-Odofin": "Festac, Satellite Town, Mile 2", "Apapa": "Apapa GRA, Ijora", "Badagry": "Badagry town, Seme", "Epe": "Epe town, Ejinrin",
  "Eti-Osa": "Lekki Phase 1, VI, Ikoyi, Ajah", "Ibeju-Lekki": "Abijo, Awoyaya, Lakowe", "Ifako-Ijaiye": "Iju-Ishaga, Ojokoro",
  "Ikeja": "Allen, Opebi, Alausa, Ojodu", "Ikorodu": "Ikorodu town, Ijede, Igbogbo", "Kosofe": "Gbagada, Ketu, Ogudu, Magodo",
  "Lagos Island": "Isale Eko, Obalende, Marina", "Lagos Mainland": "Yaba, Ebute Metta, Akoka", "Mushin": "Idi-Araba, Ilasamaja, Papa Ajao",
  "Ojo": "Alaba, Iba, Okokomaiko", "Oshodi-Isolo": "Oshodi, Isolo, Okota, Ejigbo", "Shomolu": "Bariga, Pedro, Onipanu", "Surulere": "Aguda, Ojuelegba, Itire"
};
const LAGOS_LGAS = Object.keys(LGA_HINTS);
const STATUS = {
  requested: ["Requested", "info"], assigned: ["Rep assigned", "info"], enroute: ["On the way", "brand"],
  weighed: ["Confirm weight", "warn"], confirmed: ["Confirmed", "ok"], disputed: ["Disputed", "bad"],
  credited: ["Credited", "ok"], failed: ["Not collected", "bad"], cancelled: ["Cancelled", ""]
};
const TRACK = ["Requested", "Rep assigned", "On the way", "Weighed", "Credited"];
const TRACK_IX = { requested: 0, assigned: 1, enroute: 2, weighed: 3, disputed: 3, confirmed: 3, credited: 4 };
const ACTIVE_JOB = ["assigned", "enroute", "weighed", "confirmed", "disputed"];
const WEAK_PINS = new Set(["000000", "111111", "222222", "333333", "444444", "555555", "666666", "777777", "888888", "999999", "123456", "654321", "123123", "121212", "112233"]);
const VIEWS = ["home", "join", "recycle", "rep", "admin"];
const PHOTO_SLOTS = [
  ["hero", "Top of the page", "A portrait photo works best: a rep with bags of bottles, or weighing at a gate."],
  ["weigh", "Weighing at the door", "The scale, the bags and the customer watching."],
  ["estates", "Estates and offices", "A collection day at a building or estate."],
  ["founder", "Founder", "A clear photo of Adeola's face. Shown as a circle."],
  ["g1", "Gallery photo 1", ""], ["g2", "Gallery photo 2", ""], ["g3", "Gallery photo 3", ""],
  ["g4", "Gallery photo 4", ""], ["g5", "Gallery photo 5", ""], ["g6", "Gallery photo 6", ""]
];
const ALERT_TYPES = [["order", "New pickups"], ["cashout", "Cash-out requests"], ["dispute", "Disputed weights"], ["cancel", "Cancelled pickups"]];

const S = {
  sb: null, session: null, me: null, view: "home", loaded: false,
  settings: { g_to_naira: 10, min_pickup_kg: 3, min_cashout_g: 50, areas: LAGOS_LGAS.slice(), whatsapp: "2348000000000", max_send_g: 500, reschedule_days: 7 },
  materials: [], stats: null, lb: { month: null, all: null }, lbPeriod: "month", photos: {},
  myOrders: [], myLedger: [], myPayouts: [], notes: [], lastNoteId: null,
  orders: [], people: {}, ledger: [], payouts: [],
  push: { supported: false, sub: null, checked: false }, alertSetup: null
};

// ---------- helpers ----------
const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => Array.from(r.querySelectorAll(s));
const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const num = v => { const n = parseFloat(v); return isFinite(n) ? n : 0; };
const r1 = n => Math.round(n * 10) / 10;
const fG = n => Math.round(n).toLocaleString("en-NG") + " $G";
const fN = n => "₦" + Math.round(n).toLocaleString("en-NG");
const fKg = n => r1(n).toLocaleString("en-NG", { maximumFractionDigits: 1 }) + " kg";
const fKg1 = n => r1(n).toLocaleString("en-NG", { minimumFractionDigits: 1, maximumFractionDigits: 1 }) + " kg";
const isoOf = d => { d = new Date(d); d.setMinutes(d.getMinutes() - d.getTimezoneOffset()); return d.toISOString().slice(0, 10); };
const today = () => isoOf(new Date());
const addDays = (iso, n) => { const d = new Date(iso + "T12:00:00"); d.setDate(d.getDate() + n); return isoOf(d); };
const fDate = iso => { if (!iso) return ""; const d = new Date(iso + "T12:00:00"); return d.toLocaleDateString("en-NG", { weekday: "short", day: "numeric", month: "short" }); };
const fWhen = (iso, slot) => `${fDate(iso)}, ${(SLOT_NAME[slot] || "").toLowerCase()} (${SLOTS[slot] || ""})`;
const fTime = t => t ? new Date(t).toLocaleString("en-NG", { day: "numeric", month: "short", hour: "numeric", minute: "2-digit" }) : "";
const ago = t => { const s = (Date.now() - new Date(t).getTime()) / 1000; if (s < 60) return "just now"; if (s < 3600) return Math.floor(s / 60) + " min ago"; if (s < 86400) return Math.floor(s / 3600) + " h ago"; return fTime(t); };
const sameDay = t => !!t && new Date(t).toDateString() === new Date().toDateString();
const rate = () => num(S.settings.g_to_naira) || 10;
const mats = () => S.materials.filter(m => m.active).sort((a, b) => a.sort - b.sort);
const matName = k => (S.materials.find(m => m.key === k) || { name: k }).name;
const uid = () => S.session && S.session.user ? S.session.user.id : null;
const role = () => (S.me && S.me.role) || "customer";
const isStaff = () => role() === "rep" || role() === "admin";
const isAdmin = () => role() === "admin";
const minCash = () => num(S.settings.min_cashout_g) || 50;
const areas = () => S.settings.areas || [];
const areaOk = a => !!a && areas().includes(a);
const areaLabel = a => LGA_HINTS[a] ? `${a} (${LGA_HINTS[a]})` : a;
const waNum = () => String(S.settings.whatsapp || "2348000000000").replace(/\D/g, "");
const firstName = n => String(n || "").trim().split(/\s+/)[0] || "";
const photoUrl = p => `${String(CFG.supabaseUrl || "").replace(/\/$/, "")}/storage/v1/object/public/site-photos/${p}`;

function normPhone(v) {
  let d = String(v || "").replace(/\D/g, "");
  if (d.length === 11 && d.startsWith("0")) d = "234" + d.slice(1);
  else if (d.length === 10) d = "234" + d;
  return /^234[789][01]\d{8}$/.test(d) ? d : null;
}
// Accounts are plus-addresses of the inbox in config.js (authEmail), e.g. accounts+p2348030000000@example.com.
function phoneEmail(p) { const base = String(CFG.authEmail || ""); const [local, domain] = base.split("@"); return `${local}+p${p}@${domain}`; }
function showPhone(p) { p = String(p || ""); return p.startsWith("234") && p.length === 13 ? "0" + p.slice(3, 6) + " " + p.slice(6, 9) + " " + p.slice(9) : p; }

let toastT;
function toast(msg, bad) { const t = $("#toast"); t.textContent = msg; t.className = "toast" + (bad ? " bad" : ""); t.hidden = false; clearTimeout(toastT); toastT = setTimeout(() => { t.hidden = true; }, 4600); }
function errMsg(e) {
  const m = String((e && (e.message || e.error_description)) || e || "");
  if (/permission denied|JWT|jwt|token is expired|not authenticated/i.test(m)) return "Your session has ended. Log in again.";
  if (/captcha/i.test(m)) return "The security check didn't pass. Wait a moment and try again.";
  if (/Failed to fetch|NetworkError|Load failed|network/i.test(m)) return "Can't reach Growfica right now. Check your connection and try again.";
  if (/function .* does not exist|Could not find the function/i.test(m)) return "This part of Growfica is being updated. Try again in a few minutes.";
  return m || "Something went wrong. Try again.";
}
async function act(btn, fn, okMsg) {
  if (btn) btn.disabled = true;
  try { const r = await fn(); if (r && r.error) throw r.error; if (okMsg) toast(okMsg); await refresh(); return true; }
  catch (e) { console.warn(e); toast(errMsg(e), true); return false; }
  finally { if (btn && btn.isConnected) btn.disabled = false; }
}
const rpc = (name, args) => S.sb.rpc(name, args);
const sleep = ms => new Promise(r => setTimeout(r, ms));
function lsGet(k) { try { return localStorage.getItem(k); } catch (e) { return null; } }
function lsSet(k, v) { try { localStorage.setItem(k, v); } catch (e) {} }

// ---------- sign-in check (Cloudflare Turnstile; only runs when config.js has a site key) ----------
const CAP_KEY = String(CFG.turnstileSiteKey || "").trim();
const cap = { ready: false, ids: {}, tokens: {} };
function capRender(which) {
  if (!CAP_KEY || !cap.ready || cap.ids[which] != null) return;
  const el = $(`#${which}-captcha`); if (!el) return;
  el.hidden = false;
  cap.ids[which] = window.turnstile.render(el, {
    sitekey: CAP_KEY, theme: "auto",
    callback: t => { cap.tokens[which] = t; },
    "expired-callback": () => { cap.tokens[which] = ""; },
    "error-callback": () => { cap.tokens[which] = ""; }
  });
}
function capShow() { if (CAP_KEY && !$("#v-join").hidden) capRender($("#f-up").hidden ? "in" : "up"); }
// A token works once, so get a fresh one after every attempt.
function capReset(which) { cap.tokens[which] = ""; if (cap.ids[which] != null && window.turnstile) { try { window.turnstile.reset(cap.ids[which]); } catch (e) { console.warn(e); } } }
// undefined = check is off; null = check is on but hasn't finished yet.
function capToken(which) { return CAP_KEY ? (cap.tokens[which] || null) : undefined; }
if (CAP_KEY) {
  window.gfTurnstileReady = () => { cap.ready = true; capShow(); };
  const sc = document.createElement("script");
  sc.src = "https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit&onload=gfTurnstileReady";
  sc.async = true; sc.defer = true;
  sc.onerror = () => console.warn("The sign-in check could not load.");
  document.head.appendChild(sc);
  new MutationObserver(capShow).observe($("#v-join"), { attributes: true, attributeFilter: ["hidden"] });
}

// ---------- data ----------
async function loadPublic() {
  const [s, m, st, lbm, lba, ph] = await Promise.all([
    S.sb.from("settings").select("*").eq("id", 1).maybeSingle(),
    S.sb.from("materials").select("*").order("sort"),
    S.sb.rpc("public_stats"),
    S.sb.rpc("leaderboard", { p_period: "month" }),
    S.sb.rpc("leaderboard", { p_period: "all" }),
    S.sb.from("site_photos").select("*")
  ]);
  if (s.error || m.error) { showOffline("Can't load today's rates. Check your connection."); return; }
  showOffline("");
  if (s.data) S.settings = Object.assign({ max_send_g: 500, reschedule_days: 7 }, s.data);
  S.materials = m.data || [];
  S.stats = st.error ? null : st.data;
  S.lb.month = lbm.error ? null : lbm.data;
  S.lb.all = lba.error ? null : lba.data;
  S.photos = {}; if (!ph.error) (ph.data || []).forEach(p => { S.photos[p.slot] = p; });
}
async function refresh() {
  if (!S.sb) return render();
  await loadPublic();
  const me = uid();
  if (!me) { S.me = null; S.myOrders = S.myLedger = S.myPayouts = S.orders = S.ledger = S.payouts = S.notes = []; S.people = {}; S.loaded = true; return render(); }
  const [p, o, l, po, nt] = await Promise.all([
    S.sb.from("profiles").select("*").eq("id", me).maybeSingle(),
    S.sb.from("orders").select("*").eq("customer_id", me).order("created_at", { ascending: false }).limit(200),
    S.sb.from("ledger").select("*").eq("customer_id", me).order("created_at", { ascending: false }).limit(500),
    S.sb.from("payouts").select("*").eq("customer_id", me).order("requested_at", { ascending: false }).limit(200),
    S.sb.from("notifications").select("*").eq("user_id", me).order("created_at", { ascending: false }).limit(40)
  ]);
  const firstErr = [p, o, l, po].find(x => x.error);
  if (firstErr) { toast(errMsg(firstErr.error), true); if (/JWT|jwt|expired/i.test(firstErr.error.message || "")) await S.sb.auth.signOut(); }
  S.me = p.data || null; S.myOrders = o.data || []; S.myLedger = l.data || []; S.myPayouts = po.data || [];
  const notes = nt.error ? [] : (nt.data || []);
  const newest = notes[0];
  if (S.lastNoteId != null && newest && newest.id > S.lastNoteId && !newest.read_at) toast(newest.title);
  S.lastNoteId = newest ? newest.id : (S.lastNoteId ?? 0);
  S.notes = notes;
  if (isStaff()) {
    const jobs = [S.sb.from("orders").select("*").order("created_at", { ascending: false }).limit(1000), S.sb.from("profiles").select("*").limit(1000)];
    if (isAdmin()) jobs.push(S.sb.from("ledger").select("*").order("created_at", { ascending: false }).limit(2000), S.sb.from("payouts").select("*").order("requested_at", { ascending: true }).limit(1000));
    const [ao, ap, al, apo] = await Promise.all(jobs);
    S.orders = ao.data || [];
    S.people = {}; (ap.data || []).forEach(x => { S.people[x.id] = x; });
    S.ledger = (al && al.data) || []; S.payouts = (apo && apo.data) || [];
  } else { S.orders = []; S.people = {}; S.ledger = []; S.payouts = []; }
  S.loaded = true;
  render();
}
function showOffline(msg) { const b = $("#offline"); b.textContent = msg; b.hidden = !msg; }

// ---------- routing ----------
function routeFromHash() {
  const h = location.hash.replace("#", "");
  S.view = VIEWS.includes(h) ? h : "home";
}
function effectiveView() {
  const v = S.view, signed = !!uid();
  if (!signed && ["recycle", "rep", "admin"].includes(v)) return "join";
  if (signed && v === "join") return "recycle";
  if (v === "rep" && !isStaff()) return "recycle";
  if (v === "admin" && !isAdmin()) return "recycle";
  return v;
}

// ---------- shared bits ----------
function statusChip(st) { const [t, c] = STATUS[st] || [st, ""]; return `<span class="chip ${c}">${esc(t)}</span>`; }
function trackHTML(st) {
  if (st === "cancelled" || st === "failed") return "";
  const ix = TRACK_IX[st] ?? 0;
  return `<div class="track" aria-label="Progress">${TRACK.map((t, i) => `<div class="${i <= ix ? "on" : ""}">${esc(t)}</div>`).join("")}</div>`;
}
const isCount = m => !!(m && m.count_unit && num(m.kg_per_unit) > 0);
const unitOf = k => ((S.materials.find(m => m.key === k) || {}).count_unit) || "items";
const perKgText = m => `about ${Math.round(1 / num(m.kg_per_unit))} ${esc(m.count_unit)} make 1 kg`;
function estPart(o, k) {
  const e = o.est || {}, c = o.est_counts || {};
  return num(c[k]) > 0 ? `${Number(c[k]).toLocaleString("en-NG")} ${esc(unitOf(k))} (≈${fKg(e[k])})` : fKg(e[k]);
}
function estLine(o) { const e = o.est || {}; return Object.keys(e).filter(k => num(e[k]) > 0).map(k => `${esc(matName(k))} ${estPart(o, k)}`).join(" · ") || "No estimate"; }
function ticketHTML(o) {
  const L = o.weigh_lines; if (!L) return "";
  const keys = Object.keys(L).filter(k => num(L[k].kg) > 0);
  const nr = num(o.g_to_naira) || rate();
  return `<div class="ticket" aria-label="Scale ticket">
    <div class="tk-h"><span>Scale ticket ${esc(o.ref)}</span><span>${esc(fTime(o.weighed_at))}</span></div>
    ${keys.map(k => { const l = L[k]; return `<div class="tk-line"><span>${esc(l.name || matName(k))}</span><span>${fKg(l.kg)} × ${esc(l.rate)}</span><span>${fG(num(l.kg) * num(l.rate))}</span></div>`; }).join("")}
    <div class="tk-rule"></div>
    <div class="tk-total"><span>${fKg(o.total_kg)}</span><span class="g">${fG(o.total_g)} · ${fN(num(o.total_g) * nr)}</span></div>
  </div>`;
}
function personName(id) { const p = S.people[id]; return (p && p.name) || (id === uid() && S.me && S.me.name) || "Growfica rep"; }
const proposalPending = o => o.proposal_state === "pending" && ["assigned", "enroute"].includes(o.status);
const proposalExpired = o => proposalPending(o) && today() > o.pickup_date;

// ---------- page render ----------
function render() {
  const v = effectiveView(), signed = !!uid();
  document.body.dataset.view = v;
  VIEWS.forEach(x => { $("#v-" + x).hidden = x !== v; });
  $("#app").hidden = v === "home";
  $("#nav").hidden = !signed || !isStaff();
  $$("#nav a").forEach(a => {
    const k = a.dataset.v;
    a.hidden = (k === "rep" && !isStaff()) || (k === "admin" && !isAdmin());
    if (k === v) a.setAttribute("aria-current", "page"); else a.removeAttribute("aria-current");
  });
  $("#btn-join").hidden = signed;
  $("#btn-login").hidden = signed || v === "join";
  $("#btn-wallet").hidden = !signed || v !== "home";
  $("#btn-out").hidden = !signed;
  $("#btn-bell").hidden = !signed;
  $("#who").hidden = !signed || v === "home";
  if (signed) $("#who").textContent = (S.me && S.me.name ? firstName(S.me.name) : "") + (isAdmin() ? " · Admin" : role() === "rep" ? " · Rep" : "");
  $$("[data-cta]").forEach(a => { a.textContent = signed ? "Open my wallet" : "Book a pickup"; a.setAttribute("href", signed ? "#recycle" : "#join"); });
  renderBell();
  renderHome();
  renderBoards();
  renderPushCards();
  if (v === "recycle") renderCustomer();
  if (v === "rep") renderRep();
  if (v === "admin") renderAdmin();
}

// ---------- public website ----------
let demoSet = false;
function setPhoto(el, slot) {
  const p = S.photos[slot];
  if (!p) {
    el.querySelectorAll("img").forEach(i => i.remove());
    if (slot === "founder") el.classList.remove("has-img"); else el.hidden = true;
    return false;
  }
  const src = photoUrl(p.path);
  let img = el.querySelector("img");
  if (!img) { img = document.createElement("img"); img.loading = slot === "hero" ? "eager" : "lazy"; img.decoding = "async"; el.appendChild(img); }
  if (img.getAttribute("src") !== src) {
    img.onerror = () => { img.remove(); if (slot === "founder") el.classList.remove("has-img"); else el.hidden = true; if (slot === "hero") $("#hero-visual").classList.remove("has-photo"); };
    img.src = src;
  }
  img.alt = p.caption || (slot === "founder" ? "Adeola Adeniregun, founder of Growfica" : "A Growfica pickup in Lagos");
  if (slot === "founder") el.classList.add("has-img"); else el.hidden = false;
  return true;
}
function renderHome() {
  const list = mats(), rt = rate(), minKg = num(S.settings.min_pickup_kg);
  // material tiles
  const box = $("#mats-public");
  list.forEach(m => {
    let tile = box.querySelector(`[data-mat="${CSS.escape(m.key)}"]`);
    if (!tile) {
      tile = document.createElement("div"); tile.className = "mat-tile"; tile.dataset.mat = m.key;
      tile.innerHTML = `<svg viewBox="0 0 64 64" aria-hidden="true"><path d="M18 22c0-6 6-10 14-10s14 4 14 10l4 30a4 4 0 0 1-4 4H18a4 4 0 0 1-4-4Z" class="ink fill-soft"/><path d="M26 12l6 6 6-6" class="ink"/></svg><h3></h3><p></p><b class="mat-rate"></b>`;
      box.appendChild(tile);
    }
    tile.hidden = false;
    tile.querySelector("h3").textContent = m.name;
    tile.querySelector("p").textContent = m.hint || "";
    tile.querySelector(".mat-rate").innerHTML = `${fN(num(m.earn_g) * rt)} per kg<small>${esc(m.earn_g)} $G per kg</small>`;
  });
  if (S.materials.length) box.querySelectorAll(".mat-tile").forEach(t => { if (!list.some(m => m.key === t.dataset.mat)) t.hidden = true; });
  $("#collect-lede").textContent = `Today's rates per kilo, paid in $G. 1 $G = ${fN(rt)}, and that value never changes. Rates move with scrap prices.`;
  $$("[data-min-cash]").forEach(e => { e.textContent = fN(minCash() * rt); });
  $$("[data-min-kg]").forEach(e => { e.textContent = `${minKg} kg`; });
  const petM = S.materials.find(m => m.key === "pet" && m.active && isCount(m));
  const bottles = petM ? Math.round(minKg / num(petM.kg_per_unit)).toLocaleString("en-NG") : null;
  $("#collect-min").textContent = petM ? `That's about ${bottles} plastic bottles. Mix in cans, containers or scrap to get there sooner.` : "Mix materials to get there sooner.";

  // example ticket from live rates
  if (!demoSet && list.length) {
    demoSet = true;
    const want = [["pet", 6], ["hdpe", 2], ["alu", 1], ["metal", 4]];
    const lines = want.map(([k, kg]) => [list.find(m => m.key === k), kg]).filter(x => x[0]).slice(0, 3);
    if (lines.length) {
      let tkg = 0, tg = 0;
      $("#demo-lines").innerHTML = lines.map(([m, kg]) => { const g = kg * num(m.earn_g); tkg += kg; tg += g; return `<div class="tk-line"><span>${esc(m.name)}</span><span>${fKg1(kg)} × ${esc(m.earn_g)}</span><span>${fG(g)}</span></div>`; }).join("");
      $("#demo-kg").textContent = fKg1(tkg); $("#demo-g").textContent = fG(tg); $("#demo-ngn").textContent = fN(tg * rt);
    }
    const d = new Date(); $("#demo-when").textContent = d.toLocaleDateString("en-NG", { weekday: "short" }) + ", 10:42am";
  }

  const st = S.stats;
  $("#hero-stats").hidden = !(st && num(st.pickups) > 0);
  if (st && num(st.pickups) > 0) $("#hero-stats").textContent = `${fKg(st.kg)} recycled across ${Number(st.pickups).toLocaleString("en-NG")} pickup${Number(st.pickups) === 1 ? "" : "s"} so far.`;

  // photos
  $("#hero-visual").classList.toggle("has-photo", setPhoto($('[data-photo="hero"]'), "hero"));
  setPhoto($('[data-photo="weigh"]'), "weigh");
  setPhoto($('[data-photo="estates"]'), "estates");
  setPhoto($('[data-photo="founder"]'), "founder");
  const gal = ["g1", "g2", "g3", "g4", "g5", "g6"].filter(k => S.photos[k]);
  const gsig = JSON.stringify(gal.map(k => [S.photos[k].path, S.photos[k].caption]));
  const row = $("#gallery-row");
  if (row.dataset.sig !== gsig) {
    row.dataset.sig = gsig;
    row.innerHTML = gal.map(k => { const p = S.photos[k]; return `<figure><div class="ph"><img src="${esc(photoUrl(p.path))}" alt="${esc(p.caption || "A Growfica pickup in Lagos")}" loading="lazy" decoding="async"></div>${p.caption ? `<figcaption>${esc(p.caption)}</figcaption>` : ""}</figure>`; }).join("");
  }
  $("#gallery").hidden = gal.length === 0;

  // FAQ and links
  const al = areas(), allLagos = LAGOS_LGAS.every(a => al.includes(a));
  $("#faq-areas").textContent = allLagos
    ? "All 20 local government areas of Lagos, from Ikorodu to Badagry and Epe. Not sure which one you're in? The sign-up list shows familiar neighbourhoods next to each one, or message us."
    : `We collect in these Lagos local government areas: ${al.join(", ")}. Somewhere else? Message us and we'll tell you when we're coming.`;
  $("#faq-min").textContent = petM
    ? `At least ${minKg} kg in total, which is about ${bottles} plastic bottles. Mix in cans, containers or scrap metal to get there sooner. Just count your bottles; our rep weighs everything at pickup.`
    : `At least ${minKg} kg in total. A large bag of water bottles is roughly 1–2 kg, so save a few bags or mix materials.`;
  $("#faq-g").textContent = `Growfica dollars. Your wallet counts in $G and 1 $G is always worth ${fN(rt)}, so your balance keeps its value. Earn rates per kilo move with scrap prices.`;
  const petMinG = petM ? minKg * num(petM.earn_g) : 0;
  $("#faq-cash").textContent = `As soon as your balance reaches ${fN(minCash() * rt)} (${fG(minCash())}). Growfica sends cash-outs to your bank account, usually within one working day.`
    + (petM && petMinG > 0 && petMinG < minCash() ? ` A ${minKg} kg pickup of bottles earns about ${fN(petMinG * rt)}, so you may need two pickups before your first cash-out.` : "");
  const wa = `https://wa.me/${waNum()}`;
  $("#wa-link").href = wa; $("#wa-foot").href = wa;
  $("#wa-link-2").href = wa + "?text=" + encodeURIComponent("Hello Growfica, I'd like a collection day for our building.");
  $("#wa-num").textContent = "+" + waNum().replace(/^(\d{3})(\d{3})(\d{3})(\d+)$/, "$1 $2 $3 $4");
}

// ----- leaderboard -----
const monthName = () => new Intl.DateTimeFormat("en-NG", { month: "long", timeZone: "Africa/Lagos" }).format(new Date());
function renderBoards() {
  const per = S.lbPeriod, d = S.lb[per], signed = !!uid();
  $$('[data-act="lb-period"]').forEach(b => b.setAttribute("aria-selected", String(b.dataset.p === per)));
  const when = per === "all" ? "of all time" : "in " + monthName();
  const top = (d && Array.isArray(d.top)) ? d.top : [];
  const html = !S.sb ? `<li class="empty">The leaderboard appears once the site is connected.</li>`
    : !d ? `<li class="empty">Loading the leaderboard…</li>`
    : top.length ? top.map(t => `<li class="lb-row lb-${Number(t.pos)}${t.me ? " me" : ""}"><span class="lb-pos" aria-label="Rank ${Number(t.pos)}">${Number(t.pos)}</span><span class="lb-name">${esc(t.name)}${t.me ? " (you)" : ""}<small>${esc(t.area || "Lagos")} · ${Number(t.pickups)} pickup${Number(t.pickups) === 1 ? "" : "s"}</small></span><b class="lb-kg">${fKg1(num(t.kg))}</b></li>`).join("")
    : `<li class="empty">No recycling credited ${per === "all" ? "yet" : "yet in " + monthName()}. Book a pickup and take the top spot.</li>`;
  $$("[data-board]").forEach(el => { el.innerHTML = html; });
  const me = d && d.me;
  let note = "Ranked by kilos collected and confirmed. Staff accounts don't count.";
  if (signed && d) {
    if (me && me.hidden) note = role() === "customer" ? "You're hidden from the leaderboard. Turn it on in Pickup details." : "Staff accounts aren't ranked.";
    else if (me && me.pos) note = `You're #${Number(me.pos)} ${when} with ${fKg(me.kg)}.` + (me.pos > 10 ? " Keep going to reach the top 10." : "");
    else note = `Recycle your first kilo${per === "all" ? "" : " this month"} to get on the board.`;
  }
  $$("[data-board-note]").forEach(el => { el.textContent = note; });
  const any = ["month", "all"].some(p => S.lb[p] && Array.isArray(S.lb[p].top) && S.lb[p].top.length);
  $("#board-sec").hidden = !any;
}

// ---------- customer ----------
let profileSig = "", bookSig = "";
function profileFormHTML(p, id) {
  p = p || {};
  return `<label class="field"><span>Name</span><input id="${id}-name" maxlength="60" value="${esc(p.name)}" required></label>
  <div class="row2">
    <label class="field"><span>Phone</span><input value="${esc(showPhone(p.phone))}" disabled></label>
    <label class="field"><span>Type</span><select id="${id}-kind">${KINDS.map(k => `<option${p.kind === k ? " selected" : ""}>${esc(k)}</option>`).join("")}</select></label>
  </div>
  <label class="field"><span>Local government</span><select id="${id}-area" required>${areaOk(p.area) ? "" : `<option value="" selected disabled>Choose your local government</option>`}${areas().map(a => `<option value="${esc(a)}"${p.area === a ? " selected" : ""}>${esc(areaLabel(a))}</option>`).join("")}</select></label>
  <label class="field"><span>Pickup address</span><textarea id="${id}-addr" maxlength="240" placeholder="House number, street, estate, landmark" required>${esc(p.address)}</textarea></label>
  <label class="check"><input type="checkbox" id="${id}-lb" ${p.on_leaderboard === false ? "" : "checked"}><span>Show my first name and area on the Top recyclers leaderboard</span></label>
  <button class="btn" type="submit">${p.address ? "Save details" : "Save and continue"}</button>`;
}
function buildBookRows() {
  const sig = JSON.stringify(mats().map(m => [m.key, m.name, m.earn_g, m.count_unit, m.kg_per_unit, S.settings.g_to_naira]));
  if (sig === bookSig) return; bookSig = sig;
  const prev = {}; $$("#book-mats input").forEach(i => { prev[i.dataset.k + ":" + i.dataset.mode] = i.value; });
  $("#book-mats").innerHTML = mats().map(m => {
    const c = isCount(m), k = esc(m.key), mode = c ? "count" : "kg";
    return `<label class="mat" for="bk-${k}"><div><strong>${esc(m.name)}</strong><small>${esc(m.hint)}</small><span class="rate">${fN(num(m.earn_g) * rate())} per kg · ${esc(m.earn_g)} $G</span>${c ? `<small class="mat-est" data-est="${k}">Count them; ${perKgText(m)}</small>` : ""}</div><input id="bk-${k}" data-k="${k}" data-mode="${mode}" type="number" inputmode="${c ? "numeric" : "decimal"}" min="0" step="${c ? 1 : 0.5}" placeholder="${c ? esc(m.count_unit) : "kg"}" value="${esc(prev[m.key + ":" + mode] || "")}" aria-label="${c ? "Number of " + esc(m.count_unit) : "Estimated kg"} of ${esc(m.name)}"></label>`;
  }).join("");
  updateEstimate();
}
function bookEst() {
  let kg = 0, g = 0;
  $$("#book-mats input").forEach(i => {
    const m = S.materials.find(x => x.key === i.dataset.k); if (!m) return;
    const v = Math.max(0, num(i.value)), k = i.dataset.mode === "count" ? Math.floor(v) * num(m.kg_per_unit) : v;
    kg += k; g += k * num(m.earn_g);
  });
  return { kg, g };
}
function updateEstimate() {
  $$('#book-mats input[data-mode="count"]').forEach(i => {
    const m = S.materials.find(x => x.key === i.dataset.k), el = document.querySelector(`[data-est="${i.dataset.k}"]`); if (!m || !el) return;
    const n = Math.floor(Math.max(0, num(i.value)));
    el.innerHTML = n > 0 ? `${n.toLocaleString("en-NG")} ${esc(m.count_unit)} ≈ ${fKg(n * num(m.kg_per_unit))}` : `Count them; ${perKgText(m)}`;
  });
  const { kg, g } = bookEst();
  $("#book-est").innerHTML = `<span>Estimated</span><b>≈ ${fKg(kg)} · about ${fG(g)} (${fN(g * rate())})</b>`;
}
function updateCashNgn() { $("#c-ngn").textContent = fN(Math.max(0, Math.floor(num($("#c-amt").value))) * rate()); }

function renderCustomer() {
  const p = S.me, ready = !!p && !!p.address && areaOk(p.area);
  $("#setup-card").hidden = !S.loaded || ready;
  $("#profile-card").hidden = !ready;
  if (!ready && S.loaded && !$("#f-profile-new").dataset.built) { $("#f-profile-new").innerHTML = profileFormHTML(p || {}, "pn"); $("#f-profile-new").dataset.built = "1"; }
  const psig = JSON.stringify([p, S.settings.areas]);
  if (ready && psig !== profileSig && !$("#f-profile").contains(document.activeElement)) { profileSig = psig; $("#f-profile").innerHTML = profileFormHTML(p, "pe"); }
  buildBookRows();
  $("#book-min").textContent = `Minimum ${num(S.settings.min_pickup_kg)} kg per pickup`;
  $("#b-addr").innerHTML = ready ? `Pickup at <b>${esc(p.address)}</b>, ${esc(p.area)} · <button type="button" class="linkbtn" data-act="edit-profile">change</button>` : "Pickup address: save your details first.";
  $("#b-submit").disabled = !ready; $("#c-submit").disabled = !ready;

  const bal = S.myLedger.reduce((s, x) => s + num(x.amount_g), 0);
  const reserved = S.myPayouts.filter(x => x.status === "pending").reduce((s, x) => s + num(x.amount_g), 0);
  let pend = 0, kg = 0;
  S.myOrders.forEach(o => { if (["weighed", "confirmed", "disputed"].includes(o.status)) pend += num(o.total_g); if (o.status === "credited") kg += num(o.total_kg); });
  $("#w-bal").textContent = Math.round(bal).toLocaleString("en-NG");
  $("#w-ngn").textContent = "≈ " + fN(bal * rate());
  $("#w-avail").textContent = fG(Math.max(0, bal - reserved));
  $("#w-pend").textContent = fG(pend);
  $("#w-kg").textContent = fKg(kg);
  $("#w-rate").textContent = `1 $G = ${fN(rate())} · cash out from ${fN(minCash() * rate())} (${fG(minCash())})`;
  const lm = S.lb.month && S.lb.month.me;
  $("#w-rank").hidden = !(lm && lm.pos);
  if (lm && lm.pos) $("#w-rank").textContent = `#${Number(lm.pos)} on the ${monthName()} leaderboard · ${fKg(lm.kg)}`;
  updateCashNgn();

  $("#my-count").textContent = S.myOrders.length ? `${S.myOrders.length} total` : "";
  $("#my-orders").innerHTML = !S.loaded ? `<div class="empty">Loading your pickups…</div>` : S.myOrders.length ? S.myOrders.map(custOrderHTML).join("") : `<div class="empty">No pickups yet. Your first request will show here with live status, your scale ticket and the $G it earned.</div>`;

  $("#my-payouts").innerHTML = S.myPayouts.map(x => {
    const st = { pending: ["Pending", "warn"], paid: ["Paid", "ok"], rejected: ["Rejected", "bad"], cancelled: ["Cancelled", ""] }[x.status] || [x.status, ""];
    return `<div class="item"><div class="item-h"><div><div class="t mono">${fG(x.amount_g)} → ${fN(num(x.naira) || num(x.amount_g) * rate())}</div><div class="meta"><span>${esc(x.bank)} ·••${esc(String(x.acct_no).slice(-4))}</span><span>${esc(fTime(x.requested_at))}</span>${x.transfer_ref ? `<span>Ref ${esc(x.transfer_ref)}</span>` : ""}${x.note ? `<span>${esc(x.note)}</span>` : ""}</div></div><span class="chip ${st[1]}">${st[0]}</span></div>${x.status === "pending" ? `<div class="btns"><button class="btn ghost sm" data-act="cancel-payout" data-id="${esc(x.id)}">Cancel request</button></div>` : ""}</div>`;
  }).join("");

  $("#my-history").innerHTML = S.myLedger.length ? `<div class="tbl-wrap"><table><thead><tr><th>Date</th><th>Entry</th><th class="n">$G</th></tr></thead><tbody>${S.myLedger.map(h => `<tr><td>${esc(fTime(h.created_at))}</td><td>${esc(h.note || h.kind)}</td><td class="n">${num(h.amount_g) > 0 ? "+" : ""}${Math.round(num(h.amount_g)).toLocaleString("en-NG")}</td></tr>`).join("")}</tbody></table></div>` : `<div class="empty">Credits and cash-outs will be listed here.</div>`;
}
function custProposalHTML(o) {
  if (proposalPending(o) && !proposalExpired(o)) {
    return `<div class="proposal" role="group" aria-label="New pickup time proposed">
      <b>Your rep has suggested a new pickup time</b>
      <div class="when"><span>New time</span><b>${esc(fWhen(o.proposed_date, o.proposed_slot))}</b><span>You booked</span><s>${esc(fWhen(o.pickup_date, o.slot))}</s></div>
      ${o.proposal_note ? `<p class="why-note">“${esc(o.proposal_note)}”</p>` : ""}
      <div class="btns"><button class="btn sm" data-act="respond" data-ok="1" data-id="${esc(o.id)}">Accept new time</button><button class="btn ghost sm" data-act="respond" data-ok="0" data-id="${esc(o.id)}">Keep my time</button></div>
      <p class="small muted">If you don't answer by ${esc(fDate(o.pickup_date))}, your original time stands.</p>
    </div>`;
  }
  if (proposalExpired(o)) return `<p class="note">Your rep suggested ${esc(fWhen(o.proposed_date, o.proposed_slot))}. You didn't answer, so your original time stands.</p>`;
  if (o.proposal_state === "accepted" && o.original_date && ["assigned", "enroute"].includes(o.status)) return `<p class="note ok">Moved to ${esc(fWhen(o.pickup_date, o.slot))} at your rep's request. You booked ${esc(fWhen(o.original_date, o.original_slot))}.</p>`;
  if (o.proposal_state === "rejected" && ["assigned", "enroute"].includes(o.status)) return `<p class="note">You kept your original time. Your rep will collect on ${esc(fWhen(o.pickup_date, o.slot))}.</p>`;
  return "";
}
function custOrderHTML(o) {
  let actions = "";
  if (o.status === "weighed") actions = `<div class="btns"><button class="btn sm" data-act="confirm" data-id="${esc(o.id)}">Confirm weight</button><button class="btn ghost sm" data-act="dispute" data-id="${esc(o.id)}">Something's wrong</button></div>`;
  else if (o.status === "confirmed") actions = `<p class="small muted">Thanks. Your $G is posted as soon as the rep completes the pickup.</p>`;
  else if (o.status === "disputed") actions = `<p class="small muted">You flagged this weight. The rep will re-weigh or Growfica will call you.</p>`;
  if (o.status === "requested" || o.status === "assigned") actions += `<div class="btns"><button class="btn ghost sm" data-act="cancel-order" data-id="${esc(o.id)}">Cancel pickup</button></div>`;
  return `<div class="item">
    <div class="item-h"><div><div class="t">${esc(o.ref)} · ${esc(fDate(o.pickup_date))}, ${esc(SLOTS[o.slot] || "")}</div><div class="meta"><span>${estLine(o)}</span></div></div>${statusChip(o.status)}</div>
    ${trackHTML(o.status)}
    ${custProposalHTML(o)}
    ${o.weigh_lines && o.status !== "cancelled" ? ticketHTML(o) : ""}
    ${o.status === "failed" && o.fail_note ? `<p class="small muted">Rep note: ${esc(o.fail_note)}</p>` : ""}
    ${actions}
  </div>`;
}

// ---------- rep ----------
function renderRep() {
  const sel = $("#rep-area"); const list = ["All areas", ...(S.settings.areas || [])];
  const cur = sel.value || lsGet("gf-rep-area") || "All areas";
  if (sel.options.length !== list.length) sel.innerHTML = list.map(a => `<option${a === cur ? " selected" : ""}>${esc(a)}</option>`).join("");
  const area = sel.value, me = uid();
  const mine = S.orders.filter(o => o.rep_id === me && ACTIVE_JOB.includes(o.status))
    .sort((a, b) => String(a.pickup_date).localeCompare(String(b.pickup_date)) || Object.keys(SLOTS).indexOf(a.slot) - Object.keys(SLOTS).indexOf(b.slot));
  const open = S.orders.filter(o => o.status === "requested" && (area === "All areas" || o.area === area))
    .sort((a, b) => String(a.pickup_date).localeCompare(String(b.pickup_date)) || Object.keys(SLOTS).indexOf(a.slot) - Object.keys(SLOTS).indexOf(b.slot));
  const doneToday = S.orders.filter(o => o.status === "credited" && o.rep_id === me && sameDay(o.credited_at));
  $("#rep-kpis").innerHTML = [["Active jobs", mine.length], ["Open requests", S.orders.filter(o => o.status === "requested").length], ["Completed today", doneToday.length], ["Collected today", fKg(doneToday.reduce((s, o) => s + num(o.total_kg), 0))]]
    .map(([l, v]) => `<div class="kpi"><span class="label">${esc(l)}</span><b>${esc(v)}</b></div>`).join("");
  $("#rep-mine-count").textContent = mine.length ? `${mine.length} active` : "";
  $("#rep-mine").innerHTML = mine.length ? mine.map(o => repJobHTML(o, true)).join("") : `<div class="empty">No active jobs. Claim an open request to start.</div>`;
  $("#rep-open").innerHTML = open.length ? open.map(o => repJobHTML(o, false)).join("") : `<div class="empty">No open requests${area !== "All areas" ? " in " + esc(area) : ""} right now.</div>`;
}
const canPropose = o => ["assigned", "enroute"].includes(o.status) && !["pending", "accepted", "rejected"].includes(o.proposal_state);
function repProposalHTML(o, custName) {
  const who = esc(firstName(custName) || "The customer");
  if (proposalExpired(o)) return `<p class="note warn">${who} didn't answer your suggested time, so the original time stands: ${esc(fWhen(o.pickup_date, o.slot))}.</p>`;
  if (proposalPending(o)) return `<p class="note warn">Waiting for ${who} to answer: you suggested ${esc(fWhen(o.proposed_date, o.proposed_slot))}. If there's no answer by ${esc(fDate(o.pickup_date))}, the original time stands.</p>`;
  if (o.proposal_state === "accepted" && o.original_date) return `<p class="note ok">${who} accepted the new time. Booked originally for ${esc(fWhen(o.original_date, o.original_slot))}.</p>`;
  if (o.proposal_state === "rejected") return `<p class="note">${who} kept the original time. Collect then, or release the job for another rep.</p>`;
  return "";
}
function waLink(phone, text) { const p = String(phone || "").replace(/\D/g, ""); return p ? `https://wa.me/${p}?text=${encodeURIComponent(text)}` : ""; }
function repJobHTML(o, mine) {
  const p = S.people[o.customer_id] || {};
  const maps = "https://www.google.com/maps/search/?api=1&query=" + encodeURIComponent(`${o.address}, ${o.area}, Lagos`);
  const id = esc(o.id);
  let a = "";
  if (!mine) a = `<button class="btn sm" data-act="claim" data-id="${id}">Claim pickup</button>`;
  else {
    if (o.status === "assigned") a += `<button class="btn sm" data-act="enroute" data-id="${id}">I'm on my way</button>`;
    if (["assigned", "enroute", "weighed", "disputed"].includes(o.status)) a += `<button class="btn ${o.status === "enroute" || o.status === "disputed" ? "" : "ghost"} sm" data-act="weigh" data-id="${id}">${o.weigh_lines ? "Re-weigh" : "Log weights"}</button>`;
    if (o.status === "confirmed") a += `<button class="btn coin sm" data-act="complete" data-id="${id}">Complete and credit ${fG(o.total_g)}</button>`;
    if (canPropose(o)) a += `<button class="btn ghost sm" data-act="propose" data-id="${id}">Suggest a new time</button>`;
    if (["assigned", "enroute"].includes(o.status)) a += `<button class="btn ghost sm" data-act="fail" data-id="${id}">Couldn't collect</button><button class="btn ghost sm" data-act="release" data-id="${id}">Release</button>`;
  }
  const repFirst = firstName(S.me && S.me.name) || "your Growfica rep";
  const wa = mine ? waLink(p.phone, `Hello ${firstName(p.name) || "there"}, this is ${repFirst} from Growfica about your pickup ${o.ref} on ${fWhen(o.pickup_date, o.slot)}.`) : "";
  return `<div class="item">
    <div class="item-h"><div><div class="t">${esc(p.name || "Customer")} · ${esc(o.area)}</div><div class="meta"><span>${esc(o.ref)}</span><span>${esc(fDate(o.pickup_date))}, ${esc(SLOTS[o.slot] || "")}</span><span>${esc(p.kind || "")}</span></div></div>${statusChip(o.status)}</div>
    <div class="meta"><span>Expected: ${estLine(o)}</span></div>
    ${mine ? `<div class="meta" style="color:var(--ink)"><span>${esc(o.address)}</span></div><div class="meta"><span class="copy">${esc(showPhone(p.phone))} <button type="button" data-act="copy" data-v="${esc(showPhone(p.phone))}">Copy</button></span>${wa ? `<a href="${esc(wa)}" target="_blank" rel="noopener">WhatsApp customer</a>` : ""}<a href="${esc(maps)}" target="_blank" rel="noopener">Open in Google Maps</a></div>${o.notes ? `<div class="small muted">Note: ${esc(o.notes)}</div>` : ""}` : ""}
    ${mine ? repProposalHTML(o, p.name) : ""}
    ${o.weigh_lines ? ticketHTML(o) : ""}
    ${o.status === "weighed" ? `<p class="small" style="color:var(--warn)">Waiting for the customer to confirm the weight on their phone. Ask them to open Growfica now.</p>` : ""}
    ${o.status === "disputed" ? `<p class="small" style="color:var(--bad)">Customer disputed this weight${o.dispute_note ? ": " + esc(o.dispute_note) : ""}. Re-weigh with them present.</p>` : ""}
    <div class="btns">${a}</div>
  </div>`;
}
// Other pickups in the same area within the window, so the rep can batch a route.
function batchHints(o, from, to) {
  const by = {};
  S.orders.forEach(x => {
    if (x.id === o.id || x.area !== o.area || !["requested", "assigned", "enroute"].includes(x.status)) return;
    if (x.pickup_date < from || x.pickup_date > to) return;
    const b = by[x.pickup_date] = by[x.pickup_date] || { n: 0, mine: 0 };
    b.n++; if (x.rep_id === uid()) b.mine++;
  });
  return Object.keys(by).sort().map(d => ({ d, ...by[d] }));
}
function openPropose(o) {
  const base = o.original_date || o.pickup_date, days = num(S.settings.reschedule_days) || 7;
  const min = today(), max = addDays(base, days);
  const hints = batchHints(o, min, max);
  const cust = S.people[o.customer_id] || {};
  const body = `<p class="small muted">${esc(cust.name || "The customer")} booked <b>${esc(fWhen(o.pickup_date, o.slot))}</b>. You can suggest any time up to <b>${esc(fDate(max))}</b>. They choose whether to accept, and you can only suggest once.</p>
    ${hints.length ? `<div class="batch"><span class="small muted">Other pickups in ${esc(o.area)} in that window. Tap a day to use it:</span>${hints.map(h => `<button type="button" data-act="batch-date" data-d="${esc(h.d)}"><b>${esc(fDate(h.d))}</b>: ${h.n} other pickup${h.n === 1 ? "" : "s"}${h.mine ? ` (${h.mine} yours)` : ""}</button>`).join("")}</div>` : `<p class="small muted">No other pickups in ${esc(o.area)} in that window yet.</p>`}
    <div class="row2">
      <label class="field"><span>New date</span><input type="date" id="rs-date" min="${esc(min)}" max="${esc(max)}" value="${esc(hints[0] ? hints[0].d : (o.pickup_date < min ? min : o.pickup_date))}"></label>
      <label class="field"><span>Time window</span><select id="rs-slot">${Object.keys(SLOTS).map(s => `<option value="${s}"${s === o.slot ? " selected" : ""}>${SLOT_NAME[s]} · ${SLOTS[s]}</option>`).join("")}</select></label>
    </div>
    <label class="field"><span>Reason the customer sees</span><select id="rs-why">
      <option>I'm collecting several pickups in your area that day</option>
      <option>I'm not available at the time you booked</option>
      <option value="">Other (write it below)</option></select></label>
    <label class="field"><span>Add a note (optional)</span><input id="rs-note" maxlength="100" placeholder="e.g. I'll call before I come"></label>`;
  openSheet("Suggest a new pickup time", body, "Send to customer", () => {
    const why = $("#rs-why").value, note = $("#rs-note").value.trim();
    const text = why && note ? `${why}. ${note}` : (why || note);
    if (!text) throw new Error("Write the reason the customer will see.");
    return rpc("propose_reschedule", { p_id: o.id, p_date: $("#rs-date").value, p_slot: $("#rs-slot").value, p_note: text });
  }, { okMsg: "Sent. The customer will accept or keep their time." });
}

// ---------- admin ----------
let settingsDirty = false, settingsSig = "";
function walletOf(cid) {
  const bal = S.ledger.filter(l => l.customer_id === cid).reduce((s, l) => s + num(l.amount_g), 0);
  const reserved = S.payouts.filter(p => p.customer_id === cid && p.status === "pending").reduce((s, p) => s + num(p.amount_g), 0);
  return { bal, reserved };
}
function renderAdmin() {
  const all = S.orders, credited = all.filter(o => o.status === "credited");
  const issued = S.ledger.filter(l => l.kind === "pickup").reduce((s, l) => s + num(l.amount_g), 0);
  const sent = S.ledger.filter(l => l.kind === "adjustment" && num(l.amount_g) > 0);
  const sentG = sent.reduce((s, l) => s + num(l.amount_g), 0);
  const liab = S.ledger.reduce((s, l) => s + num(l.amount_g), 0);
  const paid = S.payouts.filter(p => p.status === "paid");
  const paidN = paid.reduce((s, p) => s + num(p.naira), 0), paidG = paid.reduce((s, p) => s + num(p.amount_g), 0);
  const mix = {}; S.materials.forEach(m => { mix[m.key] = { kg: 0, g: 0 }; });
  credited.forEach(o => { const L = o.weigh_lines || {}; Object.keys(L).forEach(k => { mix[k] = mix[k] || { kg: 0, g: 0 }; mix[k].kg += num(L[k].kg); mix[k].g += num(L[k].kg) * num(L[k].rate); }); });
  let tKg = 0, tG = 0, tVal = 0;
  const rows = Object.keys(mix).map(k => { const m = S.materials.find(x => x.key === k) || { name: k, offtake_ngn: 0 }; const val = mix[k].kg * num(m.offtake_ngn); tKg += mix[k].kg; tG += mix[k].g; tVal += val; return { name: m.name, kg: mix[k].kg, g: mix[k].g, val, margin: val - mix[k].g * rate() }; });
  const pending = S.payouts.filter(p => p.status === "pending");
  const pipe = [all.filter(o => o.status === "requested").length, all.filter(o => ["assigned", "enroute"].includes(o.status)).length, all.filter(o => ["weighed", "confirmed", "disputed"].includes(o.status)).length];
  $("#adm-kpis").innerHTML = [
    ["Collected", fKg(tKg), `${credited.length} credited pickups`],
    ["$G issued for pickups", fG(issued), fN(issued * rate())],
    ["$G sent by Growfica", fG(sentG), sent.length ? `${fN(sentG * rate())} · ${sent.length} send${sent.length === 1 ? "" : "s"}` : "Bonuses and thank-yous"],
    ["Paid out", fN(paidN), fG(paidG)],
    ["$G owed to customers", fN(liab * rate()), `${fG(liab)} wallet liability`, true],
    ["Est. gross margin", fN(tVal - tG * rate()), tVal ? `${Math.round((1 - (tG * rate()) / tVal) * 100)}% of offtake value` : "No credited kg yet"],
    ["Pipeline", pipe.join(" · "), "open · on the road · weighed"]
  ].map(([l, v, s, hl]) => `<div class="kpi${hl ? " hl" : ""}"><span class="label">${esc(l)}</span><b>${esc(v)}</b><small>${esc(s)}</small></div>`).join("");

  $("#adm-mix").innerHTML = `<table><thead><tr><th>Material</th><th class="n">kg</th><th class="n">$G paid</th><th class="n">Offtake value</th><th class="n">Margin</th></tr></thead><tbody>${rows.map(r => `<tr><td>${esc(r.name)}</td><td class="n">${r1(r.kg)}</td><td class="n">${Math.round(r.g).toLocaleString("en-NG")}</td><td class="n">${fN(r.val)}</td><td class="n">${fN(r.margin)}</td></tr>`).join("")}</tbody><tfoot><tr><td>Total</td><td class="n">${r1(tKg)}</td><td class="n">${Math.round(tG).toLocaleString("en-NG")}</td><td class="n">${fN(tVal)}</td><td class="n">${fN(tVal - tG * rate())}</td></tr></tfoot></table>`;

  $("#adm-pay-count").textContent = pending.length ? `${pending.length} waiting · ${fN(pending.reduce((s, p) => s + num(p.naira), 0))}` : "";
  $("#adm-payouts").innerHTML = pending.length ? pending.map(p => {
    const w = walletOf(p.customer_id); const covered = w.bal >= num(p.amount_g);
    const who = S.people[p.customer_id] || {};
    return `<div class="item"><div class="item-h"><div><div class="t mono">${fG(p.amount_g)} → ${fN(num(p.amount_g) * rate())}</div><div class="meta"><span>${esc(who.name || "Customer")}</span><span class="mono">${esc(showPhone(who.phone))}</span><span>${esc(fTime(p.requested_at))}</span></div></div>${covered ? `<span class="chip ok">Balance covers it</span>` : `<span class="chip bad">Exceeds balance</span>`}</div>
      <div class="meta" style="color:var(--ink)"><span>${esc(p.bank)}</span><span class="copy">${esc(p.acct_no)} <button type="button" data-act="copy" data-v="${esc(p.acct_no)}">Copy</button></span><span>${esc(p.acct_name)}</span></div>
      <div class="btns"><button class="btn sm" data-act="pay" data-id="${esc(p.id)}" ${covered ? "" : "disabled"}>Mark as paid</button><button class="btn danger sm" data-act="reject" data-id="${esc(p.id)}">Reject</button></div></div>`;
  }).join("") : `<div class="empty">No cash-out requests waiting.</div>`;

  const now = Date.now();
  const exc = all.filter(o => o.status === "disputed" || (o.status === "weighed" && now - new Date(o.weighed_at).getTime() > 6 * 3600e3) || (o.status === "confirmed" && now - new Date(o.confirmed_at).getTime() > 6 * 3600e3) || (["requested", "assigned", "enroute"].includes(o.status) && o.pickup_date < today()));
  $("#adm-exceptions").innerHTML = exc.length ? exc.map(o => {
    const who = (S.people[o.customer_id] || {}).name || "Customer";
    const why = o.status === "disputed" ? `Customer disputed the weight${o.dispute_note ? ": " + esc(o.dispute_note) : ""}` : o.status === "weighed" ? `Weighed ${esc(fTime(o.weighed_at))}, customer hasn't confirmed` : o.status === "confirmed" ? `Customer confirmed ${esc(fTime(o.confirmed_at))}, rep hasn't posted the credit` : o.status === "requested" ? "Pickup date passed and no rep claimed it" : `Pickup date passed and ${esc(o.rep_id ? personName(o.rep_id) : "the rep")} hasn't weighed it`;
    const btn = `<div class="btns">${["weighed", "disputed", "confirmed"].includes(o.status) ? `<button class="btn ghost sm" data-act="override" data-id="${esc(o.id)}">Credit with a note</button>` : ""}<button class="btn ghost sm" data-act="void" data-id="${esc(o.id)}">Close without credit</button></div>`;
    return `<div class="item"><div class="item-h"><div><div class="t">${esc(o.ref)} · ${esc(who)}</div><div class="meta"><span>${why}</span></div></div>${statusChip(o.status)}</div>${btn}</div>`;
  }).join("") : `<div class="empty">Nothing needs attention.</div>`;

  $("#adm-all-count").textContent = all.length ? `${all.length} total` : "";
  $("#adm-all").innerHTML = all.length ? `<table><thead><tr><th>Ref</th><th>Customer</th><th>Area</th><th>Date</th><th>Status</th><th>Rep</th><th class="n">kg</th><th class="n">$G</th></tr></thead><tbody>${all.map(o => `<tr><td class="mono">${esc(o.ref)}</td><td>${esc((S.people[o.customer_id] || {}).name || "")}</td><td>${esc(o.area)}</td><td>${esc(fDate(o.pickup_date))}${o.original_date ? ` <span class="chip" title="Moved from ${esc(fDate(o.original_date))}">moved</span>` : proposalPending(o) ? ` <span class="chip warn">new time asked</span>` : ""}</td><td>${statusChip(o.status)}</td><td>${esc(o.rep_id ? personName(o.rep_id) : "")}</td><td class="n">${o.total_kg != null ? r1(num(o.total_kg)) : ""}</td><td class="n">${o.total_g != null ? Math.round(o.total_g) : ""}</td></tr>`).join("")}</tbody></table>` : `<div class="empty">Pickups from every customer appear here as they're booked.</div>`;

  renderPeople();
  const sig = JSON.stringify([S.settings, S.materials]);
  if (!settingsDirty && sig !== settingsSig) { settingsSig = sig; fillSettings(); }
  renderPhotosAdmin();
  if ($("#adm-alerts-d").open && !S.alertSetup) loadAlertSetup();
}
function renderPeople() {
  const q = ($("#adm-people-q").value || "").toLowerCase().trim();
  const all = Object.values(S.people).sort((a, b) => (a.role === b.role ? String(a.name).localeCompare(String(b.name)) : a.role === "admin" ? -1 : b.role === "admin" ? 1 : a.role === "rep" ? -1 : 1));
  const list = all.filter(p => !q || [p.name, p.phone, showPhone(p.phone), p.area].join(" ").toLowerCase().includes(q)).slice(0, 60);
  $("#adm-people-count").textContent = `${all.length} people · ${all.filter(p => p.role === "rep").length} reps`;
  $("#adm-people").innerHTML = list.length ? list.map(p => {
    const w = walletOf(p.id);
    const ctl = p.id === uid() ? `<span class="chip brand">Admin (you)</span>` : p.role === "admin" ? `<span class="chip brand">Admin</span>` : `<label class="small inline-sel"><span class="muted">Role</span><select data-act="set-role" data-id="${esc(p.id)}"><option value="customer"${p.role === "customer" ? " selected" : ""}>Customer</option><option value="rep"${p.role === "rep" ? " selected" : ""}>Rep</option></select></label>`;
    const send = p.role === "customer" ? `<div class="btns"><button class="btn ghost sm" data-act="send-g" data-id="${esc(p.id)}">Send $G</button></div>` : "";
    return `<div class="item"><div class="item-h"><div><div class="t">${esc(p.name || "No name yet")}</div><div class="meta"><span class="mono">${esc(showPhone(p.phone))}</span><span>${esc(p.kind)}</span><span>${esc(p.area || "No address yet")}</span><span>Wallet ${fG(w.bal)}</span></div></div>${ctl}</div>${send}</div>`;
  }).join("") : `<div class="empty">${q ? "No one matches that search." : "No one has signed up yet."}</div>`;
}
function openSendG(p) {
  const cap = num(S.settings.max_send_g) || 500, w = walletOf(p.id);
  const body = `<p class="small muted">${esc(p.name || "Customer")} · wallet ${fG(w.bal)}. $G you send is Growfica's money: each 1 $G is ${fN(rate())} you owe the customer. Up to ${fG(cap)} per send.</p>
    <div class="row2">
      <label class="field"><span>Amount ($G)</span><input id="sg-amt" type="number" inputmode="numeric" min="1" max="${cap}" step="1" placeholder="20"></label>
      <div class="field"><span>Customer receives</span><div class="estimate"><b id="sg-ngn">₦0</b></div></div>
    </div>
    <label class="field"><span>Reason (the customer sees this)</span><input id="sg-note" maxlength="120" list="sg-reasons" placeholder="e.g. Thank you for accepting a later pickup"></label>
    <datalist id="sg-reasons"><option value="Thank you for accepting a later pickup"><option value="Welcome bonus"><option value="Referral reward"><option value="Correction to an earlier pickup"></datalist>`;
  openSheet(`Send $G to ${firstName(p.name) || "customer"}`, body, "Send $G", () => {
    const amt = Math.floor(num($("#sg-amt").value));
    return rpc("admin_send_g", { p_customer: p.id, p_amount: amt, p_note: $("#sg-note").value.trim() });
  }, { okMsg: "Sent. The customer has been notified.", onInput: () => { $("#sg-ngn").textContent = fN(Math.max(0, Math.floor(num($("#sg-amt").value))) * rate()); } });
}
function fillSettings() {
  const s = S.settings;
  $("#f-settings").innerHTML = `
    <div class="row2">
      <label class="field"><span>Naira per 1 $G</span><input id="s-rate" type="number" min="1" step="1" value="${esc(s.g_to_naira)}"></label>
      <label class="field"><span>Minimum pickup (kg)</span><input id="s-minkg" type="number" min="0" step="0.5" value="${esc(s.min_pickup_kg)}"></label>
    </div>
    <div class="row2">
      <label class="field"><span>Minimum cash-out ($G)</span><input id="s-minc" type="number" min="1" step="1" value="${esc(s.min_cashout_g)}"></label>
      <label class="field"><span>WhatsApp number</span><input id="s-wa" inputmode="tel" value="${esc(s.whatsapp)}"></label>
    </div>
    <div class="row2">
      <label class="field"><span>Most $G you can send at once</span><input id="s-maxsend" type="number" min="1" step="1" value="${esc(s.max_send_g ?? 500)}"></label>
      <label class="field"><span>Days a rep can move a pickup</span><input id="s-resched" type="number" min="1" max="14" step="1" value="${esc(s.reschedule_days ?? 7)}"></label>
    </div>
    <p class="small muted" id="s-minc-ngn"></p>
    <div class="label">Per material: customer earn rate and your selling price</div>
    <div class="tbl-wrap"><table><thead><tr><th>Material</th><th class="n">$G per kg</th><th class="n">Sells at ₦/kg</th><th class="n">Share</th><th>On</th></tr></thead><tbody>
      ${S.materials.map(m => `<tr><td>${esc(m.name)}</td><td class="n"><input data-mk="${esc(m.key)}" data-f="earn" type="number" min="0" step="1" value="${esc(m.earn_g)}" style="width:86px;text-align:right" aria-label="${esc(m.name)} $G per kg"></td><td class="n"><input data-mk="${esc(m.key)}" data-f="offtake" type="number" min="0" step="10" value="${esc(m.offtake_ngn)}" style="width:96px;text-align:right" aria-label="${esc(m.name)} selling price"></td><td class="n" data-share="${esc(m.key)}"></td><td><input data-mk="${esc(m.key)}" data-f="active" type="checkbox" ${m.active ? "checked" : ""} style="width:20px;min-height:20px" aria-label="Collect ${esc(m.name)}"></td></tr>`).join("")}
    </tbody></table></div>
    <p class="small muted">Share = what the customer earns as a percentage of your selling price. Move earn rates with scrap prices and keep the naira per $G fixed so balances keep their value.</p>
    <div class="label">Booking by count: customers count items, the site estimates kg</div>
    <div class="tbl-wrap"><table><thead><tr><th>Material</th><th>Customers count</th><th class="n">kg per item</th><th class="n">Measured so far</th></tr></thead><tbody>
      ${S.materials.map(m => { const cal = calibration(m.key); return `<tr><td>${esc(m.name)}</td><td><input data-mk="${esc(m.key)}" data-f="unit" maxlength="20" value="${esc(m.count_unit || "")}" placeholder="kg (no count)" style="width:130px" aria-label="What customers count for ${esc(m.name)}"></td><td class="n"><input data-mk="${esc(m.key)}" data-f="kpu" type="number" min="0" step="0.001" value="${esc(m.kg_per_unit ?? "")}" style="width:90px;text-align:right" aria-label="Average kg per item for ${esc(m.name)}"></td><td class="n">${cal ? `${(cal.kg / cal.n).toFixed(3)} kg<br><span class="muted">${cal.pickups} pickup${cal.pickups === 1 ? "" : "s"}</span>` : `<span class="muted">–</span>`}</td></tr>`; }).join("")}
    </tbody></table></div>
    <p class="small muted">Leave "Customers count" blank to book that material in kg. "Measured so far" is the real average weight per item from weighed pickups; copy it into "kg per item" once you have a few pickups.</p>
    <label class="field"><span>Local governments we collect in (comma separated)</span><textarea id="s-areas">${esc((s.areas || []).join(", "))}</textarea></label>
    <div class="btns"><button class="btn" type="submit">Save settings</button><button class="btn ghost" type="button" data-act="reset-settings">Discard changes</button></div>`;
  updateShare();
}
function calibration(key) {
  let kg = 0, n = 0, pickups = 0;
  S.orders.forEach(o => {
    const c = num((o.est_counts || {})[key]), w = o.weigh_lines && o.weigh_lines[key] ? num(o.weigh_lines[key].kg) : 0;
    if (o.status === "credited" && c > 0 && w > 0) { kg += w; n += c; pickups++; }
  });
  return n > 0 ? { kg, n, pickups } : null;
}
function updateShare() {
  const rt = num($("#s-rate") && $("#s-rate").value) || rate();
  S.materials.forEach(m => {
    const e = num(document.querySelector(`[data-mk="${m.key}"][data-f="earn"]`)?.value), o = num(document.querySelector(`[data-mk="${m.key}"][data-f="offtake"]`)?.value);
    const cell = document.querySelector(`[data-share="${m.key}"]`); if (cell) cell.textContent = o ? Math.round(e * rt / o * 100) + "%" : "–";
  });
  const mc = $("#s-minc"); if (mc) $("#s-minc-ngn").textContent = `Minimum cash-out = ${fN(num(mc.value) * rt)}. Send limit = ${fN(num($("#s-maxsend").value) * rt)}.`;
}

// ----- alerts on WhatsApp and Telegram -----
async function loadAlertSetup() {
  const r = await rpc("get_alert_setup");
  if (r.error) { $("#adm-alerts").innerHTML = `<p class="note warn">${esc(errMsg(r.error))}</p>`; return; }
  S.alertSetup = r.data; renderAlerts();
}
function renderAlerts() {
  const a = S.alertSetup; if (!a) { $("#adm-alerts").innerHTML = `<p class="small muted">Loading…</p>`; return; }
  const ev = new Set(a.events || []);
  $("#adm-alerts").innerHTML = `<form id="f-alerts" novalidate>
    <p class="small muted">Get a message the moment something needs you. Use WhatsApp, Telegram or both. Alerts carry the pickup reference, first name, area, date and weight, never phone numbers or addresses.</p>
    <h3>WhatsApp</h3>
    <ol class="steps-ol">
      <li>Open <a href="https://www.callmebot.com/blog/free-api-whatsapp-messages/" target="_blank" rel="noopener">CallMeBot's free WhatsApp setup</a> on your phone. Save their number and send it “I allow callmebot to send me messages”.</li>
      <li>Paste the API key it replies with below, with your WhatsApp number.</li>
    </ol>
    <p class="small muted">CallMeBot is a free personal service run by someone else, and it is sometimes full. If it doesn't reply, use Telegram.</p>
    <div class="row2">
      <label class="field"><span>Your WhatsApp number</span><input id="al-wa" inputmode="tel" value="${esc(a.wa_phone || "")}" placeholder="0803 000 0000"></label>
      <label class="field"><span>CallMeBot API key</span><input id="al-key" autocomplete="off" placeholder="${a.wa_key_set ? "Saved. Type to replace" : "e.g. 123456"}"></label>
    </div>
    <h3>Telegram</h3>
    <ol class="steps-ol">
      <li>In Telegram, open <b>@BotFather</b>, send <b>/newbot</b> and follow the steps.</li>
      <li>Paste the token it gives you below and tap Save.</li>
      <li>Open your new bot, tap Start and send it any message. Then tap “Find my chat”.</li>
    </ol>
    <label class="field"><span>Bot token</span><input id="al-tok" autocomplete="off" placeholder="${a.tg_token_set ? "Saved (" + esc(a.tg_token_hint) + "). Type to replace" : "123456789:AA…"}"></label>
    <div class="btns"><button class="btn ghost sm" type="button" data-act="tg-find" ${a.tg_token_set ? "" : "disabled"}>Find my chat</button><span class="small ${a.tg_chat ? "" : "muted"}" id="tg-status">${a.tg_chat ? "Connected to " + esc(a.tg_name || "chat " + a.tg_chat) : "Not connected yet"}</span></div>
    <h3>Alert me about</h3>
    <div class="checks">${ALERT_TYPES.map(([k, l]) => `<label class="check"><input type="checkbox" data-ev="${k}" ${ev.has(k) ? "checked" : ""}><span>${l}</span></label>`).join("")}</div>
    <div class="btns"><button class="btn" type="submit">Save alert settings</button><button class="btn ghost" type="button" data-act="alert-test">Send a test alert</button></div>
    <div class="result" id="alert-result" hidden></div>
  </form>`;
}
function showAlertResult(html) { const el = $("#alert-result"); if (!el) return; el.hidden = !html; el.innerHTML = html; }
async function telegramFind(btn) {
  btn.disabled = true; $("#tg-status").textContent = "Looking…";
  try {
    const r = await rpc("telegram_lookup"); if (r.error) throw r.error;
    for (let i = 0; i < 6; i++) {
      await sleep(i ? 2000 : 2500);
      const x = await rpc("telegram_lookup_result", { p_id: r.data }); if (x.error) throw x.error;
      const d = x.data || {};
      if (d.pending) continue;
      if (d.error) { $("#tg-status").textContent = "Telegram says: " + d.error; return; }
      if (!d.found) { $("#tg-status").textContent = "No message found. Open your bot, tap Start, send it a message, then try again."; return; }
      $("#tg-status").textContent = "Connected to " + d.name; S.alertSetup = null; toast("Telegram connected"); loadAlertSetup(); return;
    }
    $("#tg-status").textContent = "Telegram didn't answer in time. Try again.";
  } catch (e) { $("#tg-status").textContent = errMsg(e); }
  finally { if (btn.isConnected) btn.disabled = false; }
}
async function alertTest(btn) {
  btn.disabled = true; showAlertResult("Sending…");
  try {
    const r = await rpc("test_alert"); if (r.error) throw r.error;
    const ids = r.data || {};
    for (let i = 0; i < 8; i++) {
      await sleep(i ? 2000 : 3000);
      const x = await rpc("alert_check", { p_ids: ids }); if (x.error) throw x.error;
      const d = x.data || {};
      const pend = Object.keys(d).some(k => d[k].pending);
      const line = (k, label) => {
        if (!d[k]) return "";
        if (d[k].pending) return `<div>${label}: sending…</div>`;
        let ok = d[k].status >= 200 && d[k].status < 300, txt = d[k].text || d[k].error || "";
        if (k === "tg") { try { const j = JSON.parse(txt); ok = !!j.ok; txt = j.ok ? "" : (j.description || txt); } catch (e) {} }
        if (k === "wa" && /invalid|error|not|wrong/i.test(txt) && !/queued|sent/i.test(txt)) ok = false;
        return `<div>${label}: ${ok ? "<b>sent</b>. Check your phone." : "<b>failed</b>. " + esc(txt || ("HTTP " + d[k].status))}</div>`;
      };
      showAlertResult(line("wa", "WhatsApp") + line("tg", "Telegram"));
      if (!pend) return;
    }
  } catch (e) { showAlertResult(esc(errMsg(e))); }
  finally { if (btn.isConnected) btn.disabled = false; }
}

// ----- website photos -----
let photosSig = "";
function renderPhotosAdmin() {
  const sig = JSON.stringify(S.photos);
  if (sig === photosSig && $("#adm-photos").children.length) return; photosSig = sig;
  $("#adm-photos").innerHTML = `<p class="small muted">Photos appear on growfica.com straight away. Use your own photos of real pickups, and ask people before you post their faces. Large photos are shrunk on your phone before upload.</p>
    <div class="photo-grid">${PHOTO_SLOTS.map(([slot, label, hint]) => {
      const p = S.photos[slot];
      return `<div class="ph-slot"><b>${esc(label)}</b>
        <div class="thumb">${p ? `<img src="${esc(photoUrl(p.path))}" alt="">` : esc(hint || "Empty")}</div>
        ${p ? `<input type="text" data-cap="${slot}" maxlength="120" value="${esc(p.caption)}" placeholder="${slot.startsWith("g") ? "Caption" : "Describe the photo"}" aria-label="Caption for ${esc(label)}">` : ""}
        <div class="btns"><label class="btn ghost sm">${p ? "Replace" : "Add photo"}<input type="file" accept="image/*" data-ph-upload="${slot}"></label>
        ${p ? `<button class="btn ghost sm" type="button" data-act="ph-caption" data-slot="${slot}">Save</button><button class="btn danger sm" type="button" data-act="ph-remove" data-slot="${slot}">Remove</button>` : ""}</div></div>`;
    }).join("")}</div>`;
}
async function shrinkImage(file, maxSide) {
  let src;
  try { src = await createImageBitmap(file, { imageOrientation: "from-image" }); }
  catch (e) { src = await new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = rej; i.src = URL.createObjectURL(file); }); }
  const w = src.width, h = src.height, k = Math.min(1, maxSide / Math.max(w, h));
  const c = document.createElement("canvas"); c.width = Math.round(w * k); c.height = Math.round(h * k);
  c.getContext("2d").drawImage(src, 0, 0, c.width, c.height);
  return await new Promise(res => c.toBlob(res, "image/jpeg", 0.82));
}
async function uploadPhoto(input) {
  const slot = input.dataset.phUpload, file = input.files && input.files[0]; if (!file) return;
  if (!/^image\//.test(file.type)) return toast("Choose a photo file.", true);
  const old = S.photos[slot];
  const cap = (document.querySelector(`[data-cap="${slot}"]`) || {}).value || (old && old.caption) || "";
  toast("Uploading…");
  try {
    const blob = await shrinkImage(file, slot === "founder" ? 700 : 1600);
    if (!blob) throw new Error("Couldn't read that photo. Try another one.");
    const path = `site/${slot}-${Date.now().toString(36)}.jpg`;
    const up = await S.sb.storage.from("site-photos").upload(path, blob, { contentType: "image/jpeg", cacheControl: "31536000", upsert: false });
    if (up.error) throw up.error;
    const r = await rpc("save_site_photo", { p_slot: slot, p_path: path, p_caption: cap }); if (r.error) throw r.error;
    if (old && old.path !== path) await S.sb.storage.from("site-photos").remove([old.path]);
    toast("Photo is live on the website"); photosSig = ""; await refresh();
  } catch (e) { console.warn(e); toast(errMsg(e), true); }
  finally { input.value = ""; }
}

// ---------- notifications ----------
function renderBell() {
  const n = S.notes.filter(x => !x.read_at).length, b = $("#bell-n");
  b.hidden = !n; b.textContent = n > 9 ? "9+" : String(n);
  $("#btn-bell").setAttribute("aria-label", n ? `Notifications, ${n} unread` : "Notifications");
}
function openNotes() {
  $("#sheet").innerHTML = `<div class="card-h"><h2 id="sheet-t">Notifications</h2><button class="linkbtn" type="button" data-act="close-sheet">Close</button></div>
    ${pushRowHTML()}
    <div class="nt-list">${S.notes.length ? S.notes.map(n => `<button type="button" class="nt${n.read_at ? "" : " unread"}" data-act="note-go" data-link="${esc(n.link || "")}"><div><b>${esc(n.title)}</b><span>${esc(n.body)}</span><small>${esc(ago(n.created_at))}</small></div></button>`).join("")
      : `<div class="empty">No messages yet. We'll tell you here when a rep takes your pickup, when it's weighed and when $G lands in your wallet.</div>`}</div>`;
  sheetSubmit = null; $("#scrim").hidden = false;
  const unread = S.notes.filter(n => !n.read_at);
  if (unread.length) {
    const max = Math.max(...unread.map(n => Number(n.id)));
    rpc("mark_notifications_read", { p_upto: max }).then(r => { if (!r.error) { const t = new Date().toISOString(); S.notes.forEach(n => { if (!n.read_at && Number(n.id) <= max) n.read_at = t; }); renderBell(); } });
  }
}

// ---------- phone alerts (web push) ----------
const pushSupported = () => "serviceWorker" in navigator && "PushManager" in window && "Notification" in window && !!CFG.vapidPublicKey;
const isIOS = () => /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
const standalone = () => (window.matchMedia && window.matchMedia("(display-mode: standalone)").matches) || navigator.standalone === true;
let swReg = null;
function keyBytes(b64) { const s = b64.replace(/-/g, "+").replace(/_/g, "/"); const bin = atob(s + "===".slice((s.length + 3) % 4)); return Uint8Array.from(bin, c => c.charCodeAt(0)); }
async function initPush() {
  if (!("serviceWorker" in navigator)) { S.push.checked = true; return; }
  try { swReg = await navigator.serviceWorker.register("/sw.js"); } catch (e) { console.warn("Service worker not registered", e); S.push.checked = true; return; }
  if (pushSupported()) { try { S.push.sub = await swReg.pushManager.getSubscription(); } catch (e) { console.warn(e); } }
  S.push.checked = true;
  await syncPushSub();
  render();
}
// Keep the server's copy pointed at whoever is logged in on this device.
async function syncPushSub() {
  if (!S.push.sub || !uid() || !S.sb || !("Notification" in window) || Notification.permission !== "granted") return;
  const j = S.push.sub.toJSON();
  try { await rpc("save_push_sub", { p_endpoint: j.endpoint, p_p256dh: j.keys.p256dh, p_auth: j.keys.auth }); } catch (e) { console.warn(e); }
}
async function enablePush(btn) {
  if (!pushSupported()) return toast("This browser can't show Growfica alerts.", true);
  if (btn) btn.disabled = true;
  try {
    const perm = await Notification.requestPermission();
    if (perm !== "granted") { toast("Alerts are blocked. Allow notifications for growfica.com in your browser settings, then try again.", true); return; }
    const reg = swReg || await Promise.race([navigator.serviceWorker.ready, sleep(8000).then(() => null)]);
    if (!reg) throw new Error("Alerts couldn't start on this browser. Reload the page and try again.");
    let sub = await reg.pushManager.getSubscription();
    if (!sub) sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: keyBytes(CFG.vapidPublicKey) });
    const j = sub.toJSON();
    const r = await rpc("save_push_sub", { p_endpoint: j.endpoint, p_p256dh: j.keys.p256dh, p_auth: j.keys.auth });
    if (r.error) throw r.error;
    S.push.sub = sub; toast("Phone alerts are on for this device");
  } catch (e) { console.warn(e); toast(errMsg(e), true); }
  finally { if (btn && btn.isConnected) btn.disabled = false; render(); if (!$("#scrim").hidden && $("#sheet-t") && $("#sheet-t").textContent === "Notifications") openNotes(); }
}
async function disablePush(silent) {
  const sub = S.push.sub; if (!sub) return;
  try { if (S.sb && uid()) await rpc("delete_push_sub", { p_endpoint: sub.endpoint }); } catch (e) { console.warn(e); }
  try { await sub.unsubscribe(); } catch (e) { console.warn(e); }
  S.push.sub = null; if (!silent) { toast("Phone alerts are off for this device"); render(); }
}
function pushRowHTML() {
  if (pushSupported()) {
    if (S.push.sub && Notification.permission === "granted") return `<div class="note ok">Phone alerts are on for this device. <button class="linkbtn" type="button" data-act="push-off">Turn off</button></div>`;
    if (Notification.permission === "denied") return `<div class="note warn">Phone alerts are blocked. Allow notifications for growfica.com in your browser settings.</div>`;
    return `<div class="btns"><button class="btn sm" type="button" data-act="push-on">Turn on phone alerts</button></div>`;
  }
  if (isIOS() && !standalone()) return `<div class="note">For phone alerts on iPhone: tap Share, choose <b>Add to Home Screen</b>, then open Growfica from your home screen.</div>`;
  return "";
}
function renderPushCards() {
  const signed = !!uid(), v = effectiveView();
  const slots = [$("#push-card"), ...$$("[data-push-slot]")];
  let html = "";
  const later = num(lsGet("gf-push-later"));
  if (signed && S.push.checked && Date.now() - later > 7 * 864e5) {
    const staff = isStaff();
    if (pushSupported() && !S.push.sub && Notification.permission === "default") {
      html = `<div><b>Get phone alerts</b><p class="small muted">${staff ? "Know the moment a pickup is booked or a customer answers, even when Growfica is closed." : "Know when your rep is on the way, when your weight is ready to confirm and when $G lands in your wallet."}</p></div>
        <div class="btns"><button class="btn sm" type="button" data-act="push-on">Turn on phone alerts</button><button class="btn ghost sm" type="button" data-act="push-later">Not now</button></div>`;
    } else if (!pushSupported() && isIOS() && !standalone()) {
      html = `<div><b>Get phone alerts on iPhone</b><p class="small muted">Tap Share, choose Add to Home Screen, then open Growfica from your home screen and turn alerts on.</p></div>
        <div class="btns"><button class="btn ghost sm" type="button" data-act="push-later">Got it</button></div>`;
    }
  }
  slots.forEach(el => {
    const view = el.closest(".view"); const mine = view && view.id === "v-" + v;
    el.hidden = !(html && mine); if (html && mine) el.innerHTML = html;
  });
}

// ---------- sheet ----------
let sheetSubmit = null, sheetOk = "";
function openSheet(title, body, submitLabel, onSubmit, opts = {}) {
  $("#sheet").innerHTML = `<div class="card-h"><h2 id="sheet-t">${esc(title)}</h2><button class="linkbtn" type="button" data-act="close-sheet">Close</button></div><form id="sheet-f" novalidate>${body}<div class="btns"><button class="btn ${opts.cls || ""}" type="submit">${esc(submitLabel)}</button><button class="btn ghost" type="button" data-act="close-sheet">Cancel</button></div></form>`;
  sheetSubmit = onSubmit; sheetOk = opts.okMsg || "Saved"; $("#scrim").hidden = false;
  const f = $("#sheet-f input, #sheet-f textarea, #sheet-f select"); if (f && window.matchMedia("(pointer: fine)").matches) setTimeout(() => f.focus(), 30);
  if (opts.onInput) { $("#sheet-f").addEventListener("input", opts.onInput); opts.onInput(); }
}
function closeSheet() { $("#scrim").hidden = true; $("#sheet").innerHTML = ""; sheetSubmit = null; }
const findOrder = id => S.orders.find(o => o.id === id) || S.myOrders.find(o => o.id === id);
function setTab(t) {
  $("#tab-up").setAttribute("aria-selected", String(t === "up")); $("#tab-in").setAttribute("aria-selected", String(t === "in"));
  $("#f-up").hidden = t !== "up"; $("#f-in").hidden = t !== "in";
  $("#auth-t").textContent = t === "in" ? "Log in to Growfica" : "Create your Growfica account";
  capShow();
}
function goSection(id) {
  const go = () => { const el = document.getElementById(id); if (el) el.scrollIntoView({ behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth", block: "start" }); };
  if (effectiveView() !== "home") { history.pushState(null, "", "#home"); routeFromHash(); render(); setTimeout(go, 30); } else go();
}

// ---------- events ----------
document.addEventListener("click", async e => {
  const tabLink = e.target.closest("[data-tab]"); if (tabLink) setTab(tabLink.dataset.tab);
  const sc = e.target.closest("a[data-scroll]"); if (sc) { e.preventDefault(); return goSection(sc.getAttribute("href").slice(1)); }
  const b = e.target.closest("[data-act]"); if (!b || b.tagName === "SELECT") return;
  const a = b.dataset.act, id = b.dataset.id;
  if (a === "close-sheet") return closeSheet();
  if (a === "copy") { const v = b.dataset.v; try { await navigator.clipboard.writeText(v); toast("Copied " + v); } catch (err) { toast(v); } return; }
  if (a === "edit-profile") { const d = $("#profile-d"); d.open = true; d.scrollIntoView({ behavior: "smooth", block: "center" }); return; }
  if (a === "reset-settings") { settingsDirty = false; settingsSig = ""; renderAdmin(); return; }
  if (a === "lb-period") { S.lbPeriod = b.dataset.p === "all" ? "all" : "month"; lsSet("gf-lb", S.lbPeriod); renderBoards(); return; }
  if (a === "note-go") { closeSheet(); const l = b.dataset.link || ""; const h = l.includes("#") ? l.slice(l.indexOf("#")) : ""; if (h && h !== location.hash) location.hash = h; return; }
  if (a === "push-on") return enablePush(b);
  if (a === "push-off") { await disablePush(); if (!$("#scrim").hidden) openNotes(); return; }
  if (a === "push-later") { lsSet("gf-push-later", String(Date.now())); renderPushCards(); return; }
  if (a === "batch-date") { const d = $("#rs-date"); if (d) d.value = b.dataset.d; return; }
  if (!S.sb) return;
  if (a === "cancel-order") return act(b, () => rpc("cancel_pickup", { p_id: id }), "Pickup cancelled");
  if (a === "confirm") return act(b, () => rpc("confirm_weight", { p_id: id }), "Weight confirmed. Your rep will post the credit.");
  if (a === "respond") { const ok = b.dataset.ok === "1"; return act(b, () => rpc("respond_reschedule", { p_id: id, p_accept: ok }), ok ? "New time accepted" : "You kept your original time"); }
  if (a === "dispute") return openSheet("What's wrong with the weight?", `<label class="field"><span>Tell us briefly</span><textarea id="d-note" maxlength="200" placeholder="e.g. I had 3 bags of bottles, not 2"></textarea></label>`, "Send to Growfica", () => rpc("dispute_weight", { p_id: id, p_note: $("#d-note").value.trim() }), { cls: "danger", okMsg: "Sent. Your rep and Growfica have been told." });
  if (a === "cancel-payout") return act(b, () => rpc("cancel_cashout", { p_id: id }), "Cash-out request cancelled");
  if (a === "claim") return act(b, () => rpc("claim_pickup", { p_id: id }), "Pickup claimed. It's in My jobs.");
  if (a === "enroute") return act(b, () => rpc("set_enroute", { p_id: id }), "The customer can see you're on the way");
  if (a === "release") return act(b, () => rpc("release_pickup", { p_id: id }), "Released back to open requests");
  if (a === "propose") { const o = findOrder(id); if (o) openPropose(o); return; }
  if (a === "fail") return openSheet("Couldn't collect", `<label class="field"><span>What happened?</span><select id="f-why"><option>No one at the address</option><option>Customer not reachable by phone</option><option>Material not sorted or contaminated</option><option>Below minimum weight</option><option>Couldn't find the address</option><option>Other</option></select></label><label class="field"><span>Details (optional)</span><input id="f-det" maxlength="160"></label>`, "Mark not collected", () => rpc("fail_pickup", { p_id: id, p_note: $("#f-why").value + ($("#f-det").value.trim() ? ": " + $("#f-det").value.trim() : "") }), { cls: "danger" });
  if (a === "weigh") {
    const o = findOrder(id); if (!o) return;
    const prev = o.weigh_lines || {}, est = o.est || {};
    const body = `<p class="small muted">${esc((S.people[o.customer_id] || {}).name || "Customer")} · ${esc(o.ref)}. Weigh each sorted material with the customer watching, then enter the scale reading.</p>
      <div class="mat-rows">${mats().map(m => `<label class="mat" for="w-${esc(m.key)}"><div><strong>${esc(m.name)}</strong><span class="rate">${esc(m.earn_g)} $G per kg</span>${num(est[m.key]) ? `<small>${num((o.est_counts || {})[m.key]) > 0 ? "Customer counted " + estPart(o, m.key) : "Customer expected " + fKg(est[m.key])}</small>` : ""}</div><input id="w-${esc(m.key)}" data-k="${esc(m.key)}" type="number" inputmode="decimal" min="0" step="0.1" placeholder="0.0" value="${prev[m.key] && num(prev[m.key].kg) ? esc(prev[m.key].kg) : ""}"></label>`).join("")}</div>
      <div class="estimate" id="w-est"></div>`;
    const calc = () => { let kg = 0, g = 0; $$("#sheet-f .mat input").forEach(i => { const v = Math.max(0, r1(num(i.value))); const m = S.materials.find(x => x.key === i.dataset.k); kg += v; g += v * num(m && m.earn_g); }); return { kg: r1(kg), g: Math.round(g) }; };
    return openSheet("Log scale weights", body, "Send to customer to confirm", () => {
      const kg = {}; $$("#sheet-f .mat input").forEach(i => { const v = r1(num(i.value)); if (v > 0) kg[i.dataset.k] = v; });
      return rpc("log_weights", { p_id: id, p_kg: kg });
    }, { okMsg: "Sent. The customer can confirm it on their phone now.", onInput: () => { const t = calc(); $("#w-est").innerHTML = `<span>Total</span><b>${fKg(t.kg)} · ${fG(t.g)} (${fN(t.g * rate())})</b>`; } });
  }
  if (a === "complete") { const o = findOrder(id); return act(b, () => rpc("complete_pickup", { p_id: id }), o ? `${fG(o.total_g)} credited` : "Credited"); }
  if (a === "override") {
    const o = findOrder(id); if (!o) return;
    return openSheet("Credit without customer confirmation", `<p class="small muted">${esc(o.ref)} · ${fKg(o.total_kg)} · ${fG(o.total_g)}. This posts the credit on your authority and records your reason.</p><label class="field"><span>Reason</span><textarea id="o-note" maxlength="200" placeholder="e.g. Called the customer, who agreed the weight by phone"></textarea></label>`, `Credit ${fG(o.total_g)}`, () => rpc("admin_credit", { p_id: id, p_note: $("#o-note").value.trim() }));
  }
  if (a === "void") {
    const o = findOrder(id); if (!o) return;
    return openSheet("Close without credit", `<p class="small muted">${esc(o.ref)}${o.total_g != null ? " · " + fKg(o.total_kg) + " · " + fG(o.total_g) : ""}. This marks the pickup as not collected. No $G is paid and it can't be reopened.</p><label class="field"><span>Reason</span><textarea id="v-note" maxlength="160" placeholder="e.g. Test booking, or the customer asked us to cancel"></textarea></label>`, "Close pickup", () => { const n = $("#v-note").value.trim(); if (!n) throw new Error("Add a reason so the record is complete."); return rpc("fail_pickup", { p_id: id, p_note: "Closed by Growfica: " + n }); }, { cls: "danger" });
  }
  if (a === "pay") {
    const p = S.payouts.find(x => x.id === id); if (!p) return;
    const naira = num(p.amount_g) * rate();
    return openSheet("Mark cash-out as paid", `<p>Send <b class="mono">${fN(naira)}</b> to <b>${esc(p.acct_name)}</b>, ${esc(p.bank)} <span class="mono">${esc(p.acct_no)}</span>, then record the transfer reference.</p><label class="field"><span>Transfer reference</span><input id="p-ref" maxlength="60" placeholder="Bank or Paystack reference"></label>`, `I've sent ${fN(naira)}`, () => rpc("mark_paid", { p_id: id, p_ref: $("#p-ref").value.trim() }), { okMsg: "Marked as paid. The customer has been told." });
  }
  if (a === "reject") return openSheet("Reject cash-out", `<label class="field"><span>Reason the customer will see</span><input id="r-note" maxlength="140" placeholder="e.g. Account name doesn't match"></label>`, "Reject request", () => rpc("reject_cashout", { p_id: id, p_note: $("#r-note").value.trim() }), { cls: "danger" });
  if (a === "send-g") { const p = S.people[id]; if (p) openSendG(p); return; }
  if (a === "tg-find") return telegramFind(b);
  if (a === "alert-test") return alertTest(b);
  if (a === "ph-caption") { const slot = b.dataset.slot; const v = (document.querySelector(`[data-cap="${slot}"]`) || {}).value || ""; return act(b, () => rpc("save_site_caption", { p_slot: slot, p_caption: v }), "Caption saved"); }
  if (a === "ph-remove") {
    const slot = b.dataset.slot, p = S.photos[slot]; if (!p) return;
    return openSheet("Remove this photo?", `<p class="small muted">It disappears from growfica.com straight away.</p>`, "Remove photo", async () => {
      const r = await rpc("remove_site_photo", { p_slot: slot }); if (r.error) return r;
      await S.sb.storage.from("site-photos").remove([p.path]); photosSig = ""; return r;
    }, { cls: "danger", okMsg: "Photo removed" });
  }
});

document.addEventListener("change", e => {
  const t = e.target;
  if (t.dataset && t.dataset.act === "set-role") {
    const prev = t.value === "rep" ? "customer" : "rep";
    act(null, () => rpc("set_role", { p_user: t.dataset.id, p_role: t.value }), t.value === "rep" ? "Rep access turned on" : "Rep access turned off").then(ok => { if (!ok) t.value = prev; });
  }
  if (t.dataset && t.dataset.phUpload) uploadPhoto(t);
  if (t.id === "rep-area") { lsSet("gf-rep-area", t.value); renderRep(); }
});
document.addEventListener("input", e => {
  const t = e.target;
  if (t.closest("#book-mats")) updateEstimate();
  if (t.id === "c-amt") updateCashNgn();
  if (t.closest("#f-settings")) { settingsDirty = true; updateShare(); }
  if (t.id === "adm-people-q") renderPeople();
});
$("#scrim").addEventListener("click", e => { if (e.target.id === "scrim") closeSheet(); });
document.addEventListener("keydown", e => { if (e.key === "Escape" && !$("#scrim").hidden) closeSheet(); });
$("#tab-up").addEventListener("click", () => setTab("up"));
$("#tab-in").addEventListener("click", () => setTab("in"));
$("#btn-bell").addEventListener("click", openNotes);
$("#adm-alerts-d").addEventListener("toggle", e => { if (e.target.open) loadAlertSetup(); });
$("#btn-out").addEventListener("click", async () => { await disablePush(true); if (S.sb) await S.sb.auth.signOut(); location.hash = "#home"; });

document.addEventListener("submit", async e => {
  e.preventDefault();
  const f = e.target, btn = f.querySelector('[type="submit"]');
  if (f.id === "sheet-f") {
    if (!sheetSubmit) return;
    btn.disabled = true;
    try { const r = await sheetSubmit(); if (r && r.error) throw r.error; const msg = sheetOk; closeSheet(); toast(msg); await refresh(); }
    catch (err) { toast(errMsg(err), true); }
    finally { if (btn.isConnected) btn.disabled = false; }
    return;
  }
  if (!S.sb) return toast("This site isn't connected to its database yet.", true);
  if (f.id === "f-up") {
    const name = $("#up-name").value.trim(), phone = normPhone($("#up-phone").value), pin = $("#up-pin").value, pin2 = $("#up-pin2").value;
    if (!name) return toast("Add your name.", true);
    if (!phone) return toast("Enter a Nigerian mobile number, e.g. 0803 000 0000.", true);
    if (!/^\d{6}$/.test(pin)) return toast("Your PIN must be 6 digits.", true);
    if (WEAK_PINS.has(pin)) return toast("Choose a PIN that's harder to guess.", true);
    if (pin !== pin2) return toast("The two PINs don't match.", true);
    const ct = capToken("up");
    if (ct === null) { capShow(); return toast("Wait for the security check below to finish, then try again.", true); }
    btn.disabled = true;
    try {
      const { data, error } = await S.sb.auth.signUp({ email: phoneEmail(phone), password: pin, options: { data: { phone, name }, captchaToken: ct } });
      if (error) { toast(/already|registered|exists/i.test(error.message) ? "This number already has an account. Log in instead." : errMsg(error), true); if (/already|registered|exists/i.test(error.message)) setTab("in"); return; }
      if (!data.session) { toast("Your account was created but can't sign in yet. Please message Growfica on WhatsApp.", true); console.warn("Supabase returned no session: turn off 'Confirm email' in Authentication settings."); return; }
      f.reset(); location.hash = "#recycle";
    } finally { btn.disabled = false; capReset("up"); }
    return;
  }
  if (f.id === "f-in") {
    const phone = normPhone($("#in-phone").value), pin = $("#in-pin").value;
    if (!phone) return toast("Enter the phone number you signed up with.", true);
    if (!/^\d{6}$/.test(pin)) return toast("Your PIN is 6 digits.", true);
    const ct = capToken("in");
    if (ct === null) { capShow(); return toast("Wait for the security check below to finish, then try again.", true); }
    btn.disabled = true;
    try {
      const { error } = await S.sb.auth.signInWithPassword({ email: phoneEmail(phone), password: pin, options: { captchaToken: ct } });
      if (error) return toast(/invalid login|credentials/i.test(error.message) ? "Wrong phone number or PIN." : errMsg(error), true);
      f.reset(); location.hash = "#recycle";
    } finally { btn.disabled = false; capReset("in"); }
    return;
  }
  if (f.id === "f-profile-new" || f.id === "f-profile") {
    const id = f.id === "f-profile" ? "pe" : "pn";
    const ok = await act(btn, () => rpc("save_profile", { p_name: $(`#${id}-name`).value.trim(), p_kind: $(`#${id}-kind`).value, p_area: $(`#${id}-area`).value, p_address: $(`#${id}-addr`).value.trim(), p_on_leaderboard: $(`#${id}-lb`).checked }), "Pickup details saved");
    if (ok) profileSig = "";
    return;
  }
  if (f.id === "f-book") {
    const est = {}, counts = {};
    $$("#book-mats input").forEach(i => {
      const v = Math.max(0, num(i.value)); if (!(v > 0)) return;
      if (i.dataset.mode === "count") counts[i.dataset.k] = Math.floor(v); else est[i.dataset.k] = v;
    });
    const ok = await act(btn, () => rpc("book_pickup", { p_date: $("#b-date").value, p_slot: $("#b-slot").value, p_est: est, p_notes: $("#b-notes").value.trim(), p_counts: counts }), "Pickup requested. We'll tell you when a rep takes it.");
    if (ok) { $$("#book-mats input").forEach(i => { i.value = ""; }); $("#b-notes").value = ""; updateEstimate(); }
    return;
  }
  if (f.id === "f-cash") {
    const ok = await act(btn, () => rpc("request_cashout", { p_amount: Math.floor(num($("#c-amt").value)), p_bank: $("#c-bank").value, p_acct: $("#c-acct").value.replace(/\D/g, ""), p_name: $("#c-name").value.trim() }), "Cash-out requested");
    if (ok) { $("#c-amt").value = ""; updateCashNgn(); }
    return;
  }
  if (f.id === "f-alerts") {
    const events = $$("#f-alerts [data-ev]").filter(i => i.checked).map(i => i.dataset.ev);
    const key = $("#al-key").value.trim(), tok = $("#al-tok").value.trim();
    btn.disabled = true;
    try {
      const r = await rpc("save_alert_setup", { p_wa_phone: $("#al-wa").value.trim(), p_wa_apikey: key || null, p_tg_token: tok || null, p_tg_chat: null, p_events: events });
      if (r.error) throw r.error;
      S.alertSetup = r.data; renderAlerts(); toast("Alert settings saved");
    } catch (err) { toast(errMsg(err), true); }
    finally { if (btn.isConnected) btn.disabled = false; }
    return;
  }
  if (f.id === "f-settings") {
    const areaList = $("#s-areas").value.split(",").map(s => s.trim()).filter(Boolean);
    btn.disabled = true;
    try {
      const r = await rpc("save_settings", { p_g_to_naira: Math.max(1, num($("#s-rate").value)), p_min_pickup_kg: Math.max(0, num($("#s-minkg").value)), p_min_cashout_g: Math.max(1, Math.floor(num($("#s-minc").value))), p_areas: areaList, p_whatsapp: $("#s-wa").value,
        p_max_send_g: Math.max(1, Math.floor(num($("#s-maxsend").value))), p_reschedule_days: Math.min(14, Math.max(1, Math.floor(num($("#s-resched").value)))) });
      if (r.error) throw r.error;
      for (const m of S.materials) {
        const g = f2 => document.querySelector(`[data-mk="${m.key}"][data-f="${f2}"]`);
        const earn = Math.max(0, num(g("earn").value)), off = Math.max(0, num(g("offtake").value)), on = g("active").checked;
        const unit = g("unit").value.trim().toLowerCase(), kpu = g("kpu").value === "" ? null : num(g("kpu").value);
        const unitChanged = unit !== (m.count_unit || "") || (unit && kpu !== (m.kg_per_unit == null ? null : num(m.kg_per_unit)));
        if (earn !== num(m.earn_g) || off !== num(m.offtake_ngn) || on !== !!m.active || unitChanged) {
          const x = await rpc("save_material", { p_key: m.key, p_name: m.name, p_hint: m.hint, p_earn_g: earn, p_offtake_ngn: off, p_active: on, p_sort: m.sort, p_count_unit: unit, p_kg_per_unit: unit ? kpu : null });
          if (x.error) throw x.error;
        }
      }
      settingsDirty = false; settingsSig = ""; toast("Settings saved"); await refresh();
    } catch (err) { toast(errMsg(err), true); }
    finally { btn.disabled = false; }
  }
});

window.addEventListener("hashchange", () => {
  const id = location.hash.slice(1);
  routeFromHash(); render(); capShow();
  if (id && !VIEWS.includes(id) && document.getElementById(id)) { document.getElementById(id).scrollIntoView(); return; }
  window.scrollTo(0, 0);
});
document.addEventListener("visibilitychange", () => { if (document.visibilityState === "visible" && uid()) refresh(); });

// ---------- boot ----------
async function boot() {
  $("#c-bank").innerHTML = BANKS.map(b => `<option>${esc(b)}</option>`).join("");
  $("#b-date").min = today(); $("#b-date").value = today();
  routeFromHash();
  S.lbPeriod = lsGet("gf-lb") === "all" ? "all" : "month";
  render();
  const startId = location.hash.slice(1);
  if (startId && !VIEWS.includes(startId) && document.getElementById(startId)) setTimeout(() => document.getElementById(startId).scrollIntoView(), 50);
  if (!CFG.supabaseUrl || !CFG.supabaseAnonKey || !/^[^@\s]+@[^@\s]+$/.test(String(CFG.authEmail || ""))) { $("#setup").hidden = false; return; }
  if (!window.supabase || !window.supabase.createClient) { showOffline("Couldn't load Growfica. Check your connection and reload the page."); return; }
  S.sb = window.supabase.createClient(CFG.supabaseUrl, CFG.supabaseAnonKey, { auth: { persistSession: true, autoRefreshToken: true } });
  const { data } = await S.sb.auth.getSession();
  S.session = data.session;
  await refresh();
  initPush();
  S.sb.auth.onAuthStateChange((_event, session) => {
    const before = S.session && S.session.user ? S.session.user.id : null;
    S.session = session;
    const after = session && session.user ? session.user.id : null;
    if (before !== after) { S.loaded = false; S.me = null; S.notes = []; S.lastNoteId = null; S.alertSetup = null; profileSig = ""; $("#f-profile-new").dataset.built = ""; refresh().then(syncPushSub); }
  });
  setInterval(() => { if (document.visibilityState === "visible" && uid()) refresh(); }, 30000);
}
boot();
})();
