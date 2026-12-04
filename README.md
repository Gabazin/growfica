# Growfica

Doorstep recycling pickup for Lagos, Nigeria. Households book a free pickup on their phone. A rep comes to the gate and weighs the bottles, cans and scrap on a digital scale, and the customer confirms the scale ticket on their phone. The money goes to their bank account.

This repository is the full app behind [growfica.com](https://growfica.com): the public website, the customer wallet, the rep and admin tools, the database and the phone-alert service.

## What it does

**Customers**
- Sign up with a phone number and a 6-digit PIN. There's no app to download.
- Book a pickup by counting bottles or estimating kilos, then pick a date and a time window.
- Follow the pickup live (requested, rep assigned, on the way, weighed, credited).
- Confirm or dispute each scale ticket before anything is paid.
- Earn Growfica dollars ($G) at a fixed naira value and cash out to any Nigerian bank.
- Get phone alerts (web push) and appear on an opt-in leaderboard.

**Reps**
- See open requests by local government area, then claim, set off and weigh.
- Log weights on site. The server applies the day's rates, so the rep only sends kilos.
- Suggest one new pickup time, up to a set number of days later, to batch pickups in an area. The customer accepts or keeps their time.

**Admins**
- Send cash-outs and record transfer references. Handle disputes and overdue pickups.
- Set rates per material, minimum pickup, minimum cash-out and the areas served.
- See material mix, margin against offtake prices, and the $G owed to customers.
- Send $G bonuses (capped, with a reason the customer sees).
- Upload website photos and get new-order alerts on WhatsApp or Telegram.

## How it's built

- **Website and app:** one static page (`site/`). Plain HTML, CSS and JavaScript, no build step. It talks to Supabase with the publishable key only.
- **Database:** Supabase Postgres (`supabase/migrations/`). Every table has row-level security, and the browser can't write to any table directly. Each change goes through a `security definer` function that checks who is calling and what they're allowed to do.
- **Phone alerts:** a Supabase Edge Function (`supabase/functions/push/`) with a Web Push sender built on WebCrypto alone, with no dependencies (RFC 8291 payload encryption and RFC 8292 VAPID). The database calls it through `pg_net` whenever a notification is created.
- **Admin alerts:** `pg_net` calls to Telegram and to the CallMeBot WhatsApp relay. These alerts never include customer phone numbers or addresses.

```
site/
  index.html, styles.css, app.js   the website and app
  config.example.js                copy to config.js and fill in
  sw.js, manifest.webmanifest      phone alerts and Add to Home Screen
  _headers                         security and cache headers (Netlify format)
  icons/, email/                   app icons and the email logo
supabase/
  migrations/001-004               run in order on a new project
  functions/push/                  web push edge function
  tests/v7_db_tests.sql            database tests (everything rolls back)
```

## Run your own copy

1. **Create a Supabase project.**
2. **Set up the database.** Open the SQL editor and run the files in `supabase/migrations/` in order, 001 to 004. Before you run 003, replace `YOUR-PROJECT-REF` with your project ref.
3. **Configure Auth** (Authentication → Providers → Email):
   - Turn off "Confirm email". Accounts are phone + PIN, stored as plus-addresses of one inbox you control.
   - Set the minimum password length to 6. Optionally, turn on Cloudflare Turnstile under Attack Protection and put the secret key there.
4. **Deploy the push function:**
   ```
   supabase functions deploy push --no-verify-jwt
   ```
   The function checks its own shared secret, which the database generated in migration 003. Open the function URL once in a browser. It creates the VAPID key pair inside your database and shows you the public key.
5. **Configure the site.** Copy `site/config.example.js` to `site/config.js` and fill in your project URL, publishable key, the auth inbox, the Turnstile site key (optional) and the VAPID public key. `config.js` is git-ignored.
6. **Deploy `site/`** to any static host. On Netlify you can drag the folder onto the Deploys page.
7. **Make yourself an admin.** Sign up through the site, then run:
   ```sql
   update public.profiles set role = 'admin' where phone = '234XXXXXXXXXX';
   ```
   Admins can turn other people into reps from the Admin page.
8. **Make it yours.** Replace the Growfica name, contact details, founder section and figures in `site/index.html`. Set your WhatsApp number and rates in Admin → Rates and settings.

## Tests

`supabase/tests/v7_db_tests.sql` runs 56 checks against a real database: rescheduling rules, notifications per event, alert queuing, $G send limits, who can read what, the push allowlist and photo permissions. Paste it into the SQL editor and run it. It always finishes with an error that starts `GFTEST` and lists each check as `{"t": name, "ok": true/false, "v": value}`. That error is deliberate: it rolls back everything the test created.

## Security

- The browser only ever has the publishable key. The secret key is used only inside the push function.
- Secrets live in a `private` schema that the API can't reach. These are the VAPID private key, the push hook secret, and the WhatsApp and Telegram keys.
- Money moves only through the ledger. Every $G movement is one row, cash-outs are checked against the wallet balance, and a customer must confirm a weight before it's credited. An admin can credit without confirmation only with a recorded reason.

If you find a security problem, please email hello@growfica.com instead of opening a public issue.

## Licence

The code is licensed under the [GNU Affero General Public License v3.0](LICENSE). If you run a modified version as a service, you must publish your changes under the same licence.

The Growfica name and logo, and the text describing Growfica and its founder, are not covered by that licence. Please replace them in your own copy.
