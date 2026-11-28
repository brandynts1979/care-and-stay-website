-- Isolated Academy acceptance only. Apply after checkout binding, QSR bundle
-- routes and explicit course entitlements. Preserve existing privileges.
begin;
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
 -- The approved sandbox bundle is scoped to one isolated checkout and exact
 -- Academy and recipient grants. Protect old Edge versions before Stripe is called.
 if p_price='price_1UgSjtHJxPBidfhbyvsfGsM6' and (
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
 ) then return jsonb_build_object('result','bundle_not_ready'); end if;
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
commit;
