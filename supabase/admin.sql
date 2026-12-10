-- Módulo de administración (solo lectura).
-- Ejecuta este archivo en Supabase: SQL Editor -> New query, DESPUÉS de migration.sql.
--
-- Quién es admin se guarda en una tabla aparte que ningún usuario puede modificar desde la app
-- (no tiene políticas de insert/update/delete). Así nadie puede volverse admin editando su perfil.

create table if not exists public.admins (
  user_id uuid primary key references auth.users(id) on delete cascade,
  created_at timestamptz not null default now()
);

alter table public.admins enable row level security;

-- Cada usuario solo puede ver si él mismo es admin.
drop policy if exists "admins_select_own" on public.admins;
create policy "admins_select_own"
  on public.admins for select
  using (auth.uid() = user_id);

-- security definer: consulta la tabla sin depender de las políticas (evita recursión en RLS).
create or replace function public.is_admin()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (select 1 from public.admins where user_id = auth.uid());
$$;

revoke all on function public.is_admin() from public;
grant execute on function public.is_admin() to authenticated;
grant select on table public.admins to authenticated;

-- Lectura de los datos de todos los usuarios, solo para admins. No se da permiso de escritura.
drop policy if exists "profiles_select_admin" on public.profiles;
create policy "profiles_select_admin"
  on public.profiles for select
  using (public.is_admin());

drop policy if exists "items_select_admin" on public.fittrack_items;
create policy "items_select_admin"
  on public.fittrack_items for select
  using (public.is_admin());

drop policy if exists "docs_select_admin" on public.fittrack_docs;
create policy "docs_select_admin"
  on public.fittrack_docs for select
  using (public.is_admin());

drop policy if exists "photos_select_admin" on storage.objects;
create policy "photos_select_admin"
  on storage.objects for select
  using (bucket_id = 'progress-photos' and public.is_admin());

-- Para nombrar un admin, ejecuta (cambia el usuario):
--   insert into public.admins (user_id)
--   select id from public.profiles where username = 'tu_usuario'
--   on conflict do nothing;
--
-- Para quitarlo:
--   delete from public.admins
--   where user_id = (select id from public.profiles where username = 'tu_usuario');
