-- REVIEW ONLY — not in the migration order; do not run on the shared backend without separate approval.
-- Retains the existing function identity, owner, grants, row lock, and decline path.
BEGIN;
DO $review_guard$
BEGIN
 IF NOT EXISTS (
  SELECT 1 FROM pg_catalog.pg_proc p
   WHERE p.oid=pg_catalog.to_regprocedure('public.wm_consent_swap(uuid,boolean)')
    AND p.prosecdef
    AND p.proconfig=ARRAY['search_path=""']::text[]
    AND pg_catalog.md5(p.prosrc)='4c71afd35bd1e718ecf944989f1c223c'
 ) THEN
  RAISE EXCEPTION 'Expected existing Workforce swap consent function does not match; review before applying';
 END IF;
END
$review_guard$;

create or replace function public.wm_consent_swap(p_request uuid,p_accepted boolean)
returns jsonb language plpgsql security definer set search_path='' as $fn$
declare r public.wm_requests%rowtype;
begin
 if auth.uid() is null then raise exception '請先登入';end if;
 select * into r from public.wm_requests where id=p_request for update;
 if not found or r.kind<>'swap' or r.status<>'pending' then raise exception '換班申請已失效';end if;
 if not exists(select 1 from public.wm_members m where m.tenant_id=r.tenant_id and
  m.id=r.target_member_id and m.user_id=auth.uid() and m.status='active')
 then raise exception '只有被換班員工可以確認' using errcode='42501';end if;
 if p_accepted is null then raise exception '請選擇同意或拒絕';end if;
 if p_accepted then
  -- The existing pending request is locked and the active recipient was verified above.
  if r.target_accepted_at is not null then
   return jsonb_build_object('id',p_request,'accepted',true);
  end if;
  update public.wm_requests set target_accepted_at=clock_timestamp() where id=p_request;
 else
  update public.wm_requests set status='rejected',decision_note='對方拒絕換班',decided_at=clock_timestamp() where id=p_request;
 end if;
 insert into public.wm_request_actions(tenant_id,request_id,actor_id,action)
 values(r.tenant_id,p_request,auth.uid(),case when p_accepted then 'swap_accepted_by_target' else 'swap_declined_by_target' end);
 return jsonb_build_object('id',p_request,'accepted',p_accepted);
end $fn$;

COMMIT;
