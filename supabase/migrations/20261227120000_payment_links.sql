-- Payment requests that do not expire (Dr Schoeman, 16 December 2026): a request is now sent as a
-- Stripe payment link that takes one payment and stays open until it is paid or cancelled, instead
-- of a 24-hour checkout page. Requests already sent as checkout pages keep working as before.

alter table public.patient_charges
  add column payment_link_id text unique check (payment_link_id ~ '^plink_[A-Za-z0-9]{1,250}$');
comment on column public.patient_charges.payment_link_id is 'The Stripe payment link the request was sent as (one payment, no expiry). Null for a request sent as a 24-hour checkout page.';

alter table public.patient_charges drop constraint patient_charges_checkout_url_check;
alter table public.patient_charges add constraint patient_charges_checkout_url_check
  check ((checkout_url like 'https://checkout.stripe.com/%' or checkout_url like 'https://buy.stripe.com/%') and char_length(checkout_url) <= 1000);

grant select (payment_link_id) on public.patient_charges to authenticated;

-- The payment link for a draft, recorded by the server right after Stripe made it.
create function private.attach_charge_link(_charge uuid, _link text, _url text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform set_config('app.system_actor', 'stripe-payment-link', true);
  update public.patient_charges
  set payment_link_id = _link, checkout_url = _url, expires_at = null, status = 'sent', sent_at = now()
  where id = _charge and status = 'draft';
  if not found then
    perform set_config('app.system_actor', '', true);
    raise exception 'That payment request has already been sent.' using errcode = '23505';
  end if;
  perform set_config('app.system_actor', '', true);
end;
$$;

-- Stripe says a request's payment link was paid. As mark_patient_charge_paid, but matched on the link.
create function private.mark_charge_link_paid(_charge uuid, _link text, _payment_intent text, _amount integer)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  c public.patient_charges;
begin
  perform set_config('app.system_actor', 'stripe-webhook', true);
  select * into c from public.patient_charges where id = _charge for update;
  if not found or c.payment_link_id is null or c.payment_link_id is distinct from _link then
    perform set_config('app.system_actor', '', true);
    return false;
  end if;
  if c.amount_pence <> _amount then
    perform set_config('app.system_actor', '', true);
    raise exception 'The amount paid does not match the request.' using errcode = '22023';
  end if;
  if c.status = 'paid' then
    perform set_config('app.system_actor', '', true);
    return false;
  end if;
  update public.patient_charges set status = 'paid', paid_at = now(), payment_intent = nullif(_payment_intent, '') where id = _charge;
  perform set_config('app.system_actor', '', true);
  return true;
end;
$$;

create function public.attach_charge_link(_charge uuid, _link text, _url text)
returns void language sql security invoker set search_path = ''
as $$ select private.attach_charge_link(_charge, _link, _url); $$;
create function public.mark_charge_link_paid(_charge uuid, _link text, _payment_intent text, _amount integer)
returns boolean language sql security invoker set search_path = ''
as $$ select private.mark_charge_link_paid(_charge, _link, _payment_intent, _amount); $$;

revoke all on function
  private.attach_charge_link(uuid, text, text),
  private.mark_charge_link_paid(uuid, text, text, integer),
  public.attach_charge_link(uuid, text, text),
  public.mark_charge_link_paid(uuid, text, text, integer)
from public, anon, authenticated;
grant execute on function
  private.attach_charge_link(uuid, text, text),
  private.mark_charge_link_paid(uuid, text, text, integer),
  public.attach_charge_link(uuid, text, text),
  public.mark_charge_link_paid(uuid, text, text, integer)
to service_role;

-- Who changed the clinic's Stripe catalogue (S-495): Stripe's own log names the API key, not the person.
-- Each change made from the Products page is written here, with the Stripe ids and, for a price, the
-- amounts (prices are not clinical data). Doctors, PAs and admins only, as themselves.
create function private.log_product_change(_action text, _product text, _metadata jsonb)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  actor uuid := (select auth.uid());
  role_held public.app_role;
begin
  if actor is null or not ((select private.has_role('doctor')) or (select private.has_role('pa')) or (select private.has_role('admin'))) then
    raise exception 'You cannot change products.' using errcode = '42501';
  end if;
  if _action not in ('created', 'updated', 'repriced', 'archived') or _product !~ '^prod_[A-Za-z0-9]{1,250}$'
     or jsonb_typeof(coalesce(_metadata, '{}'::jsonb)) <> 'object' or pg_column_size(_metadata) > 2000 then
    raise exception 'That change cannot be recorded.' using errcode = '22023';
  end if;
  select r.role into role_held from public.user_roles r
  where r.user_id = actor and r.role in ('doctor', 'pa', 'admin')
  order by array_position(array['doctor', 'pa', 'admin']::public.app_role[], r.role)
  limit 1;
  insert into public.audit_log (actor_id, actor_role, action, entity, metadata)
  values (actor, role_held, _action, 'stripe_product', jsonb_build_object('product', _product) || coalesce(_metadata, '{}'::jsonb));
end;
$$;
create function public.log_product_change(_action text, _product text, _metadata jsonb)
returns void language sql security invoker set search_path = ''
as $$ select private.log_product_change(_action, _product, _metadata); $$;
revoke all on function private.log_product_change(text, text, jsonb), public.log_product_change(text, text, jsonb) from public, anon, authenticated;
grant execute on function private.log_product_change(text, text, jsonb), public.log_product_change(text, text, jsonb) to authenticated;
