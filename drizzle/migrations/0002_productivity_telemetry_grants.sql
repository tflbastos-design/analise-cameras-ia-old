REVOKE INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER ON public.productivity_live,public.productivity_events,public.productivity_daily FROM authenticated,anon;
REVOKE ALL ON public.productivity_admin_invitations FROM authenticated,anon;
GRANT SELECT ON public.productivity_live,public.productivity_events,public.productivity_daily TO authenticated;
GRANT ALL ON public.productivity_live,public.productivity_events,public.productivity_daily,public.productivity_admin_invitations TO service_role;