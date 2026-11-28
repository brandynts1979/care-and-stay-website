-- Apply after staged_qsr_bundle_retry.sql. Preserve role grants and queue rows.
begin;
CREATE OR REPLACE FUNCTION public.academy_finish_qsr_bundle_delivery(p_location uuid, p_product text, p_target uuid, p_revision bigint, p_lease uuid, p_success boolean)
 RETURNS boolean
 LANGUAGE plpgsql
 SET search_path TO 'pg_catalog', 'public'
AS $function$
declare
 checked_at timestamptz;
 expires_at timestamptz;
begin
 if p_lease is null or p_success is null then return false; end if;

 -- Hold the exact revision's queue row before checking a wall-clock deadline.
 select d.lease_until into expires_at
 from public.academy_qsr_bundle_delivery d
 join public.academy_qsr_bundle_routes r using (location_id,product)
 where d.location_id=p_location and d.product=p_product and d.revision=p_revision
   and d.acknowledged_at is null and d.lease_token=p_lease and r.target_id=p_target
 for update of d;
 if not found then return false; end if;

 checked_at:=clock_timestamp();
 if expires_at<=checked_at then return false; end if;

 update public.academy_qsr_bundle_delivery d
 set acknowledged_at=case when p_success then checked_at else null end,
     next_attempt_at=case when p_success then checked_at
       else checked_at+make_interval(secs=>least(3600,15*power(2,least(d.attempt_count,8)))::double precision) end,
     lease_token=null,lease_until=null
 where d.location_id=p_location and d.product=p_product;
 return found;
end $function$;
commit;
