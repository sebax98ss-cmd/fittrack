-- Retos entre usuarios (días de gym por semana).
-- Ejecuta este archivo en Supabase: SQL Editor -> New query, DESPUÉS de migration.sql.
--
-- Privacidad: cada usuario sigue viendo solo sus propios datos. Lo único que se comparte con el
-- rival es la lista de FECHAS en que registró entreno dentro del periodo del reto (ni ejercicios,
-- ni pesos, ni comidas). Crear, aceptar, rechazar y cancelar se hace con funciones que validan
-- quién puede hacer qué: no hay permisos de insert/update/delete directos sobre la tabla.

create table if not exists public.challenges (
  id uuid primary key default gen_random_uuid(),
  creator_id uuid not null references auth.users(id) on delete cascade,
  opponent_id uuid not null references auth.users(id) on delete cascade,
  creator_username text not null,
  creator_nombre text not null,
  opponent_username text not null,
  opponent_nombre text not null,
  tipo text not null default 'gym_dias' check (tipo in ('gym_dias')),
  periodo text not null check (periodo in ('semanal', 'mensual')),
  meta smallint not null check (meta between 1 and 7),          -- días de gym por semana
  semanas smallint not null check (semanas between 1 and 5),     -- 1 = semanal, 4 = mensual
  premio text not null check (char_length(premio) between 2 and 160),
  mensaje text check (mensaje is null or char_length(mensaje) <= 140),
  fecha_inicio date not null,                                    -- lunes de la primera semana
  estado text not null default 'pendiente' check (estado in ('pendiente', 'activo', 'rechazado', 'cancelado')),
  created_at timestamptz not null default now(),
  responded_at timestamptz,
  check (creator_id <> opponent_id)
);

create index if not exists challenges_creator_idx on public.challenges (creator_id);
create index if not exists challenges_opponent_idx on public.challenges (opponent_id);

alter table public.challenges enable row level security;

drop policy if exists "challenges_select_participants" on public.challenges;
create policy "challenges_select_participants"
  on public.challenges for select
  using (auth.uid() in (creator_id, opponent_id));

grant select on table public.challenges to authenticated;

-- ---------- buscar al rival por usuario (solo devuelve id, usuario y nombre) ----------
create or replace function public.find_challenge_user(uname text)
returns table (id uuid, username text, nombre text)
language sql stable security definer set search_path = public
as $$
  select p.id, p.username, coalesce(nullif(p.profile->>'nombre', ''), p.username)
  from public.profiles p
  where auth.uid() is not null
    and p.username = lower(trim(uname))
    and p.id <> auth.uid()
  limit 1;
$$;

-- ---------- crear reto (queda pendiente hasta que el rival responda) ----------
create or replace function public.create_challenge(
  uname text, p_periodo text, p_meta int, p_premio text, p_inicio date, p_mensaje text default null
) returns uuid
language plpgsql security definer set search_path = public
as $$
declare
  me public.profiles;
  rival public.profiles;
  new_id uuid;
begin
  if auth.uid() is null then raise exception 'Inicia sesión para crear retos.'; end if;
  select * into me from public.profiles where id = auth.uid();
  select * into rival from public.profiles where username = lower(trim(uname));
  if rival.id is null then raise exception 'No existe ningún usuario "%".', trim(uname); end if;
  if rival.id = auth.uid() then raise exception 'No puedes retarte a ti mismo.'; end if;
  if p_periodo not in ('semanal', 'mensual') then raise exception 'Periodo inválido.'; end if;
  if p_meta not between 1 and 7 then raise exception 'La meta debe ser de 1 a 7 días por semana.'; end if;
  if char_length(trim(coalesce(p_premio, ''))) < 2 then raise exception 'Escribe qué paga el que pierda.'; end if;
  if extract(isodow from p_inicio) <> 1 then raise exception 'El reto debe empezar un lunes.'; end if;
  if p_inicio < current_date - 6 or p_inicio > current_date + 35 then raise exception 'Fecha de inicio inválida.'; end if;
  if (select count(*) from public.challenges where creator_id = auth.uid() and estado = 'pendiente') >= 5 then
    raise exception 'Tienes 5 invitaciones sin responder; espera respuesta o cancela alguna.';
  end if;

  insert into public.challenges (creator_id, opponent_id, creator_username, creator_nombre, opponent_username, opponent_nombre,
                                 periodo, meta, semanas, premio, mensaje, fecha_inicio)
  values (auth.uid(), rival.id, me.username, coalesce(nullif(me.profile->>'nombre', ''), me.username),
          rival.username, coalesce(nullif(rival.profile->>'nombre', ''), rival.username),
          p_periodo, p_meta, case when p_periodo = 'semanal' then 1 else 4 end,
          left(trim(p_premio), 160), nullif(left(trim(coalesce(p_mensaje, '')), 140), ''), p_inicio)
  returning id into new_id;
  return new_id;
