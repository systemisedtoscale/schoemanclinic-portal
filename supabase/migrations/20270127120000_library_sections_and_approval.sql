-- The clinical library: sections, approval and research papers (Dr Schoeman, 1 January 2027).
--
--   1. library_documents now holds approved text only. Everything that reads it (the library screens, the
--      assistant, letter drafts, overnight reviews) therefore reads approved text by construction. Nobody
--      writes to it directly: a document arrives, or changes, when a version of it is approved.
--   2. library_versions holds each version: draft, waiting for approval, approved or declined. Its author
--      sees their own; an approver sees all but other people's drafts. Nobody else sees any.
--   3. Only someone who is both a doctor and an admin approves, the same rule as for social media messages.
--   4. library_papers: references to research papers, never the papers themselves. Approvers keep it.

-- Who approves ----------------------------------------------------------------------------------------------

create function private.approves_library()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select private.my_staff_id() is not null and private.has_role('doctor') and private.has_role('admin');
$$;
comment on function private.approves_library() is 'May the signed-in person approve what goes into the library? Only someone who is both a doctor and an admin (Dr Schoeman, January 2027).';

-- 1. Documents: approved text only ----------------------------------------------------------------------------

-- Two kinds join the five, so that each section has its own. The sections are in lib/library/sections.ts.
alter table public.library_documents drop constraint library_documents_kind_check;
alter table public.library_documents add constraint library_documents_kind_check
  check (kind in ('protocol', 'prescription', 'research', 'training', 'guide', 'example_letter', 'other'));
-- A handbook is longer than a protocol.
alter table public.library_documents drop constraint library_documents_body_check;
alter table public.library_documents add constraint library_documents_body_check
  check (char_length(btrim(body)) between 1 and 500000);
alter table public.library_documents add column version_no integer not null default 1 check (version_no >= 1);
comment on table public.library_documents is 'The clinic''s own knowledge, approved text only. Written by private.approve_library_version alone. The AI assistant draws on those marked use_for_ai.';
comment on column public.library_documents.version_no is 'The approved version shown. Its history is in library_versions.';
comment on column public.library_documents.added_by is 'Who first added it. Each version names its own author.';

drop policy "Doctors and admins add to the library" on public.library_documents;
drop policy "Doctors and admins change or archive library documents" on public.library_documents;
drop policy "The team reads the library" on public.library_documents;
revoke insert, update on table public.library_documents from authenticated;
revoke insert (title, kind, body, tags, source, use_for_ai, added_by) on public.library_documents from authenticated;
revoke update (title, kind, body, tags, source, use_for_ai, archived_at) on public.library_documents from authenticated;
grant update (archived_at) on public.library_documents to authenticated;
-- The overnight reviews run as the server. Without this they have been reading an empty library.
grant select on public.library_documents to service_role;

create policy "The team reads the library, and approvers its archive" on public.library_documents
  for select to authenticated
  using (
    (select private.my_staff_id()) is not null
    and (archived_at is null or (select private.approves_library()))
  );
create policy "Approvers archive library documents" on public.library_documents
  for update to authenticated
  using ((select private.approves_library()) and archived_at is null)
  with check ((select private.approves_library()) and archived_at is not null);

-- 2. Versions -----------------------------------------------------------------------------------------------------

