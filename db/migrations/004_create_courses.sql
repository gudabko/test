CREATE TABLE public.courses (
 id UUID PRIMARY KEY, title TEXT NOT NULL, slug TEXT NOT NULL UNIQUE,
 description TEXT NOT NULL DEFAULT '', image_url TEXT NOT NULL DEFAULT '', location TEXT NOT NULL,
 starts_at TIMESTAMPTZ NOT NULL, ends_at TIMESTAMPTZ NOT NULL, registration_deadline TIMESTAMPTZ NOT NULL,
 price NUMERIC(10,2) NOT NULL CHECK(price>=0), capacity INTEGER NOT NULL CHECK(capacity>0),
 status TEXT NOT NULL CHECK(status IN ('draft','active','cancelled','archived')),
 created_at TIMESTAMPTZ NOT NULL DEFAULT now(), updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
 CHECK(ends_at>=starts_at), CHECK(registration_deadline<=starts_at)
);
