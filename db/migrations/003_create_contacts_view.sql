-- Display contact columns in the desired order without changing the base table.
CREATE VIEW public.contact_submissions_view AS
SELECT
    id,
    created_at,
    name,
    first_name,
    last_name,
    email,
    subject,
    message,
    email_status,
    resend_id,
    email_error
FROM public.contact_submissions;

-- Contact data must not be made publicly accessible.
REVOKE ALL ON public.contact_submissions_view FROM PUBLIC;
