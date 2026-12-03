-- Preserve original full name for audit and compatibility with older deployments.
ALTER TABLE public.contact_submissions
 ADD COLUMN IF NOT EXISTS first_name TEXT,
 ADD COLUMN IF NOT EXISTS last_name TEXT;

-- First whitespace-separated word is the given name; remaining words are surname.
-- Single-word names have an unknown surname (NULL).
UPDATE public.contact_submissions
SET first_name = split_part(regexp_replace(btrim(name, E' \t\n\r'), '[[:space:]]+', ' ', 'g'), ' ', 1),
    last_name = NULLIF(regexp_replace(regexp_replace(btrim(name, E' \t\n\r'), '[[:space:]]+', ' ', 'g'), '^[^ ]+ ?', ''), '')
WHERE first_name IS NULL;

-- Keep older Workers functional during deployment or rollback.
CREATE OR REPLACE FUNCTION public.contact_split_legacy_name()
RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE normalized TEXT;
BEGIN
 IF NEW.first_name IS NULL THEN
  normalized := regexp_replace(btrim(NEW.name, E' \t\n\r'), '[[:space:]]+', ' ', 'g');
  NEW.first_name := split_part(normalized, ' ', 1);
  NEW.last_name := NULLIF(regexp_replace(normalized, '^[^ ]+ ?', ''), '');
 END IF;
 RETURN NEW;
END;
$$;
CREATE TRIGGER contact_split_legacy_name
 BEFORE INSERT ON public.contact_submissions
 FOR EACH ROW EXECUTE FUNCTION public.contact_split_legacy_name();

ALTER TABLE public.contact_submissions ALTER COLUMN first_name SET NOT NULL;
