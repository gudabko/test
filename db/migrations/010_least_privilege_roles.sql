-- Runtime logins must be created via SQL before deployment (see DATABASE-ROLES.md).
-- Never create these application logins using the default Neon Console role workflow.
DO $$
DECLARE n text; r record;
BEGIN
 FOREACH n IN ARRAY ARRAY['demoweb_public','demoweb_contact','demoweb_registration','demoweb_admin','demoweb_audit'] LOOP
  SELECT * INTO r FROM pg_catalog.pg_roles WHERE rolname=n;
  IF NOT FOUND THEN RAISE EXCEPTION 'Missing runtime role: %',n; END IF;
  IF NOT r.rolcanlogin OR r.rolsuper OR r.rolcreaterole OR r.rolcreatedb OR r.rolreplication OR r.rolbypassrls THEN
   RAISE EXCEPTION 'Unsafe attributes for runtime role: %',n;
  END IF;
  IF EXISTS(SELECT 1 FROM pg_catalog.pg_auth_members m WHERE m.member=r.oid) THEN
   RAISE EXCEPTION 'Runtime role must not inherit other roles: %',n;
  END IF;
  IF EXISTS(SELECT 1 FROM pg_catalog.pg_class c WHERE c.relowner=r.oid AND c.relnamespace='public'::regnamespace)
     OR EXISTS(SELECT 1 FROM pg_catalog.pg_proc p WHERE p.proowner=r.oid AND p.pronamespace='public'::regnamespace)
     OR EXISTS(SELECT 1 FROM pg_catalog.pg_namespace s WHERE s.nspowner=r.oid AND s.nspname='public')
     OR EXISTS(SELECT 1 FROM pg_catalog.pg_database d WHERE d.datdba=r.oid AND d.datname=current_database()) THEN
   RAISE EXCEPTION 'Runtime role must not own application objects: %',n;
  END IF;
 END LOOP;
 EXECUTE format('GRANT CONNECT ON DATABASE %I TO demoweb_public,demoweb_contact,demoweb_registration,demoweb_admin,demoweb_audit',current_database());
END $;

REVOKE CREATE ON SCHEMA public FROM PUBLIC;
REVOKE ALL ON SCHEMA public FROM demoweb_public,demoweb_contact,demoweb_registration,demoweb_admin,demoweb_audit;
GRANT USAGE ON SCHEMA public TO demoweb_public,demoweb_contact,demoweb_registration,demoweb_admin,demoweb_audit;

REVOKE ALL ON TABLE public.contact_submissions,public.contact_submissions_view,public.courses,public.course_registrations,public.course_availability,public.gallery_images,public.admin_audit_log,public.schema_migrations
 FROM PUBLIC,demoweb_public,demoweb_contact,demoweb_registration,demoweb_admin,demoweb_audit;

-- Public reads cannot expose draft courses, participant data or internal counts.
CREATE VIEW public.public_active_courses WITH (security_barrier=true) AS
 SELECT id,title,slug,description,image_url,location,starts_at,ends_at,registration_deadline,price,capacity,free_places,status
 FROM public.course_availability WHERE status='active' AND ends_at>=now();
REVOKE ALL ON public.public_active_courses FROM PUBLIC;
GRANT SELECT ON public.public_active_courses TO demoweb_public,demoweb_registration;
GRANT SELECT(image_url,created_at) ON public.gallery_images TO demoweb_public;

-- Contact role may submit messages but cannot read their contents.
GRANT INSERT(id,name,first_name,last_name,email,subject,message) ON public.contact_submissions TO demoweb_contact;
CREATE FUNCTION public.set_contact_email_status(p_id uuid,p_status text,p_resend text,p_error text)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
BEGIN
 IF p_status IS NULL OR p_status NOT IN ('accepted','failed') OR length(p_resend)>254 OR length(p_error)>500 THEN RAISE EXCEPTION 'Invalid email status'; END IF;
 UPDATE public.contact_submissions SET email_status=p_status,resend_id=p_resend,email_error=p_error WHERE id=p_id AND email_status='pending';
END $$;
CREATE FUNCTION public.set_registration_email_status(p_id uuid,p_status text,p_resend text,p_error text)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
BEGIN
 IF p_status IS NULL OR p_status NOT IN ('accepted','failed') OR length(p_resend)>254 OR length(p_error)>500 THEN RAISE EXCEPTION 'Invalid email status'; END IF;
 UPDATE public.course_registrations SET confirmation_email_status=p_status,resend_id=p_resend,email_error=p_error WHERE id=p_id AND confirmation_email_status='pending';
END $$;

-- Existing registration/administration functions have only static, schema-qualified SQL.
-- They run with the trusted migration owner's privileges and a restricted search path.
ALTER FUNCTION public.register_course(uuid,uuid,text,text,text,text,text) SECURITY DEFINER;
ALTER FUNCTION public.register_course(uuid,uuid,text,text,text,text,text) SET search_path=pg_catalog,pg_temp;
ALTER FUNCTION public.save_course(uuid,text,text,text,text,text,timestamptz,timestamptz,timestamptz,numeric,integer,text) SECURITY DEFINER;
ALTER FUNCTION public.save_course(uuid,text,text,text,text,text,timestamptz,timestamptz,timestamptz,numeric,integer,text) SET search_path=pg_catalog,pg_temp;
ALTER FUNCTION public.cancel_course_registration(uuid) SECURITY DEFINER;
ALTER FUNCTION public.cancel_course_registration(uuid) SET search_path=pg_catalog,pg_temp;
ALTER FUNCTION public.remove_course(uuid) SECURITY DEFINER;
ALTER FUNCTION public.remove_course(uuid) SET search_path=pg_catalog,pg_temp;

REVOKE ALL ON FUNCTION public.register_course(uuid,uuid,text,text,text,text,text),public.save_course(uuid,text,text,text,text,text,timestamptz,timestamptz,timestamptz,numeric,integer,text),public.cancel_course_registration(uuid),public.remove_course(uuid),public.set_contact_email_status(uuid,text,text,text),public.set_registration_email_status(uuid,text,text,text),public.contact_split_legacy_name()
 FROM PUBLIC,demoweb_public,demoweb_contact,demoweb_registration,demoweb_admin,demoweb_audit;
GRANT EXECUTE ON FUNCTION public.set_contact_email_status(uuid,text,text,text) TO demoweb_contact;
GRANT EXECUTE ON FUNCTION public.register_course(uuid,uuid,text,text,text,text,text),public.set_registration_email_status(uuid,text,text,text) TO demoweb_registration;
GRANT EXECUTE ON FUNCTION public.save_course(uuid,text,text,text,text,text,timestamptz,timestamptz,timestamptz,numeric,integer,text),public.cancel_course_registration(uuid),public.remove_course(uuid) TO demoweb_admin;

GRANT SELECT ON public.contact_submissions_view,public.courses,public.course_registrations,public.course_availability TO demoweb_admin;
GRANT SELECT,INSERT,DELETE ON public.gallery_images TO demoweb_admin;
GRANT SELECT,INSERT ON public.admin_audit_log TO demoweb_audit;

-- Ensure later functions created by the migration owner are not automatically executable by PUBLIC.
ALTER DEFAULT PRIVILEGES REVOKE EXECUTE ON FUNCTIONS FROM PUBLIC;
