CREATE TABLE public.admin_audit_log (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 request_id uuid NOT NULL,
 created_at timestamptz NOT NULL DEFAULT now(),
 actor_email text NOT NULL CHECK (char_length(actor_email) BETWEEN 1 AND 254),
 action text NOT NULL CHECK (action IN ('course.save','course.delete','registration.cancel','registration.export','gallery.upload','gallery.delete','document.upload','document.delete','document.share','document.download','contacts.summary')),
 phase text NOT NULL CHECK (phase IN ('started','finished')),
 object_id text CHECK (object_id IS NULL OR char_length(object_id)<=80),
 http_status integer,
 CHECK ((phase='started' AND http_status IS NULL) OR (phase='finished' AND http_status BETWEEN 100 AND 599)),
 UNIQUE(request_id,phase)
);
CREATE INDEX admin_audit_time_idx ON public.admin_audit_log(created_at DESC,id DESC);
CREATE INDEX admin_audit_action_idx ON public.admin_audit_log(action,created_at DESC);
REVOKE ALL ON public.admin_audit_log FROM PUBLIC;
