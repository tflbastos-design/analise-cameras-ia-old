CREATE TABLE public.productivity_admin_invitations(email text PRIMARY KEY);
GRANT ALL ON public.productivity_admin_invitations TO service_role;
ALTER TABLE public.productivity_admin_invitations ENABLE ROW LEVEL SECURITY;
INSERT INTO public.productivity_admin_invitations(email) VALUES('tiagoflbastos@yahoo.com.br');
CREATE FUNCTION public.productivity_assign_invited_admin() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$ BEGIN IF NEW.email_confirmed_at IS NOT NULL AND EXISTS(SELECT 1 FROM public.productivity_admin_invitations WHERE email=lower(NEW.email)) THEN INSERT INTO public.user_roles(user_id,role) VALUES(NEW.id,'admin') ON CONFLICT DO NOTHING; END IF; RETURN NEW; END $$;
REVOKE ALL ON FUNCTION public.productivity_assign_invited_admin() FROM PUBLIC,anon,authenticated;
CREATE TRIGGER productivity_invited_admin AFTER INSERT OR UPDATE OF email_confirmed_at ON auth.users FOR EACH ROW EXECUTE FUNCTION public.productivity_assign_invited_admin();