-- Apply after staged_qsr_assessment_cycles.sql and the assessment delivery migration.
-- Preserve existing grants, assessment records and function privileges.
begin;
create or replace function public.academy_issue_qsr_assessment(
  p_location uuid,p_cycle uuid,p_product text,p_actor uuid,p_gm uuid default null
)
returns uuid language plpgsql security invoker set search_path=pg_catalog,public as $$
declare
  loc public.academy_locations%rowtype;
  cycle public.academy_qsr_assessment_cycles%rowtype;
  recipient uuid;
  delivery_expiry timestamptz;
  checked_at timestamptz;
  result uuid;
begin
  if p_product is null or p_product not in ('organizational_360','individual_360')
     or (p_product='organizational_360')<>(p_gm is null) then return null; end if;

  select * into loc from public.academy_locations where id=p_location for update;
  if not found or loc.subscription_status not in ('active','trialing')
    or loc.current_period_end is null
    or not exists(select 1 from public.academy_location_members m
      where m.location_id=p_location and m.user_id=p_actor and m.active and m.role='owner' for share)
  then return null; end if;

  select * into cycle from public.academy_qsr_assessment_cycles
  where id=p_cycle and location_id=p_location;
  if not found then return null; end if;

  select r.target_id,d.period_end into recipient,delivery_expiry
  from public.academy_qsr_bundle_routes r
  join public.academy_qsr_bundle_delivery d using(location_id,product)
  where r.location_id=p_location and r.product=p_product and d.revision=loc.billing_revision
    and d.desired_active and d.period_end is not null and d.acknowledged_at is not null;
  if not found then return null; end if;

  if p_gm is not null then
    if not exists(select 1 from public.academy_qsr_assessment_gms g
      join public.academy_location_members m on m.user_id=g.gm_user_id
      where g.cycle_id=p_cycle and g.gm_user_id=p_gm and m.location_id=p_location and m.active and m.role='gm'
      for share of m) then return null; end if;

    perform pg_advisory_xact_lock(hashtextextended('academy-qsr-gm:'||p_gm::text,0));
    if exists(select 1 from public.academy_qsr_assessment_issuances i
      join public.academy_qsr_assessment_cycles c on c.id=i.cycle_id
      where i.gm_user_id=p_gm and c.id<>p_cycle and c.starts_at<cycle.ends_at and cycle.starts_at<c.ends_at)
    then return null; end if;
  end if;

  -- Membership and advisory locks may have waited past an eligibility cutoff.
  -- Check one wall-clock instant after acquiring them, immediately before issuing.
  checked_at:=clock_timestamp();
  if checked_at<cycle.starts_at or checked_at>=cycle.ends_at
     or checked_at>=loc.current_period_end or checked_at>=delivery_expiry
  then return null; end if;

  insert into public.academy_qsr_assessment_issuances(cycle_id,product,target_id,gm_user_id)
  values(p_cycle,p_product,recipient,p_gm) on conflict(cycle_id,product,gm_user_id) do nothing
  returning id into result;
  if result is null then
    select id into result from public.academy_qsr_assessment_issuances
    where cycle_id=p_cycle and product=p_product and target_id=recipient and gm_user_id is not distinct from p_gm;
  end if;
  return result;
end;
$$;
commit;
