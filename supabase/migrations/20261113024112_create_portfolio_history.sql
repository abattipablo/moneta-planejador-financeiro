-- Proventos informados pelo usuário. Os eventos estimados importados
-- permanecem em investment_dividends e não alimentam esta tabela.
create table public.portfolio_income_payments (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  asset_label text not null check (char_length(trim(asset_label)) between 1 and 120),
  status text not null check (status in ('announced', 'received')),
  payment_date date not null,
  ex_date date check (ex_date <= payment_date),
  eligible_quantity numeric(24, 8) check (eligible_quantity > 0 and eligible_quantity <> 'NaN'::numeric),
  amount_per_unit numeric(24, 12) check (amount_per_unit > 0 and amount_per_unit <> 'NaN'::numeric),
  amount numeric(20, 2) not null check (amount > 0 and amount <> 'NaN'::numeric)
);

-- Saldos manuais consolidados de fim do dia, incluindo o caixa da carteira.
create table public.portfolio_balance_snapshots (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  date date not null,
  amount numeric(20, 2) not null check (amount >= 0 and amount <> 'NaN'::numeric),
  unique (user_id, date)
);

-- Movimentos que cruzam a fronteira da carteira. Compras e vendas internas
-- continuam no histórico de operações e não criam aportes/retiradas.
create table public.portfolio_external_flows (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  date date not null,
  type text not null check (type in ('deposit', 'withdrawal')),
  amount numeric(20, 2) not null check (amount > 0 and amount <> 'NaN'::numeric)
);

create index portfolio_income_payments_user_id_idx on public.portfolio_income_payments (user_id, id);
create index portfolio_balance_snapshots_user_id_idx on public.portfolio_balance_snapshots (user_id, id);
create index portfolio_external_flows_user_id_idx on public.portfolio_external_flows (user_id, id);

alter table public.portfolio_income_payments enable row level security;
alter table public.portfolio_balance_snapshots enable row level security;
alter table public.portfolio_external_flows enable row level security;

revoke all on table public.portfolio_income_payments, public.portfolio_balance_snapshots, public.portfolio_external_flows from public, anon;
grant select, insert, update, delete on table public.portfolio_income_payments, public.portfolio_balance_snapshots, public.portfolio_external_flows to authenticated;

create policy "Users manage their portfolio income payments"
on public.portfolio_income_payments for all to authenticated
using ((select auth.uid()) = user_id)
with check ((select auth.uid()) = user_id);

create policy "Users manage their portfolio balance snapshots"
on public.portfolio_balance_snapshots for all to authenticated
using ((select auth.uid()) = user_id)
with check ((select auth.uid()) = user_id);

create policy "Users manage their portfolio external flows"
on public.portfolio_external_flows for all to authenticated
using ((select auth.uid()) = user_id)
with check ((select auth.uid()) = user_id);
