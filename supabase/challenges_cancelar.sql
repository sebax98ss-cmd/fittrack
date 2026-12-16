-- Retos: el retante puede cancelar su reto pendiente o en curso.
-- Ejecuta este archivo en Supabase (SQL Editor -> New query) DESPUÉS de challenges.sql.
-- Se puede ejecutar más de una vez sin problema.
--
-- Un reto cuyo periodo ya terminó NO se puede cancelar: ya tiene resultado y posibles deudas.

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

revoke all on function public.cancel_challenge(uuid) from public;
grant execute on function public.cancel_challenge(uuid) to authenticated;
