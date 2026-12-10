-- Specialist test reports on the record: gut, DUTCH, OAT, DNA, environmental toxins and others
-- (Dr Schoeman's review, 9 December 2026). They are documents like any other, with a type, so they
-- can be found together and protocols written against them. The type is set when the file is added.

alter table public.documents add column report_type text;
alter table public.documents add constraint documents_report_type_check
  check (report_type is null or (kind = 'other' and report_type in ('gut', 'dutch', 'oat', 'dna', 'toxins', 'other_test')));
comment on column public.documents.report_type is 'For a specialist test report: gut, dutch, oat, dna, toxins or other_test. Empty for every other document.';

grant insert (report_type) on public.documents to authenticated;
