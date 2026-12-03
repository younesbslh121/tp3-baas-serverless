-- ============================================================================
-- TP 3 - BaaS et Serverless : Modele de donnees & Row Level Security (RLS)
-- A executer dans Supabase -> SQL Editor -> New query
-- ============================================================================

-- 1. Table des etudiants (liee a auth.users)
create table if not exists public.students (
  id uuid primary key references auth.users(id) on delete cascade,
  email text not null unique,
  full_name text not null,
  created_at timestamptz not null default now()
);

-- Synchronisation automatique des nouveaux inscrits auth.users -> public.students
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  insert into public.students (id, email, full_name)
  values (
    new.id,
    new.email,
    coalesce(new.raw_user_meta_data ->> 'full_name', split_part(new.email, '@', 1))
  )
  on conflict (id) do nothing;
  return new;
end;
$$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute procedure public.handle_new_user();

-- Synchronise les 2 comptes de test deja crees a l'Etape 1
insert into public.students (id, email, full_name)
select id, email, split_part(email, '@', 1)
from auth.users
on conflict (id) do nothing;

-- 2. Table des cours
create table if not exists public.courses (
  id uuid primary key default gen_random_uuid(),
  code text not null unique,
  title text not null,
  description text not null default '',
  capacity integer not null check (capacity > 0),
  confirmed_count integer not null default 0 check (confirmed_count >= 0),
  created_at timestamptz not null default now()
);

-- 3. Table des inscriptions (enrollments)
create table if not exists public.enrollments (
  id uuid primary key default gen_random_uuid(),
  student_id uuid not null references public.students(id) on delete cascade,
  course_id uuid not null references public.courses(id) on delete cascade,
  status text not null default 'pending' check (status in ('pending', 'confirmed', 'rejected')),
  rejection_reason text,
  created_at timestamptz not null default now(),
  unique (student_id, course_id)
);

-- ============================================================================
-- 4. Activation stricte du RLS (aucune table ouverte a tous)
-- ============================================================================
alter table public.students enable row level security;
alter table public.courses enable row level security;
alter table public.enrollments enable row level security;

-- Policies sur students : un etudiant ne lit/modifie que son propre profil
drop policy if exists "Students read own profile" on public.students;
create policy "Students read own profile"
  on public.students for select
  to authenticated
  using (auth.uid() = id);

drop policy if exists "Students update own profile" on public.students;
create policy "Students update own profile"
  on public.students for update
  to authenticated
  using (auth.uid() = id)
  with check (auth.uid() = id);

-- Policies sur courses : lecture reservee aux utilisateurs authentifies (pas d'ecriture client)
drop policy if exists "Authenticated users read courses" on public.courses;
create policy "Authenticated users read courses"
  on public.courses for select
  to authenticated
  using (true);

-- Policies sur enrollments : un etudiant ne lit et n'ecrit que SES propres inscriptions
-- et ne peut creer qu'au statut initial 'pending' (la fonction serverless valide ou refuse)
drop policy if exists "Students read own enrollments" on public.enrollments;
create policy "Students read own enrollments"
  on public.enrollments for select
  to authenticated
  using (auth.uid() = student_id);

drop policy if exists "Students insert own pending enrollments" on public.enrollments;
create policy "Students insert own pending enrollments"
  on public.enrollments for insert
  to authenticated
  with check (auth.uid() = student_id and status = 'pending');

-- ============================================================================
-- 5. Cours de depart (dont 1 cours a 1 seule place pour tester la regle "complet")
-- ============================================================================
insert into public.courses (code, title, description, capacity)
values
  ('CLD-401', 'Architecture Cloud & Microservices', 'Modeles IaaS, PaaS, BaaS, FaaS et conteneurs.', 3),
  ('CLD-402', 'Serverless & Event-Driven', 'Fonctions cloud, webhooks et declencheurs (1 place test).', 1),
  ('SEC-301', 'Securite des API & IAM', 'OAuth2, JWT, politiques RLS et zero-trust.', 2),
  ('DEV-205', 'Architecture Hexagonale', 'Ports, adapters et tests sans infrastructure.', 4)
on conflict (code) do nothing;
