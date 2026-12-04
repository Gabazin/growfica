-- =====================================================================
-- Growfica database for Supabase
-- Run once: Supabase dashboard -> SQL Editor -> New query -> paste all -> Run.
-- Safe to re-run: it creates what's missing and replaces functions,
-- and never overwrites your saved rates or any customer data.
-- (10 Nov 2026: starting rates now carry the count settings and sachets start
--  switched off, so a re-run can no longer undo changes made in Admin.)
-- Current to migration server_side_gaps_v6 (10 Nov 2026).
-- Run 002, 003 and 004 straight after this file. Re-running this file on its own after them
-- would restore the old release_pickup and add a second save_settings overload.
-- The WhatsApp number below is a placeholder; set yours in Admin -> Rates and settings.
-- =====================================================================

-- ---------- tables ----------
create table if not exists public.settings (
  id            int primary key default 1 check (id = 1),
  g_to_naira    numeric not null default 10 check (g_to_naira > 0),
  min_pickup_kg numeric not null default 3 check (min_pickup_kg >= 0),
  min_cashout_g int not null default 50 check (min_cashout_g > 0),
  areas         text[] not null default array['Agege','Ajeromi-Ifelodun','Alimosho','Amuwo-Odofin','Apapa','Badagry','Epe','Eti-Osa','Ibeju-Lekki','Ifako-Ijaiye','Ikeja','Ikorodu','Kosofe','Lagos Island','Lagos Mainland','Mushin','Ojo','Oshodi-Isolo','Shomolu','Surulere'],
  whatsapp      text not null default '2348000000000',
  updated_at    timestamptz not null default now()
);

create table if not exists public.materials (
  key         text primary key,
  name        text not null,
  hint        text not null default '',
  earn_g      numeric not null check (earn_g >= 0),
  offtake_ngn numeric not null default 0 check (offtake_ngn >= 0),
  active      boolean not null default true,
  sort        int not null default 0
);

create table if not exists public.profiles (
  id         uuid primary key references auth.users(id) on delete cascade,
  phone      text unique,
  name       text not null default '',
  kind       text not null default 'Household',
  area       text not null default '',
  address    text not null default '',
  role       text not null default 'customer' check (role in ('customer','rep','admin')),
  created_at timestamptz not null default now()
);
-- v2: customers can hide themselves from the public leaderboard
alter table public.profiles add column if not exists on_leaderboard boolean not null default true;

create table if not exists public.orders (
  id           uuid primary key default gen_random_uuid(),
  ref          text not null unique,
  customer_id  uuid not null references public.profiles(id),
  created_at   timestamptz not null default now(),
  pickup_date  date not null,
  slot         text not null check (slot in ('morning','afternoon','evening')),
  est          jsonb not null default '{}'::jsonb,
  est_kg       numeric not null default 0,
  notes        text not null default '',
  address      text not null default '',
  area         text not null default '',
  status       text not null default 'requested'
               check (status in ('requested','assigned','enroute','weighed','confirmed','disputed','credited','failed','cancelled')),
  rep_id       uuid references public.profiles(id),
  assigned_at  timestamptz,
  enroute_at   timestamptz,
  weighed_at   timestamptz,
  weighed_by   uuid references public.profiles(id),
  weigh_lines  jsonb,
  total_kg     numeric,
  total_g      int,
  g_to_naira   numeric,
  confirmed_at timestamptz,
  disputed_at  timestamptz,
  dispute_note text,
  credited_at  timestamptz,
  credited_by  uuid references public.profiles(id),
  fail_note    text,
  admin_note   text,
  cancelled_at timestamptz
);
create index if not exists orders_customer_idx on public.orders(customer_id);
create index if not exists orders_status_idx   on public.orders(status);
create index if not exists orders_rep_idx      on public.orders(rep_id);

create table if not exists public.payouts (
  id           uuid primary key default gen_random_uuid(),
  customer_id  uuid not null references public.profiles(id),
  amount_g     int not null check (amount_g > 0),
  naira        numeric,
  bank         text not null,
  acct_no      text not null check (acct_no ~ '^[0-9]{10}$'),
  acct_name    text not null,
  status       text not null default 'pending' check (status in ('pending','paid','rejected','cancelled')),
  requested_at timestamptz not null default now(),
  decided_at   timestamptz,
  decided_by   uuid references public.profiles(id),
  transfer_ref text,
  note         text
);
create index if not exists payouts_customer_idx on public.payouts(customer_id);

