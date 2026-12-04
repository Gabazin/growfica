// Growfica website settings.
// Copy this file to config.js and fill in your own values. config.js is not committed.
window.GROWFICA_CONFIG = {
  // Supabase: Project Settings -> API. Use the project URL and the PUBLISHABLE (anon) key only.
  // Never put the secret / service_role key here: everything in this file is sent to every visitor.
  supabaseUrl: "https://YOUR-PROJECT-REF.supabase.co",
  supabaseAnonKey: "sb_publishable_YOUR_KEY",
  // Accounts are stored as plus-addresses of this inbox (customers only ever use phone + PIN),
  // e.g. accounts+p2348030000000@example.com. Use an inbox you control.
  authEmail: "accounts@example.com",
  // Optional sign-in check (Cloudflare Turnstile). Public SITE key only; the secret key goes in Supabase Auth.
  // Leave empty to run without the check.
  turnstileSiteKey: "",
  // Phone alerts (web push). Public VAPID key only. The push edge function prints it the first time you
  // open its URL in a browser; the private key never leaves the database.
  vapidPublicKey: ""
};