create table public.library_versions (
  id uuid primary key default gen_random_uuid(),
  document_id uuid references public.library_documents (id) on delete restrict,
  version_no integer check (version_no >= 1),
  based_on integer check (based_on >= 1),
  title text not null check (char_length(btrim(title)) between 1 and 200),
  kind text not null check (kind in ('protocol', 'prescription', 'research', 'training', 'guide', 'example_letter', 'other')),
  body text not null check (char_length(btrim(body)) between 1 and 500000),
  tags text[] not null default '{}' check (cardinality(tags) <= 20),
  source text check (char_length(source) <= 500),
  use_for_ai boolean not null default true,
  status text not null default 'draft' check (status in ('draft', 'waiting', 'approved', 'declined')),
  added_by uuid not null default private.my_staff_id() references public.staff_profiles (id) on delete restrict,
  submitted_at timestamptz,
  decided_by uuid references public.staff_profiles (id) on delete restrict,
  decided_at timestamptz,
  decision_reason text check (char_length(btrim(decision_reason)) between 1 and 500),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  archived_at timestamptz,
  constraint library_versions_document_version_key unique (document_id, version_no),
  constraint library_versions_approved_is_numbered check ((status = 'approved') = (version_no is not null)),
  constraint library_versions_approved_has_document check (status <> 'approved' or (document_id is not null and decided_at is not null)),
  constraint library_versions_waiting_was_submitted check (status <> 'waiting' or submitted_at is not null),
  constraint library_versions_declined_has_reason check (status <> 'declined' or (decided_by is not null and decided_at is not null and decision_reason is not null)),
  constraint library_versions_only_drafts_removed check (archived_at is null or status = 'draft')
);
comment on table public.library_versions is 'Each version of a library document: draft, waiting for approval, approved or declined. Approved versions never change and are kept.';
comment on column public.library_versions.document_id is 'Empty for a new document until it is approved.';
comment on column public.library_versions.version_no is 'Its number once approved.';
comment on column public.library_versions.based_on is 'The approved version on screen when it was written, so an approver is warned if another has been approved since.';
comment on column public.library_versions.decided_by is 'Who approved or declined it. Empty for what was in the library before approval began.';
comment on column public.library_versions.decision_reason is 'Why it was last declined. Kept while it is reworked.';
create index library_versions_added_by_idx on public.library_versions (added_by);
create index library_versions_decided_by_idx on public.library_versions (decided_by);
create index library_versions_waiting_idx on public.library_versions (submitted_at) where status = 'waiting';

-- What is in the library today stays approved, as version 1.
insert into public.library_versions
  (document_id, version_no, title, kind, body, tags, source, use_for_ai, status, added_by, submitted_at, decided_at, created_at)
select d.id, 1, d.title, d.kind, d.body, d.tags, d.source, d.use_for_ai, 'approved', d.added_by, d.created_at, d.updated_at, d.created_at
from public.library_documents d;

-- Keeps what an approver reads the same as what they approve: text waiting for approval is taken back to a
-- draft before it changes, and an approved version never changes.
create function private.guard_library_version()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if tg_op = 'UPDATE' then
    if old.status = 'approved' then
      raise exception 'An approved version does not change. Add a new version.' using errcode = '42501';
    end if;
    if old.status = 'waiting' and new.status = 'waiting' then
      if (new.title, new.kind, new.body, new.tags, new.source, new.use_for_ai)
         is distinct from (old.title, old.kind, old.body, old.tags, old.source, old.use_for_ai) then
        raise exception 'Take it back to a draft before changing it.' using errcode = '42501';
      end if;
      return new;
    end if;
  end if;
  if new.status = 'waiting' then
    new.submitted_at := clock_timestamp();
  elsif new.status = 'draft' then
    new.submitted_at := null;
  end if;
  return new;
end;
$$;
comment on function private.guard_library_version() is 'Trigger: stamps when a version is sent for approval, and stops waiting or approved text changing.';
create trigger library_versions_guard before insert or update on public.library_versions
  for each row execute function private.guard_library_version();
create trigger library_versions_set_updated_at before update on public.library_versions
  for each row execute function private.set_updated_at();
create trigger library_versions_write_audit_log after insert or update or delete on public.library_versions
  for each row execute function private.write_audit_log();

-- A new version of a document comes from the person who added it or from an admin. Other doctors add documents
-- of their own, so nobody else is handed a long handbook's text to edit.
create function private.may_revise_library(_document uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.library_documents d
    where d.id = _document and d.archived_at is null
      and (private.has_role('admin') or (private.has_role('doctor') and d.added_by = private.my_staff_id()))
  );
$$;
comment on function private.may_revise_library(uuid) is 'May the signed-in person offer a new version of this document? Its author, or an admin.';

alter table public.library_versions enable row level security;
alter table public.library_versions force row level security;
revoke all on table public.library_versions from public, anon, authenticated, service_role;
grant select on public.library_versions to authenticated;
grant insert (document_id, based_on, title, kind, body, tags, source, use_for_ai, status) on public.library_versions to authenticated;
grant update (title, kind, body, tags, source, use_for_ai, status, archived_at) on public.library_versions to authenticated;

