-- Guarda a última busca de cada ativo feita nas Ferramentas, para não consultar tudo de novo.
-- Pode ser executado mais de uma vez.
create table if not exists public.asset_snapshots (
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  ticker text not null check (ticker ~ '^[A-Z0-9]{2,12}$'),
  data jsonb not null check (jsonb_typeof(data) = 'object' and pg_column_size(data) < 200000),
  updated_at timestamptz not null default now(),
  primary key (user_id, ticker)
);

alter table public.asset_snapshots enable row level security;
revoke all on table public.asset_snapshots from public, anon;
grant select, insert, update, delete on table public.asset_snapshots to authenticated;

drop policy if exists "Users manage their asset snapshots" on public.asset_snapshots;
create policy "Users manage their asset snapshots"
on public.asset_snapshots for all to authenticated
using ((select auth.uid()) = user_id)
with check ((select auth.uid()) = user_id);
