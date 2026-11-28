-- Isolated Academy staging. Apply after staged_qsr_sandbox_checkout_readiness.sql.
-- Keep existing linked subscription reconciliation and cancellation unchanged.
begin;
-- Recheck the same staging allowance at reservation and first paid binding.
create function academy_internal.qsr_sandbox_bundle_ready(p_location uuid)
returns boolean language sql security invoker set search_path=pg_catalog,public as $$
 select not (
   p_location<>'628d8cc1-384f-4be3-9474-8a2afe8e33d9'
   or not exists(
     select 1 from public.academy_qsr_bundle_routes
     where location_id=p_location and product='organizational_360'
       and target_id='5e9124ab-254e-4534-af76-7f2971bd231c'
   )
   or not exists(
     select 1 from public.academy_qsr_bundle_routes
     where location_id=p_location and product='individual_360'
       and target_id='04d1b532-bd43-4de6-bba7-20eae512f288'
   )
   or not exists(
     select 1 from public.academy_location_course_entitlements g
     join public.academy_courses c on c.id=g.course_id
     where g.location_id=p_location and g.active
       and (g.expires_at is null or g.expires_at>clock_timestamp())
       and c.published and c.slug='stay-culture-leadership-academy-qsr-v2'
   )
 );
$$;
revoke all on function academy_internal.qsr_sandbox_bundle_ready(uuid) from public, anon, authenticated;
grant execute on function academy_internal.qsr_sandbox_bundle_ready(uuid) to service_role;
CREATE OR REPLACE FUNCTION public.academy_reserve_checkout(p_location uuid, p_owner uuid, p_email text, p_price text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SET search_path TO 'pg_catalog', 'public'
AS $function$
declare loc public.academy_locations%rowtype; attempt public.academy_checkout_attempts%rowtype;
begin
 select * into loc from public.academy_locations where id=p_location for update;
 if not found or loc.billing_owner_id<>p_owner or not exists(
   select 1 from public.academy_location_members m where m.location_id=p_location and m.user_id=p_owner and m.active and m.role='owner'
 ) then return jsonb_build_object('result','forbidden'); end if;
 -- Existing linked accounts use the portal. Replacement requires a separately
 -- verified terminal-subscription workflow, not a second Checkout.
 if loc.stripe_subscription_id is not null or loc.subscription_status not in ('pending','canceled') then
   return jsonb_build_object('result','existing_subscription');
 end if;
 if p_price='price_1UgSjtHJxPBidfhbyvsfGsM6'
    and not academy_internal.qsr_sandbox_bundle_ready(p_location)
 then return jsonb_build_object('result','bundle_not_ready'); end if;
 select * into attempt from public.academy_checkout_attempts where location_id=p_location and state='pending' for update;
 if not found then
   insert into public.academy_checkout_attempts(location_id,owner_id,price_id,owner_email,customer_id)
   values(p_location,p_owner,p_price,p_email,loc.stripe_customer_id) returning * into attempt;
 end if;
 if attempt.owner_id<>p_owner or attempt.price_id<>p_price or attempt.owner_email<>p_email or attempt.customer_id is distinct from loc.stripe_customer_id then
   return jsonb_build_object('result','review_required');
 end if;
 return jsonb_build_object('result','reserved','attempt',to_jsonb(attempt));
end $function$;
CREATE OR REPLACE FUNCTION public.academy_bind_checkout_atomic(p_location uuid, p_revision bigint, p_attempt uuid, p_session text, p_owner uuid, p_price text, p_event_id text, p_event_type text, p_subscription text, p_customer text, p_status text, p_period_end timestamp with time zone)
 RETURNS text
 LANGUAGE plpgsql
 SET search_path TO 'pg_catalog', 'public'
AS $function$
declare loc public.academy_locations%rowtype; attempt public.academy_checkout_attempts%rowtype; result text;
begin
 select * into loc from public.academy_locations where id=p_location for update;
 if not found then return 'not_found'; end if;
 select * into attempt from public.academy_checkout_attempts where id=p_attempt and location_id=p_location for update;
 if not found or p_session is null or attempt.stripe_session_id is null or attempt.stripe_session_id is distinct from p_session or attempt.owner_id<>p_owner or attempt.price_id<>p_price
   or loc.billing_owner_id<>p_owner or not exists(select 1 from public.academy_location_members m where m.location_id=p_location and m.user_id=p_owner and m.active and m.role='owner')
   or (attempt.customer_id is not null and attempt.customer_id<>p_customer)
   or p_event_type not in ('checkout.session.completed','checkout.session.async_payment_succeeded')
 then return 'mismatch'; end if;
 if attempt.state='bound' then
   if attempt.bound_subscription_id=p_subscription and loc.stripe_subscription_id=p_subscription then return 'duplicate'; end if;
   return 'mismatch';
 end if;
 if attempt.state<>'pending' or loc.stripe_subscription_id is not null or p_status not in ('active','trialing') then return 'mismatch'; end if;
 -- Checkout may have been open while the protected route or grant changed.
 if p_price='price_1UgSjtHJxPBidfhbyvsfGsM6'
    and not academy_internal.qsr_sandbox_bundle_ready(p_location)
 then return 'bundle_not_ready'; end if;
 result:=public.academy_reconcile_subscription_atomic(p_location,p_revision,p_event_id,p_event_type,p_subscription,p_customer,p_status,p_period_end);
 if result='applied' then
   update public.academy_checkout_attempts set state='bound',bound_subscription_id=p_subscription where id=p_attempt;
 end if;
 return result;
end $function$;
commit;
