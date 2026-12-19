-- REVIEW ONLY. Not in the migration order. Do not run on the shared backend without approval.
-- Keep the existing function signature, security context and execute privileges.
BEGIN;
DO $review_guard$
BEGIN
 IF NOT EXISTS (
  SELECT 1 FROM pg_catalog.pg_proc p
   WHERE p.oid=pg_catalog.to_regprocedure('public.wm_month_report(uuid,integer,integer)')
    AND p.prosecdef AND p.provolatile='s'
    AND p.proconfig=ARRAY['search_path=""']::text[]
    AND pg_catalog.md5(p.prosrc)='274bb881172e044f5da3287c1dcc87d9'
 ) THEN
  RAISE EXCEPTION 'Expected existing Workforce month report function does not match; review before applying';
 END IF;
END
$review_guard$;

CREATE OR REPLACE FUNCTION public.wm_month_report(p_tenant uuid,p_year int,p_month int)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $fn$
DECLARE v_report jsonb;v_role text;v_visible_rows jsonb;
BEGIN
 v_role:=wm_private.my_role(p_tenant);
 IF auth.uid() IS NULL OR COALESCE(v_role NOT IN ('owner','hr','manager'), TRUE) THEN
  RAISE EXCEPTION '沒有查看企業工時彙整權限' USING errcode='42501';END IF;
 v_report:=wm_private.month_report_core(p_tenant,p_year,p_month);
 IF v_role='manager' THEN
   SELECT coalesce(jsonb_agg(row_data - 'hourly_rate' - 'estimated_cost' ORDER BY position),'[]'::jsonb)
     INTO v_visible_rows
     FROM jsonb_array_elements(v_report->'rows') WITH ORDINALITY AS r(row_data,position)
    WHERE wm_private.member_visible(p_tenant,(row_data->>'member_id')::uuid);
   v_report:=jsonb_set(jsonb_set(v_report,'{rows}',v_visible_rows),'{member_count}',to_jsonb(jsonb_array_length(v_visible_rows)));
 END IF;
 RETURN v_report;
END $fn$;
COMMIT;
