-- =====================================================================
-- Growfica migration v7 (18 Nov 2026): rescheduling, $G sends from Growfica,
-- notifications (in-app + phone push), admin alerts (WhatsApp relay + Telegram),
-- website photos. Safe to re-run.
-- Secrets (VAPID keys, push hook secret, alert keys) live in private.config and
-- are written outside this file, so they never sit in migration history.
-- =====================================================================

create extension if not exists pg_net;

-- ---------- private settings (not reachable through the website API) ----------
create schema if not exists private;
revoke all on schema private from public, anon, authenticated;
create table if not exists private.config (
  key        text primary key,
  value      text not null default '',
  updated_at timestamptz not null default now()
);
revoke all on private.config from public, anon, authenticated;

create or replace function private.put(p_key text, p_value text) returns void
language sql security definer set search_path = public as $$
  insert into private.config (key, value, updated_at) values (p_key, coalesce(p_value, ''), now())
  on conflict (key) do update set value = excluded.value, updated_at = now()
$$;
create or replace function private.get(p_key text) returns text
language sql stable security definer set search_path = public as $$
  select value from private.config where key = p_key
$$;
revoke all on function private.put(text, text) from public, anon, authenticated;
revoke all on function private.get(text) from public, anon, authenticated;

-- ---------- new settings ----------
alter table public.settings add column if not exists max_send_g int not null default 500 check (max_send_g > 0);
alter table public.settings add column if not exists reschedule_days int not null default 7 check (reschedule_days between 1 and 14);

-- ---------- rescheduling columns ----------
alter table public.orders add column if not exists original_date date;
alter table public.orders add column if not exists original_slot text;
alter table public.orders add column if not exists proposed_date date;
alter table public.orders add column if not exists proposed_slot text check (proposed_slot is null or proposed_slot in ('morning','afternoon','evening'));
alter table public.orders add column if not exists proposal_note text;
alter table public.orders add column if not exists proposed_by uuid references public.profiles(id);
alter table public.orders add column if not exists proposed_at timestamptz;
alter table public.orders add column if not exists proposal_state text check (proposal_state is null or proposal_state in ('pending','accepted','rejected','withdrawn'));
alter table public.orders add column if not exists proposal_decided_at timestamptz;

-- ---------- text helpers ----------
create or replace function public.slot_text(p_slot text) returns text
language sql immutable set search_path = public as $$
  select case p_slot when 'morning' then 'morning (8am–12pm)' when 'afternoon' then 'afternoon (12–4pm)'
                     when 'evening' then 'evening (4–7pm)' else coalesce(p_slot, '') end
$$;
create or replace function public.when_text(p_date date, p_slot text) returns text
language sql immutable set search_path = public as $$
  select to_char(p_date, 'Dy FMDD Mon') || ', ' || public.slot_text(p_slot)
$$;
create or replace function public.naira_text(p numeric) returns text
language sql immutable set search_path = public as $$
  select '₦' || to_char(round(coalesce(p, 0)), 'FM999,999,999,990')
$$;
create or replace function public.short_name(p text, p_fallback text default 'Customer') returns text
language sql immutable set search_path = public as $$
  select case when coalesce(trim(p), '') = '' then p_fallback
    else split_part(regexp_replace(trim(p), '\s+', ' ', 'g'), ' ', 1)
         || coalesce(' ' || upper(left(nullif(split_part(regexp_replace(trim(p), '\s+', ' ', 'g'), ' ', 2), ''), 1)) || '.', '') end
$$;
create or replace function public.est_text(o public.orders) returns text
language sql stable security definer set search_path = public as $$
  select coalesce(string_agg(
           case when coalesce(o.est_counts, '{}'::jsonb) ? m.key then (o.est_counts->>m.key) || ' ' || m.name
                else m.name || ' ' || (o.est->>m.key) || ' kg' end, ', ' order by m.sort), 'no estimate')
    from public.materials m where coalesce(o.est, '{}'::jsonb) ? m.key
$$;

