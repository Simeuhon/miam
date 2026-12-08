-- Miam : base partagée du foyer
-- À exécuter une seule fois dans Supabase → SQL Editor → New query → Run.

create table if not exists public.miam_docs (
  owner uuid not null default auth.uid() references auth.users (id) on delete cascade,
  key text not null,
  data jsonb,
  updated_at timestamptz not null default now(),
  primary key (owner, key)
);

-- Chaque compte ne voit et ne modifie que ses propres données
alter table public.miam_docs enable row level security;

drop policy if exists "miam lire" on public.miam_docs;
drop policy if exists "miam ajouter" on public.miam_docs;
drop policy if exists "miam modifier" on public.miam_docs;
drop policy if exists "miam supprimer" on public.miam_docs;
create policy "miam lire" on public.miam_docs for select to authenticated using (auth.uid() = owner);
create policy "miam ajouter" on public.miam_docs for insert to authenticated with check (auth.uid() = owner);
create policy "miam modifier" on public.miam_docs for update to authenticated using (auth.uid() = owner) with check (auth.uid() = owner);
create policy "miam supprimer" on public.miam_docs for delete to authenticated using (auth.uid() = owner);

grant select, insert, update, delete on public.miam_docs to authenticated;

-- Mises à jour en direct entre les deux téléphones
alter table public.miam_docs replica identity full;
do $$ begin
  alter publication supabase_realtime add table public.miam_docs;
exception when duplicate_object then null; end $$;
