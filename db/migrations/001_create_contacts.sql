CREATE TABLE IF NOT EXISTS public.contact_submissions (
 id UUID PRIMARY KEY,
 created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
 name TEXT NOT NULL,
 email TEXT NOT NULL,
 subject TEXT NOT NULL,
 message TEXT NOT NULL,
 email_status TEXT NOT NULL DEFAULT 'pending' CHECK (email_status IN ('pending','accepted','failed')),
 resend_id TEXT,
 email_error TEXT
);

-- Verify the existing table has all required columns before recording migration.
SELECT id, created_at, name, email, subject, message, email_status, resend_id, email_error
FROM public.contact_submissions LIMIT 0;