-- ---------- rescheduling ----------
-- The rep on the job proposes one new time, up to settings.reschedule_days after the customer's date.
create or replace function public.propose_reschedule(p_id uuid, p_date date, p_slot text, p_note text)
returns public.orders language plpgsql security definer set search_path = public as $$
declare r public.orders; s public.settings; base date; v_role text := public.my_role();
begin
  if coalesce(v_role, '') not in ('rep','admin') then raise exception 'Only Growfica reps can propose a new time.'; end if;
  select * into r from public.orders where id = p_id for update;
  if not found then raise exception 'Pickup not found.'; end if;
  if r.rep_id is distinct from auth.uid() and v_role <> 'admin' then raise exception 'Only the rep on this pickup can propose a new time.'; end if;
  if r.status not in ('assigned','enroute') then raise exception 'You can only propose a new time before the pickup is weighed.'; end if;
  if r.proposal_state in ('pending','accepted','rejected') then raise exception 'A new time has already been proposed for this pickup.'; end if;
  select * into s from public.settings where id = 1;
  base := coalesce(r.original_date, r.pickup_date);
  if p_date is null or p_date < public.lagos_today() then raise exception 'Pick today or a later date.'; end if;
  if p_date > base + s.reschedule_days then
    raise exception 'You can move a pickup up to % days after the date the customer chose (latest %).', s.reschedule_days, to_char(base + s.reschedule_days, 'Dy FMDD Mon');
  end if;
  if coalesce(p_slot, '') not in ('morning','afternoon','evening') then raise exception 'Choose a time window.'; end if;
  if p_date = r.pickup_date and p_slot = r.slot then raise exception 'That is the time already booked.'; end if;
  if coalesce(trim(p_note), '') = '' then raise exception 'Tell the customer why, for example that you are collecting several pickups in their area that day.'; end if;
  update public.orders
     set proposed_date = p_date, proposed_slot = p_slot, proposal_note = left(trim(p_note), 160),
         proposed_by = auth.uid(), proposed_at = now(), proposal_state = 'pending', proposal_decided_at = null
   where id = p_id returning * into r;
  return r;
end $$;

-- The customer accepts or keeps the original time. No answer by the original date = the original time stands.
create or replace function public.respond_reschedule(p_id uuid, p_accept boolean)
returns public.orders language plpgsql security definer set search_path = public as $$
declare r public.orders;
begin
  select * into r from public.orders where id = p_id and customer_id = auth.uid() for update;
  if not found then raise exception 'Pickup not found.'; end if;
  if r.proposal_state is distinct from 'pending' or r.status not in ('assigned','enroute') then
    raise exception 'There is no new time waiting for your answer on this pickup.';
  end if;
  if public.lagos_today() > r.pickup_date then raise exception 'This proposal has expired, so your original time stands.'; end if;
  if coalesce(p_accept, false) then
    if r.proposed_date < public.lagos_today() then raise exception 'The proposed date has passed, so your original time stands.'; end if;
    update public.orders
       set original_date = coalesce(original_date, pickup_date), original_slot = coalesce(original_slot, slot),
           pickup_date = proposed_date, slot = proposed_slot, proposal_state = 'accepted', proposal_decided_at = now()
     where id = p_id returning * into r;
  else
    update public.orders set proposal_state = 'rejected', proposal_decided_at = now() where id = p_id returning * into r;
  end if;
  return r;
end $$;

-- Releasing a job withdraws a proposal that is still waiting for an answer.
create or replace function public.release_pickup(p_id uuid)
returns public.orders language plpgsql security definer set search_path = public as $$
declare r public.orders;
begin
  update public.orders
     set status = 'requested', rep_id = null, assigned_at = null, enroute_at = null,
         proposal_state = case when proposal_state = 'pending' then 'withdrawn' else proposal_state end,
         proposal_decided_at = case when proposal_state = 'pending' then now() else proposal_decided_at end
   where id = p_id and status in ('assigned','enroute') and (rep_id = auth.uid() or public.is_admin())
  returning * into r;
  if not found then raise exception 'You can only release pickups assigned to you.'; end if;
  return r;
end $$;

-- ---------- $G sent by Growfica (bonuses, thank-yous, goodwill) ----------
create or replace function public.admin_send_g(p_customer uuid, p_amount int, p_note text)
returns public.ledger language plpgsql security definer set search_path = public as $$
declare s public.settings; p public.profiles; r public.ledger;
begin
  if not public.is_admin() then raise exception 'Admins only.'; end if;
  if p_customer = auth.uid() then raise exception 'You can''t send $G to your own account.'; end if;
  select * into p from public.profiles where id = p_customer for update;
  if not found then raise exception 'Customer not found.'; end if;
  if p.role <> 'customer' then raise exception '$G can only be sent to customer accounts.'; end if;
  select * into s from public.settings where id = 1;
  if p_amount is null or p_amount <= 0 then raise exception 'Enter a whole number of $G above zero.'; end if;
  if p_amount > s.max_send_g then
    raise exception 'You can send up to % $G (%) at a time. Change the limit in Rates and settings.', s.max_send_g, public.naira_text(s.max_send_g * s.g_to_naira);
  end if;
  if coalesce(trim(p_note), '') = '' then raise exception 'Add a reason. The customer sees it in their wallet history.'; end if;
  insert into public.ledger (customer_id, kind, amount_g, note, created_by)
  values (p_customer, 'adjustment', p_amount, 'From Growfica: ' || left(trim(p_note), 120), auth.uid())
  returning * into r;
  return r;
end $$;

drop function if exists public.save_settings(numeric, numeric, int, text[], text);
create or replace function public.save_settings(p_g_to_naira numeric, p_min_pickup_kg numeric, p_min_cashout_g int, p_areas text[], p_whatsapp text,
                                                p_max_send_g int default null, p_reschedule_days int default null)
