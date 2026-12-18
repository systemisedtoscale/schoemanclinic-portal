-- About three years of earlier blood results for the demo patients, so their trends show a longer
-- story. Run by hand in the Supabase SQL editor, after demo-load.sql, demo-markers.sql and
-- demo-more.sql. NOT a migration and NOT part of the seed. Fictional data only.
--
-- It only adds released reports, dated before each patient's existing ones, to the DEMO- patients:
--   Eleanor  HbA1c creeping up and iron falling before her treatment began; vitamin D low each winter
--   Thomas   steady thyroid and HbA1c over three years
--   Amira    two earlier check-ups
--   Claire   normal hormones for two years before perimenopause began
--   Oliver   testosterone slowly falling, cholesterol and HbA1c rising, before treatment
--   Sophie   iron, haemoglobin and B12 sliding, vitamin D low each winter
--   Daniel   HbA1c and glucose rising towards his diabetes diagnosis
--   Hannah   thyroid antibodies rising and TSH climbing before treatment
--
-- Safe to stop at: it refuses to run twice. demo-unload.sql winds these down with the rest.

do $history$
declare
  v_doc uuid := 'be000000-0000-4000-8000-000000000001';
  v_partner uuid;
  rep record; v_pid uuid; v_rid uuid;
begin
  if not exists (select 1 from public.patient_profiles where clinic_ref = 'DEMO-009') then
    raise exception 'Run demo-load.sql, demo-markers.sql and demo-more.sql first.';
  end if;
  if exists (
    select 1 from public.lab_reports r join public.patient_profiles p on p.id = r.patient_id
    where p.clinic_ref like 'DEMO-%' and r.sample_date < current_date - 500
  ) then
    raise exception 'The demo history has already been added.';
  end if;
  select id into v_partner from public.lab_partners order by created_at limit 1;

  -- The values: (patient ref, days before today, marker code, value) -----------------------------
  create temp table _hist (ref text, ago int, code text, val numeric) on commit drop;
  insert into _hist
  select 'DEMO-001', d.ago, d.code, d.val from (values
    (1095,'HBA1C',42),(910,'HBA1C',43),(730,'HBA1C',44),(545,'HBA1C',45),(400,'HBA1C',46),(310,'HBA1C',47),
    (1095,'VITD',52),(910,'VITD',34),(730,'VITD',60),(545,'VITD',31),(400,'VITD',48),(310,'VITD',35),
    (1095,'FERRITIN',40),(910,'FERRITIN',36),(730,'FERRITIN',33),(545,'FERRITIN',29),(400,'FERRITIN',26),(310,'FERRITIN',22),
    (1095,'TSH',2.0),(910,'TSH',2.2),(730,'TSH',2.1),(545,'TSH',2.4),(400,'TSH',2.2),(310,'TSH',2.5),
    (1095,'FT4',15.8),(910,'FT4',15.4),(730,'FT4',15.6),(545,'FT4',15.0),(400,'FT4',15.3),(310,'FT4',14.9),
    (1095,'CRP',1.2),(910,'CRP',1.5),(730,'CRP',1.6),(545,'CRP',2.0),(400,'CRP',2.2),(310,'CRP',2.4)) as d(ago, code, val)
  union all select 'DEMO-002', d.ago, d.code, d.val from (values
    (1095,'TSH',2.2),(730,'TSH',2.5),(365,'TSH',2.4),(180,'TSH',2.6),
    (1095,'FT4',15.5),(730,'FT4',15.0),(365,'FT4',14.8),(180,'FT4',14.6),
    (1095,'HBA1C',35),(730,'HBA1C',36),(365,'HBA1C',37),(180,'HBA1C',37)) as d(ago, code, val)
  union all select 'DEMO-003', d.ago, d.code, d.val from (values
    (730,'VITD',45),(365,'VITD',52),
    (730,'FERRITIN',28),(365,'FERRITIN',35),
    (730,'HB',118),(365,'HB',121)) as d(ago, code, val)
  union all select 'DEMO-005', d.ago, d.code, d.val from (values
    (1095,'FSH',6),(910,'FSH',7),(730,'FSH',6),(545,'FSH',8),(420,'FSH',7),
    (1095,'OEST',520),(910,'OEST',560),(730,'OEST',500),(545,'OEST',540),(420,'OEST',470),
    (1095,'TSH',1.8),(910,'TSH',1.9),(730,'TSH',2.0),(545,'TSH',1.9),(420,'TSH',2.2),
    (1095,'VITD',55),(910,'VITD',40),(730,'VITD',58),(545,'VITD',38),(420,'VITD',44)) as d(ago, code, val)
  union all select 'DEMO-006', d.ago, d.code, d.val from (values
    (1095,'TESTO',13.5),(910,'TESTO',12.4),(730,'TESTO',11.6),(545,'TESTO',10.8),(420,'TESTO',9.9),
    (1095,'HBA1C',39),(910,'HBA1C',40),(730,'HBA1C',41),(545,'HBA1C',42),(420,'HBA1C',43),
    (1095,'LDL',3.3),(910,'LDL',3.4),(730,'LDL',3.5),(545,'LDL',3.6),(420,'LDL',3.7),
    (1095,'HDL',1.2),(910,'HDL',1.2),(730,'HDL',1.1),(545,'HDL',1.1),(420,'HDL',1.0)) as d(ago, code, val)
  union all select 'DEMO-007', d.ago, d.code, d.val from (values
    (1095,'FERRITIN',35),(910,'FERRITIN',28),(730,'FERRITIN',22),(545,'FERRITIN',19),(420,'FERRITIN',16),
    (1095,'HB',124),(910,'HB',120),(730,'HB',116),(545,'HB',113),(420,'HB',110),
    (1095,'B12',260),(910,'B12',230),(730,'B12',210),(545,'B12',190),(420,'B12',170),
    (1095,'VITD',50),(910,'VITD',36),(730,'VITD',44),(545,'VITD',32),(420,'VITD',38)) as d(ago, code, val)
  union all select 'DEMO-008', d.ago, d.code, d.val from (values
    (1095,'HBA1C',44),(910,'HBA1C',47),(730,'HBA1C',50),(545,'HBA1C',53),(420,'HBA1C',56),
    (1095,'GLUCOSE',6.0),(910,'GLUCOSE',6.4),(730,'GLUCOSE',6.9),(545,'GLUCOSE',7.4),(420,'GLUCOSE',7.9),
    (1095,'TRIG',2.0),(910,'TRIG',2.3),(730,'TRIG',2.5),(545,'TRIG',2.8),(420,'TRIG',3.0),
    (1095,'ALT',44),(910,'ALT',48),(730,'ALT',52),(545,'ALT',56),(420,'ALT',60),
    (1095,'CRP',2.8),(910,'CRP',3.3),(730,'CRP',3.9),(545,'CRP',4.4),(420,'CRP',4.9)) as d(ago, code, val)
  union all select 'DEMO-009', d.ago, d.code, d.val from (values
    (1095,'TSH',2.6),(910,'TSH',3.4),(730,'TSH',4.3),(545,'TSH',5.1),(420,'TSH',6.2),
    (1095,'FT4',14.8),(910,'FT4',13.9),(730,'FT4',12.8),(545,'FT4',11.6),(420,'FT4',10.6),
    (1095,'FT3',4.6),(910,'FT3',4.2),(730,'FT3',3.6),(545,'FT3',3.1),(420,'FT3',2.8),
    (1095,'TPOAB',40),(910,'TPOAB',55),(730,'TPOAB',68),(545,'TPOAB',79),(420,'TPOAB',92)) as d(ago, code, val);

  -- One released report per date, reviewed and released by the demo doctor ------------------------
  for rep in select distinct h.ref, h.ago from _hist h order by h.ref, h.ago desc
  loop
    select id into v_pid from public.patient_profiles where clinic_ref = rep.ref;
    continue when v_pid is null;
    insert into public.lab_reports (patient_id, lab_partner_id, sample_date, received_at, status, reviewed_by, reviewed_at, released_at, released_by)
      values (v_pid, v_partner, current_date - rep.ago, now() - make_interval(days => rep.ago - 2), 'released',
              v_doc, now() - make_interval(days => rep.ago - 4), now() - make_interval(days => rep.ago - 4), v_doc)
      returning id into v_rid;
    insert into public.results (lab_report_id, patient_id, marker_id, value_numeric, unit, ref_low, ref_high, flag)
      select v_rid, v_pid, m.id, h.val, m.unit, m.ref_low, m.ref_high,
        (case when m.ref_low is not null and h.val < m.ref_low then 'low'
              when m.ref_high is not null and h.val > m.ref_high then 'high' else 'normal' end)::public.result_flag
      from _hist h join public.markers m on m.code = h.code
      where h.ref = rep.ref and h.ago = rep.ago;
  end loop;

  raise notice 'Demo history added: about three years of released results for the demo patients.';
end
$history$;
