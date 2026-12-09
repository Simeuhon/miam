-- Miam : passage au « foyer » (plusieurs comptes partagent les mêmes données)
-- À exécuter UNE fois dans Supabase → SQL Editor → New query → Run,
-- sur une base où schema.sql a déjà été exécuté.
-- Les données existantes sont conservées : chaque compte qui en a reçoit son foyer.

-- 1. Foyers et membres --------------------------------------------------------
create table if not exists public.households (
  id uuid primary key default gen_random_uuid(),
  name text not null default 'Notre foyer',
  join_code text not null unique default upper(substr(md5(random()::text || clock_timestamp()::text), 1, 6)),
  created_at timestamptz not null default now()
);

create table if not exists public.household_members (
  user_id uuid primary key references auth.users (id) on delete cascade, -- un compte = un seul foyer
  household_id uuid not null references public.households (id) on delete cascade,
  display_name text,
  joined_at timestamptz not null default now()
);

-- Foyer du compte connecté (security definer : évite la récursion dans les règles)
create or replace function public.my_household() returns uuid
language sql stable security definer set search_path = public as $$
  select household_id from public.household_members where user_id = auth.uid()
$$;

alter table public.households enable row level security;
alter table public.household_members enable row level security;

drop policy if exists "foyer lire" on public.households;
drop policy if exists "foyer renommer" on public.households;
create policy "foyer lire" on public.households for select to authenticated using (id = public.my_household());
create policy "foyer renommer" on public.households for update to authenticated using (id = public.my_household()) with check (id = public.my_household());

drop policy if exists "membres lire" on public.household_members;
drop policy if exists "membres mon prénom" on public.household_members;
create policy "membres lire" on public.household_members for select to authenticated using (household_id = public.my_household());
create policy "membres mon prénom" on public.household_members for update to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid() and household_id = public.my_household());

grant select, update on public.households to authenticated;
grant select, update on public.household_members to authenticated;

-- Créer un foyer (le compte connecté en devient membre)
create or replace function public.create_household(p_name text, p_display text) returns uuid
language plpgsql security definer set search_path = public as $$
declare h uuid;
begin
  if auth.uid() is null then raise exception 'Non connecté'; end if;
  if exists (select 1 from household_members where user_id = auth.uid()) then raise exception 'Ce compte a déjà un foyer'; end if;
  insert into households (name) values (coalesce(nullif(trim(p_name), ''), 'Notre foyer')) returning id into h;
  insert into household_members (user_id, household_id, display_name) values (auth.uid(), h, nullif(trim(p_display), ''));
  return h;
end $$;

-- Rejoindre un foyer avec son code d'invitation
create or replace function public.join_household(p_code text, p_display text) returns uuid
language plpgsql security definer set search_path = public as $$
declare h uuid;
begin
  if auth.uid() is null then raise exception 'Non connecté'; end if;
  if exists (select 1 from household_members where user_id = auth.uid()) then raise exception 'Ce compte a déjà un foyer'; end if;
  select id into h from households where join_code = upper(trim(p_code));
  if h is null then raise exception 'Code inconnu'; end if;
  insert into household_members (user_id, household_id, display_name) values (auth.uid(), h, nullif(trim(p_display), ''));
  return h;
end $$;

revoke all on function public.create_household(text, text) from public, anon;
revoke all on function public.join_household(text, text) from public, anon;
grant execute on function public.create_household(text, text) to authenticated;
grant execute on function public.join_household(text, text) to authenticated;
grant execute on function public.my_household() to authenticated;

-- 2. Les données passent du compte au foyer -----------------------------------
alter table public.miam_docs add column if not exists household_id uuid references public.households (id) on delete cascade;

do $$
declare r record; h uuid;
begin
  for r in select distinct owner from public.miam_docs where household_id is null loop
    select household_id into h from public.household_members where user_id = r.owner;
    if h is null then
      insert into public.households default values returning id into h;
      insert into public.household_members (user_id, household_id) values (r.owner, h);
    end if;
    update public.miam_docs set household_id = h where owner = r.owner and household_id is null;
  end loop;
end $$;

-- Nouvelle clé : (foyer, document). « owner » devient « updated_by » (qui a modifié en dernier)
drop policy if exists "miam lire" on public.miam_docs;
drop policy if exists "miam ajouter" on public.miam_docs;
drop policy if exists "miam modifier" on public.miam_docs;
drop policy if exists "miam supprimer" on public.miam_docs;
alter table public.miam_docs drop constraint if exists miam_docs_pkey;
alter table public.miam_docs alter column household_id set not null;
alter table public.miam_docs add primary key (household_id, key);
alter table public.miam_docs drop constraint if exists miam_docs_owner_fkey;
alter table public.miam_docs rename column owner to updated_by;
alter table public.miam_docs alter column updated_by drop not null;
alter table public.miam_docs alter column updated_by set default auth.uid();
alter table public.miam_docs add constraint miam_docs_updated_by_fkey foreign key (updated_by) references auth.users (id) on delete set null;

-- Qui et quand : rempli par la base, pas par l'appli
create or replace function public.miam_docs_stamp() returns trigger
language plpgsql as $$
begin
  new.updated_by := auth.uid();
  new.updated_at := now();
  return new;
end $$;
drop trigger if exists miam_docs_stamp on public.miam_docs;
create trigger miam_docs_stamp before insert or update on public.miam_docs for each row execute function public.miam_docs_stamp();

create policy "foyer docs lire" on public.miam_docs for select to authenticated using (household_id = public.my_household());
create policy "foyer docs ajouter" on public.miam_docs for insert to authenticated with check (household_id = public.my_household());
create policy "foyer docs modifier" on public.miam_docs for update to authenticated using (household_id = public.my_household()) with check (household_id = public.my_household());
create policy "foyer docs supprimer" on public.miam_docs for delete to authenticated using (household_id = public.my_household());