returns public.settings language plpgsql security definer set search_path = public as $$
declare r public.settings;
begin
  if not public.is_admin() then raise exception 'Admins only.'; end if;
  if p_max_send_g is not null and p_max_send_g <= 0 then raise exception 'The send limit must be above zero.'; end if;
  if p_reschedule_days is not null and (p_reschedule_days < 1 or p_reschedule_days > 14) then raise exception 'Reps can move a pickup by 1 to 14 days.'; end if;
  update public.settings
     set g_to_naira = p_g_to_naira, min_pickup_kg = p_min_pickup_kg, min_cashout_g = p_min_cashout_g,
         areas = coalesce(nullif(p_areas, '{}'), areas), whatsapp = coalesce(nullif(regexp_replace(coalesce(p_whatsapp, ''), '\D', '', 'g'), ''), whatsapp),
         max_send_g = coalesce(p_max_send_g, max_send_g), reschedule_days = coalesce(p_reschedule_days, reschedule_days),
         updated_at = now()
   where id = 1 returning * into r;
  return r;
end $$;

-- ---------- notifications ----------
create table if not exists public.notifications (
  id         bigint generated always as identity primary key,
  user_id    uuid not null references public.profiles(id) on delete cascade,
  kind       text not null,
  title      text not null,
  body       text not null default '',
  order_id   uuid references public.orders(id) on delete set null,
  link       text not null default '',
  created_at timestamptz not null default now(),
  read_at    timestamptz
);
create index if not exists notifications_user_idx on public.notifications(user_id, created_at desc);
create index if not exists notifications_order_idx on public.notifications(order_id);

create table if not exists public.push_subs (
  id         bigint generated always as identity primary key,
  user_id    uuid not null references public.profiles(id) on delete cascade,
  endpoint   text not null unique,
  p256dh     text not null,
  auth       text not null,
  created_at timestamptz not null default now()
);
create index if not exists push_subs_user_idx on public.push_subs(user_id);

create or replace function public.notify_user(p_user uuid, p_kind text, p_title text, p_body text, p_order uuid default null, p_link text default '')
returns void language plpgsql security definer set search_path = public as $$
begin
  if p_user is null then return; end if;
  insert into public.notifications (user_id, kind, title, body, order_id, link)
  values (p_user, p_kind, left(p_title, 120), left(coalesce(p_body, ''), 400), p_order, coalesce(p_link, ''));
end $$;

create or replace function public.notify_role(p_roles text[], p_kind text, p_title text, p_body text, p_order uuid default null, p_skip uuid default null)
returns void language plpgsql security definer set search_path = public as $$
declare a record;
begin
  for a in select id, role from public.profiles where role = any(p_roles) and id is distinct from p_skip loop
    perform public.notify_user(a.id, p_kind, p_title, p_body, p_order, case when a.role = 'admin' then '/#admin' else '/#rep' end);
  end loop;
end $$;

create or replace function public.mark_notifications_read(p_upto bigint default null)
returns int language plpgsql security definer set search_path = public as $$
declare n int;
begin
  if auth.uid() is null then raise exception 'Please log in first.'; end if;
  update public.notifications set read_at = now()
   where user_id = auth.uid() and read_at is null and (p_upto is null or id <= p_upto);
  get diagnostics n = row_count;
  return n;
end $$;

-- Phone alerts: browsers give us an endpoint on their own push service. Only those services are accepted.
create or replace function public.push_host_ok(p_endpoint text) returns boolean
language sql immutable set search_path = public as $$
  select coalesce(p_endpoint, '') ~ '^https://(fcm\.googleapis\.com|android\.googleapis\.com|updates\.push\.services\.mozilla\.com|push\.services\.mozilla\.com|web\.push\.apple\.com|[a-z0-9-]+\.notify\.windows\.com)/'
     and length(p_endpoint) <= 1000
$$;

create or replace function public.save_push_sub(p_endpoint text, p_p256dh text, p_auth text)
returns boolean language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null then raise exception 'Please log in first.'; end if;
  if not public.push_host_ok(p_endpoint) then raise exception 'This browser''s alert service isn''t supported.'; end if;
  if coalesce(p_p256dh, '') !~ '^[A-Za-z0-9_-]{80,100}={0,2}$' or coalesce(p_auth, '') !~ '^[A-Za-z0-9_-]{16,30}={0,2}$' then
    raise exception 'The alert details from this browser don''t look right. Try again.';
  end if;
  insert into public.push_subs (user_id, endpoint, p256dh, auth) values (auth.uid(), p_endpoint, rtrim(p_p256dh, '='), rtrim(p_auth, '='))
  on conflict (endpoint) do update set user_id = excluded.user_id, p256dh = excluded.p256dh, auth = excluded.auth, created_at = now();
  -- keep the 5 most recent devices per person
  delete from public.push_subs where user_id = auth.uid()
     and id not in (select id from public.push_subs where user_id = auth.uid() order by created_at desc limit 5);
  return true;
end $$;

create or replace function public.delete_push_sub(p_endpoint text)
returns boolean language plpgsql security definer set search_path = public as $$
begin
  delete from public.push_subs where endpoint = p_endpoint and user_id = auth.uid();
  return found;
