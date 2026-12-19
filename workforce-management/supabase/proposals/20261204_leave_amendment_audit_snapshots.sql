-- REVIEW ONLY — not in the migration order; do not run on the shared backend without separate approval.
-- Retains the existing function identity, owner, grants and audited decision flow.
BEGIN;
DO $review_guard$
BEGIN
 IF NOT EXISTS (
  SELECT 1 FROM pg_catalog.pg_proc p
   WHERE p.oid=pg_catalog.to_regprocedure('public.wm_review_leave_amendment(uuid,boolean,text)')
    AND p.prosecdef
    AND p.proconfig=ARRAY['search_path=""']::text[]
    AND pg_catalog.md5(p.prosrc)='674247486efc118be9e707ce00d748c3'
 ) THEN
  RAISE EXCEPTION 'Expected existing Workforce amendment review function does not match; review before applying';
 END IF;
END
$review_guard$;

CREATE OR REPLACE FUNCTION public.wm_review_leave_amendment(
 p_amendment uuid,p_approved boolean,p_note text DEFAULT ''
) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO ''
AS $$
DECLARE a public.wm_leave_amendments%rowtype;r public.wm_requests%rowtype;
 v_actor uuid:=auth.uid();v_steps integer;v_required integer;v_policy public.wm_leave_policies%rowtype;
 v_day date;v_until date;v_value jsonb;v_item jsonb;v_begin timestamptz;v_end timestamptz;
 v_year int;v_limit numeric;v_used numeric;v_legacy_grant numeric;
 v_policy_id uuid;
