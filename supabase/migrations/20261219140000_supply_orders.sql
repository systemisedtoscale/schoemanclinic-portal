-- Where each prescription and supplement order went, and how it is getting on, so patients can see it
-- on their prescriptions page instead of asking (Dr Schoeman's review, 9 December 2026). One row per
-- order sent: the pharmacy or supplier, the date, what was sent in plain words, and its status.
-- Orders emailed to a pharmacy or sent to CloudRx are added by Clinic Hub as they go; others (PCCA,
-- Pharmacy Edge, Natural Dispensary, Amrita) are added by the team. Nobody deletes a row: a mistake
-- is archived.

create table public.suppliers (
  id uuid primary key default gen_random_uuid(),
  name text not null unique check (char_length(btrim(name)) between 1 and 120),
  kind text not null check (kind in ('pharmacy', 'supplements')),
  active boolean not null default true,
  created_at timestamptz not null default now()
);
comment on table public.suppliers is 'Pharmacies and supplement suppliers an order can go to. Admins keep the list.';
create trigger suppliers_write_audit_log after insert or update or delete on public.suppliers
  for each row execute function private.write_audit_log();
insert into public.suppliers (name, kind) values
  ('Zen Pharmacy', 'pharmacy'),
  ('CloudRx', 'pharmacy'),
  ('PCCA Pharmacy', 'pharmacy'),
  ('Pharmacy Edge', 'pharmacy'),
  ('Specialist Pharmacy', 'pharmacy'),
  ('Natural Dispensary', 'supplements'),
  ('Amrita', 'supplements');

create table public.supply_orders (
  id uuid primary key default gen_random_uuid(),
  patient_id uuid not null references public.patient_profiles (id) on delete restrict,
  supplier text not null check (char_length(btrim(supplier)) between 1 and 120),
  kind text not null check (kind in ('prescription', 'supplement')),
  items text not null check (char_length(btrim(items)) between 1 and 500),
  sent_on date not null default current_date,
  status text not null default 'sent' check (status in ('sent', 'preparing', 'dispatched', 'delivered', 'cancelled')),
  tracking text check (char_length(tracking) <= 200),
  note text check (char_length(note) <= 300),
  repeat_request_id uuid references public.repeat_requests (id) on delete restrict,
  created_by uuid not null default auth.uid() references public.profiles (id) on delete restrict,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  archived_at timestamptz
);
comment on table public.supply_orders is 'A prescription or supplement order sent to a pharmacy or supplier, with its status, as the patient sees it.';
comment on column public.supply_orders.note is 'A short note the patient can read, such as a delay.';
create index supply_orders_patient_idx on public.supply_orders (patient_id, sent_on desc);
create index supply_orders_request_idx on public.supply_orders (repeat_request_id);
create index supply_orders_created_by_idx on public.supply_orders (created_by);
create trigger supply_orders_set_updated_at before update on public.supply_orders
  for each row execute function private.set_updated_at();
create trigger supply_orders_write_audit_log after insert or update or delete on public.supply_orders
  for each row execute function private.write_audit_log();

alter table public.suppliers enable row level security;
alter table public.suppliers force row level security;
alter table public.supply_orders enable row level security;
alter table public.supply_orders force row level security;

revoke all on table public.suppliers, public.supply_orders from public, anon, authenticated, service_role;
grant select on public.suppliers to authenticated;
grant insert (name, kind, active), update (name, kind, active) on public.suppliers to authenticated;
grant select on public.supply_orders to authenticated;
grant insert (patient_id, supplier, kind, items, sent_on, status, tracking, note, repeat_request_id) on public.supply_orders to authenticated;
grant update (status, tracking, note, archived_at) on public.supply_orders to authenticated;

create policy "Staff and admins read the supplier list" on public.suppliers
  for select to authenticated
  using ((select private.is_clinical_staff()) or (select private.has_role('admin')));
create policy "Admins add suppliers" on public.suppliers
  for insert to authenticated
  with check ((select private.has_role('admin')));
create policy "Admins change suppliers" on public.suppliers
  for update to authenticated
  using ((select private.has_role('admin')))
  with check ((select private.has_role('admin')));

create policy "Staff in scope, and the patient side, read orders sent" on public.supply_orders
  for select to authenticated
  using (
    private.in_scope(patient_id)
    or (archived_at is null and patient_id in (select private.my_patient_ids()))
  );
create policy "Doctors, PAs and admins in scope record an order sent" on public.supply_orders
  for insert to authenticated
  with check (
    ((select private.has_role('doctor')) or (select private.has_role('pa')) or (select private.has_role('admin')))
    and private.in_scope(patient_id)
    and archived_at is null
    -- A linked repeat request must be this patient's own.
    and (
      repeat_request_id is null
      or exists (select 1 from public.repeat_requests r where r.id = supply_orders.repeat_request_id and r.patient_id = supply_orders.patient_id)
    )
  );
create policy "Doctors, PAs and admins in scope update an order's status" on public.supply_orders
  for update to authenticated
  using (
    ((select private.has_role('doctor')) or (select private.has_role('pa')) or (select private.has_role('admin')))
    and private.in_scope(patient_id)
    -- An archived order stays archived.
    and archived_at is null
  )
  with check (
    ((select private.has_role('doctor')) or (select private.has_role('pa')) or (select private.has_role('admin')))
    and private.in_scope(patient_id)
  );

-- Opening the admin overview is logged: it lists tasks and invoices from GoHighLevel for every
-- patient, which row-level security cannot filter. One row per view, with no ids or content.
create function private.log_admin_overview_view()
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  actor uuid := (select auth.uid());
  role_held public.app_role;
begin
  if actor is null or not ((select private.has_role('admin')) or (select private.has_role('pa'))) then
    raise exception 'You cannot open the admin overview.' using errcode = '42501';
  end if;
  select r.role into role_held from public.user_roles r
  where r.user_id = actor and r.role in ('admin', 'pa')
  order by array_position(array['admin', 'pa']::public.app_role[], r.role)
  limit 1;
  insert into public.audit_log (actor_id, actor_role, action, entity) values (actor, role_held, 'viewed', 'admin_overview');
end;
$$;
create function public.log_admin_overview_view()
returns void language sql security invoker set search_path = ''
as $$ select private.log_admin_overview_view(); $$;
revoke all on function private.log_admin_overview_view(), public.log_admin_overview_view() from public, anon, authenticated;
grant execute on function private.log_admin_overview_view(), public.log_admin_overview_view() to authenticated;