end $$;

-- Called only by the "push" edge function (secret key).
create or replace function public.push_config() returns json
language sql stable security definer set search_path = public as $$
  select json_build_object(
    'hook_secret',   max(value) filter (where key = 'push_hook_secret'),
    'vapid_public',  max(value) filter (where key = 'vapid_public'),
    'vapid_private', max(value) filter (where key = 'vapid_private'),
    'subject',       coalesce(max(value) filter (where key = 'vapid_subject'), 'mailto:hello@growfica.com'))
  from private.config
$$;
create or replace function public.push_gone(p_endpoints text[]) returns int
language plpgsql security definer set search_path = public as $$
declare n int;
begin
  delete from public.push_subs where endpoint = any(coalesce(p_endpoints, '{}'));
  get diagnostics n = row_count;
  return n;
end $$;

-- Each new notification goes to the person's phones (if they turned alerts on). Never blocks the action.
create or replace function public.tg_notification_push() returns trigger
language plpgsql security definer set search_path = public as $$
declare subs jsonb; v_secret text := private.get('push_hook_secret'); v_url text := private.get('push_url');
begin
  if coalesce(v_secret, '') = '' or coalesce(v_url, '') = '' then return new; end if;
  select jsonb_agg(jsonb_build_object('endpoint', endpoint, 'p256dh', p256dh, 'auth', auth)) into subs
    from public.push_subs where user_id = new.user_id;
  if subs is null then return new; end if;
  perform net.http_post(
    url := v_url,
    body := jsonb_build_object('title', new.title, 'body', new.body, 'link', coalesce(nullif(new.link, ''), '/'),
                               'tag', coalesce(new.order_id::text, new.kind), 'subs', subs),
    headers := jsonb_build_object('Content-Type', 'application/json', 'x-growfica-hook', v_secret),
    timeout_milliseconds := 15000);
  return new;
exception when others then
  raise warning 'Growfica push not queued: %', sqlerrm;
  return new;
end $$;
drop trigger if exists notifications_push on public.notifications;
create trigger notifications_push after insert on public.notifications
  for each row execute function public.tg_notification_push();

-- ---------- admin alerts: WhatsApp (CallMeBot free relay) and Telegram ----------
create or replace function public.alert_on(p_event text) returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce((select p_event = any(string_to_array(value, ',')) from private.config where key = 'alert_events'),
                  p_event in ('order','cashout','dispute'))
$$;

