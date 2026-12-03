CREATE VIEW public.course_availability AS
 SELECT c.*, (SELECT count(*)::integer FROM public.course_registrations r WHERE r.course_id=c.id AND r.status='confirmed') AS registered,
 greatest(0,c.capacity-(SELECT count(*)::integer FROM public.course_registrations r WHERE r.course_id=c.id AND r.status='confirmed')) AS free_places
 FROM public.courses c;
REVOKE ALL ON public.course_availability FROM PUBLIC;
