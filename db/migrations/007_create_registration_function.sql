-- Row locks serialize registration, capacity changes and cancellation.
CREATE FUNCTION public.register_course(p_id uuid,p_course uuid,p_first text,p_last text,p_email text,p_phone text,p_note text)
RETURNS text LANGUAGE plpgsql AS $$
DECLARE c public.courses%ROWTYPE; n integer;
BEGIN
 SELECT * INTO c FROM public.courses WHERE id=p_course FOR UPDATE;
 IF NOT FOUND THEN RETURN 'closed'; END IF;
 IF c.status<>'active' OR c.starts_at<=now() OR c.registration_deadline<now() THEN RETURN 'closed'; END IF;
 IF EXISTS(SELECT 1 FROM public.course_registrations WHERE course_id=p_course AND lower(email)=lower(p_email) AND status='confirmed') THEN RETURN 'duplicate'; END IF;
 SELECT count(*) INTO n FROM public.course_registrations WHERE course_id=p_course AND status='confirmed';
 IF n>=c.capacity THEN RETURN 'full'; END IF;
 INSERT INTO public.course_registrations(id,course_id,first_name,last_name,email,phone,note) VALUES(p_id,p_course,p_first,p_last,p_email,p_phone,p_note);
 RETURN 'ok';
END; $$;
CREATE FUNCTION public.save_course(p_id uuid,p_title text,p_slug text,p_description text,p_image text,p_location text,p_start timestamptz,p_end timestamptz,p_deadline timestamptz,p_price numeric,p_capacity integer,p_status text)
RETURNS text LANGUAGE plpgsql AS $$
BEGIN
 PERFORM 1 FROM public.courses WHERE id=p_id FOR UPDATE;
 IF FOUND THEN
 IF p_capacity<(SELECT count(*) FROM public.course_registrations WHERE course_id=p_id AND status='confirmed') THEN RETURN 'capacity'; END IF;
 UPDATE public.courses SET title=p_title,slug=p_slug,description=p_description,image_url=p_image,location=p_location,starts_at=p_start,ends_at=p_end,registration_deadline=p_deadline,price=p_price,capacity=p_capacity,status=p_status,updated_at=now() WHERE id=p_id;
 ELSE
 INSERT INTO public.courses(id,title,slug,description,image_url,location,starts_at,ends_at,registration_deadline,price,capacity,status) VALUES(p_id,p_title,p_slug,p_description,p_image,p_location,p_start,p_end,p_deadline,p_price,p_capacity,p_status);
 END IF;
 RETURN 'ok';
END; $$;
CREATE FUNCTION public.cancel_course_registration(p_id uuid) RETURNS void LANGUAGE plpgsql AS $$
BEGIN
 PERFORM 1 FROM public.courses WHERE id=(SELECT course_id FROM public.course_registrations WHERE id=p_id) FOR UPDATE;
 UPDATE public.course_registrations SET status='cancelled' WHERE id=p_id AND status='confirmed';
END; $$;
CREATE FUNCTION public.remove_course(p_id uuid) RETURNS text LANGUAGE plpgsql AS $$
BEGIN
 PERFORM 1 FROM public.courses WHERE id=p_id FOR UPDATE;
 IF EXISTS(SELECT 1 FROM public.course_registrations WHERE course_id=p_id) THEN
 UPDATE public.courses SET status='archived',updated_at=now() WHERE id=p_id; RETURN 'archived';
 END IF;
 DELETE FROM public.courses WHERE id=p_id; RETURN 'deleted';
END; $$;