-- Returns the request ids so a test can check what came back.
create or replace function public.send_admin_alert(p_text text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare v_phone text := private.get('wa_phone'); v_key text := private.get('wa_apikey');
        v_tok text := private.get('tg_token'); v_chat text := private.get('tg_chat'); ids jsonb := '{}'::jsonb;
begin
  if coalesce(v_phone, '') <> '' and coalesce(v_key, '') <> '' then
    ids := ids || jsonb_build_object('wa', net.http_get(
      url := 'https://api.callmebot.com/whatsapp.php',
      params := jsonb_build_object('phone', v_phone, 'text', left(p_text, 900), 'apikey', v_key),
      timeout_milliseconds := 20000));
  end if;
  if coalesce(v_tok, '') <> '' and coalesce(v_chat, '') <> '' then
    ids := ids || jsonb_build_object('tg', net.http_post(
      url := 'https://api.telegram.org/bot' || v_tok || '/sendMessage',
      body := jsonb_build_object('chat_id', v_chat, 'text', left(p_text, 3500), 'disable_web_page_preview', true),
      timeout_milliseconds := 15000));
  end if;
  return ids;
exception when others then
  raise warning 'Growfica alert not queued: %', sqlerrm;
  return ids;
end $$;

create or replace function public.get_alert_setup() returns json
language plpgsql stable security definer set search_path = public as $$
declare c jsonb;
begin
  if not public.is_admin() then raise exception 'Admins only.'; end if;
  select coalesce(jsonb_object_agg(key, value), '{}'::jsonb) into c from private.config
   where key in ('wa_phone','wa_apikey','tg_token','tg_chat','tg_name','alert_events');
  return json_build_object(
    'wa_phone', coalesce(c->>'wa_phone', ''),
    'wa_key_set', coalesce(c->>'wa_apikey', '') <> '',
    'tg_token_set', coalesce(c->>'tg_token', '') <> '',
    'tg_token_hint', case when coalesce(c->>'tg_token', '') <> '' then '…' || right(c->>'tg_token', 4) else '' end,
    'tg_chat', coalesce(c->>'tg_chat', ''),
    'tg_name', coalesce(c->>'tg_name', ''),
    'events', case when c ? 'alert_events' then to_json(string_to_array(c->>'alert_events', ',')) else '["order","cashout","dispute"]'::json end);
end $$;

-- null = keep as is, '' = clear.
create or replace function public.save_alert_setup(p_wa_phone text default null, p_wa_apikey text default null,
                                                   p_tg_token text default null, p_tg_chat text default null, p_events text[] default null)
returns json language plpgsql security definer set search_path = public as $$
declare v text; e text;
begin
  if not public.is_admin() then raise exception 'Admins only.'; end if;
  if p_wa_phone is not null then
    v := regexp_replace(p_wa_phone, '\D', '', 'g');
    if v ~ '^0[789][01]\d{8}$' then v := '234' || substr(v, 2); end if;
    if v <> '' and v !~ '^\d{10,15}$' then raise exception 'Enter the WhatsApp number with country code, e.g. 2348012345678.'; end if;
    perform private.put('wa_phone', case when v = '' then '' else '+' || v end);
  end if;
  if p_wa_apikey is not null then
    v := trim(p_wa_apikey);
    if v !~ '^[A-Za-z0-9]{0,40}$' then raise exception 'The WhatsApp API key is the short code CallMeBot sent you (letters and numbers only).'; end if;
    perform private.put('wa_apikey', v);
  end if;
  if p_tg_token is not null then
    v := trim(p_tg_token);
    if v <> '' and v !~ '^\d{5,15}:[A-Za-z0-9_-]{20,80}$' then raise exception 'That doesn''t look like a Telegram bot token. Copy the whole token from BotFather.'; end if;
    perform private.put('tg_token', v);
  end if;
  if p_tg_chat is not null then
    v := trim(p_tg_chat);
    if v <> '' and v !~ '^-?\d{1,20}$' then raise exception 'The Telegram chat id is a number.'; end if;
    perform private.put('tg_chat', v);
    if v = '' then perform private.put('tg_name', ''); end if;
  end if;
  if p_events is not null then
    foreach e in array p_events loop
      if e not in ('order','cashout','dispute','cancel') then raise exception 'Unknown alert type %.', e; end if;
    end loop;
    perform private.put('alert_events', array_to_string(p_events, ','));
  end if;
  return public.get_alert_setup();
end $$;

create or replace function public.test_alert() returns json
language plpgsql security definer set search_path = public as $$
declare ids jsonb;
begin
  if not public.is_admin() then raise exception 'Admins only.'; end if;
  ids := public.send_admin_alert('✅ Growfica test alert. If you can read this, new-pickup alerts will reach you here. ('
                                 || to_char(now() at time zone 'Africa/Lagos', 'FMDD Mon, HH24:MI') || ')');
  if ids = '{}'::jsonb then raise exception 'Add your WhatsApp or Telegram details first.'; end if;
  return ids;
end $$;

-- What WhatsApp / Telegram answered for a test (requests run a moment after the call).
create or replace function public.alert_check(p_ids jsonb) returns json
language plpgsql security definer set search_path = public as $$
declare k text; res jsonb := '{}'::jsonb; r record;
begin
  if not public.is_admin() then raise exception 'Admins only.'; end if;
  foreach k in array array['wa','tg'] loop
    if p_ids ? k then
      select status_code, timed_out, error_msg, left(regexp_replace(coalesce(content, ''), '<[^>]*>', ' ', 'g'), 300) as txt
        into r from net._http_response where id = (p_ids->>k)::bigint;
      if not found then res := res || jsonb_build_object(k, jsonb_build_object('pending', true));
      else res := res || jsonb_build_object(k, jsonb_build_object('status', r.status_code, 'timed_out', r.timed_out,
                                    'error', r.error_msg, 'text', regexp_replace(r.txt, '\s+', ' ', 'g')));
      end if;
    end if;
  end loop;
  return res;
end $$;

-- Telegram setup helper: after sending any message to the bot, look up the chat it came from.
create or replace function public.telegram_lookup() returns bigint
language plpgsql security definer set search_path = public as $$
declare v_tok text := private.get('tg_token');
begin
  if not public.is_admin() then raise exception 'Admins only.'; end if;
  if coalesce(v_tok, '') = '' then raise exception 'Save the bot token first.'; end if;
  return net.http_get(url := 'https://api.telegram.org/bot' || v_tok || '/getUpdates', timeout_milliseconds := 15000);
end $$;

create or replace function public.telegram_lookup_result(p_id bigint) returns json
language plpgsql security definer set search_path = public as $$
declare r record; j jsonb; m jsonb; v_chat text; v_name text;
begin
  if not public.is_admin() then raise exception 'Admins only.'; end if;
  select status_code, content, error_msg into r from net._http_response where id = p_id;
  if not found then return json_build_object('pending', true); end if;
  if r.error_msg is not null then return json_build_object('error', r.error_msg); end if;
  begin j := r.content::jsonb; exception when others then return json_build_object('error', 'Telegram sent an unexpected reply.'); end;
  if not coalesce((j->>'ok')::boolean, false) then return json_build_object('error', coalesce(j->>'description', 'Telegram refused the token.')); end if;
  select coalesce(x->'message', x->'edited_message') into m
    from jsonb_array_elements(coalesce(j->'result', '[]'::jsonb)) x
   where coalesce(x->'message', x->'edited_message')->'chat'->>'type' = 'private'
   order by (x->>'update_id')::bigint desc limit 1;
  if m is null then return json_build_object('found', false); end if;
  v_chat := m->'chat'->>'id';
  v_name := trim(coalesce(m->'chat'->>'first_name', '') || ' ' || coalesce(m->'chat'->>'last_name', '')
                 || coalesce(' (@' || (m->'chat'->>'username') || ')', ''));
  perform private.put('tg_chat', v_chat);
  perform private.put('tg_name', v_name);
  return json_build_object('found', true, 'chat', v_chat, 'name', v_name);
end $$;

-- ---------- what triggers which message ----------
create or replace function public.tg_orders_notify() returns trigger
language plpgsql security definer set search_path = public as $$
declare cust public.profiles; v_rep text; ref text := new.ref;
begin
  select * into cust from public.profiles where id = new.customer_id;
  if tg_op = 'INSERT' then
    perform public.notify_role(array['admin','rep'], 'new_order', 'New pickup request · ' || new.area,
      public.short_name(cust.name) || ' · ' || public.when_text(new.pickup_date, new.slot) || ' · about ' || new.est_kg || ' kg (' || public.est_text(new) || ')',
      new.id, new.customer_id);
    if public.alert_on('order') then
      perform public.send_admin_alert('🟢 New Growfica pickup ' || ref || E'\n' || public.short_name(cust.name) || ' · ' || new.area || E'\n'
        || public.when_text(new.pickup_date, new.slot) || E'\nAbout ' || new.est_kg || ' kg: ' || public.est_text(new)
        || E'\nOpen: https://growfica.com/#admin');
    end if;
    return new;
  end if;

  if new.rep_id is not null then select name into v_rep from public.profiles where id = new.rep_id; end if;

  if new.status is distinct from old.status then
    if new.status = 'assigned' and old.status = 'requested' then
      perform public.notify_user(new.customer_id, 'assigned', 'A rep has your pickup · ' || ref,
        public.short_name(v_rep, 'Your rep') || ' will collect on ' || public.when_text(new.pickup_date, new.slot) || '.', new.id, '/#recycle');
    elsif new.status = 'enroute' then
      perform public.notify_user(new.customer_id, 'enroute', 'Your rep is on the way · ' || ref,
        public.short_name(v_rep, 'Your rep') || ' is heading to ' || left(new.address, 80) || '. Have your bags ready.', new.id, '/#recycle');
    elsif new.status = 'weighed' then
      perform public.notify_user(new.customer_id, 'weighed', 'Confirm your weight · ' || ref,
        new.total_kg || ' kg = ' || new.total_g || ' $G (' || public.naira_text(new.total_g * coalesce(new.g_to_naira, 10)) || '). Open Growfica to confirm the scale ticket.', new.id, '/#recycle');
    elsif new.status = 'confirmed' then
      perform public.notify_user(new.rep_id, 'confirmed', 'Customer confirmed · ' || ref,
        public.short_name(cust.name) || ' confirmed ' || new.total_kg || ' kg. Complete the pickup to credit ' || new.total_g || ' $G.', new.id, '/#rep');
    elsif new.status = 'disputed' then
      perform public.notify_user(new.rep_id, 'disputed', 'Weight disputed · ' || ref,
        coalesce(nullif(new.dispute_note, ''), 'The customer flagged the weight.') || ' Re-weigh with them present.', new.id, '/#rep');
      perform public.notify_role(array['admin'], 'disputed', 'Weight disputed · ' || ref,
        public.short_name(cust.name) || ': ' || coalesce(nullif(new.dispute_note, ''), 'no note'), new.id, new.rep_id);
      if public.alert_on('dispute') then
        perform public.send_admin_alert('🟠 Weight disputed on ' || ref || ' (' || public.short_name(cust.name) || ', ' || new.area || '): '
          || coalesce(nullif(new.dispute_note, ''), 'no note') || E'\nOpen: https://growfica.com/#admin');
      end if;
    elsif new.status = 'failed' then
      perform public.notify_user(new.customer_id, 'failed', 'Pickup not collected · ' || ref,
        coalesce(nullif(new.fail_note, ''), 'The rep couldn''t collect this time.') || ' You can book again any time.', new.id, '/#recycle');
    elsif new.status = 'cancelled' then
      if old.rep_id is not null then
        perform public.notify_user(old.rep_id, 'cancelled', 'Pickup cancelled · ' || ref,
          public.short_name(cust.name) || ' cancelled the pickup for ' || public.when_text(old.pickup_date, old.slot) || '.', new.id, '/#rep');
      end if;
      perform public.notify_role(array['admin'], 'cancelled', 'Pickup cancelled · ' || ref,
        public.short_name(cust.name) || ' · ' || new.area || ' · ' || public.when_text(old.pickup_date, old.slot), new.id, old.rep_id);
      if public.alert_on('cancel') then
        perform public.send_admin_alert('⚪ Pickup ' || ref || ' cancelled by ' || public.short_name(cust.name) || ' (' || new.area || ').');
      end if;
    end if;
  elsif new.status = 'weighed' and (new.weigh_lines is distinct from old.weigh_lines or new.weighed_at is distinct from old.weighed_at) then
    perform public.notify_user(new.customer_id, 'weighed', 'New scale ticket · ' || ref,
      'Re-weighed: ' || new.total_kg || ' kg = ' || new.total_g || ' $G. Open Growfica to confirm.', new.id, '/#recycle');
  end if;

  if new.proposal_state is distinct from old.proposal_state then
    if new.proposal_state = 'pending' then
      perform public.notify_user(new.customer_id, 'proposal', 'New pickup time proposed · ' || ref,
        public.short_name(v_rep, 'Your rep') || ' suggests ' || public.when_text(new.proposed_date, new.proposed_slot) || ' instead of '
        || public.when_text(new.pickup_date, new.slot) || ': ' || coalesce(new.proposal_note, '') || ' Open Growfica to accept or keep your time.', new.id, '/#recycle');
    elsif new.proposal_state = 'accepted' then
      perform public.notify_user(new.proposed_by, 'proposal_ok', 'New time accepted · ' || ref,
        public.short_name(cust.name) || ' accepted. Pickup is now ' || public.when_text(new.pickup_date, new.slot) || '.', new.id, '/#rep');
    elsif new.proposal_state = 'rejected' then
      perform public.notify_user(new.proposed_by, 'proposal_no', 'Original time kept · ' || ref,
        public.short_name(cust.name) || ' kept ' || public.when_text(new.pickup_date, new.slot) || '. Collect then, or release the job.', new.id, '/#rep');
    elsif new.proposal_state = 'withdrawn' then
      perform public.notify_user(new.customer_id, 'proposal_withdrawn', 'Proposed time withdrawn · ' || ref,
        'Your original time stands: ' || public.when_text(new.pickup_date, new.slot) || '.', new.id, '/#recycle');
    end if;
  end if;
  return new;
exception when others then
  raise warning 'Growfica notification skipped: %', sqlerrm;
  return new;
end $$;
drop trigger if exists orders_notify on public.orders;
create trigger orders_notify after insert or update on public.orders
  for each row execute function public.tg_orders_notify();

create or replace function public.tg_ledger_notify() returns trigger
language plpgsql security definer set search_path = public as $$
declare rt numeric := coalesce((select g_to_naira from public.settings where id = 1), 10);
begin
  if new.amount_g > 0 and new.kind = 'pickup' then
    perform public.notify_user(new.customer_id, 'credit', '+' || new.amount_g || ' $G in your wallet',
      coalesce(new.note, 'Pickup') || ': ' || new.amount_g || ' $G (' || public.naira_text(new.amount_g * rt) || ') credited.', new.order_id, '/#recycle');
  elsif new.amount_g > 0 and new.kind = 'adjustment' then
    perform public.notify_user(new.customer_id, 'credit', '+' || new.amount_g || ' $G from Growfica',
      coalesce(new.note, 'From Growfica') || ' (' || public.naira_text(new.amount_g * rt) || ').', null, '/#recycle');
  end if;
  return new;
exception when others then
  raise warning 'Growfica notification skipped: %', sqlerrm;
  return new;
end $$;
drop trigger if exists ledger_notify on public.ledger;
create trigger ledger_notify after insert on public.ledger
  for each row execute function public.tg_ledger_notify();

create or replace function public.tg_payouts_notify() returns trigger
language plpgsql security definer set search_path = public as $$
declare cust public.profiles;
begin
  select * into cust from public.profiles where id = new.customer_id;
  if tg_op = 'INSERT' then
    perform public.notify_role(array['admin'], 'cashout', 'Cash-out request · ' || public.naira_text(new.naira),
      public.short_name(cust.name) || ' · ' || new.bank || ' ••' || right(new.acct_no, 4), null, null);
    if public.alert_on('cashout') then
      perform public.send_admin_alert('💸 Cash-out request: ' || public.naira_text(new.naira) || ' (' || new.amount_g || ' $G) from '
        || public.short_name(cust.name) || E'\nOpen: https://growfica.com/#admin');
    end if;
  elsif new.status is distinct from old.status then
    if new.status = 'paid' then
      perform public.notify_user(new.customer_id, 'paid', public.naira_text(new.naira) || ' sent to your bank',
        new.bank || ' ••' || right(new.acct_no, 4) || ' · ref ' || coalesce(new.transfer_ref, '') || '.', null, '/#recycle');
    elsif new.status = 'rejected' then
      perform public.notify_user(new.customer_id, 'rejected', 'Cash-out not sent',
        coalesce(nullif(new.note, ''), 'Growfica couldn''t send this cash-out.') || ' Your $G is still in your wallet.', null, '/#recycle');
    end if;
  end if;
  return new;
exception when others then
  raise warning 'Growfica notification skipped: %', sqlerrm;
  return new;
end $$;
drop trigger if exists payouts_notify on public.payouts;
create trigger payouts_notify after insert or update on public.payouts
  for each row execute function public.tg_payouts_notify();

-- ---------- website photos ----------
create table if not exists public.site_photos (
  slot       text primary key check (slot ~ '^[a-z0-9-]{2,30}$'),
  path       text not null,
  caption    text not null default '',
  updated_at timestamptz not null default now()
);

create or replace function public.save_site_photo(p_slot text, p_path text, p_caption text default '')
returns public.site_photos language plpgsql security definer set search_path = public as $$
declare r public.site_photos;
begin
  if not public.is_admin() then raise exception 'Admins only.'; end if;
  if coalesce(p_slot, '') !~ '^(hero|weigh|estates|founder|g[1-6])$' then raise exception 'Unknown photo spot.'; end if;
  if coalesce(p_path, '') !~ '^site/[a-z0-9-]+\.(jpg|png|webp)$' then raise exception 'Upload the photo first.'; end if;
  insert into public.site_photos (slot, path, caption) values (p_slot, p_path, left(trim(coalesce(p_caption, '')), 120))
  on conflict (slot) do update set path = excluded.path, caption = excluded.caption, updated_at = now()
  returning * into r;
  return r;
end $$;

create or replace function public.save_site_caption(p_slot text, p_caption text)
returns public.site_photos language plpgsql security definer set search_path = public as $$
declare r public.site_photos;
begin
  if not public.is_admin() then raise exception 'Admins only.'; end if;
  update public.site_photos set caption = left(trim(coalesce(p_caption, '')), 120), updated_at = now() where slot = p_slot returning * into r;
  if not found then raise exception 'Add a photo to this spot first.'; end if;
  return r;
end $$;

create or replace function public.remove_site_photo(p_slot text)
returns boolean language plpgsql security definer set search_path = public as $$
begin
  if not public.is_admin() then raise exception 'Admins only.'; end if;
  delete from public.site_photos where slot = p_slot;
  return found;
end $$;

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('site-photos', 'site-photos', true, 3145728, array['image/jpeg','image/png','image/webp'])
on conflict (id) do nothing;

drop policy if exists "site photos: admins list" on storage.objects;
create policy "site photos: admins list" on storage.objects for select to authenticated
  using (bucket_id = 'site-photos' and (select public.is_admin()));
drop policy if exists "site photos: admins upload" on storage.objects;
create policy "site photos: admins upload" on storage.objects for insert to authenticated
  with check (bucket_id = 'site-photos' and (select public.is_admin()));
drop policy if exists "site photos: admins update" on storage.objects;
create policy "site photos: admins update" on storage.objects for update to authenticated
  using (bucket_id = 'site-photos' and (select public.is_admin()));
drop policy if exists "site photos: admins delete" on storage.objects;
create policy "site photos: admins delete" on storage.objects for delete to authenticated
  using (bucket_id = 'site-photos' and (select public.is_admin()));

-- ---------- access rules for the new tables ----------
alter table public.notifications enable row level security;
alter table public.push_subs     enable row level security;
alter table public.site_photos   enable row level security;

drop policy if exists "own notifications" on public.notifications;
create policy "own notifications" on public.notifications for select to authenticated using (user_id = (select auth.uid()));
drop policy if exists "own push subscriptions" on public.push_subs;
create policy "own push subscriptions" on public.push_subs for select to authenticated using (user_id = (select auth.uid()));
drop policy if exists "site photos are public" on public.site_photos;
create policy "site photos are public" on public.site_photos for select to anon, authenticated using (true);

revoke insert, update, delete, truncate on public.notifications, public.push_subs, public.site_photos from anon, authenticated;
revoke select on public.notifications, public.push_subs from anon;

-- ---------- who can call what ----------
revoke execute on all functions in schema public from public, anon;
grant execute on all functions in schema public to authenticated;
grant execute on function public.public_stats() to anon;
grant execute on function public.leaderboard(text) to anon;
-- internal helpers and trigger functions are never called by the website
revoke execute on function public.handle_new_user() from authenticated;
revoke execute on function public.new_ref() from authenticated;
revoke execute on function public.lagos_today() from authenticated;
revoke execute on function public.notify_user(uuid, text, text, text, uuid, text) from authenticated;
revoke execute on function public.notify_role(text[], text, text, text, uuid, uuid) from authenticated;
revoke execute on function public.send_admin_alert(text) from authenticated;
revoke execute on function public.alert_on(text) from authenticated;
revoke execute on function public.est_text(public.orders) from authenticated;
revoke execute on function public.tg_notification_push() from authenticated;
revoke execute on function public.tg_orders_notify() from authenticated;
revoke execute on function public.tg_ledger_notify() from authenticated;
revoke execute on function public.tg_payouts_notify() from authenticated;
-- the push edge function only
revoke execute on function public.push_config() from authenticated;
revoke execute on function public.push_gone(text[]) from authenticated;
grant execute on function public.push_config() to service_role;
grant execute on function public.push_gone(text[]) to service_role;
