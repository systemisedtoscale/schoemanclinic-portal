-- Structured consultation notes, from Dr Schoeman's prototype (11 December 2026): the note is
-- written in sections (problem, presenting complaint asked item by item, background, previous
-- screenings, examination, assessment, plan) so every doctor asks the same questions and the answers
-- can be studied later. Each section is kept here as well as in the note's text. A signed note stays
-- final: the existing policies refuse any change to it, this column included.

alter table public.clinical_notes add column sections jsonb
  check (sections is null or (jsonb_typeof(sections) = 'object' and pg_column_size(sections) < 120000));
comment on column public.clinical_notes.sections is 'The note by section: key to text, keys from lib/notes/structure.ts. The body holds the same, written out, for reading and letters.';

grant insert (sections), update (sections) on public.clinical_notes to authenticated;
