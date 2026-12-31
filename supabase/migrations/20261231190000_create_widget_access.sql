-- Acesso do widget do celular: um código de uso único vira uma chave que só lê o resumo do dia.
-- Pode ser executado mais de uma vez.
begin;

-- Só do servidor. Guarda apenas o resumo (SHA-256) do código e da chave, nunca os valores.
create table if not exists public.widget_access (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  code_hash text unique check (code_hash ~ '^[0-9a-f]{64}$'),
  code_expires_at timestamptz,
  token_hash text unique check (token_hash ~ '^[0-9a-f]{64}$'),
  created_at timestamptz not null default now(),
  check ((code_hash is null) = (code_expires_at is null)),
  check ((code_hash is null) <> (token_hash is null))
);
create index if not exists widget_access_user_id_idx on public.widget_access (user_id);
alter table public.widget_access enable row level security;
revoke all on table public.widget_access from public, anon, authenticated;
grant select, insert, update, delete on table public.widget_access to service_role;

commit;