end;
$$;

-- ---------- aceptar / rechazar (solo el retado, solo si está pendiente) ----------
create or replace function public.respond_challenge(cid uuid, aceptar boolean)
returns void
language plpgsql security definer set search_path = public
as $$
declare c public.challenges;
begin
  select * into c from public.challenges where id = cid and opponent_id = auth.uid() and estado = 'pendiente';
  if c.id is null then raise exception 'Esta invitación ya no está disponible.'; end if;
  if aceptar and c.fecha_inicio + c.semanas * 7 <= current_date then
    raise exception 'El periodo de este reto ya terminó.';
  end if;
  update public.challenges
     set estado = case when aceptar then 'activo' else 'rechazado' end, responded_at = now()
   where id = cid;
end;
$$;

-- ---------- cancelar (solo el retante; pendiente o en curso, nunca uno ya terminado) ----------
create or replace function public.cancel_challenge(cid uuid)
returns void
language plpgsql security definer set search_path = public
as $$
declare c public.challenges;
begin
  select * into c from public.challenges where id = cid and creator_id = auth.uid();
  if c.id is null then raise exception 'Solo quien creó el reto puede cancelarlo.'; end if;
  if c.estado not in ('pendiente', 'activo') then raise exception 'Este reto ya no se puede cancelar.'; end if;
  if c.estado = 'activo' and c.fecha_inicio + c.semanas * 7 <= current_date then
    raise exception 'El reto ya terminó: no se puede cancelar.';
  end if;
  update public.challenges set estado = 'cancelado', responded_at = now() where id = cid;
end;
$$;

-- ---------- progreso: fechas con entreno de ambos dentro del reto ----------
create or replace function public.challenge_progress(cid uuid)
returns table (user_id uuid, fecha date)
language sql stable security definer set search_path = public
as $$
  select distinct t.user_id, t.fecha
  from public.challenges c
  join lateral (
    select i.user_id,
           case when i.data->>'fecha' ~ '^\d{4}-\d{2}-\d{2}$' then (i.data->>'fecha')::date end as fecha
    from public.fittrack_items i
    where i.kind = 'workouts' and i.user_id in (c.creator_id, c.opponent_id)
  ) t on true
  where c.id = cid
    and c.estado = 'activo'
    and auth.uid() in (c.creator_id, c.opponent_id)
    and t.fecha between c.fecha_inicio and least(c.fecha_inicio + c.semanas * 7 - 1, current_date);
$$;

revoke all on function public.find_challenge_user(text) from public;
revoke all on function public.create_challenge(text, text, int, text, date, text) from public;
revoke all on function public.respond_challenge(uuid, boolean) from public;
revoke all on function public.cancel_challenge(uuid) from public;
revoke all on function public.challenge_progress(uuid) from public;
grant execute on function public.find_challenge_user(text) to authenticated;
grant execute on function public.create_challenge(text, text, int, text, date, text) to authenticated;
grant execute on function public.respond_challenge(uuid, boolean) to authenticated;
grant execute on function public.cancel_challenge(uuid) to authenticated;
grant execute on function public.challenge_progress(uuid) to authenticated;