create policy "Authors read their own versions, and approvers all but drafts" on public.library_versions
  for select to authenticated
  using (
    added_by = (select private.my_staff_id())
    or (status <> 'draft' and (select private.approves_library()))
  );
create policy "Doctors and admins write versions" on public.library_versions
  for insert to authenticated
  with check (
    ((select private.has_role('doctor')) or (select private.has_role('admin')))
    and added_by = (select private.my_staff_id())
    and status in ('draft', 'waiting')
    and (document_id is null or private.may_revise_library(document_id))
  );
create policy "Authors change their own versions until approved" on public.library_versions
  for update to authenticated
  using (
    ((select private.has_role('doctor')) or (select private.has_role('admin')))
    and added_by = (select private.my_staff_id())
    and status in ('draft', 'waiting', 'declined')
    and archived_at is null
  )
  with check (
    ((select private.has_role('doctor')) or (select private.has_role('admin')))
    and added_by = (select private.my_staff_id())
    and status in ('draft', 'waiting')
  );

-- 3. Approving and declining ------------------------------------------------------------------------------------

-- _submitted_at is the one on the approver's screen: if the author has since taken it back and sent it again,
-- what was read is not what is waiting, and nothing is decided.
create function private.waiting_library_version(_version uuid, _submitted_at timestamptz)
returns public.library_versions
language plpgsql
security definer
set search_path = ''
as $$
declare
  v public.library_versions;
begin
  if not (select private.approves_library()) then
    raise exception 'Only someone who is both a doctor and an admin approves the library.' using errcode = '42501';
  end if;
  select * into v from public.library_versions l where l.id = _version for update;
  if v.id is null or v.status <> 'waiting' or v.submitted_at is distinct from _submitted_at then
    raise exception 'This is no longer waiting, or it has changed since it was opened.' using errcode = '22023';
  end if;
  return v;
end;
$$;

create function private.approve_library_version(_version uuid, _submitted_at timestamptz, _live integer)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v public.library_versions := private.waiting_library_version(_version, _submitted_at);
  d public.library_documents;
begin
  if v.document_id is null then
    insert into public.library_documents (title, kind, body, tags, source, use_for_ai, added_by)
    values (v.title, v.kind, v.body, v.tags, v.source, v.use_for_ai, v.added_by)
    returning * into d;
  else
    select * into d from public.library_documents l where l.id = v.document_id for update;
    if d.archived_at is not null then
      raise exception 'The document has been archived.' using errcode = '22023';
    end if;
    -- The version the approver saw as live, so one approved meanwhile is never replaced unseen.
    if d.version_no is distinct from _live then
      raise exception 'Another version has been approved since.' using errcode = '22023';
    end if;
    update public.library_documents l
    set title = v.title, kind = v.kind, body = v.body, tags = v.tags, source = v.source, use_for_ai = v.use_for_ai,
      version_no = l.version_no + 1
    where l.id = d.id
    returning * into d;
  end if;
  update public.library_versions l
  set status = 'approved', document_id = d.id, version_no = d.version_no,
    decided_by = private.my_staff_id(), decided_at = now(), decision_reason = null
  where l.id = v.id;
  return d.id;
end;
$$;
comment on function private.approve_library_version(uuid, timestamptz, integer) is 'Puts a waiting version in the library. The only way text gets there.';

