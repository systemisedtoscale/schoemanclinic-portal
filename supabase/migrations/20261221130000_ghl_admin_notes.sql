-- Admin details for the AI receptionist (MetricFlow), which reads the notes on a patient's
-- GoHighLevel contact (Dr Schoeman, 11 December 2026). Clinic Hub keeps one note per patient there,
-- updated when something changes: next appointment, where prescriptions and supplements went and their
-- status, and what is waiting for payment. Never clinical detail: no medicine names, results,
-- diagnoses or notes.

create table private.ghl_admin_notes (
  patient_id uuid primary key references public.patient_profiles (id) on delete restrict,
  contact_id text not null check (char_length(contact_id) between 1 and 100),
  note_id text not null check (char_length(note_id) between 1 and 100),
  updated_at timestamptz not null default now()
);
comment on table private.ghl_admin_notes is 'The GoHighLevel note Clinic Hub keeps up to date on each patient''s contact, so it is changed rather than added again.';
revoke all on table private.ghl_admin_notes from public, anon, authenticated, service_role;
grant select, insert, update on table private.ghl_admin_notes to service_role;

-- What the note says, gathered in one place so the server needs no wider reads. Admin details only.
create function private.ghl_admin_summary(_patient uuid)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object(
    'contact_id', (select p.ghl_contact_id from public.patient_profiles p where p.id = _patient),
    'note_id', (select n.note_id from private.ghl_admin_notes n where n.patient_id = _patient),
    'note_contact_id', (select n.contact_id from private.ghl_admin_notes n where n.patient_id = _patient),
    'next_appointment', (
      select jsonb_build_object('starts_at', a.starts_at, 'type', a.type, 'place', coalesce(l.name, ''), 'video', coalesce(l.kind = 'video', false), 'clinician', coalesce(pr.full_name, ''))
      from public.appointments a
      left join public.locations l on l.id = a.location_id
      left join public.staff_profiles s on s.id = a.clinician_id
      left join public.profiles pr on pr.id = s.user_id
      where a.patient_id = _patient and a.status in ('booked', 'confirmed') and a.starts_at > now()
      order by a.starts_at limit 1
    ),
    'orders', coalesce((
      select jsonb_agg(o order by o.sent_on desc) from (
        select o.supplier, o.kind, o.sent_on, o.status, o.tracking
        from public.supply_orders o
        where o.patient_id = _patient and o.archived_at is null
        order by o.sent_on desc, o.created_at desc limit 4
      ) o
    ), '[]'::jsonb),
    'repeat', (
      select jsonb_build_object('status', r.status, 'paid', r.paid_at is not null, 'withdrawn', r.cancelled_at is not null, 'requested_at', r.requested_at)
      from public.repeat_requests r where r.patient_id = _patient order by r.requested_at desc limit 1
    ),
    'bloods', (
      select jsonb_build_object('status', b.status, 'created_at', b.created_at)
      from public.lab_orders b where b.patient_id = _patient and b.status <> 'cancelled' order by b.created_at desc limit 1
    )
  );
$$;
create function public.ghl_admin_summary(_patient uuid)
returns jsonb language sql stable security invoker set search_path = ''
as $$ select private.ghl_admin_summary(_patient); $$;

create function private.save_ghl_admin_note(_patient uuid, _contact text, _note text)
returns void
language sql
security definer
set search_path = ''
as $$
  insert into private.ghl_admin_notes (patient_id, contact_id, note_id) values (_patient, _contact, _note)
  on conflict (patient_id) do update set contact_id = excluded.contact_id, note_id = excluded.note_id, updated_at = now();
$$;
create function public.save_ghl_admin_note(_patient uuid, _contact text, _note text)
returns void language sql security invoker set search_path = ''
as $$ select private.save_ghl_admin_note(_patient, _contact, _note); $$;

revoke all on function private.ghl_admin_summary(uuid), public.ghl_admin_summary(uuid), private.save_ghl_admin_note(uuid, text, text), public.save_ghl_admin_note(uuid, text, text) from public, anon, authenticated;
grant execute on function private.ghl_admin_summary(uuid), public.ghl_admin_summary(uuid), private.save_ghl_admin_note(uuid, text, text), public.save_ghl_admin_note(uuid, text, text) to service_role;
