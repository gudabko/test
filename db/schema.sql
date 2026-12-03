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
