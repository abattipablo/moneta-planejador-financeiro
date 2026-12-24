-- Avisos no celular: aparelhos inscritos, o que já foi avisado e o agendamento.
-- Pode ser executado mais de uma vez.
begin;

create table if not exists public.push_subscriptions (
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  endpoint text not null check (endpoint like 'https://%' and char_length(endpoint) <= 1000),
  p256dh text not null check (char_length(p256dh) between 80 and 100),
  auth text not null check (char_length(auth) between 16 and 40),
  created_at timestamptz not null default now(),
  primary key (user_id, endpoint)
);
alter table public.push_subscriptions enable row level security;
revoke all on table public.push_subscriptions from public, anon;
grant select, insert, update, delete on table public.push_subscriptions to authenticated;
drop policy if exists "Users manage their devices" on public.push_subscriptions;
create policy "Users manage their devices"
on public.push_subscriptions for all to authenticated
using ((select auth.uid()) = user_id)
with check ((select auth.uid()) = user_id);

-- As duas tabelas abaixo são só do servidor: sem regra de acesso, nenhum usuário lê.
create table if not exists public.notification_log (
  user_id uuid not null references auth.users(id) on delete cascade,
  key text not null,
  sent_at timestamptz not null default now(),
  primary key (user_id, key)
);
create table if not exists public.notification_config (
  id boolean primary key default true check (id),
  cron_secret text not null default replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', ''),
  function_url text,
  vapid jsonb
);
insert into public.notification_config (id) values (true) on conflict do nothing;
alter table public.notification_log enable row level security;
alter table public.notification_config enable row level security;
revoke all on table public.notification_log, public.notification_config from public, anon, authenticated;

-- A função notify usa o papel do servidor, que neste projeto não tem acesso a nada por padrão.
grant select, delete on table public.push_subscriptions to service_role;
grant select, insert, delete on table public.notification_log to service_role;
grant select, update on table public.notification_config to service_role;
grant select on table public.budgets, public.investments, public.investment_operations, public.portfolio_income_payments to service_role;
grant select, update on table public.accounts to service_role;
grant select, insert, update on table public.transactions to service_role;

commit;

-- De hora em hora, das 8h07 às 20h07 de Brasília. Só chama a função se houver algum aparelho inscrito.
do $$
begin
  if not exists (select 1 from pg_available_extensions where name = 'pg_cron')
    or not exists (select 1 from pg_available_extensions where name = 'pg_net') then
    raise notice 'Agendador indisponível: os avisos não serão enviados sozinhos.';
    return;
  end if;
  create extension if not exists pg_cron;
  create extension if not exists pg_net;
  perform cron.schedule('moneta-notify', '7 11-23 * * *', $job$
    select net.http_post(
      url := function_url,
      headers := jsonb_build_object('Content-Type', 'application/json', 'x-cron-secret', cron_secret),
      body := '{}'::jsonb,
      timeout_milliseconds := 20000
    )
    from public.notification_config
    where function_url is not null and exists (select 1 from public.push_subscriptions)
  $job$);
end
$$;
