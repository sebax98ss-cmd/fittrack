-- Ejecuta este archivo en Supabase: SQL Editor -> New query.

create table if not exists public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  username text unique not null,
  profile jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

create table if not exists public.fittrack_items (
  id text not null,
  user_id uuid not null references auth.users(id) on delete cascade,
  kind text not null,
  data jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  primary key (user_id, kind, id)
);

create table if not exists public.fittrack_docs (
  user_id uuid not null references auth.users(id) on delete cascade,
  name text not null,
  data jsonb not null default 'null'::jsonb,
  updated_at timestamptz not null default now(),
  primary key (user_id, name)
);

alter table public.profiles enable row level security;
alter table public.fittrack_items enable row level security;
alter table public.fittrack_docs enable row level security;

create policy "profiles_select_own"
  on public.profiles for select
  using (auth.uid() = id);

create policy "profiles_insert_own"
  on public.profiles for insert
  with check (auth.uid() = id);

create policy "profiles_update_own"
  on public.profiles for update
  using (auth.uid() = id)
  with check (auth.uid() = id);

create policy "items_select_own"
  on public.fittrack_items for select
  using (auth.uid() = user_id);

create policy "items_insert_own"
  on public.fittrack_items for insert
  with check (auth.uid() = user_id);

create policy "items_update_own"
  on public.fittrack_items for update
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

create policy "items_delete_own"
  on public.fittrack_items for delete
  using (auth.uid() = user_id);

create policy "docs_select_own"
  on public.fittrack_docs for select
  using (auth.uid() = user_id);

create policy "docs_insert_own"
  on public.fittrack_docs for insert
  with check (auth.uid() = user_id);

create policy "docs_update_own"
  on public.fittrack_docs for update
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

create policy "docs_delete_own"
  on public.fittrack_docs for delete
  using (auth.uid() = user_id);

insert into storage.buckets (id, name, public)
values ('progress-photos', 'progress-photos', false)
on conflict (id) do nothing;

create policy "photos_select_own"
  on storage.objects for select
  using (bucket_id = 'progress-photos' and auth.uid()::text = (storage.foldername(name))[1]);

create policy "photos_insert_own"
  on storage.objects for insert
  with check (bucket_id = 'progress-photos' and auth.uid()::text = (storage.foldername(name))[1]);

create policy "photos_delete_own"
  on storage.objects for delete
  using (bucket_id = 'progress-photos' and auth.uid()::text = (storage.foldername(name))[1]);

-- Permisos básicos de PostgREST: RLS seguirá controlando qué filas puede ver cada usuario.
grant usage on schema public to anon, authenticated;
grant select, insert, update, delete on table public.profiles to authenticated;
grant select, insert, update, delete on table public.fittrack_items to authenticated;
grant select, insert, update, delete on table public.fittrack_docs to authenticated;
