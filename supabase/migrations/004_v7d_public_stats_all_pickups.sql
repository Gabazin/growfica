-- Growfica migration v7d (18 Nov 2026): the home-page total counts every credited pickup, whoever booked it.
-- Set orders.hide_from_stats = true on any pickup that should not count (for example a test booking).
alter table public.orders add column if not exists hide_from_stats boolean not null default false;

create or replace function public.public_stats() returns json
language sql stable security definer set search_path = public as $$
  select json_build_object(
    'kg', coalesce(sum(o.total_kg), 0),
    'pickups', count(*),
    'households', count(distinct o.customer_id))
  from public.orders o
  where o.status = 'credited' and not o.hide_from_stats
$$;
grant execute on function public.public_stats() to anon, authenticated;
