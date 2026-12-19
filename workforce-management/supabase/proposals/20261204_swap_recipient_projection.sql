-- REVIEW ONLY. Outside migration order. Do not apply to the shared backend without authorization.
-- Does not change table policies or permit any write.
BEGIN;
CREATE FUNCTION public.wm_my_swap_invitations(
 p_tenant uuid, p_after uuid DEFAULT NULL, p_limit integer DEFAULT 50
)
RETURNS TABLE(
 request_id uuid, requester_name text,
 source_starts_at timestamptz, source_ends_at timestamptz,
 requested_at timestamptz, status text, target_accepted_at timestamptz
)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=''
AS $fn$
BEGIN
 IF p_limit IS NULL OR p_limit NOT BETWEEN 1 AND 100 THEN
  RAISE EXCEPTION '每頁限 1 至 100 筆' USING ERRCODE='22023';
 END IF;
 RETURN QUERY
  SELECT r.id, sender.display_name, r.starts_at, r.ends_at,
   r.created_at, r.status, r.target_accepted_at
  FROM public.wm_requests r
  JOIN public.wm_members recipient
   ON recipient.tenant_id=r.tenant_id AND recipient.id=r.target_member_id
  JOIN public.wm_members sender
   ON sender.tenant_id=r.tenant_id AND sender.id=r.member_id
  WHERE r.tenant_id=p_tenant AND r.kind='swap'
    AND recipient.user_id=(SELECT auth.uid()) AND recipient.status='active'
    AND (p_after IS NULL OR r.id>p_after)
  ORDER BY r.id LIMIT p_limit;
END
$fn$;
REVOKE ALL ON FUNCTION public.wm_my_swap_invitations(uuid,uuid,integer) FROM PUBLIC,anon,service_role;
GRANT EXECUTE ON FUNCTION public.wm_my_swap_invitations(uuid,uuid,integer) TO authenticated;
COMMIT;
