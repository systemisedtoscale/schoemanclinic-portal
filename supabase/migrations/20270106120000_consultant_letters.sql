-- Letters received from other consultants (Dr Schoeman's review of 29 December 2026).
--
-- A letter a specialist or another consultant sends about a patient is filed on the record as a
-- document of its own kind, apart from the clinic's own letters and the patient's uploads. It follows
-- every rule documents already follow: staff in scope read and change it, and the patient sees it
-- only once someone shares it. No table, policy or grant changes: only the list of kinds grows.

alter type public.doc_kind add value if not exists 'consultant_letter';
