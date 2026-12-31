-- Tela Hoje e resumos: cópia das notícias, leitura da renda fixa e mais duas horas no agendador.
-- Pode ser executado mais de uma vez. Precisa da migração 20261224180000_create_notifications.sql.
begin;

-- Só do servidor: sem regra de acesso, nenhum usuário lê. Guarda manchetes por ativo, sem dizer de quem ele é.
create table if not exists public.news_cache (
  ticker text primary key check (ticker ~ '^[A-Z0-9]{2,12}$'),
  items jsonb not null default '[]'::jsonb check (jsonb_typeof(items) = 'array' and pg_column_size(items) < 50000),
  fetched_at timestamptz,
  tried_at timestamptz
);
alter table public.news_cache enable row level security;
revoke all on table public.news_cache from public, anon, authenticated;
grant select, insert, update on table public.news_cache to service_role;

-- O resumo de domingo mostra os títulos que vencem na semana.
grant select on table public.fixed_income_investments to service_role;

commit;

-- Das 8h07 às 22h07 de Brasília. Às 21h e às 22h só sai o resumo da noite que não saiu às 20h.
do $$
begin
  if not exists (select 1 from pg_extension where extname = 'pg_cron') then
    raise notice 'Agendador indisponível: execute antes a migração dos avisos.';
    return;
  end if;
  perform cron.schedule('moneta-notify', '7 0,1,11-23 * * *', $job$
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
