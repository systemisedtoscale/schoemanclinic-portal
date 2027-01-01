-- The library: sections, approval and papers. Ids from supabase/seed.sql: Gina a..01 (doctor, made an admin here),
-- a second doctor a..02, Priya (PA) a..03, health coach a..05, admin a..06, nurse a..07, Eleanor (patient) a..11.
begin;
create extension if not exists pgtap with schema extensions;
select no_plan();

create function pg_temp.become(_user uuid) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', json_build_object('sub', _user, 'role', 'authenticated')::text, true);
  set local role authenticated;
end;
$$;
insert into public.user_roles (user_id, role) values ('a0000000-0000-4000-8000-000000000001', 'admin');
-- Reads past the policies, as the person's screen would hold the value.
create function pg_temp.version(_title text) returns public.library_versions language sql security definer as $$
  select * from public.library_versions where title = _title order by created_at desc limit 1;
$$;
create function pg_temp.live(_title text) returns integer language sql security definer as $$
  select d.version_no from public.library_documents d where d.id = (pg_temp.version(_title)).document_id;
$$;
-- Approve or decline exactly what is waiting under this title.
create function pg_temp.approve(_title text) returns uuid language sql as $$
  select public.approve_library_version((pg_temp.version(_title)).id, (pg_temp.version(_title)).submitted_at, pg_temp.live(_title));
$$;
create function pg_temp.decline(_title text, _reason text) returns void language sql as $$
  select public.decline_library_version((pg_temp.version(_title)).id, (pg_temp.version(_title)).submitted_at, _reason);
$$;
grant execute on function pg_temp.version(text), pg_temp.live(text), pg_temp.approve(text), pg_temp.decline(text, text) to authenticated;

-- What the grants allow.
select ok(not has_table_privilege('authenticated', 'public.library_documents', 'insert'), 'nobody adds a document directly');
select ok(not has_any_column_privilege('authenticated', 'public.library_documents', 'insert'), 'not by any column');
select ok(not has_column_privilege('authenticated', 'public.library_documents', 'body', 'update'), 'nor changes approved text');
select ok(not has_column_privilege('authenticated', 'public.library_documents', 'use_for_ai', 'update'), 'nor what the assistant reads');
select ok(not has_column_privilege('authenticated', 'public.library_versions', 'added_by', 'insert'), 'nobody writes as someone else');
select ok(not has_column_privilege('authenticated', 'public.library_versions', 'decided_by', 'update'), 'nobody writes a decision by hand');
select ok(not has_column_privilege('authenticated', 'public.library_versions', 'document_id', 'update'), 'nor moves a version to another document');
select ok(not has_function_privilege('authenticated', 'private.waiting_library_version(uuid, timestamptz)', 'execute'), 'the shared check is internal');
select ok(not has_function_privilege('anon', 'public.search_library(text, text[])', 'execute'), 'nobody signed out searches');
select ok(not has_table_privilege('anon', 'public.library_versions', 'select') and not has_table_privilege('anon', 'public.library_papers', 'select'), 'or reads versions or papers');
select ok(not has_function_privilege('anon', 'public.approve_library_version(uuid, timestamptz, integer)', 'execute') and not has_function_privilege('anon', 'public.import_library_papers(jsonb)', 'execute'), 'or approves or imports');
select ok(has_table_privilege('service_role', 'public.library_documents', 'select') and not has_table_privilege('service_role', 'public.library_versions', 'select'), 'overnight reviews read approved text only');

-- Another doctor drafts, then sends. Nobody reads it in the library.
select pg_temp.become('a0000000-0000-4000-8000-000000000002');
select lives_ok($$ insert into public.library_versions (title, kind, body, tags, status) values ('Fictional handbook', 'protocol', E'Opening.\n\n# First part\n\nAlpha text.\n\n## Second part\n\nBravo text.', '{sleep}', 'draft') $$, 'a doctor writes a draft');
select is((select count(*)::int from public.library_versions where title = 'Fictional handbook'), 1, 'and sees it');
select throws_ok($$ insert into public.library_versions (title, kind, body, status) values ('x', 'protocol', 'y', 'approved') $$, '42501', null, 'nobody writes an approved version');
reset role;
select pg_temp.become('a0000000-0000-4000-8000-000000000001');
select is((select count(*)::int from public.library_versions where title = 'Fictional handbook'), 0, 'the approver does not see a draft');
reset role;
select pg_temp.become('a0000000-0000-4000-8000-000000000002');
select lives_ok($$ update public.library_versions set status = 'waiting' where title = 'Fictional handbook' $$, 'its author sends it for approval');
select throws_ok($$ update public.library_versions set body = 'Something else' where title = 'Fictional handbook' $$, '42501', null, 'waiting text does not change');
select throws_ok($$ select pg_temp.approve('Fictional handbook') $$, '42501', null, 'a doctor who is not an admin cannot approve');
select throws_ok($$ update public.library_versions set status = 'approved' where title = 'Fictional handbook' $$, '42501', null, 'nor by changing the status');
select is((select count(*)::int from public.search_library('alpha', null)), 0, 'waiting text is not found by search');
select is((select count(*)::int from public.library_documents where title = 'Fictional handbook'), 0, 'nor in what the assistant reads');
select is(public.library_waiting_count(), 0, 'an author has no approval queue');
reset role;
select pg_temp.become('a0000000-0000-4000-8000-000000000006');
select is((select count(*)::int from public.library_versions), 0, 'an admin who is not a doctor sees no queue');
select throws_ok($$ select pg_temp.approve('Fictional handbook') $$, '42501', null, 'and cannot approve');
reset role;
select pg_temp.become('a0000000-0000-4000-8000-000000000007');
select is((select count(*)::int from public.library_versions), 0, 'a nurse sees nothing waiting');
select throws_ok($$ insert into public.library_versions (title, kind, body) values ('x', 'protocol', 'y') $$, '42501', null, 'nor adds');
reset role;