BEGIN
 IF v_actor IS NULL THEN RAISE EXCEPTION '請先登入' USING ERRCODE='42501'; END IF;
 IF p_approved IS NULL OR length(coalesce(p_note,''))>500
 THEN RAISE EXCEPTION '審核資料格式錯誤'; END IF;
 SELECT * INTO a FROM public.wm_leave_amendments WHERE id=p_amendment FOR UPDATE;
 IF NOT FOUND OR a.status<>'pending' THEN RAISE EXCEPTION '這筆日期變更已處理或不存在'; END IF;
 IF NOT wm_private.can_approve_member(a.tenant_id,a.member_id)
 THEN RAISE EXCEPTION '不能審核自己的假單或非管理範圍員工' USING ERRCODE='42501'; END IF;
 SELECT * INTO r FROM public.wm_requests
 WHERE id=a.request_id AND tenant_id=a.tenant_id AND member_id=a.member_id FOR UPDATE;
 IF NOT FOUND OR r.kind<>'leave' OR r.status<>'approved'
   OR r.starts_at<>a.original_starts_at OR r.ends_at<>a.original_ends_at
 THEN RAISE EXCEPTION '原假單已變更，不能套用過期的申請'; END IF;
 IF EXISTS(SELECT 1 FROM public.wm_leave_cancellations c
  WHERE c.request_id=r.id AND c.status='pending')
 THEN RAISE EXCEPTION '已有待審請假取消申請，請先處理'; END IF;
 IF a.proposed_starts_at<=clock_timestamp() OR r.starts_at<=clock_timestamp()
 THEN RAISE EXCEPTION '請假已開始，不可使用一般日期變更流程'; END IF;
 IF EXISTS(SELECT 1 FROM public.wm_period_closures c WHERE c.tenant_id=r.tenant_id
  AND (tstzrange(r.starts_at,r.ends_at,'[)') &&
    tstzrange(make_timestamptz(c.year,c.month,1,0,0,0,'Asia/Taipei'),
     make_timestamptz(c.year,c.month,1,0,0,0,'Asia/Taipei')+interval '1 month','[)')
  OR tstzrange(a.proposed_starts_at,a.proposed_ends_at,'[)') &&
    tstzrange(make_timestamptz(c.year,c.month,1,0,0,0,'Asia/Taipei'),
     make_timestamptz(c.year,c.month,1,0,0,0,'Asia/Taipei')+interval '1 month','[)')))
 THEN RAISE EXCEPTION '有月份已月結，無法直接變更';END IF;
 IF NOT p_approved THEN
   UPDATE public.wm_leave_amendments
     SET status='rejected',decided_by=v_actor,decided_at=clock_timestamp(),
        decision_note=left(coalesce(p_note,''),500) WHERE id=a.id;
 ELSE
   IF EXISTS(SELECT 1 FROM public.wm_leave_amendment_steps
    WHERE amendment_id=a.id AND reviewer_id=v_actor)
   THEN RAISE EXCEPTION '多層簽核須由不同主管核准'; END IF;
   SELECT * INTO v_policy FROM public.wm_leave_policies
    WHERE tenant_id=r.tenant_id AND leave_kind=r.leave_kind
      AND effective_from<=(a.proposed_starts_at AT TIME ZONE 'Asia/Taipei')::date
    ORDER BY effective_from DESC LIMIT 1;
   IF FOUND AND NOT v_policy.is_active THEN
      RAISE EXCEPTION '新期間適用的假別政策已停用'; END IF;
   v_required:=greatest(a.required_steps,coalesce(v_policy.approval_levels,1));
   IF v_required>3 THEN RAISE EXCEPTION '新的假別政策需要更多簽核層數，請由人資調整流程'; END IF;
   SELECT count(*) INTO v_steps FROM public.wm_leave_amendment_steps
    WHERE amendment_id=a.id AND tenant_id=a.tenant_id;
   INSERT INTO public.wm_leave_amendment_steps(tenant_id,amendment_id,step,reviewer_id,note)
     VALUES(a.tenant_id,a.id,v_steps+1,v_actor,left(coalesce(p_note,''),500));
   IF v_steps+1<v_required THEN
     INSERT INTO public.wm_request_actions(tenant_id,request_id,actor_id,action,note)
     VALUES(r.tenant_id,r.id,v_actor,'leave_amendment_stage_'||(v_steps+1),left(p_note,500));
     RETURN jsonb_build_object('id',a.id,'status','pending',
       'completed_steps',v_steps+1,'required_steps',v_required);
   END IF;
   -- Serialize with all concurrent requests/entitlement changes for this member.
   PERFORM 1 FROM public.wm_members WHERE id=r.member_id AND tenant_id=r.tenant_id FOR UPDATE;
   IF EXISTS(SELECT 1 FROM public.wm_requests other
     WHERE other.tenant_id=r.tenant_id AND other.member_id=r.member_id
       AND other.id<>r.id AND other.kind='leave'
       AND other.status IN('pending','approved')
       AND tstzrange(other.starts_at,other.ends_at,'[)') &&
          tstzrange(a.proposed_starts_at,a.proposed_ends_at,'[)'))
   THEN RAISE EXCEPTION '新期間與其他待審或已核准請假重疊'; END IF;
   IF v_policy.id IS NOT NULL AND v_policy.requires_document AND NOT EXISTS(
     SELECT 1 FROM public.wm_request_documents d
      JOIN storage.objects o ON o.bucket_id='wm-private-evidence' AND o.name=d.storage_path
      WHERE d.request_id=r.id AND d.tenant_id=r.tenant_id)
   THEN RAISE EXCEPTION '此假別必須先提供有效證明附件'; END IF;
   v_policy_id:=coalesce(v_policy.id,r.leave_policy_id);
   UPDATE public.wm_requests
   SET starts_at=a.proposed_starts_at,ends_at=a.proposed_ends_at,
       leave_policy_id=v_policy_id
   WHERE id=r.id;
   -- Validate recalculated period balances AFTER the atomic update; any
   -- failure aborts the entire transaction and restores the previous dates.
   v_day:=(a.proposed_starts_at AT TIME ZONE 'Asia/Taipei')::date;
   WHILE (v_day::timestamp AT TIME ZONE 'Asia/Taipei')<a.proposed_ends_at LOOP
     v_value:=wm_private.leave_balance_core(r.tenant_id,r.member_id,v_day);
     SELECT e INTO v_item FROM jsonb_array_elements(v_value) e
       WHERE e->>'kind'=r.leave_kind;
     IF v_item IS NOT NULL THEN
       IF coalesce((v_item->>'balance_required')::boolean,false) AND
         (v_item->>'granted_hours')::numeric+
         (v_item->>'carryover_hours')::numeric-
         (v_item->>'approved_hours')::numeric-
         (v_item->>'pending_hours')::numeric < -0.001
       THEN RAISE EXCEPTION '變更後的假期額度不足（包含待審時數）';END IF;
       v_until:=(v_item->>'ends_before')::date;
     ELSE
       -- Legacy tenants without leave policy: enforce configured grants.
       v_year:=extract(year FROM v_day)::int;
       v_until:=make_date(v_year+1,1,1);
       SELECT sum(hours) INTO v_legacy_grant FROM public.wm_leave_entitlements
         WHERE tenant_id=r.tenant_id AND member_id=r.member_id
          AND year=v_year AND leave_kind=r.leave_kind;
       IF v_legacy_grant IS NOT NULL THEN
         v_begin:=make_date(v_year,1,1)::timestamp AT TIME ZONE 'Asia/Taipei';
         v_end:=v_until::timestamp AT TIME ZONE 'Asia/Taipei';
         SELECT coalesce(sum(extract(epoch FROM least(q.ends_at,v_end)-greatest(q.starts_at,v_begin))/3600),0)
         INTO v_used FROM public.wm_requests q
         WHERE q.tenant_id=r.tenant_id AND q.member_id=r.member_id
           AND q.kind='leave' AND q.leave_kind=r.leave_kind
           AND q.status IN('pending','approved') AND q.starts_at<v_end AND q.ends_at>v_begin;
         IF v_used>v_legacy_grant+0.001 THEN RAISE EXCEPTION '假期額度不足'; END IF;
       END IF;
     END IF;
     IF v_until<=v_day THEN RAISE EXCEPTION '年度假別政策期間錯誤'; END IF;
     v_day:=v_until;
   END LOOP;
   UPDATE public.wm_leave_amendments
    SET status='approved',decided_by=v_actor,decided_at=clock_timestamp(),
        decision_note=left(coalesce(p_note,''),500)
    WHERE id=a.id;
 END IF;
 INSERT INTO public.wm_request_actions(tenant_id,request_id,actor_id,action,note)
 VALUES(r.tenant_id,r.id,v_actor,
  CASE WHEN p_approved THEN 'leave_amendment_approved' ELSE 'leave_amendment_rejected' END,
  left(coalesce(p_note,''),500));
 INSERT INTO public.wm_audit(tenant_id,actor_id,action,target_type,target_id,details)
 VALUES(r.tenant_id,v_actor,'leave_amendment_decided','request',r.id,
  jsonb_build_object('amendment_id',a.id,'decision',
  CASE WHEN p_approved THEN 'approved' ELSE 'rejected' END,
  'before',jsonb_build_object('starts_at',a.original_starts_at,'ends_at',a.original_ends_at,'policy_id',r.leave_policy_id),
  'proposed',jsonb_build_object('starts_at',a.proposed_starts_at,'ends_at',a.proposed_ends_at),
  'after',jsonb_build_object(
   'starts_at',CASE WHEN p_approved THEN a.proposed_starts_at ELSE r.starts_at END,
   'ends_at',CASE WHEN p_approved THEN a.proposed_ends_at ELSE r.ends_at END,
   'policy_id',CASE WHEN p_approved THEN v_policy_id ELSE r.leave_policy_id END)));
 INSERT INTO public.wm_notifications(tenant_id,recipient_member_id,event_key,title,body)
 VALUES(r.tenant_id,r.member_id,'leave_amend:'||a.id||':'||
    CASE WHEN p_approved THEN 'approved' ELSE 'rejected' END,
   '請假日期變更審核結果',
   CASE WHEN p_approved THEN '主管已核准修改請假日期。'
    ELSE '主管已駁回請假日期變更，原核准日期維持不變。' END)
 ON CONFLICT DO NOTHING;
 RETURN jsonb_build_object('id',a.id,'request_id',r.id,
   'status',CASE WHEN p_approved THEN 'approved' ELSE 'rejected' END,
   'completed_steps',CASE WHEN p_approved THEN v_required ELSE 0 END,
   'required_steps',a.required_steps);
END $$;

COMMIT;
