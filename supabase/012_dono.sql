-- De quem é: cartões, contas fixas e caixinhas ganham dono, como as contas do banco.
-- null = dos dois (aparece para os dois na parte do Dinheiro).
alter table public.cards add column if not exists owner uuid;
alter table public.bills add column if not exists owner uuid;
alter table public.goals add column if not exists owner uuid;