-- The approver declines with a reason; the author reworks it; the approver approves.
select pg_temp.become('a0000000-0000-4000-8000-000000000001');
select is(public.library_waiting_count(), 1, 'the approver has one waiting');
select is((select count(*)::int from public.library_versions where title = 'Fictional handbook'), 1, 'and reads it');
select lives_ok($$ update public.library_versions set body = 'Mine now' where title = 'Fictional handbook' $$, 'an approver''s edit of someone else''s text');
select isnt((pg_temp.version('Fictional handbook')).body, 'Mine now', 'changes nothing');
select throws_ok($$ select pg_temp.decline('Fictional handbook', ' ') $$, '22023', null, 'declining needs a reason');
select lives_ok($$ select pg_temp.decline('Fictional handbook', 'Add the source.') $$, 'the approver declines');
reset role;
select pg_temp.become('a0000000-0000-4000-8000-000000000002');
select is((select decision_reason from public.library_versions where title = 'Fictional handbook'), 'Add the source.', 'the author reads why');
select lives_ok($$ update public.library_versions set source = 'Fictional', status = 'waiting' where title = 'Fictional handbook' $$, 'and sends it again');
reset role;
select pg_temp.become('a0000000-0000-4000-8000-000000000001');
select throws_ok($$ select public.approve_library_version((pg_temp.version('Fictional handbook')).id, now() - interval '1 day', pg_temp.live('Fictional handbook')) $$, '22023', null, 'text sent again since it was opened is not approved unread');
select lives_ok($$ select pg_temp.approve('Fictional handbook') $$, 'the approver approves');
reset role;
select is((select version_no from public.library_documents where title = 'Fictional handbook'), 1, 'it is version 1');

-- The team reads it and searches title, text and tags.
select pg_temp.become('a0000000-0000-4000-8000-000000000005');
select is((select count(*)::int from public.library_documents where title = 'Fictional handbook'), 1, 'a coach reads it once approved');
select is((select count(*)::int from public.library_versions), 0, 'but not its versions');
select is((select part from public.search_library('bravo', null) where title = 'Fictional handbook'), 2, 'search finds the chapter');
select is((select part from public.search_library('opening', null) where title = 'Fictional handbook'), 0, 'or the text before any');
select is((select count(*)::int from public.search_library('SLEEP handbook alpha', '{protocol}')), 1, 'every word, across title, tags and text');
select is((select count(*)::int from public.search_library('alpha charlie', null)), 0, 'not only some of them');
select is((select count(*)::int from public.search_library('alpha', '{training}')), 0, 'within the section asked for');
select is((select count(*)::int from public.search_library('%', null)), 0, 'no wildcards');
select ok((select count(*) from public.search_library('', null)) >= 1, 'no words: everything');
select throws_ok($$ insert into public.library_papers (title) values ('x') $$, '42501', null, 'a coach adds no papers');
reset role;

-- A new version leaves the approved one showing until it is approved, and the old one is kept.
select pg_temp.become('a0000000-0000-4000-8000-000000000002');
select lives_ok($$ insert into public.library_versions (document_id, based_on, title, kind, body, status) select id, version_no, 'Fictional handbook, second', kind, 'Delta text.', 'waiting' from public.library_documents where title = 'Fictional handbook' $$, 'its author sends a new version');
select is((select count(*)::int from public.search_library('alpha', null)), 1, 'the approved one still shows');
select is((select count(*)::int from public.search_library('delta', null)), 0, 'the new one does not');
select lives_ok($$ update public.library_documents set archived_at = now() where title = 'Fictional handbook' $$, 'an author''s archiving');
select is((select count(*)::int from public.library_documents where title = 'Fictional handbook'), 1, 'archives nothing');
reset role;
select pg_temp.become('a0000000-0000-4000-8000-000000000001');
select lives_ok($$ select pg_temp.approve('Fictional handbook, second') $$, 'it is approved');
select is((select body from public.library_documents where title = 'Fictional handbook, second'), 'Delta text.', 'the library shows the new text');
select is((select array_agg(v.version_no order by v.version_no) from public.library_versions v join public.library_documents d on d.id = v.document_id where d.title = 'Fictional handbook, second'), array[1, 2], 'both versions are kept');
reset role;
select throws_ok($$ update public.library_versions set body = 'Rewritten' where title = 'Fictional handbook' $$, '42501', null, 'an approved version never changes');

