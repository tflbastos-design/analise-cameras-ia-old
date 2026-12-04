-- Run against a test connection; all fixtures roll back.
BEGIN;
DO $$
DECLARE w uuid:=gen_random_uuid(); actual int; transitions int; hits int;
BEGIN
INSERT INTO public.productivity_workstations(id,label) VALUES(w,'SQL test only');
PERFORM public.productivity_ingest_sample(w,true,'2026-12-02T02:59:30Z');
PERFORM public.productivity_ingest_sample(w,true,'2026-12-02T03:00:00Z');
SELECT productive_seconds INTO actual FROM public.productivity_daily WHERE workstation_id=w AND day='2026-12-01';
IF actual IS DISTINCT FROM 30 THEN RAISE EXCEPTION 'São Paulo midnight: expected 30, got %',actual; END IF;
PERFORM public.productivity_ingest_sample(w,true,'2026-12-02T03:01:30Z');
SELECT productive_seconds INTO actual FROM public.productivity_daily WHERE workstation_id=w AND day='2026-12-02';
IF actual IS DISTINCT FROM 90 THEN RAISE EXCEPTION '90s gap must count'; END IF;
PERFORM public.productivity_ingest_sample(w,true,'2026-12-02T03:03:01Z');
SELECT productive_seconds INTO actual FROM public.productivity_daily WHERE workstation_id=w AND day='2026-12-02';
IF actual IS DISTINCT FROM 90 THEN RAISE EXCEPTION '91s gap must not count'; END IF;
PERFORM public.productivity_ingest_sample(w,false,'2026-12-02T03:03:31Z');
SELECT productive_seconds INTO actual FROM public.productivity_daily WHERE workstation_id=w AND day='2026-12-02';
IF actual IS DISTINCT FROM 90 THEN RAISE EXCEPTION 'absence must not count'; END IF;
PERFORM public.productivity_ingest_sample(w,true,'2026-12-02T03:04:00Z');
PERFORM public.productivity_ingest_sample(w,true,'2026-12-02T03:04:30Z');
PERFORM public.productivity_ingest_sample(w,true,'2026-12-02T03:04:30Z');
PERFORM public.productivity_ingest_sample(w,true,'2026-12-02T03:03:10Z');
SELECT productive_seconds INTO actual FROM public.productivity_daily WHERE workstation_id=w AND day='2026-12-02';
IF actual IS DISTINCT FROM 120 THEN RAISE EXCEPTION 'duplicate/out-of-order inflated time'; END IF;
SELECT count(*) INTO transitions FROM public.productivity_events WHERE workstation_id=w;
IF transitions<>3 THEN RAISE EXCEPTION 'expected sat,left,sat'; END IF;
IF has_function_privilege('authenticated','public.productivity_ingest_sample(uuid,boolean,timestamptz,integer)','EXECUTE') THEN RAISE EXCEPTION 'telemetry RPC must not permit ordinary users'; END IF;
IF has_table_privilege('authenticated','public.productivity_daily','INSERT') THEN RAISE EXCEPTION 'ordinary users must not insert telemetry'; END IF;
IF NOT public.productivity_rate_limit_hit('SQL test rate limit',2,60) THEN RAISE EXCEPTION 'first rate-limit hit must pass'; END IF;
IF NOT public.productivity_rate_limit_hit('SQL test rate limit',2,60) THEN RAISE EXCEPTION 'second rate-limit hit must pass'; END IF;
IF public.productivity_rate_limit_hit('SQL test rate limit',2,60) THEN RAISE EXCEPTION 'third rate-limit hit must be rejected'; END IF;
SELECT count INTO hits FROM public.productivity_rate_limits WHERE bucket='SQL test rate limit';
IF hits<>3 THEN RAISE EXCEPTION 'rate-limit counter must include the rejected hit'; END IF;
IF has_function_privilege('authenticated','public.productivity_rate_limit_hit(text,integer,integer)','EXECUTE') OR has_function_privilege('anon','public.productivity_rate_limit_hit(text,integer,integer)','EXECUTE') THEN RAISE EXCEPTION 'rate-limit RPC must be service-role only'; END IF;
IF has_table_privilege('authenticated','public.productivity_rate_limits','SELECT') OR has_table_privilege('anon','public.productivity_rate_limits','SELECT') THEN RAISE EXCEPTION 'rate-limit buckets must not be publicly readable'; END IF;
IF EXISTS(SELECT 1 FROM pg_policies WHERE schemaname='public' AND tablename='productivity_rate_limits') THEN RAISE EXCEPTION 'rate-limit table must have no public policies'; END IF;
END $$;
ROLLBACK;
