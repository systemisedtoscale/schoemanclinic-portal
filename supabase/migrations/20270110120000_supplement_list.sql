-- The clinic's supplement list, and links to it in letters (Dr Schoeman, 1 January 2027).
--
--   Doctors and admins keep the list; the whole team reads it. A product is archived, never deleted.
--   In a letter the doctor chooses products from the list, and only the doctor: nothing is added by
--   itself. The letter keeps a copy of each product's name, supplier, link and code, made here from the
--   list, so a letter can only ever link to something on it, and a signed letter stays as it was.
--   Links are https only. The products and codes themselves are not in this file: the repository is public.

create table public.supplements (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(btrim(name)) between 1 and 200),
  brand text check (char_length(btrim(brand)) between 1 and 120),
  purpose text check (char_length(btrim(purpose)) between 1 and 200),
  supplier text not null check (char_length(btrim(supplier)) between 1 and 120),
  link text not null check (char_length(link) <= 500 and link ~ '^https://[A-Za-z0-9.-]+([/?#][^[:space:]"<>]*)?$'),
  discount_code text check (char_length(btrim(discount_code)) between 1 and 60),
  staff_note text check (char_length(btrim(staff_note)) between 1 and 500),
  created_by uuid default auth.uid() references public.profiles (id) on delete restrict,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  archived_at timestamptz
);
comment on table public.supplements is 'Supplements the clinic recommends, with where to buy them. Doctors and admins keep it; archived, never deleted.';
comment on column public.supplements.purpose is 'What it is for, in a few words. The list is grouped by it.';
comment on column public.supplements.staff_note is 'For the team only, such as the pack size or a caution. Never printed in a letter.';
comment on column public.supplements.created_by is 'Who added it. Empty for the list loaded at the start.';
-- The same product may be listed once for each supplier.
create unique index supplements_one_current_idx on public.supplements (lower(btrim(name)), lower(btrim(coalesce(brand, ''))), lower(btrim(supplier))) where archived_at is null;
create index supplements_created_by_idx on public.supplements (created_by);
create trigger supplements_set_updated_at before update on public.supplements
  for each row execute function private.set_updated_at();
create trigger supplements_write_audit_log after insert or update or delete on public.supplements
  for each row execute function private.write_audit_log();

alter table public.supplements enable row level security;
alter table public.supplements force row level security;
revoke all on table public.supplements from public, anon, authenticated, service_role;
grant select on public.supplements to authenticated;
grant insert (name, brand, purpose, supplier, link, discount_code, staff_note) on public.supplements to authenticated;
grant update (name, brand, purpose, supplier, link, discount_code, staff_note, archived_at) on public.supplements to authenticated;

create policy "The team reads the supplement list" on public.supplements
  for select to authenticated
  using ((select private.my_staff_id()) is not null);
create policy "Doctors and admins add supplements" on public.supplements
  for insert to authenticated
  with check ((select private.has_role('doctor')) or (select private.has_role('admin')));
create policy "Doctors and admins change or archive supplements" on public.supplements
  for update to authenticated
  using ((select private.has_role('doctor')) or (select private.has_role('admin')))
  with check ((select private.has_role('doctor')) or (select private.has_role('admin')));

-- In letters ---------------------------------------------------------------------------------------------

alter table public.letters
  add column supplement_ids uuid[] not null default '{}' check (cardinality(supplement_ids) <= 30),
  add column supplement_links jsonb not null default '[]'::jsonb check (jsonb_typeof(supplement_links) = 'array');
comment on column public.letters.supplement_ids is 'Supplements the doctor chose from the list for this letter, in order.';
comment on column public.letters.supplement_links is 'Each chosen supplement as the letter prints it: id, name, brand, supplier, link and code. Filled in from the list whenever the draft is saved, never by a person.';
-- The author's own update policy and the lock on signed letters cover it. supplement_links is not granted.
grant update (supplement_ids) on public.letters to authenticated;

-- The chosen supplements as the list has them now, in the order chosen. One that is archived is left out.
create function private.current_supplement_links(_ids uuid[])
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(jsonb_agg(
    jsonb_build_object('id', s.id, 'name', s.name, 'brand', s.brand, 'supplier', s.supplier, 'link', s.link, 'code', s.discount_code)
    order by chosen.place
  ), '[]'::jsonb)
  from unnest(_ids) with ordinality as chosen (id, place)
  join public.supplements s on s.id = chosen.id and s.archived_at is null;
$$;
comment on function private.current_supplement_links(uuid[]) is 'What a letter copies for the supplements chosen in it. Signing compares the copy with this.';

create function private.letter_supplement_links()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if cardinality(new.supplement_ids) <> (
    select count(*) from public.supplements s where s.id = any (new.supplement_ids) and s.archived_at is null
  ) then
    raise exception 'A supplement you chose is no longer on the list. Remove it from the letter and save again.' using errcode = '22023';
  end if;
  new.supplement_links := private.current_supplement_links(new.supplement_ids);
  return new;
end;
$$;
comment on function private.letter_supplement_links() is 'Trigger: copies the chosen supplements from the list into a draft letter. Refuses one that is archived, unknown or chosen twice.';
-- Runs after letters_lock (triggers run in name order), so a signed letter is refused first.
create trigger letters_supplement_links before insert or update of supplement_ids on public.letters
  for each row execute function private.letter_supplement_links();

revoke all on function private.current_supplement_links(uuid[]), private.letter_supplement_links() from public, anon, authenticated;
