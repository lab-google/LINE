-- REJECTED PRIVACY DESIGN, NON-ADOPTABLE. DO NOT RUN: employee code is not authorization.
-- REVIEW ONLY. No shared policy/DDL/apply without coordinated approval.
BEGIN;
CREATE FUNCTION public.wm_swap_target_options(
 p_tenant uuid,p_source uuid,p_target_code text,p_target_day date,p_after uuid DEFAULT NULL
)
RETURNS TABLE(shift_id uuid,starts_at timestamptz,ends_at timestamptz)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=''
AS $fn$
 SELECT target.id,target.starts_at,target.ends_at
 FROM public.wm_shifts own
 JOIN public.wm_members requester
   ON requester.id=own.member_id AND requester.tenant_id=own.tenant_id
 JOIN public.wm_members coworker
   ON coworker.tenant_id=own.tenant_id AND coworker.employee_code=btrim(p_target_code)
 JOIN public.wm_shifts target
   ON target.tenant_id=coworker.tenant_id AND target.member_id=coworker.id
 WHERE p_tenant=own.tenant_id AND own.id=p_source
   AND requester.user_id=(SELECT auth.uid()) AND requester.status='active'
   AND coworker.status='active' AND requester.id<>coworker.id
   AND length(btrim(p_target_code)) BETWEEN 1 AND 80 AND isfinite(p_target_day)
   AND own.status='published' AND target.status='published'
   AND own.starts_at>statement_timestamp() AND target.starts_at>statement_timestamp()
   AND target.starts_at>=p_target_day::timestamp AT TIME ZONE 'Asia/Taipei'
   AND target.starts_at<(p_target_day+1)::timestamp AT TIME ZONE 'Asia/Taipei'
   AND NOT EXISTS(
    SELECT 1 FROM public.wm_requests r WHERE r.tenant_id=own.tenant_id
      AND r.source_shift_id=own.id AND r.kind='swap' AND r.status='pending'
   )
   -- Check both assignments remain in the employment period and primary or authorized support branches.
   AND (coworker.hired_on IS NULL OR coworker.hired_on<=(own.starts_at AT TIME ZONE 'Asia/Taipei')::date)
   AND (coworker.left_on IS NULL OR coworker.left_on>=(own.starts_at AT TIME ZONE 'Asia/Taipei')::date)
   AND (requester.hired_on IS NULL OR requester.hired_on<=(target.starts_at AT TIME ZONE 'Asia/Taipei')::date)
   AND (requester.left_on IS NULL OR requester.left_on>=(target.starts_at AT TIME ZONE 'Asia/Taipei')::date)
   AND (coworker.branch_id=own.branch_id OR EXISTS(
    SELECT 1 FROM public.wm_member_branches mb
      WHERE mb.tenant_id=own.tenant_id AND mb.member_id=coworker.id AND mb.branch_id=own.branch_id
        AND mb.active_from<=(own.starts_at AT TIME ZONE 'Asia/Taipei')::date
        AND (mb.active_until IS NULL OR mb.active_until>=(own.starts_at AT TIME ZONE 'Asia/Taipei')::date)
   ))
   AND (requester.branch_id=target.branch_id OR EXISTS(
    SELECT 1 FROM public.wm_member_branches mb
      WHERE mb.tenant_id=own.tenant_id AND mb.member_id=requester.id AND mb.branch_id=target.branch_id
        AND mb.active_from<=(target.starts_at AT TIME ZONE 'Asia/Taipei')::date
        AND (mb.active_until IS NULL OR mb.active_until>=(target.starts_at AT TIME ZONE 'Asia/Taipei')::date)
   ))
   AND (p_after IS NULL OR target.id>p_after)
 ORDER BY target.id LIMIT 20;
$fn$;
REVOKE ALL ON FUNCTION public.wm_swap_target_options(uuid,uuid,text,date,uuid) FROM PUBLIC,anon,service_role;
GRANT EXECUTE ON FUNCTION public.wm_swap_target_options(uuid,uuid,text,date,uuid) TO authenticated;
COMMIT;