-- Someone else's document is not theirs to revise; their own waiting item can be taken back and removed.
select pg_temp.become('a0000000-0000-4000-8000-000000000001');
insert into public.library_versions (title, kind, body, status) values ('Fictional formulary', 'prescription', 'Echo text.', 'waiting');
select lives_ok($$ select pg_temp.approve('Fictional formulary') $$, 'an approver approves their own');
reset role;
select pg_temp.become('a0000000-0000-4000-8000-000000000002');
select throws_ok($$ insert into public.library_versions (document_id, title, kind, body) select id, 'x', kind, 'y' from public.library_documents where title = 'Fictional formulary' $$, '42501', null, 'a doctor does not revise someone else''s document');
insert into public.library_versions (title, kind, body, status) values ('Fictional mistake', 'training', 'Foxtrot.', 'waiting');
select lives_ok($$ update public.library_versions set status = 'draft', archived_at = now() where title = 'Fictional mistake' $$, 'an author removes their own');
reset role;
select pg_temp.become('a0000000-0000-4000-8000-000000000001');
select throws_ok($$ select public.approve_library_version((pg_temp.version('Fictional mistake')).id, null, null) $$, '22023', null, 'which can no longer be approved');
select lives_ok($$ update public.library_documents set archived_at = now() where title = 'Fictional formulary' $$, 'an approver archives');
reset role;
select pg_temp.become('a0000000-0000-4000-8000-000000000007');
select is((select count(*)::int from public.library_documents where title = 'Fictional formulary'), 0, 'and the team no longer reads it');
reset role;

-- Papers.
select pg_temp.become('a0000000-0000-4000-8000-000000000001');
select results_eq($$ select * from public.import_library_papers('[{"title":"Fictional trial","authors":"A. Example","year":2020,"journal":"Example Journal","topic":"Sleep","link":"https://example.test/a"},{"title":"Fictional review","year":2024,"topic":"Diet"}]') $$, $$ values (2, 0) $$, 'an approver imports papers');
select results_eq($$ select * from public.import_library_papers('[{"title":"FICTIONAL trial","year":2020,"topic":"Rest"},{"title":"Fictional review","year":2024,"topic":"Diet"}]') $$, $$ values (0, 1) $$, 'again: one brought up to date, one unchanged');
select is((select link || ' ' || topic from public.library_papers where title = 'Fictional trial'), 'https://example.test/a Rest', 'a blank leaves what was there');
select throws_ok($$ insert into public.library_papers (title, link) values ('x', 'http://example.test') $$, '23514', null, 'https links only');
select throws_ok($$ insert into public.library_papers (title, link) values ('x', 'javascript:alert(1)') $$, '23514', null, 'and nothing that runs');
reset role;
select pg_temp.become('a0000000-0000-4000-8000-000000000002');
select throws_ok($$ select * from public.import_library_papers('[{"title":"x"}]') $$, '42501', null, 'other doctors do not import');
select is((select string_agg(title, ', ') from public.search_library_papers('', null, 0)), 'Fictional review, Fictional trial', 'everyone on the team reads them, newest first');
select is((select total::int from public.search_library_papers('example 2020', 'Rest', 0)), 1, 'and searches authors, year and topic');
select is((select count(*)::int from public.library_paper_topics()), 2, 'topics are listed');
reset role;

-- Patients see none of it.
select pg_temp.become('a0000000-0000-4000-8000-000000000011');
select is((select count(*)::int from public.library_documents) + (select count(*)::int from public.library_versions) + (select count(*)::int from public.library_papers), 0, 'a patient reads nothing');
reset role;

-- A version approved meanwhile is never replaced unseen.
reset role;
insert into public.library_documents (id, title, kind, body, added_by, version_no) select 'c8400000-0000-4000-8000-000000000001', 'Fictional race', 'protocol', 'One', id, 3 from public.staff_profiles where user_id = 'a0000000-0000-4000-8000-000000000001';
select pg_temp.become('a0000000-0000-4000-8000-000000000001');
insert into public.library_versions (title, kind, body, status, document_id, based_on) values ('Fictional race', 'protocol', 'Two', 'waiting', 'c8400000-0000-4000-8000-000000000001', 2);
select throws_ok($$ select public.approve_library_version((pg_temp.version('Fictional race')).id, (pg_temp.version('Fictional race')).submitted_at, 2) $$, '22023', null, 'refused when another version went live since the page was opened');
select lives_ok($$ select pg_temp.approve('Fictional race') $$, 'approved once the live one has been seen');
reset role;

select * from finish();
rollback;
