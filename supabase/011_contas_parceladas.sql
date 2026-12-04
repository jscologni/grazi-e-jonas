-- Contas fixas parceladas (ex: viagem em 10x fora do cartão):
-- start_month guarda o mês do 1º vencimento (YYYY-MM-01) e installments guarda a quantidade de parcelas.

alter table public.bills
  add column if not exists start_month date,
  add column if not exists installments int check (installments is null or installments > 0),
  drop constraint if exists bills_parceladas_chk,
  add constraint bills_parceladas_chk check ((start_month is null) = (installments is null));
