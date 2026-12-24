-- Permite criptomoedas na carteira e guarda o percentual do CDI da renda fixa.
-- Pode ser executado mais de uma vez.
alter table public.fixed_income_investments
  add column if not exists index_percent numeric not null default 100
  check (index_percent > 0 and index_percent <= 1000);

do $$
declare
  rule record;
begin
  -- As regras antigas de tipo e código não previam criptomoedas, que têm códigos curtos como BTC.
  for rule in
    select conname from pg_constraint
    where conrelid = 'public.investments'::regclass and contype = 'c'
      and pg_get_constraintdef(oid) ~ '\m(type|ticker)\M'
  loop
    execute format('alter table public.investments drop constraint %I', rule.conname);
  end loop;
end $$;

alter table public.investments
  add constraint investments_type_check
  check (type in ('Ações', 'Fundos imobiliários', 'FIIs', 'ETFs', 'Criptomoedas', 'Outros')) not valid,
  add constraint investments_ticker_check
  check (ticker ~ '^[A-Z0-9]{2,12}$') not valid;
