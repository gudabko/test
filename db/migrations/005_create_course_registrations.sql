CREATE TABLE public.course_registrations (
 id UUID PRIMARY KEY, course_id UUID NOT NULL REFERENCES public.courses(id) ON DELETE RESTRICT,
 first_name TEXT NOT NULL, last_name TEXT NOT NULL, email TEXT NOT NULL, phone TEXT NOT NULL, note TEXT NOT NULL DEFAULT '',
 status TEXT NOT NULL DEFAULT 'confirmed' CHECK(status IN ('confirmed','cancelled')),
 confirmation_email_status TEXT NOT NULL DEFAULT 'pending' CHECK(confirmation_email_status IN ('pending','accepted','failed')),
 resend_id TEXT, email_error TEXT, created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX course_registration_unique_active ON public.course_registrations(course_id,lower(email)) WHERE status='confirmed';
CREATE INDEX course_registration_course_idx ON public.course_registrations(course_id,created_at);
