CREATE TABLE public.gallery_images (
 image_url TEXT PRIMARY KEY,
 created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
 CHECK (image_url ~ '^/media/gallery/[0-9a-f-]{36}[.](jpg|png|webp|gif)$')
);
REVOKE ALL ON public.gallery_images FROM PUBLIC;