-- The wallet: every $G movement is one row. Balance = sum(amount_g).
create table if not exists public.ledger (
  id          bigint generated always as identity primary key,
  customer_id uuid not null references public.profiles(id),
  kind        text not null check (kind in ('pickup','payout','adjustment')),
  order_id    uuid unique references public.orders(id),
  payout_id   uuid unique references public.payouts(id),
  amount_g    int not null,
  note        text,
  created_at  timestamptz not null default now(),
  created_by  uuid references public.profiles(id)
);
create index if not exists ledger_customer_idx on public.ledger(customer_id);

-- v6: minimum cash-out is 50 $G (N500) on a fresh install; an existing settings row is not touched.
alter table public.settings alter column min_cashout_g set default 50;

-- v3: some materials are booked by count (customers can't weigh at home).
-- count_unit = what the customer counts ("bottles"); kg_per_unit = average weight of one, used to estimate kg.
alter table public.materials add column if not exists count_unit text;
alter table public.materials add column if not exists kg_per_unit numeric check (kg_per_unit is null or kg_per_unit > 0);
alter table public.orders add column if not exists est_counts jsonb not null default '{}'::jsonb;

-- ---------- starting rates (only inserted if missing; never changes a material that already exists) ----------
insert into public.settings (id) values (1) on conflict (id) do nothing;
insert into public.materials (key, name, hint, earn_g, offtake_ngn, sort, active, count_unit, kg_per_unit) values
  ('pet',    'PET bottles',        'Water, soft-drink and juice bottles',             20,  550, 1, true,  'bottles',    0.02),
  ('hdpe',   'HDPE containers',    'Milk bottles, jerrycans, detergent and oil kegs', 15,  450, 2, true,  'containers', 0.1),
  ('sachet', 'Pure-water sachets', 'Empty sachets, bundled',                          10,  300, 3, false, null,         null),  -- off until a buyer price is confirmed
  ('alu',    'Aluminium cans',     'Drink cans, crushed is fine',                     50, 1500, 4, true,  null,         null),
  ('metal',  'Scrap metal',        'Iron and steel pieces, no e-waste',               10,  300, 5, true,  null,         null)
on conflict (key) do nothing;

-- ---------- helpers ----------
create or replace function public.my_role() returns text
language sql stable security definer set search_path = public as $$
  select role from public.profiles where id = auth.uid()
$$;

create or replace function public.is_staff() returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce((select role in ('rep','admin') from public.profiles where id = auth.uid()), false)
$$;

create or replace function public.is_admin() returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce((select role = 'admin' from public.profiles where id = auth.uid()), false)
$$;

create or replace function public.lagos_today() returns date
language sql stable set search_path = public as $$ select (now() at time zone 'Africa/Lagos')::date $$;

create or replace function public.new_ref() returns text
language plpgsql volatile set search_path = public as $$
declare r text;
begin
  loop
    r := 'GF-' || upper(substr(md5(gen_random_uuid()::text), 1, 6));
    exit when not exists (select 1 from public.orders where ref = r);
  end loop;
  return r;
end $$;

-- New sign-ups get a profile automatically.
create or replace function public.handle_new_user() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  insert into public.profiles (id, phone, name)
  values (new.id, new.raw_user_meta_data->>'phone', left(coalesce(new.raw_user_meta_data->>'name', ''), 60))
  on conflict (id) do nothing;
  return new;
end $$;
drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created after insert on auth.users
  for each row execute function public.handle_new_user();

-- ---------- customer actions ----------
drop function if exists public.save_profile(text, text, text, text);
create or replace function public.save_profile(p_name text, p_kind text, p_area text, p_address text, p_on_leaderboard boolean default true)
returns public.profiles language plpgsql security definer set search_path = public as $$
declare r public.profiles; s public.settings;
begin
  if auth.uid() is null then raise exception 'Please log in first.'; end if;
  select * into s from public.settings where id = 1;
  if coalesce(trim(p_name), '') = '' or coalesce(trim(p_address), '') = '' then
    raise exception 'Add your name and pickup address.';
  end if;
  if not (p_area = any(s.areas)) then raise exception 'Choose an area from the list.'; end if;
  insert into public.profiles (id, phone, name, kind, area, address, on_leaderboard)
  values (auth.uid(),
          (select raw_user_meta_data->>'phone' from auth.users where id = auth.uid()),
          left(trim(p_name), 60), left(coalesce(p_kind, 'Household'), 40), p_area, left(trim(p_address), 240),
          coalesce(p_on_leaderboard, true))
  on conflict (id) do update
     set name = excluded.name, kind = excluded.kind, area = excluded.area, address = excluded.address,
         on_leaderboard = excluded.on_leaderboard
  returning * into r;
  return r;
end $$;

drop function if exists public.book_pickup(date, text, jsonb, text);
create or replace function public.book_pickup(p_date date, p_slot text, p_est jsonb, p_notes text, p_counts jsonb default '{}'::jsonb)
returns public.orders language plpgsql security definer set search_path = public as $$
declare me public.profiles; s public.settings; m public.materials; k text; v numeric; total numeric := 0;
        clean jsonb := '{}'::jsonb; counts jsonb := '{}'::jsonb; open_count int; r public.orders;
begin
  select * into me from public.profiles where id = auth.uid();
  if me.id is null then raise exception 'Please log in first.'; end if;
  if me.name = '' or me.address = '' then raise exception 'Save your pickup details first.'; end if;
  select * into s from public.settings where id = 1;
  if not (me.area = any(s.areas)) then raise exception 'Choose your pickup area first.'; end if;
  if p_date is null or p_date < public.lagos_today() then raise exception 'Pick today or a later date.'; end if;
  if p_date > public.lagos_today() + 30 then raise exception 'Book a date within the next 30 days.'; end if;
  if coalesce(p_slot, '') not in ('morning','afternoon','evening') then raise exception 'Choose a time window.'; end if;
  -- counted items (bottles, containers): estimate kg from the material's average weight per item
  for k, v in select key, value::numeric from jsonb_each_text(coalesce(p_counts, '{}'::jsonb)) loop
    if v is null or v <= 0 then continue; end if;
    select * into m from public.materials where key = k and active;
    if not found then raise exception 'We don''t collect that material yet.'; end if;
    if m.kg_per_unit is null then raise exception 'Enter % in kg.', m.name; end if;
    if v <> trunc(v) or v > 50000 then raise exception 'Check the number of % entered.', coalesce(m.count_unit, 'items'); end if;
    counts := counts || jsonb_build_object(k, v::int);
    clean := clean || jsonb_build_object(k, round(coalesce((clean->>k)::numeric, 0) + v * m.kg_per_unit, 1));
    total := total + v * m.kg_per_unit;
  end loop;
  -- items estimated in kg
  for k, v in select key, value::numeric from jsonb_each_text(coalesce(p_est, '{}'::jsonb)) loop
    if v is null or v <= 0 then continue; end if;
    if not exists (select 1 from public.materials mm where mm.key = k and mm.active) then
      raise exception 'We don''t collect that material yet.';
    end if;
    if v > 2000 then raise exception 'For more than 2 tonnes, contact us for a bulk pickup.'; end if;
    clean := clean || jsonb_build_object(k, round(coalesce((clean->>k)::numeric, 0) + v, 1));
    total := total + v;
  end loop;
  if total <= 0 then raise exception 'Tell us roughly how much you have of at least one material.'; end if;
  if total > 2000 then raise exception 'For more than 2 tonnes, contact us for a bulk pickup.'; end if;
  if total < s.min_pickup_kg then
    raise exception 'Pickups start at % kg and your items come to about % kg. Keep collecting and book when you have more.', s.min_pickup_kg, trunc(total, 1);
  end if;
  select count(*) into open_count from public.orders
   where customer_id = me.id and status in ('requested','assigned','enroute','weighed','confirmed','disputed');
  if open_count >= 3 then raise exception 'You already have 3 open pickups. Wait for one to finish first.'; end if;
  insert into public.orders (ref, customer_id, pickup_date, slot, est, est_counts, est_kg, notes, address, area)
  values (public.new_ref(), me.id, p_date, p_slot, clean, counts, round(total, 1), left(coalesce(p_notes, ''), 200), me.address, me.area)
  returning * into r;
  return r;
end $$;

create or replace function public.cancel_pickup(p_id uuid)
returns public.orders language plpgsql security definer set search_path = public as $$
declare r public.orders;
begin
  update public.orders set status = 'cancelled', cancelled_at = now()
   where id = p_id and customer_id = auth.uid() and status in ('requested','assigned')
  returning * into r;
  if not found then raise exception 'This pickup can no longer be cancelled.'; end if;
  return r;
end $$;

create or replace function public.confirm_weight(p_id uuid)
returns public.orders language plpgsql security definer set search_path = public as $$
declare r public.orders;
begin
  update public.orders set status = 'confirmed', confirmed_at = now()
   where id = p_id and customer_id = auth.uid() and status = 'weighed'
  returning * into r;
  if not found then raise exception 'There is no weight waiting for your confirmation on this pickup.'; end if;
  return r;
end $$;

create or replace function public.dispute_weight(p_id uuid, p_note text)
returns public.orders language plpgsql security definer set search_path = public as $$
declare r public.orders;
begin
  update public.orders set status = 'disputed', disputed_at = now(), dispute_note = left(coalesce(p_note, ''), 200)
   where id = p_id and customer_id = auth.uid() and status = 'weighed'
  returning * into r;
  if not found then raise exception 'There is no weight to dispute on this pickup.'; end if;
  return r;
end $$;

create or replace function public.request_cashout(p_amount int, p_bank text, p_acct text, p_name text)
returns public.payouts language plpgsql security definer set search_path = public as $$
declare s public.settings; bal bigint; reserved bigint; r public.payouts;
begin
  if auth.uid() is null then raise exception 'Please log in first.'; end if;
  perform 1 from public.profiles where id = auth.uid() for update;   -- one wallet change at a time
  select * into s from public.settings where id = 1;
  if p_amount is null or p_amount < s.min_cashout_g then
    raise exception 'Minimum cash-out is ₦% (% $G).', to_char(s.min_cashout_g * s.g_to_naira, 'FM999,999,999'), s.min_cashout_g;
  end if;
  if coalesce(p_acct, '') !~ '^[0-9]{10}$' then raise exception 'Account numbers have 10 digits.'; end if;
  if coalesce(trim(p_bank), '') = '' or coalesce(trim(p_name), '') = '' then raise exception 'Add the bank and account name.'; end if;
  select coalesce(sum(amount_g), 0) into bal from public.ledger where customer_id = auth.uid();
  select coalesce(sum(amount_g), 0) into reserved from public.payouts where customer_id = auth.uid() and status = 'pending';
  if p_amount > bal - reserved then
    raise exception 'You can cash out up to % $G right now.', greatest(bal - reserved, 0);
  end if;
  insert into public.payouts (customer_id, amount_g, naira, bank, acct_no, acct_name)
  values (auth.uid(), p_amount, p_amount * s.g_to_naira, left(trim(p_bank), 60), p_acct, left(trim(p_name), 80))
  returning * into r;
  return r;
end $$;

create or replace function public.cancel_cashout(p_id uuid)
returns public.payouts language plpgsql security definer set search_path = public as $$
declare r public.payouts;
begin
  update public.payouts set status = 'cancelled', decided_at = now()
   where id = p_id and customer_id = auth.uid() and status = 'pending'
  returning * into r;
  if not found then raise exception 'This cash-out can no longer be cancelled.'; end if;
  return r;
end $$;

-- ---------- rep actions ----------
create or replace function public.claim_pickup(p_id uuid)
returns public.orders language plpgsql security definer set search_path = public as $$
declare r public.orders; v_role text := public.my_role();
begin
  if coalesce(v_role, '') not in ('rep','admin') then raise exception 'Only Growfica reps can claim pickups.'; end if;
  update public.orders set status = 'assigned', rep_id = auth.uid(), assigned_at = now()
   where id = p_id and status = 'requested' and (customer_id <> auth.uid() or v_role = 'admin')
  returning * into r;
  if not found then raise exception 'Someone else just took this pickup, or it was cancelled.'; end if;
  return r;
end $$;

create or replace function public.release_pickup(p_id uuid)
returns public.orders language plpgsql security definer set search_path = public as $$
declare r public.orders;
begin
  update public.orders set status = 'requested', rep_id = null, assigned_at = null, enroute_at = null
   where id = p_id and status in ('assigned','enroute') and (rep_id = auth.uid() or public.is_admin())
  returning * into r;
  if not found then raise exception 'You can only release pickups assigned to you.'; end if;
  return r;
end $$;

create or replace function public.set_enroute(p_id uuid)
returns public.orders language plpgsql security definer set search_path = public as $$
declare r public.orders;
begin
  update public.orders set status = 'enroute', enroute_at = now()
   where id = p_id and status = 'assigned' and rep_id = auth.uid()
  returning * into r;
  if not found then raise exception 'This pickup isn''t assigned to you.'; end if;
  return r;
end $$;

-- The rep sends kilos only; the server applies today's rates.
create or replace function public.log_weights(p_id uuid, p_kg jsonb)
returns public.orders language plpgsql security definer set search_path = public as $$
declare r public.orders; v_role text := public.my_role(); s public.settings; m public.materials;
        k text; v numeric; lines jsonb := '{}'::jsonb; tkg numeric := 0; tg numeric := 0;
begin
  if coalesce(v_role, '') not in ('rep','admin') then raise exception 'Only Growfica reps can log weights.'; end if;
  select * into r from public.orders where id = p_id for update;
  if not found then raise exception 'Pickup not found.'; end if;
  if r.status not in ('assigned','enroute','weighed','disputed') then raise exception 'This pickup can''t be weighed now.'; end if;
  if r.rep_id is distinct from auth.uid() and v_role <> 'admin' then raise exception 'Only the assigned rep can weigh this pickup.'; end if;
  select * into s from public.settings where id = 1;
  for k, v in select key, value::numeric from jsonb_each_text(coalesce(p_kg, '{}'::jsonb)) loop
    if v is null or v <= 0 then continue; end if;
    -- a switched-off material can only be weighed if it was on this booking
    select * into m from public.materials where key = k and (active or r.est ? k);
    if not found then raise exception 'That material isn''t being collected right now.'; end if;
    if v > 2000 then raise exception 'Check the weight entered for %.', m.name; end if;
    v := round(v, 1);
    lines := lines || jsonb_build_object(k, jsonb_build_object('kg', v, 'rate', m.earn_g, 'name', m.name));
    tkg := tkg + v;
    tg := tg + v * m.earn_g;
  end loop;
  if tkg <= 0 then raise exception 'Enter at least one weight.'; end if;
  update public.orders
     set status = 'weighed', weighed_at = now(), weighed_by = auth.uid(), weigh_lines = lines,
         total_kg = round(tkg, 1), total_g = round(tg)::int, g_to_naira = s.g_to_naira,
         confirmed_at = null, disputed_at = null, dispute_note = null
   where id = p_id
  returning * into r;
  return r;
end $$;

create or replace function public.complete_pickup(p_id uuid)
returns public.orders language plpgsql security definer set search_path = public as $$
declare r public.orders; v_role text := public.my_role();
begin
  if coalesce(v_role, '') not in ('rep','admin') then raise exception 'Only Growfica reps can complete pickups.'; end if;
  select * into r from public.orders where id = p_id for update;
  if not found then raise exception 'Pickup not found.'; end if;
  if r.status <> 'confirmed' then raise exception 'The customer needs to confirm this weight first.'; end if;
  if r.rep_id is distinct from auth.uid() and v_role <> 'admin' then raise exception 'Only the assigned rep can complete this pickup.'; end if;
  update public.orders set status = 'credited', credited_at = now(), credited_by = auth.uid()
   where id = p_id returning * into r;
  insert into public.ledger (customer_id, kind, order_id, amount_g, note, created_by)
  values (r.customer_id, 'pickup', r.id, r.total_g, 'Pickup ' || r.ref, auth.uid());
  return r;
end $$;

-- Reps: their own assigned / on-the-way pickups. Admin: any pickup not yet credited, with a reason.
create or replace function public.fail_pickup(p_id uuid, p_note text)
returns public.orders language plpgsql security definer set search_path = public as $$
declare r public.orders; v_admin boolean := public.is_admin();
begin
  select * into r from public.orders where id = p_id for update;
  if found and r.status in ('assigned','enroute') and (r.rep_id = auth.uid() or v_admin) then
    null;
  elsif found and v_admin and r.status in ('requested','weighed','confirmed','disputed') then
    if coalesce(trim(p_note), '') = '' then raise exception 'Add a reason so the record is complete.'; end if;
  else
    raise exception 'You can only update pickups assigned to you.';
  end if;
  update public.orders set status = 'failed', fail_note = left(coalesce(p_note, ''), 200)
   where id = p_id returning * into r;
  return r;
end $$;

-- ---------- admin actions ----------
create or replace function public.admin_credit(p_id uuid, p_note text)
returns public.orders language plpgsql security definer set search_path = public as $$
declare r public.orders;
begin
  if not public.is_admin() then raise exception 'Admins only.'; end if;
  if coalesce(trim(p_note), '') = '' then raise exception 'Add a reason so the record is complete.'; end if;
  select * into r from public.orders where id = p_id for update;
  if not found or r.status not in ('weighed','disputed','confirmed') then raise exception 'Only weighed pickups can be credited.'; end if;
  update public.orders set status = 'credited', credited_at = now(), credited_by = auth.uid(),
         admin_note = left('Admin credit: ' || trim(p_note), 240)
   where id = p_id returning * into r;
  insert into public.ledger (customer_id, kind, order_id, amount_g, note, created_by)
  values (r.customer_id, 'pickup', r.id, r.total_g, 'Pickup ' || r.ref || ' (admin: ' || left(trim(p_note), 120) || ')', auth.uid());
  return r;
end $$;

create or replace function public.mark_paid(p_id uuid, p_ref text)
returns public.payouts language plpgsql security definer set search_path = public as $$
declare r public.payouts; s public.settings; bal bigint;
begin
  if not public.is_admin() then raise exception 'Admins only.'; end if;
  if coalesce(trim(p_ref), '') = '' then raise exception 'Add the transfer reference.'; end if;
  select * into r from public.payouts where id = p_id for update;
  if not found or r.status <> 'pending' then raise exception 'This cash-out is no longer pending.'; end if;
  perform 1 from public.profiles where id = r.customer_id for update;
  select coalesce(sum(amount_g), 0) into bal from public.ledger where customer_id = r.customer_id;
  if r.amount_g > bal then raise exception 'The wallet no longer covers this amount (% $G available).', bal; end if;
  select * into s from public.settings where id = 1;
  update public.payouts set status = 'paid', decided_at = now(), decided_by = auth.uid(),
         transfer_ref = left(trim(p_ref), 60), naira = r.amount_g * s.g_to_naira
   where id = p_id returning * into r;
  insert into public.ledger (customer_id, kind, payout_id, amount_g, note, created_by)
  values (r.customer_id, 'payout', r.id, -r.amount_g, 'Cash-out ' || r.transfer_ref, auth.uid());
  return r;
end $$;

create or replace function public.reject_cashout(p_id uuid, p_note text)
returns public.payouts language plpgsql security definer set search_path = public as $$
declare r public.payouts;
begin
  if not public.is_admin() then raise exception 'Admins only.'; end if;
  update public.payouts set status = 'rejected', decided_at = now(), decided_by = auth.uid(),
         note = left(coalesce(nullif(trim(p_note), ''), 'Rejected'), 140)
   where id = p_id and status = 'pending'
  returning * into r;
  if not found then raise exception 'This cash-out is no longer pending.'; end if;
  return r;
end $$;

create or replace function public.save_settings(p_g_to_naira numeric, p_min_pickup_kg numeric, p_min_cashout_g int, p_areas text[], p_whatsapp text)
returns public.settings language plpgsql security definer set search_path = public as $$
declare r public.settings;
begin
  if not public.is_admin() then raise exception 'Admins only.'; end if;
  update public.settings
     set g_to_naira = p_g_to_naira, min_pickup_kg = p_min_pickup_kg, min_cashout_g = p_min_cashout_g,
         areas = coalesce(nullif(p_areas, '{}'), areas), whatsapp = coalesce(nullif(regexp_replace(coalesce(p_whatsapp, ''), '\D', '', 'g'), ''), whatsapp),
         updated_at = now()
   where id = 1 returning * into r;
  return r;
end $$;

-- p_count_unit: null = leave as is, '' = booked in kg, 'bottles' etc. = booked by count (needs p_kg_per_unit).
drop function if exists public.save_material(text, text, text, numeric, numeric, boolean, int);
create or replace function public.save_material(p_key text, p_name text, p_hint text, p_earn_g numeric, p_offtake_ngn numeric, p_active boolean, p_sort int,
                                                p_count_unit text default null, p_kg_per_unit numeric default null)
returns public.materials language plpgsql security definer set search_path = public as $$
declare r public.materials; v_unit text := lower(nullif(trim(coalesce(p_count_unit, '')), ''));
begin
  if not public.is_admin() then raise exception 'Admins only.'; end if;
  if coalesce(p_key, '') !~ '^[a-z0-9_]{2,20}$' then raise exception 'Material keys use lowercase letters, digits and _.'; end if;
  if v_unit is not null and v_unit !~ '^[a-z][a-z ]{1,19}$' then raise exception 'Name what customers count in plain words, e.g. bottles.'; end if;
  if v_unit is not null and (p_kg_per_unit is null or p_kg_per_unit <= 0 or p_kg_per_unit > 50) then
    raise exception 'Add the average weight of one item in kg (for example 0.02 for a bottle).';
  end if;
  insert into public.materials (key, name, hint, earn_g, offtake_ngn, active, sort, count_unit, kg_per_unit)
  values (p_key, left(p_name, 40), left(coalesce(p_hint, ''), 80), p_earn_g, p_offtake_ngn, coalesce(p_active, true), coalesce(p_sort, 0),
          v_unit, case when v_unit is null then null else p_kg_per_unit end)
  on conflict (key) do update set name = excluded.name, hint = excluded.hint, earn_g = excluded.earn_g,
     offtake_ngn = excluded.offtake_ngn, active = excluded.active, sort = excluded.sort,
     count_unit  = case when p_count_unit is null then materials.count_unit else excluded.count_unit end,
     kg_per_unit = case when p_count_unit is null then materials.kg_per_unit else excluded.kg_per_unit end
  returning * into r;
  return r;
end $$;

create or replace function public.set_role(p_user uuid, p_role text)
returns public.profiles language plpgsql security definer set search_path = public as $$
declare r public.profiles;
begin
  if not public.is_admin() then raise exception 'Admins only.'; end if;
  if p_user = auth.uid() then raise exception 'You can''t change your own role.'; end if;
  if p_role not in ('customer','rep') then raise exception 'Role must be customer or rep.'; end if;
  update public.profiles set role = p_role where id = p_user returning * into r;
  if not found then raise exception 'Person not found.'; end if;
  return r;
end $$;

-- Public numbers for the home page (no personal data). Staff accounts' own pickups are left out.
-- (Replaced by 004_v7d, which counts every credited pickup unless it is marked hide_from_stats.)
create or replace function public.public_stats() returns json
language sql stable security definer set search_path = public as $$
  select json_build_object(
    'kg', coalesce(sum(o.total_kg), 0),
    'pickups', count(*),
    'households', count(distinct o.customer_id))
  from public.orders o join public.profiles p on p.id = o.customer_id
  where o.status = 'credited' and p.role = 'customer'
$$;

-- Public top 10 by kilos credited. Shows first name + last initial and area only.
-- Staff accounts and customers who opted out are left off. Includes the caller's own position.
create or replace function public.leaderboard(p_period text default 'month') returns json
language plpgsql stable security definer set search_path = public as $$
declare
  v_all   boolean := coalesce(p_period, 'month') = 'all';
  v_since timestamptz := (date_trunc('month', now() at time zone 'Africa/Lagos')) at time zone 'Africa/Lagos';
  v_top   json;
  v_me    json;
begin
  with totals as (
    select o.customer_id, sum(o.total_kg) as kg, count(*) as pickups, max(o.credited_at) as last_at
      from public.orders o
     where o.status = 'credited' and (v_all or o.credited_at >= v_since)
     group by o.customer_id
  ), board as (
    select t.customer_id, t.kg, t.pickups, p.area,
           case when trim(p.name) = '' then 'Growfica recycler'
                else left(split_part(regexp_replace(trim(p.name), '\s+', ' ', 'g'), ' ', 1), 20)
                     || coalesce(' ' || upper(left(nullif(split_part(regexp_replace(trim(p.name), '\s+', ' ', 'g'), ' ', 2), ''), 1)) || '.', '')
           end as display,
           row_number() over (order by t.kg desc, t.last_at asc) as pos
      from totals t join public.profiles p on p.id = t.customer_id
     where p.role = 'customer' and p.on_leaderboard
  )
  select coalesce(json_agg(json_build_object('pos', pos, 'name', display, 'area', area, 'kg', round(kg, 1),
                                             'pickups', pickups, 'me', customer_id = auth.uid()) order by pos)
                    filter (where pos <= 10), '[]'::json),
         (array_agg(json_build_object('pos', pos, 'kg', round(kg, 1), 'pickups', pickups, 'hidden', false))
                    filter (where customer_id = auth.uid()))[1]
    into v_top, v_me
    from board;

  if auth.uid() is not null and v_me is null then
    select json_build_object(
             'pos', null,
             'kg', coalesce(round(sum(o.total_kg), 1), 0),
             'pickups', count(o.id),
             'hidden', coalesce((select role <> 'customer' or not on_leaderboard from public.profiles where id = auth.uid()), false))
      into v_me
      from public.orders o
     where o.customer_id = auth.uid() and o.status = 'credited' and (v_all or o.credited_at >= v_since);
  end if;

  return json_build_object('period', case when v_all then 'all' else 'month' end, 'top', v_top, 'me', v_me);
end $$;

-- ---------- access rules ----------
alter table public.settings  enable row level security;
alter table public.materials enable row level security;
alter table public.profiles  enable row level security;
alter table public.orders    enable row level security;
alter table public.payouts   enable row level security;
alter table public.ledger    enable row level security;

drop policy if exists "rates are public" on public.settings;
create policy "rates are public" on public.settings for select to anon, authenticated using (true);
drop policy if exists "materials are public" on public.materials;
create policy "materials are public" on public.materials for select to anon, authenticated using (true);
-- v6: reps read only open requests and their own jobs (and those customers' profiles); admin reads everything.
drop policy if exists "own profile or staff" on public.profiles;
drop policy if exists "own profile, admin, or rep on the job" on public.profiles;
create policy "own profile, admin, or rep on the job" on public.profiles for select to authenticated using (
  id = (select auth.uid())
  or (select public.is_admin())
  or ((select public.my_role()) = 'rep' and exists (
        select 1 from public.orders o
         where o.customer_id = profiles.id and (o.status = 'requested' or o.rep_id = (select auth.uid())))));

drop policy if exists "own orders or staff" on public.orders;
drop policy if exists "own orders, admin, or rep on the job" on public.orders;
create policy "own orders, admin, or rep on the job" on public.orders for select to authenticated using (
  customer_id = (select auth.uid())
  or (select public.is_admin())
  or ((select public.my_role()) = 'rep' and (status = 'requested' or rep_id = (select auth.uid()))));

drop policy if exists "own payouts or admin" on public.payouts;
create policy "own payouts or admin" on public.payouts for select to authenticated
  using (customer_id = (select auth.uid()) or (select public.is_admin()));

drop policy if exists "own ledger or admin" on public.ledger;
create policy "own ledger or admin" on public.ledger for select to authenticated
  using (customer_id = (select auth.uid()) or (select public.is_admin()));

-- Nobody writes tables directly; every change goes through the functions above.
revoke insert, update, delete, truncate on public.settings, public.materials, public.profiles,
  public.orders, public.payouts, public.ledger from anon, authenticated;

revoke execute on all functions in schema public from public, anon;
grant execute on all functions in schema public to authenticated;
grant execute on function public.public_stats() to anon;
grant execute on function public.leaderboard(text) to anon;
-- Internal helpers are never called directly by the website.
revoke execute on function public.handle_new_user() from authenticated;
revoke execute on function public.new_ref() from authenticated;
revoke execute on function public.lagos_today() from authenticated;
