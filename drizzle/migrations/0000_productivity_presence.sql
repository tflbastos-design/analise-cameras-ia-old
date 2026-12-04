CREATE TYPE public.app_role AS ENUM ('admin','gerente','rh');
CREATE TABLE public.user_roles(id uuid PRIMARY KEY DEFAULT gen_random_uuid(), user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE, role public.app_role NOT NULL, UNIQUE(user_id,role));
GRANT SELECT ON public.user_roles TO authenticated; GRANT ALL ON public.user_roles TO service_role;
ALTER TABLE public.user_roles ENABLE ROW LEVEL SECURITY;
CREATE POLICY own_roles ON public.user_roles FOR SELECT TO authenticated USING (user_id=(select auth.uid()));
CREATE FUNCTION public.has_role(_user_id uuid,_role public.app_role) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public AS $$ SELECT EXISTS(SELECT 1 FROM public.user_roles WHERE user_id=_user_id AND role=_role) $$;
REVOKE ALL ON FUNCTION public.has_role(uuid,public.app_role) FROM PUBLIC,anon; GRANT EXECUTE ON FUNCTION public.has_role(uuid,public.app_role) TO authenticated,service_role;
CREATE FUNCTION public.is_admin() RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public AS $$ SELECT public.has_role(auth.uid(),'admin') $$;
CREATE FUNCTION public.productivity_can_read() RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public AS $$ SELECT EXISTS(SELECT 1 FROM public.user_roles WHERE user_id=auth.uid() AND role IN ('admin','rh','gerente')) $$;
REVOKE ALL ON FUNCTION public.is_admin(),public.productivity_can_read() FROM PUBLIC,anon; GRANT EXECUTE ON FUNCTION public.is_admin(),public.productivity_can_read() TO authenticated,service_role;
CREATE TABLE public.productivity_workstations(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),label text NOT NULL CHECK(length(label) BETWEEN 1 AND 120),camera_label text NOT NULL DEFAULT '',assigned_name text NOT NULL DEFAULT '',notes text NOT NULL DEFAULT '',is_active boolean NOT NULL DEFAULT true,company_id uuid,created_at timestamptz NOT NULL DEFAULT now(),updated_at timestamptz NOT NULL DEFAULT now());
GRANT SELECT,INSERT,UPDATE,DELETE ON public.productivity_workstations TO authenticated; GRANT ALL ON public.productivity_workstations TO service_role;
ALTER TABLE public.productivity_workstations ENABLE ROW LEVEL SECURITY;
CREATE POLICY read_workstations ON public.productivity_workstations FOR SELECT TO authenticated USING ((select public.productivity_can_read()));
CREATE POLICY insert_workstations ON public.productivity_workstations FOR INSERT TO authenticated WITH CHECK ((select public.is_admin()));
CREATE POLICY update_workstations ON public.productivity_workstations FOR UPDATE TO authenticated USING ((select public.is_admin())) WITH CHECK ((select public.is_admin()));
CREATE POLICY delete_workstations ON public.productivity_workstations FOR DELETE TO authenticated USING ((select public.is_admin()));
CREATE TABLE public.productivity_live(workstation_id uuid PRIMARY KEY REFERENCES public.productivity_workstations(id) ON DELETE CASCADE,present boolean NOT NULL DEFAULT false,present_since timestamptz,last_sample_at timestamptz,last_event_at timestamptz,updated_at timestamptz NOT NULL DEFAULT now());
GRANT SELECT ON public.productivity_live TO authenticated; GRANT ALL ON public.productivity_live TO service_role;
ALTER TABLE public.productivity_live ENABLE ROW LEVEL SECURITY;
CREATE POLICY read_live ON public.productivity_live FOR SELECT TO authenticated USING ((select public.productivity_can_read()));
CREATE TABLE public.productivity_events(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),workstation_id uuid NOT NULL REFERENCES public.productivity_workstations(id) ON DELETE CASCADE,kind text NOT NULL CHECK(kind IN ('sat','left')),at timestamptz NOT NULL);
GRANT SELECT ON public.productivity_events TO authenticated; GRANT ALL ON public.productivity_events TO service_role;
ALTER TABLE public.productivity_events ENABLE ROW LEVEL SECURITY;
CREATE POLICY read_events ON public.productivity_events FOR SELECT TO authenticated USING ((select public.productivity_can_read()));
CREATE INDEX productivity_events_workstation_at ON public.productivity_events(workstation_id,at DESC); CREATE INDEX productivity_events_at ON public.productivity_events(at);
CREATE TABLE public.productivity_daily(workstation_id uuid NOT NULL REFERENCES public.productivity_workstations(id) ON DELETE CASCADE,day date NOT NULL,productive_seconds int NOT NULL DEFAULT 0 CHECK(productive_seconds>=0),first_present_at timestamptz,last_present_at timestamptz,PRIMARY KEY(workstation_id,day));
GRANT SELECT ON public.productivity_daily TO authenticated; GRANT ALL ON public.productivity_daily TO service_role;
ALTER TABLE public.productivity_daily ENABLE ROW LEVEL SECURITY;
CREATE POLICY read_daily ON public.productivity_daily FOR SELECT TO authenticated USING ((select public.productivity_can_read()));
CREATE INDEX productivity_daily_day ON public.productivity_daily(day);
CREATE FUNCTION public.productivity_touch() RETURNS trigger LANGUAGE plpgsql SET search_path=public AS $$ BEGIN NEW.updated_at=now(); RETURN NEW; END $$;
CREATE TRIGGER productivity_workstations_touch BEFORE UPDATE ON public.productivity_workstations FOR EACH ROW EXECUTE FUNCTION public.productivity_touch();
CREATE FUNCTION public.productivity_ingest_sample(p_workstation uuid,p_present boolean,p_ts timestamptz DEFAULT now(),p_max_gap_seconds int DEFAULT 90) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE old public.productivity_live; cur timestamptz; boundary timestamptz; bucket date; seconds int;
BEGIN
IF p_ts IS NULL OR p_present IS NULL OR p_max_gap_seconds NOT BETWEEN 1 AND 90 OR p_ts>now()+interval '30 seconds' THEN RAISE EXCEPTION 'Invalid sample'; END IF;
PERFORM 1 FROM public.productivity_workstations WHERE id=p_workstation AND is_active FOR UPDATE; IF NOT FOUND THEN RAISE EXCEPTION 'Unknown or inactive workstation'; END IF;
INSERT INTO public.productivity_live(workstation_id) VALUES(p_workstation) ON CONFLICT DO NOTHING;
SELECT * INTO old FROM public.productivity_live WHERE workstation_id=p_workstation FOR UPDATE;
IF old.last_sample_at IS NOT NULL AND p_ts<=old.last_sample_at THEN RETURN; END IF;
IF old.present AND p_present AND EXTRACT(epoch FROM p_ts-old.last_sample_at)<=p_max_gap_seconds THEN
cur:=old.last_sample_at;
WHILE cur<p_ts LOOP
bucket:=(cur AT TIME ZONE 'America/Sao_Paulo')::date;
boundary:=LEAST(p_ts,((bucket+1)::timestamp AT TIME ZONE 'America/Sao_Paulo'));
seconds:=floor(EXTRACT(epoch FROM boundary))-floor(EXTRACT(epoch FROM cur));
INSERT INTO public.productivity_daily(workstation_id,day,productive_seconds,first_present_at,last_present_at) VALUES(p_workstation,bucket,seconds,cur,boundary)
ON CONFLICT(workstation_id,day) DO UPDATE SET productive_seconds=productivity_daily.productive_seconds+excluded.productive_seconds,first_present_at=LEAST(productivity_daily.first_present_at,excluded.first_present_at),last_present_at=GREATEST(productivity_daily.last_present_at,excluded.last_present_at);
cur:=boundary;
END LOOP;
END IF;
IF p_present THEN INSERT INTO public.productivity_daily(workstation_id,day,first_present_at,last_present_at) VALUES(p_workstation,(p_ts AT TIME ZONE 'America/Sao_Paulo')::date,p_ts,p_ts) ON CONFLICT(workstation_id,day) DO UPDATE SET first_present_at=LEAST(productivity_daily.first_present_at,p_ts),last_present_at=GREATEST(productivity_daily.last_present_at,p_ts); END IF;
IF old.present IS DISTINCT FROM p_present THEN INSERT INTO public.productivity_events(workstation_id,kind,at) VALUES(p_workstation,CASE WHEN p_present THEN 'sat' ELSE 'left' END,p_ts); END IF;
UPDATE public.productivity_live SET present=p_present,present_since=CASE WHEN NOT p_present THEN NULL WHEN NOT old.present OR p_ts-old.last_sample_at>make_interval(secs=>p_max_gap_seconds) THEN p_ts ELSE old.present_since END,last_sample_at=p_ts,last_event_at=CASE WHEN old.present IS DISTINCT FROM p_present THEN p_ts ELSE old.last_event_at END,updated_at=now() WHERE workstation_id=p_workstation;
END $$;
REVOKE ALL ON FUNCTION public.productivity_ingest_sample(uuid,boolean,timestamptz,int) FROM PUBLIC,anon,authenticated; GRANT EXECUTE ON FUNCTION public.productivity_ingest_sample(uuid,boolean,timestamptz,int) TO service_role;
CREATE FUNCTION public.productivity_purge(p_events_days int DEFAULT 90,p_daily_days int DEFAULT 365,p_dry_run boolean DEFAULT false) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$ DECLARE e int; d int; BEGIN IF p_events_days<1 OR p_daily_days<1 THEN RAISE EXCEPTION 'Invalid retention'; END IF; IF p_dry_run THEN SELECT count(*) INTO e FROM public.productivity_events WHERE at<now()-make_interval(days=>p_events_days); SELECT count(*) INTO d FROM public.productivity_daily WHERE day<(now() AT TIME ZONE 'America/Sao_Paulo')::date-p_daily_days; ELSE DELETE FROM public.productivity_events WHERE at<now()-make_interval(days=>p_events_days); GET DIAGNOSTICS e=ROW_COUNT; DELETE FROM public.productivity_daily WHERE day<(now() AT TIME ZONE 'America/Sao_Paulo')::date-p_daily_days; GET DIAGNOSTICS d=ROW_COUNT; END IF; RETURN jsonb_build_object('events',e,'daily',d,'dry_run',p_dry_run); END $$;
REVOKE ALL ON FUNCTION public.productivity_purge(int,int,boolean) FROM PUBLIC,anon,authenticated; GRANT EXECUTE ON FUNCTION public.productivity_purge(int,int,boolean) TO service_role;