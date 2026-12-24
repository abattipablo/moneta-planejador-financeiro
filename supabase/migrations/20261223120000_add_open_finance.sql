-- Integração com o Open Finance. Só acrescenta colunas: os dados atuais continuam como estão.
begin;

alter table public.accounts
  add column if not exists opening_balance numeric(14, 2) not null default 0,
  add column if not exists bank_id text,
  add column if not exists bank_info jsonb,
  add column if not exists bank_synced_at timestamptz;

alter table public.transactions
  add column if not exists external_id text,
  add column if not exists classification text not null default 'ordinary'
    check (classification in ('ordinary', 'transfer', 'bill')),
  add column if not exists ignored boolean not null default false,
  add column if not exists method text,
  add column if not exists counterpart text;

-- Impedem que a mesma conta ou movimentação do banco entre duas vezes.
create unique index if not exists accounts_user_bank_id_idx on public.accounts (user_id, bank_id);
create unique index if not exists transactions_user_external_id_idx on public.transactions (user_id, external_id);

-- As listas de categorias e de tipos de conta cresceram. Troca regras que travavam
-- a lista antiga (se existirem) por um limite de tamanho.
do $$
declare
  target record;
  rule record;
begin
  for target in
    select * from (values
      ('public.accounts'::regclass, 'type'),
      ('public.transactions'::regclass, 'category'),
      ('public.budgets'::regclass, 'category')
    ) as fields (table_id, column_name)
  loop
    for rule in
      select c.conname
      from pg_constraint c
      join pg_attribute a on a.attrelid = c.conrelid and a.attname = target.column_name
      where c.conrelid = target.table_id and c.contype = 'c' and c.conkey = array[a.attnum]
    loop
      execute format('alter table %s drop constraint %I', target.table_id, rule.conname);
    end loop;
    execute format(
      'alter table %s add check (char_length(trim(%I)) between 1 and 80)',
      target.table_id, target.column_name
    );
  end loop;

  -- O app antigo nunca alterava contas, então a permissão de atualizar pode não existir.
  if not exists (
    select 1 from pg_policies
    where schemaname = 'public' and tablename = 'accounts' and cmd in ('UPDATE', 'ALL')
  ) then
    create policy "Users can update their accounts"
    on public.accounts for update to authenticated
    using ((select auth.uid()) = user_id)
    with check ((select auth.uid()) = user_id);
  end if;
end
$$;

grant update on public.accounts to authenticated;

commit;