create function private.decline_library_version(_version uuid, _submitted_at timestamptz, _reason text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v public.library_versions := private.waiting_library_version(_version, _submitted_at);
begin
  if char_length(btrim(coalesce(_reason, ''))) not between 1 and 500 then
    raise exception 'Give a short reason.' using errcode = '22023';
  end if;
  update public.library_versions l
  set status = 'declined', decided_by = private.my_staff_id(), decided_at = now(), decision_reason = btrim(_reason)
  where l.id = v.id;
end;
$$;

create function private.library_waiting_count()
returns integer
language sql
stable
security definer
set search_path = ''
as $$
  select case when private.approves_library()
    then (select count(*)::int from public.library_versions v where v.status = 'waiting') else 0 end;
$$;
comment on function private.library_waiting_count() is 'How many versions wait for this person''s approval: none unless they approve.';

create function public.approve_library_version(_version uuid, _submitted_at timestamptz, _live integer)
returns uuid language sql volatile security invoker set search_path = ''
as $$ select private.approve_library_version(_version, _submitted_at, _live); $$;
create function public.decline_library_version(_version uuid, _submitted_at timestamptz, _reason text)
returns void language sql volatile security invoker set search_path = ''
as $$ select private.decline_library_version(_version, _submitted_at, _reason); $$;
create function public.library_waiting_count()
returns integer language sql stable security invoker set search_path = ''
as $$ select private.library_waiting_count(); $$;

-- 4. Research papers ----------------------------------------------------------------------------------------------

create table public.library_papers (
  id uuid primary key default gen_random_uuid(),
  title text not null check (char_length(btrim(title)) between 1 and 500),
  authors text check (char_length(authors) <= 1000),
  year integer check (year between 1500 and 2200),
  journal text check (char_length(journal) <= 300),
  topic text check (char_length(topic) <= 120),
  link text check (char_length(link) <= 1000 and link ~ '^https://[^[:space:]/]+[^[:space:]]*$'),
  added_by uuid not null default private.my_staff_id() references public.staff_profiles (id) on delete restrict,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  archived_at timestamptz
);
comment on table public.library_papers is 'References to research papers: who, when, where and a link. Never the paper''s text, which belongs to its publisher.';
create unique index library_papers_title_year_idx on public.library_papers (lower(title), coalesce(year, 0)) where archived_at is null;
create index library_papers_added_by_idx on public.library_papers (added_by);
create trigger library_papers_set_updated_at before update on public.library_papers
  for each row execute function private.set_updated_at();
create trigger library_papers_write_audit_log after insert or update or delete on public.library_papers
  for each row execute function private.write_audit_log();

alter table public.library_papers enable row level security;
alter table public.library_papers force row level security;
revoke all on table public.library_papers from public, anon, authenticated, service_role;
grant select on public.library_papers to authenticated;
grant insert (title, authors, year, journal, topic, link) on public.library_papers to authenticated;
grant update (title, authors, year, journal, topic, link, archived_at) on public.library_papers to authenticated;

create policy "The team reads the papers list, and approvers its archive" on public.library_papers
  for select to authenticated
  using (
    (select private.my_staff_id()) is not null
    and (archived_at is null or (select private.approves_library()))
  );
create policy "Approvers add papers" on public.library_papers
  for insert to authenticated
  with check ((select private.approves_library()) and added_by = (select private.my_staff_id()));
create policy "Approvers change or archive papers" on public.library_papers
  for update to authenticated
  using ((select private.approves_library()) and archived_at is null)
  with check ((select private.approves_library()));

-- The whole list in one go, or none of it. A paper already listed (same title and year) takes what the new list
-- says; a blank in the new list leaves what is there. Runs as the person, so the policies above decide.
create function public.import_library_papers(_papers jsonb)
returns table (added integer, updated integer)
language sql
volatile
security invoker
set search_path = ''
as $$
  with written as (
    insert into public.library_papers as p (title, authors, year, journal, topic, link)
    select btrim(r.title), r.authors, r.year, r.journal, r.topic, r.link
    from jsonb_to_recordset(case when jsonb_array_length(_papers) <= 5000 then _papers end) as r (title text, authors text, year integer, journal text, topic text, link text)
    on conflict (lower(title), coalesce(year, 0)) where archived_at is null
    do update set
      authors = coalesce(excluded.authors, p.authors),
      journal = coalesce(excluded.journal, p.journal),
      topic = coalesce(excluded.topic, p.topic),
      link = coalesce(excluded.link, p.link)
    where (coalesce(excluded.authors, p.authors), coalesce(excluded.journal, p.journal), coalesce(excluded.topic, p.topic), coalesce(excluded.link, p.link))
      is distinct from (p.authors, p.journal, p.topic, p.link)
    returning (p.xmax = 0) as is_new
  )
  select count(*) filter (where is_new)::int, count(*) filter (where not is_new)::int from written;
$$;
comment on function public.import_library_papers(jsonb) is 'Adds a list of papers, or brings those already listed up to date.';

-- 5. Search ----------------------------------------------------------------------------------------------------------

-- Every word must appear, in the title, tags, source or text. Gives the words around the first match and how many
-- headings come before it, which is the chapter to open. Words are matched as typed: no wildcards.
create function public.search_library(_term text, _kinds text[])
returns table (id uuid, title text, kind text, tags text[], use_for_ai boolean, updated_at timestamptz, snippet text, part integer)
language sql
stable
security invoker
set search_path = ''
as $$
  with words as (
    select w.word from regexp_split_to_table(lower(btrim(coalesce(_term, ''))), '\s+') as w (word) where w.word <> '' limit 12
  ),
  found as (
    select d.id, d.title, d.kind, d.tags, d.use_for_ai, d.updated_at, d.body,
      coalesce(
        nullif(position(nullif(lower(btrim(_term)), '') in lower(d.body)), 0),
        (select min(nullif(position(w.word in lower(d.body)), 0)) from words w)
      ) as first_at,
      not exists (select 1 from words w where position(w.word in lower(d.title)) = 0) as in_title
    from public.library_documents d
    where d.archived_at is null
      and (_kinds is null or d.kind = any (_kinds))
      and not exists (
        select 1 from words w
        where position(w.word in lower(concat_ws(' ', d.title, array_to_string(d.tags, ' '), d.source, d.body))) = 0
      )
  )
  select f.id, f.title, f.kind, f.tags, f.use_for_ai, f.updated_at,
    case when f.first_at is not null then substring(f.body from greatest(f.first_at - 80, 1) for 240) end,
    case when f.first_at is not null then (select count(*)::int from regexp_matches(left(f.body, f.first_at), '^#{1,3} +\S', 'gn')) else 0 end
  from found f
  order by f.in_title desc, f.updated_at desc, f.id
  limit 200;
$$;
comment on function public.search_library(text, text[]) is 'Approved documents holding every word, title matches first. With no words, the whole library.';

create function public.search_library_papers(_term text, _topic text, _offset integer)
returns table (id uuid, title text, authors text, year integer, journal text, topic text, link text, total bigint)
language sql
stable
security invoker
set search_path = ''
as $$
  with words as (
    select w.word from regexp_split_to_table(lower(btrim(coalesce(_term, ''))), '\s+') as w (word) where w.word <> '' limit 12
  )
  select p.id, p.title, p.authors, p.year, p.journal, p.topic, p.link, count(*) over ()
  from public.library_papers p
  where p.archived_at is null
    and (_topic is null or p.topic = _topic)
    and not exists (
      select 1 from words w
      where position(w.word in lower(concat_ws(' ', p.title, p.authors, p.year::text, p.journal, p.topic))) = 0
    )
  order by p.year desc nulls last, p.title, p.id
  limit 50 offset greatest(coalesce(_offset, 0), 0);
$$;
comment on function public.search_library_papers(text, text, integer) is 'Papers holding every word, newest first, fifty at a time, with the total.';

create function public.library_paper_topics()
returns table (topic text, papers bigint)
language sql
stable
security invoker
set search_path = ''
as $$
  select p.topic, count(*) from public.library_papers p
  where p.archived_at is null and p.topic is not null
  group by p.topic order by p.topic;
$$;

-- Who may call what ------------------------------------------------------------------------------------------------

revoke all on function
  private.approves_library(), private.guard_library_version(), private.may_revise_library(uuid),
  private.waiting_library_version(uuid, timestamptz), private.approve_library_version(uuid, timestamptz, integer),
  private.decline_library_version(uuid, timestamptz, text), private.library_waiting_count(),
  public.approve_library_version(uuid, timestamptz, integer), public.decline_library_version(uuid, timestamptz, text),
  public.library_waiting_count(), public.import_library_papers(jsonb), public.search_library(text, text[]),
  public.search_library_papers(text, text, integer), public.library_paper_topics()
from public, anon, authenticated;
grant execute on function
  private.approves_library(), private.may_revise_library(uuid),
  private.approve_library_version(uuid, timestamptz, integer), private.decline_library_version(uuid, timestamptz, text),
  private.library_waiting_count(),
  public.approve_library_version(uuid, timestamptz, integer), public.decline_library_version(uuid, timestamptz, text),
  public.library_waiting_count(), public.import_library_papers(jsonb), public.search_library(text, text[]),
  public.search_library_papers(text, text, integer), public.library_paper_topics()
to authenticated;
