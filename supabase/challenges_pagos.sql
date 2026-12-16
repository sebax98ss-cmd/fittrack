-- Retos: registro de pagos (quién ya pagó su apuesta).
-- Ejecuta este archivo en Supabase (SQL Editor -> New query) DESPUÉS de challenges.sql.
-- Se puede ejecutar más de una vez sin problema.
--
-- Cada participante tiene su propia marca de "pagado" (en el caso "ninguno cumplió y empataron"
-- ambos deben pagar). Cualquiera de los dos puede marcar o desmarcar un pago; queda registrado
-- quién lo marcó y cuándo, para que no haya discusiones. 😉

alter table public.challenges add column if not exists creator_pagado boolean not null default false;
alter table public.challenges add column if not exists creator_pagado_at timestamptz;
alter table public.challenges add column if not exists creator_pagado_por uuid references auth.users(id) on delete set null;
alter table public.challenges add column if not exists opponent_pagado boolean not null default false;
alter table public.challenges add column if not exists opponent_pagado_at timestamptz;
alter table public.challenges add column if not exists opponent_pagado_por uuid references auth.users(id) on delete set null;

-- deudor: el participante que debía pagar (creator_id u opponent_id).
-- Solo para retos aceptados cuyo periodo ya terminó.
create or replace function public.mark_challenge_paid(cid uuid, deudor uuid, pagado boolean)
returns void
language plpgsql security definer set search_path = public
as $$
declare c public.challenges;
begin
  select * into c from public.challenges
   where id = cid and estado = 'activo' and auth.uid() in (creator_id, opponent_id);
  if c.id is null then raise exception 'No puedes modificar este reto.'; end if;
  if c.fecha_inicio + c.semanas * 7 > current_date then raise exception 'El reto aún no ha terminado.'; end if;

  if deudor = c.creator_id then
    update public.challenges
       set creator_pagado = pagado,
           creator_pagado_at = case when pagado then now() end,
           creator_pagado_por = case when pagado then auth.uid() end
     where id = cid;
  elsif deudor = c.opponent_id then
    update public.challenges
       set opponent_pagado = pagado,
           opponent_pagado_at = case when pagado then now() end,
           opponent_pagado_por = case when pagado then auth.uid() end
     where id = cid;
  else
    raise exception 'Participante inválido.';
  end if;
end;
$$;

revoke all on function public.mark_challenge_paid(uuid, uuid, boolean) from public;
grant execute on function public.mark_challenge_paid(uuid, uuid, boolean) to authenticated;
