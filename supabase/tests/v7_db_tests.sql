-- Growfica database tests (v7). Run the whole file in the SQL editor of a project that has
-- migrations 001-004 applied. Everything runs inside one DO block that ends with
-- `raise exception 'GFTEST ...'`, so every change rolls back: no test users, config rows or
-- notifications are left behind. Read the results from the error message: each check is
-- {"t": name, "ok": true/false, "v": value seen}.
do $test$
declare
  res jsonb := '[]'::jsonb;
  c1 uuid := gen_random_uuid(); c2 uuid := gen_random_uuid(); rp uuid := gen_random_uuid(); ad uuid := gen_random_uuid();
  o1 public.orders; o2 public.orders; o3 public.orders; x public.orders; l public.ledger; po public.payouts;
  n int; n2 int; t text; j json; ok boolean; q0 int; q1 int; d date := public.lagos_today();
begin
  -- test-only config (rolled back with everything else)
  perform private.put('push_url', 'https://example.invalid/functions/v1/push');
  perform private.put('push_hook_secret', 'test-secret');
  insert into auth.users (id, email, raw_user_meta_data, aud, role) values
    (c1, 'gf-test-c1@example.invalid', '{"phone":"2340000000001","name":"Test Customer One"}', 'authenticated', 'authenticated'),
    (c2, 'gf-test-c2@example.invalid', '{"phone":"2340000000002","name":"Test Customer Two"}', 'authenticated', 'authenticated'),
    (rp, 'gf-test-rp@example.invalid', '{"phone":"2340000000003","name":"Test Rep"}', 'authenticated', 'authenticated'),
    (ad, 'gf-test-ad@example.invalid', '{"phone":"2340000000004","name":"Test Admin"}', 'authenticated', 'authenticated');
  update public.profiles set role = 'rep' where id = rp;
  update public.profiles set role = 'admin' where id = ad;
  -- silence notifications to the real staff during the test: count only test users
  -- ===== customer books =====
  perform set_config('request.jwt.claims', json_build_object('sub', c1, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  perform public.save_profile('Test Customer One', 'Household', 'Eti-Osa', '1 Test Street', true);
  select * into o1 from public.book_pickup(d + 1, 'morning', '{}'::jsonb, 'gate', '{"pet":200}'::jsonb);
  select * into o2 from public.book_pickup(d + 2, 'afternoon', '{"alu":3}'::jsonb, '', '{}'::jsonb);
  select * into o3 from public.book_pickup(d + 1, 'evening', '{}'::jsonb, '', '{"pet":200}'::jsonb);
  execute 'reset role';
  select count(*) into n from public.notifications where user_id in (rp, ad) and kind = 'new_order';
  res := res || jsonb_build_object('t', 'new order notifies test rep + admin (3 orders x 2)', 'ok', n = 6, 'v', n);
  select body into t from public.notifications where user_id = ad and order_id = o1.id;
  res := res || jsonb_build_object('t', 'new order text', 'ok', t like 'Test C. · % · about 4.0 kg (200 PET bottles)', 'v', t);
  -- alerts config + alert queued on a new order
  perform private.put('wa_phone', '+2340000000004'); perform private.put('wa_apikey', '123456');
  perform private.put('tg_token', '123456789:AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA'); perform private.put('tg_chat', '42');
  select count(*) into q0 from net.http_request_queue where url like 'https://api.callmebot.com/%' or url like 'https://api.telegram.org/%';
  perform set_config('request.jwt.claims', json_build_object('sub', c2, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  perform public.save_profile('Test Customer Two', 'Household', 'Ikeja', '2 Test Road', true);
  perform public.book_pickup(d, 'evening', '{"metal":5}'::jsonb, '', '{}'::jsonb);
  execute 'reset role';
  select count(*) into q1 from net.http_request_queue where url like 'https://api.callmebot.com/%' or url like 'https://api.telegram.org/%';
  res := res || jsonb_build_object('t', 'new order queues WhatsApp + Telegram alert', 'ok', q1 - q0 = 2, 'v', q1 - q0);
  select url into t from net.http_request_queue where url like 'https://api.callmebot.com/%' order by id desc limit 1;
  res := res || jsonb_build_object('t', 'WhatsApp alert url has no address/phone of customer', 'ok', t not like '%Test%Road%' and t like '%apikey=123456%', 'v', left(t, 220));

  -- ===== rep claims and proposes =====
  perform set_config('request.jwt.claims', json_build_object('sub', rp, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  perform public.claim_pickup(o1.id); perform public.claim_pickup(o2.id); perform public.claim_pickup(o3.id);
  begin perform public.propose_reschedule(o1.id, d + 9, 'morning', 'batching'); ok := false; t := 'no error';
  exception when others then ok := sqlerrm like 'You can move a pickup up to 7 days%'; t := sqlerrm; end;
  res := res || jsonb_build_object('t', 'propose beyond 7 days rejected', 'ok', ok, 'v', t);
  begin perform public.propose_reschedule(o1.id, d + 4, 'morning', '  '); ok := false; t := 'no error';
  exception when others then ok := sqlerrm like 'Tell the customer why%'; t := sqlerrm; end;
  res := res || jsonb_build_object('t', 'propose needs a reason', 'ok', ok, 'v', t);
  begin perform public.propose_reschedule(o1.id, d - 1, 'morning', 'x'); ok := false; t := 'no error';
  exception when others then ok := sqlerrm like 'Pick today%'; t := sqlerrm; end;
  res := res || jsonb_build_object('t', 'propose in the past rejected', 'ok', ok, 'v', t);
  select * into x from public.propose_reschedule(o1.id, d + 8, 'afternoon', 'Collecting several pickups in Eti-Osa that day');
  res := res || jsonb_build_object('t', 'propose +7 from customer date ok', 'ok', x.proposal_state = 'pending' and x.pickup_date = d + 1, 'v', x.proposal_state);
  begin perform public.propose_reschedule(o1.id, d + 3, 'morning', 'again'); ok := false; t := 'no error';
  exception when others then ok := sqlerrm like 'A new time has already%'; t := sqlerrm; end;
  res := res || jsonb_build_object('t', 'only one proposal', 'ok', ok, 'v', t);
  perform public.propose_reschedule(o2.id, d + 3, 'morning', 'Batching');
  perform public.propose_reschedule(o3.id, d + 2, 'morning', 'Batching');
  execute 'reset role';
  select count(*) into n from public.notifications where user_id = c1 and kind = 'assigned';
  res := res || jsonb_build_object('t', 'customer told rep has pickup x3', 'ok', n = 3, 'v', n);
  select body into t from public.notifications where user_id = c1 and kind = 'proposal' and order_id = o1.id;
  res := res || jsonb_build_object('t', 'proposal message', 'ok', t like 'Test R. suggests % instead of %: Collecting several pickups in Eti-Osa that day Open Growfica%', 'v', t);

  -- ===== customer answers =====
  perform set_config('request.jwt.claims', json_build_object('sub', c2, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  begin perform public.respond_reschedule(o1.id, true); ok := false; t := 'no error';
  exception when others then ok := sqlerrm = 'Pickup not found.'; t := sqlerrm; end;
  res := res || jsonb_build_object('t', 'other customer cannot answer', 'ok', ok, 'v', t);
  begin perform public.propose_reschedule(o1.id, d + 3, 'morning', 'x'); ok := false; t := 'no error';
  exception when others then ok := sqlerrm like 'Only Growfica reps%'; t := sqlerrm; end;
  res := res || jsonb_build_object('t', 'customer cannot propose', 'ok', ok, 'v', t);
  perform set_config('request.jwt.claims', json_build_object('sub', c1, 'role', 'authenticated')::text, true);
  select * into x from public.respond_reschedule(o1.id, true);
  res := res || jsonb_build_object('t', 'accept moves the date', 'ok', x.pickup_date = d + 8 and x.slot = 'afternoon' and x.original_date = d + 1 and x.original_slot = 'morning' and x.proposal_state = 'accepted', 'v', x.pickup_date);
  select * into x from public.respond_reschedule(o2.id, false);
  res := res || jsonb_build_object('t', 'reject keeps the date', 'ok', x.pickup_date = d + 2 and x.slot = 'afternoon' and x.proposal_state = 'rejected' and x.original_date is null, 'v', x.proposal_state);
  begin perform public.respond_reschedule(o2.id, true); ok := false; t := 'no error';
  exception when others then ok := sqlerrm like 'There is no new time%'; t := sqlerrm; end;
  res := res || jsonb_build_object('t', 'cannot answer twice', 'ok', ok, 'v', t);
  execute 'reset role';
  select count(*) into n from public.notifications where user_id = rp and kind in ('proposal_ok','proposal_no');
  res := res || jsonb_build_object('t', 'rep told of accept + reject', 'ok', n = 2, 'v', n);

  -- release withdraws a pending proposal; a new rep may propose again
  perform set_config('request.jwt.claims', json_build_object('sub', rp, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  select * into x from public.release_pickup(o3.id);
  res := res || jsonb_build_object('t', 'release withdraws pending proposal', 'ok', x.proposal_state = 'withdrawn' and x.status = 'requested', 'v', x.proposal_state);
  perform public.claim_pickup(o3.id);
  select * into x from public.propose_reschedule(o3.id, d + 5, 'evening', 'Batching');
  res := res || jsonb_build_object('t', 'can propose again after withdrawal', 'ok', x.proposal_state = 'pending', 'v', x.proposal_state);
  -- accepted pickup: release and re-claim, no second proposal
  perform public.release_pickup(o1.id); perform public.claim_pickup(o1.id);
  begin perform public.propose_reschedule(o1.id, d + 8, 'morning', 'again'); ok := false; t := 'no error';
  exception when others then ok := sqlerrm like 'A new time has already%'; t := sqlerrm; end;
  res := res || jsonb_build_object('t', 'no second proposal after accept', 'ok', ok, 'v', t);
  execute 'reset role';
  select count(*) into n from public.notifications where user_id = c1 and kind = 'proposal_withdrawn';
  res := res || jsonb_build_object('t', 'customer told proposal withdrawn', 'ok', n = 1, 'v', n);

  -- expired: original date passed with no answer
  update public.orders set pickup_date = d - 1 where id = o3.id;
  perform set_config('request.jwt.claims', json_build_object('sub', c1, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  begin perform public.respond_reschedule(o3.id, true); ok := false; t := 'no error';
  exception when others then ok := sqlerrm like 'This proposal has expired%'; t := sqlerrm; end;
  res := res || jsonb_build_object('t', 'no answer after original date = expired', 'ok', ok, 'v', t);
  execute 'reset role';
  update public.orders set pickup_date = d + 1 where id = o3.id;

  -- ===== weigh, confirm, credit =====
  perform set_config('request.jwt.claims', json_build_object('sub', rp, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  perform public.set_enroute(o2.id);
  perform public.log_weights(o2.id, '{"alu":3.2}'::jsonb);
  perform public.log_weights(o2.id, '{"alu":3.0}'::jsonb);
  execute 'reset role';
  select count(*) into n from public.notifications where user_id = c1 and kind = 'weighed' and order_id = o2.id;
  select count(*) into n2 from public.notifications where user_id = c1 and kind = 'enroute' and order_id = o2.id;
  res := res || jsonb_build_object('t', 'weighed + re-weighed + on the way messages', 'ok', n = 2 and n2 = 1, 'v', n || '/' || n2);
  perform set_config('request.jwt.claims', json_build_object('sub', c1, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  perform public.confirm_weight(o2.id);
  perform set_config('request.jwt.claims', json_build_object('sub', rp, 'role', 'authenticated')::text, true);
  perform public.complete_pickup(o2.id);
  execute 'reset role';
  select body into t from public.notifications where user_id = c1 and kind = 'credit' and order_id = o2.id;
  res := res || jsonb_build_object('t', 'credit message', 'ok', t = 'Pickup ' || o2.ref || ': 150 $G (₦1,500) credited.', 'v', t);
  select count(*) into n from public.notifications where user_id = rp and kind = 'confirmed';
  res := res || jsonb_build_object('t', 'rep told customer confirmed', 'ok', n = 1, 'v', n);

  -- ===== admin sends $G =====
  perform set_config('request.jwt.claims', json_build_object('sub', rp, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  begin perform public.admin_send_g(c1, 50, 'x'); ok := false; t := 'no error';
  exception when others then ok := sqlerrm = 'Admins only.'; t := sqlerrm; end;
  res := res || jsonb_build_object('t', 'rep cannot send $G', 'ok', ok, 'v', t);
  perform set_config('request.jwt.claims', json_build_object('sub', ad, 'role', 'authenticated')::text, true);
  begin perform public.admin_send_g(ad, 50, 'x'); ok := false; t := 'no error';
  exception when others then ok := sqlerrm like 'You can''t send $G to your own%'; t := sqlerrm; end;
  res := res || jsonb_build_object('t', 'admin cannot send to self', 'ok', ok, 'v', t);
  begin perform public.admin_send_g(rp, 50, 'x'); ok := false; t := 'no error';
  exception when others then ok := sqlerrm like '$G can only be sent to customer%'; t := sqlerrm; end;
  res := res || jsonb_build_object('t', 'cannot send to a rep', 'ok', ok, 'v', t);
  begin perform public.admin_send_g(c1, 501, 'x'); ok := false; t := 'no error';
  exception when others then ok := sqlerrm like 'You can send up to 500 $G (₦5,000)%'; t := sqlerrm; end;
  res := res || jsonb_build_object('t', 'cap of 500 $G', 'ok', ok, 'v', t);
  begin perform public.admin_send_g(c1, 50, ' '); ok := false; t := 'no error';
  exception when others then ok := sqlerrm like 'Add a reason%'; t := sqlerrm; end;
  res := res || jsonb_build_object('t', 'send needs a reason', 'ok', ok, 'v', t);
  select * into l from public.admin_send_g(c1, 20, 'Thanks for accepting a later pickup');
  res := res || jsonb_build_object('t', 'send creates ledger adjustment', 'ok', l.kind = 'adjustment' and l.amount_g = 20 and l.note = 'From Growfica: Thanks for accepting a later pickup' and l.created_by = ad, 'v', l.note);
  -- old 5-argument settings call still works, new ones save
  perform public.save_settings(10, 3, 50, null, '2348000000000');
  perform public.save_settings(10, 3, 50, null, '2348000000000', 300, 5);
  execute 'reset role';
  select body into t from public.notifications where user_id = c1 and kind = 'credit' and order_id is null;
  res := res || jsonb_build_object('t', 'customer told of $G from Growfica', 'ok', t = 'From Growfica: Thanks for accepting a later pickup (₦200).', 'v', t);
  select max_send_g || '/' || reschedule_days into t from public.settings;
  res := res || jsonb_build_object('t', 'settings save cap + days', 'ok', t = '300/5', 'v', t);

  -- ===== cash-out =====
  perform set_config('request.jwt.claims', json_build_object('sub', c1, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  select * into po from public.request_cashout(100, 'GTBank', '0123456789', 'Test Customer One');
  perform set_config('request.jwt.claims', json_build_object('sub', ad, 'role', 'authenticated')::text, true);
  perform public.mark_paid(po.id, 'TRF123');
  execute 'reset role';
  select count(*) into n from public.notifications where user_id = ad and kind = 'cashout';
  select body into t from public.notifications where user_id = c1 and kind = 'paid';
  res := res || jsonb_build_object('t', 'cash-out request + paid messages', 'ok', n = 1 and t = 'GTBank ••6789 · ref TRF123.', 'v', n || ' ' || coalesce(t, 'null'));

  -- ===== dispute =====
  perform set_config('request.jwt.claims', json_build_object('sub', rp, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  perform public.log_weights(o3.id, '{"pet":3.5}'::jsonb);
  perform set_config('request.jwt.claims', json_build_object('sub', c1, 'role', 'authenticated')::text, true);
  perform public.dispute_weight(o3.id, 'I had 3 bags');
  execute 'reset role';
  select count(*) into n from public.notifications where (user_id = rp or user_id = ad) and kind = 'disputed';
  res := res || jsonb_build_object('t', 'dispute tells rep + admin', 'ok', n = 2, 'v', n);

  -- ===== notifications access =====
  perform set_config('request.jwt.claims', json_build_object('sub', c1, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  select count(*) into n from public.notifications;
  select count(*) into n2 from public.notifications where user_id <> c1;
  res := res || jsonb_build_object('t', 'customer sees only own notifications', 'ok', n > 5 and n2 = 0, 'v', n || '/' || n2);
  select public.mark_notifications_read() into n2;
  res := res || jsonb_build_object('t', 'mark read', 'ok', n2 = n, 'v', n2);
  begin perform public.notify_user(c2, 'x', 'spam', 'spam'); ok := false; t := 'no error';
  exception when others then ok := sqlerrm like 'permission denied%'; t := sqlerrm; end;
  res := res || jsonb_build_object('t', 'customer cannot create notifications', 'ok', ok, 'v', t);
  begin perform public.send_admin_alert('spam'); ok := false; t := 'no error';
  exception when others then ok := sqlerrm like 'permission denied%'; t := sqlerrm; end;
  res := res || jsonb_build_object('t', 'customer cannot send alerts', 'ok', ok, 'v', t);
  begin perform public.push_config(); ok := false; t := 'no error';
  exception when others then ok := sqlerrm like 'permission denied%'; t := sqlerrm; end;
  res := res || jsonb_build_object('t', 'customer cannot read push keys', 'ok', ok, 'v', t);
  begin perform public.get_alert_setup(); ok := false; t := 'no error';
  exception when others then ok := sqlerrm = 'Admins only.'; t := sqlerrm; end;
  res := res || jsonb_build_object('t', 'customer cannot read alert setup', 'ok', ok, 'v', t);
  begin perform count(*) from private.config; ok := false; t := 'no error';
  exception when others then ok := sqlerrm like 'permission denied%'; t := sqlerrm; end;
  res := res || jsonb_build_object('t', 'customer cannot read private config', 'ok', ok, 'v', t);
  begin insert into public.notifications (user_id, kind, title) values (c2, 'x', 'x'); ok := false; t := 'no error';
  exception when others then ok := sqlerrm like 'permission denied%'; t := sqlerrm; end;
  res := res || jsonb_build_object('t', 'customer cannot insert notifications directly', 'ok', ok, 'v', t);
  -- push subscriptions
  begin perform public.save_push_sub('https://evil.example.com/x', repeat('A', 87), repeat('B', 22)); ok := false; t := 'no error';
  exception when others then ok := sqlerrm like 'This browser%'; t := sqlerrm; end;
  res := res || jsonb_build_object('t', 'push endpoint host allowlist', 'ok', ok, 'v', t);
  perform public.save_push_sub('https://fcm.googleapis.com/fcm/send/abc123', repeat('A', 87), repeat('B', 22));
  execute 'reset role';
  select count(*) into q0 from net.http_request_queue where url = 'https://example.invalid/functions/v1/push';
  perform set_config('request.jwt.claims', json_build_object('sub', ad, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  perform public.admin_send_g(c1, 10, 'Push test');
  execute 'reset role';
  select count(*) into q1 from net.http_request_queue where url = 'https://example.invalid/functions/v1/push';
  res := res || jsonb_build_object('t', 'notification queues phone push', 'ok', q1 - q0 = 1, 'v', q1 - q0);
  select convert_from(body, 'UTF8') into t from net.http_request_queue where url = 'https://example.invalid/functions/v1/push' order by id desc limit 1;
  res := res || jsonb_build_object('t', 'push body carries title + subscription', 'ok', t like '%+10 $G from Growfica%' and t like '%fcm.googleapis.com%', 'v', left(t, 160));
  select headers::text into t from net.http_request_queue where url = 'https://example.invalid/functions/v1/push' order by id desc limit 1;
  res := res || jsonb_build_object('t', 'push carries hook secret', 'ok', t like '%test-secret%', 'v', t);

  -- ===== alert setup =====
  perform set_config('request.jwt.claims', json_build_object('sub', ad, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  select public.save_alert_setup('0800 000 0000', '654321', null, null, array['order','cashout','cancel']) into j;
  res := res || jsonb_build_object('t', 'alert setup saved + masked', 'ok', j->>'wa_phone' = '+2348000000000' and (j->>'wa_key_set')::boolean and j::text not like '%654321%' and j::text not like '%AAAAAAAA%', 'v', j);
  begin perform public.save_alert_setup(null, null, 'not-a-token', null, null); ok := false; t := 'no error';
  exception when others then ok := sqlerrm like 'That doesn''t look like a Telegram%'; t := sqlerrm; end;
  res := res || jsonb_build_object('t', 'bad telegram token rejected', 'ok', ok, 'v', t);
  select public.test_alert() into j;
  res := res || jsonb_build_object('t', 'test alert queues both', 'ok', (j::jsonb ? 'wa') and (j::jsonb ? 'tg'), 'v', j);
  select public.alert_check(j::jsonb) into j;
  res := res || jsonb_build_object('t', 'alert check pending before send', 'ok', (j->'wa'->>'pending')::boolean, 'v', j);
  select public.save_alert_setup(null, null, null, null, array[]::text[]) into j;
  res := res || jsonb_build_object('t', 'all alert types off', 'ok', json_array_length(j->'events') = 0, 'v', j->'events');
  -- site photos
  perform public.save_site_photo('hero', 'site/hero-1731900000.jpg', 'Weighing bottles in Lekki');
  begin perform public.save_site_photo('banner', 'site/x.jpg', ''); ok := false; t := 'no error';
  exception when others then ok := sqlerrm = 'Unknown photo spot.'; t := sqlerrm; end;
  res := res || jsonb_build_object('t', 'unknown photo slot rejected', 'ok', ok, 'v', t);
  execute 'reset role';
  execute 'set local role anon';
  select count(*) into n from public.site_photos where slot = 'hero';
  res := res || jsonb_build_object('t', 'visitors can read site photos', 'ok', n = 1, 'v', n);
  begin perform public.save_site_photo('hero', 'site/hero-2.jpg', ''); ok := false; t := 'no error';
  exception when others then ok := sqlerrm like 'permission denied%'; t := sqlerrm; end;
  res := res || jsonb_build_object('t', 'visitors cannot save photos', 'ok', ok, 'v', t);
  execute 'reset role';
  -- customer orders view still fine
  select count(*) into n from public.orders where customer_id = c1;
  res := res || jsonb_build_object('t', 'orders intact', 'ok', n = 3, 'v', n);

  raise exception 'GFTEST %', res::text;
end
$test$;
