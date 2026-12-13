create extension if not exists pgcrypto;

create table if not exists public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  name text not null check (char_length(name) between 2 and 80),
  full_name text,
  email text,
  phone text,
  avatar_url text,
  role text not null check (role in ('guest', 'host')),
  created_at timestamptz not null default now()
);
alter table public.profiles add column if not exists full_name text;
alter table public.profiles add column if not exists phone text;
alter table public.profiles add column if not exists avatar_url text;
alter table public.profiles drop constraint if exists profiles_role_check;
alter table public.profiles
  add constraint profiles_role_check check (role in ('guest', 'host', 'admin'));

create table if not exists public.offerings (
  id text primary key,
  owner_id uuid references public.profiles (id) on delete set null,
  name text not null check (char_length(name) between 1 and 80),
  category text not null,
  description text not null check (char_length(description) between 1 and 240),
  location text not null check (char_length(location) between 1 and 100),
  latitude double precision,
  longitude double precision,
  price integer not null check (price between 100 and 999999),
  rating numeric(2,1) not null default 4.6 check (rating between 1 and 5),
  reviews integer not null default 0 check (reviews >= 0),
  guests integer not null check (guests between 1 and 20),
  bedrooms integer not null default 1 check (bedrooms between 0 and 30),
  bathrooms integer not null default 1 check (bathrooms between 1 and 30),
  icon text not null default '⌂',
  image text not null,
  badge text not null default 'A new favorite',
  amenities text[] not null default '{}',
  days smallint[] not null default '{0,1,2,3,4,5,6}' check (days <@ array[0,1,2,3,4,5,6]::smallint[]),
  minimum_nights integer not null default 1 check (minimum_nights between 1 and 30),
  created_at timestamptz not null default now(),
  check ((latitude is null and longitude is null) or (latitude between 4 and 22 and longitude between 115 and 128))
);

create table if not exists public.bookings (
  id uuid primary key default gen_random_uuid(),
  offering_id text references public.offerings (id) on delete set null,
  guest_id uuid not null references public.profiles (id) on delete restrict,
  host_id uuid references public.profiles (id) on delete set null,
  offering_name text not null,
  category text not null,
  location text not null,
  image text not null,
  checkin date not null,
  checkout date not null,
  nights integer not null check (nights > 0),
  guests integer not null check (guests > 0),
  price integer not null check (price > 0),
  total integer not null check (total >= 0),
  guest_name text not null,
  guest_email text,
  notes text not null default '',
  status text not null default 'pending' check (status in ('pending', 'confirmed', 'rejected', 'cancelled')),
  payment_status text not null default 'unpaid' check (payment_status in ('unpaid', 'demo_paid', 'demo_refunded', 'not_applicable')),
  created_at timestamptz not null default now(),
  total_price_php integer,
  payment_method text not null default 'pay_at_property',
  payment_reference text,
  guest_phone text,
  base_price_php integer,
  vat_amount_php integer not null default 0,
  discount_amount_php integer not null default 0,
  check (checkout > checkin),
  check (nights = checkout - checkin)
);

alter table public.bookings add column if not exists total_price_php integer;
alter table public.bookings add column if not exists payment_method text not null default 'pay_at_property';
alter table public.bookings add column if not exists payment_reference text;
alter table public.bookings add column if not exists guest_phone text;
alter table public.bookings add column if not exists base_price_php integer;
alter table public.bookings add column if not exists vat_amount_php integer not null default 0;
alter table public.bookings add column if not exists discount_amount_php integer not null default 0;

do $$
declare
  constraint_row record;
begin
  for constraint_row in
    select conname, pg_get_constraintdef(oid) as definition
    from pg_constraint
    where conrelid = 'public.bookings'::regclass and contype = 'c'
  loop
    if constraint_row.definition ~ 'total.*price.*nights'
      or constraint_row.definition ~ 'total > 0' then
      execute format('alter table public.bookings drop constraint %I', constraint_row.conname);
    end if;
  end loop;
end;
$$;
alter table public.bookings drop constraint if exists bookings_total_nonnegative_check;
alter table public.bookings add constraint bookings_total_nonnegative_check check (total >= 0);
alter table public.bookings drop constraint if exists bookings_payment_method_check;
alter table public.bookings add constraint bookings_payment_method_check
  check (payment_method in ('gcash', 'maya', 'card', 'pay_at_property'));

alter table public.bookings drop constraint if exists bookings_status_check;
alter table public.bookings
  add constraint bookings_status_check check (status in ('pending', 'confirmed', 'rejected', 'cancelled'));
alter table public.bookings
  add column if not exists payment_status text not null default 'unpaid';
alter table public.bookings drop constraint if exists bookings_payment_status_check;
alter table public.bookings
  add constraint bookings_payment_status_check check (payment_status in ('unpaid', 'demo_paid', 'demo_refunded', 'not_applicable'));
alter table public.bookings alter column offering_id drop not null;
alter table public.profiles alter column email drop not null;
alter table public.bookings alter column guest_email drop not null;
alter table public.bookings drop constraint if exists bookings_offering_id_fkey;
alter table public.bookings
  add constraint bookings_offering_id_fkey
  foreign key (offering_id) references public.offerings (id) on delete set null;

create table if not exists public.booking_email_events (
  id uuid primary key default gen_random_uuid(),
  booking_id uuid not null references public.bookings (id) on delete cascade,
  event_type text not null check (event_type in ('request_received', 'confirmed', 'rejected', 'cancelled', 'demo_paid', 'host_new_booking', 'host_booking_cancelled')),
  delivery_status text not null default 'sending' check (delivery_status in ('sending', 'sent', 'failed')),
  created_at timestamptz not null default now(),
  unique (booking_id, event_type)
);
alter table public.booking_email_events drop constraint if exists booking_email_events_event_type_check;
alter table public.booking_email_events add constraint booking_email_events_event_type_check
  check (event_type in ('request_received', 'confirmed', 'rejected', 'cancelled', 'demo_paid', 'host_new_booking', 'host_booking_cancelled'));
revoke all on public.booking_email_events from anon, authenticated;
grant all on public.booking_email_events to service_role;

create table if not exists public.favorites (
  user_id uuid not null references public.profiles (id) on delete cascade,
  offering_id text not null references public.offerings (id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (user_id, offering_id)
);

create index if not exists bookings_guest_id_idx on public.bookings (guest_id, checkin);
create index if not exists bookings_host_id_idx on public.bookings (host_id, checkin);
create index if not exists bookings_offering_dates_idx on public.bookings (offering_id, checkin, checkout);
create index if not exists offerings_owner_id_idx on public.offerings (owner_id);

do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime')
    and not exists (
      select 1 from pg_publication_tables
      where pubname = 'supabase_realtime'
        and schemaname = 'public'
        and tablename = 'bookings'
    ) then
    execute 'alter publication supabase_realtime add table public.bookings';
  end if;
end;
$$;

create or replace function public.create_gather_profile()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  requested_role text := new.raw_user_meta_data ->> 'role';
  requested_name text := nullif(trim(new.raw_user_meta_data ->> 'name'), '');
begin
  if requested_name is null or char_length(requested_name) not between 2 and 80 then
    raise exception 'Enter your real name between 2 and 80 characters.';
  end if;
  if requested_name ~ '[0-9]' then
    raise exception 'Enter your real name without numbers.';
  end if;
  insert into public.profiles (id, name, email, role)
  values (
    new.id,
    coalesce(
      requested_name,
      nullif(split_part(coalesce(new.email, ''), '@', 1), ''),
      'Gather guest'
    ),
    lower(new.email),
    case when requested_role = 'host' then 'host' else 'guest' end
  );
  return new;
end;
$$;

drop trigger if exists on_gather_user_created on auth.users;
create trigger on_gather_user_created
  after insert on auth.users
  for each row execute function public.create_gather_profile();

create or replace function public.is_gather_admin()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.profiles
    where id = (select auth.uid()) and role = 'admin'
  );
$$;
revoke all on function public.is_gather_admin() from public;
grant execute on function public.is_gather_admin() to authenticated;

alter table public.profiles enable row level security;
alter table public.offerings enable row level security;
alter table public.bookings enable row level security;
alter table public.booking_email_events enable row level security;
alter table public.favorites enable row level security;

drop policy if exists "Profiles are visible to their owner" on public.profiles;
create policy "Profiles are visible to their owner"
  on public.profiles for select to authenticated
  using (id = (select auth.uid()) or public.is_gather_admin());

create or replace function public.update_gather_profile(p_full_name text, p_phone text)
returns public.profiles
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_profile public.profiles;
  v_name text := trim(coalesce(p_full_name, ''));
  v_phone text := trim(coalesce(p_phone, ''));
begin
  if auth.uid() is null then raise exception 'Sign in to update your profile.'; end if;
  if char_length(v_name) not between 2 and 80 then
    raise exception 'Full name must be between 2 and 80 characters.';
  end if;
  if v_name ~ '[0-9]' then
    raise exception 'Enter your real name without numbers.';
  end if;
  if v_phone <> '' and v_phone !~ '^\+639[0-9]{9}$' then
    raise exception 'Enter a Philippine mobile number in +639XXXXXXXXX format.';
  end if;
  update public.profiles
  set name = v_name, full_name = v_name, phone = nullif(v_phone, '')
  where id = auth.uid()
  returning * into v_profile;
  if not found then raise exception 'Your Gather profile could not be found.'; end if;
  return v_profile;
end;
$$;
revoke all on function public.update_gather_profile(text, text) from public;
grant execute on function public.update_gather_profile(text, text) to authenticated;

create or replace function public.enable_gather_host_account()
returns public.profiles
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_profile public.profiles;
begin
  if auth.uid() is null then raise exception 'Sign in to enable host access.'; end if;
  if exists (select 1 from auth.users where id = auth.uid() and is_anonymous) then
    raise exception 'Create a full Gather account before listing a place.';
  end if;
  update public.profiles
  set role = 'host'
  where id = auth.uid() and role = 'guest'
  returning * into v_profile;
  if not found then
    select * into v_profile from public.profiles where id = auth.uid();
    if not found then raise exception 'Your Gather profile could not be found.'; end if;
    if v_profile.role not in ('host', 'admin') then raise exception 'Host access could not be enabled.'; end if;
  end if;
  return v_profile;
end;
$$;
revoke all on function public.enable_gather_host_account() from public;
grant execute on function public.enable_gather_host_account() to authenticated;

drop policy if exists "Offerings are publicly readable" on public.offerings;
create policy "Offerings are publicly readable"
  on public.offerings for select to anon, authenticated using (true);

drop policy if exists "Hosts can create their own offerings" on public.offerings;
create policy "Hosts can create their own offerings"
  on public.offerings for insert to authenticated
  with check (
    public.is_gather_admin()
    or (
      owner_id = (select auth.uid())
      and exists (select 1 from public.profiles p where p.id = (select auth.uid()) and p.role = 'host')
    )
  );

drop policy if exists "Hosts can update their own offerings" on public.offerings;
create policy "Hosts can update their own offerings"
  on public.offerings for update to authenticated
  using (owner_id = (select auth.uid()) or public.is_gather_admin())
  with check (owner_id = (select auth.uid()) or public.is_gather_admin());

drop policy if exists "Hosts can remove their own offerings" on public.offerings;
create policy "Hosts can remove their own offerings"
  on public.offerings for delete to authenticated
  using (owner_id = (select auth.uid()) or public.is_gather_admin());

drop policy if exists "Guests and hosts can read related bookings" on public.bookings;
create policy "Guests and hosts can read related bookings"
  on public.bookings for select to authenticated
  using (
    guest_id = (select auth.uid())
    or host_id = (select auth.uid())
    or public.is_gather_admin()
  );

drop policy if exists "Users can read their own favorites" on public.favorites;
create policy "Users can read their own favorites"
  on public.favorites for select to authenticated
  using (user_id = (select auth.uid()));

drop policy if exists "Users can add their own favorites" on public.favorites;
create policy "Users can add their own favorites"
  on public.favorites for insert to authenticated
  with check (user_id = (select auth.uid()));

drop policy if exists "Users can remove their own favorites" on public.favorites;
create policy "Users can remove their own favorites"
  on public.favorites for delete to authenticated
  using (user_id = (select auth.uid()));

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('listing-photos', 'listing-photos', true, 5242880, array['image/jpeg', 'image/png', 'image/webp'])
on conflict (id) do update
set public = excluded.public,
    file_size_limit = excluded.file_size_limit,
    allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists "Gather listing photos are publicly readable" on storage.objects;
create policy "Gather listing photos are publicly readable"
  on storage.objects for select to anon, authenticated
  using (bucket_id = 'listing-photos');

drop policy if exists "Hosts can upload Gather listing photos" on storage.objects;
create policy "Hosts can upload Gather listing photos"
  on storage.objects for insert to authenticated
  with check (
    bucket_id = 'listing-photos'
    and (storage.foldername(name))[1] = (select auth.uid())::text
    and exists (
      select 1 from public.profiles p
      where p.id = (select auth.uid()) and p.role in ('host', 'admin')
    )
  );

drop policy if exists "Hosts can remove their Gather listing photos" on storage.objects;
create policy "Hosts can remove their Gather listing photos"
  on storage.objects for delete to authenticated
  using (
    bucket_id = 'listing-photos'
    and (
      (storage.foldername(name))[1] = (select auth.uid())::text
      or public.is_gather_admin()
    )
  );

create or replace function public.get_unavailable_dates()
returns table (offering_id text, checkin date, checkout date)
language sql
stable
security definer
set search_path = ''
as $$
  select b.offering_id, b.checkin, b.checkout
  from public.bookings b
  where b.status = 'confirmed' and b.checkout >= (now() at time zone 'Asia/Manila')::date;
$$;

drop function if exists public.create_booking(text, date, date, integer, text);

create or replace function public.create_booking(
  p_offering_id text,
  p_checkin date,
  p_checkout date,
  p_guests integer,
  p_notes text default '',
  p_guest_phone text default null,
  p_payment_method text default 'pay_at_property',
  p_payment_reference text default null,
  p_promo_code text default null
)
returns public.bookings
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user_id uuid := auth.uid();
  v_profile public.profiles;
  v_offering public.offerings;
  v_nights integer;
  v_base integer;
  v_vat integer := 0;
  v_discount integer := 0;
  v_total integer;
  v_payment_method text := lower(coalesce(p_payment_method, 'pay_at_property'));
  v_payment_reference text := nullif(btrim(coalesce(p_payment_reference, '')), '');
  v_guest_phone text := nullif(btrim(coalesce(p_guest_phone, '')), '');
  v_promo_code text := upper(btrim(coalesce(p_promo_code, '')));
  v_booking public.bookings;
begin
  if v_user_id is null then raise exception 'Sign in to reserve a stay.'; end if;
  if coalesce((auth.jwt()->>'is_anonymous')::boolean, false) then
    raise exception 'Create or sign in to a Gather account to request a stay.';
  end if;
  select * into v_profile from public.profiles where id = v_user_id;
  if not found then raise exception 'Your Gather profile could not be found.'; end if;
  select * into v_offering from public.offerings where id = p_offering_id for share;
  if not found then raise exception 'This stay is no longer available.'; end if;
  if p_checkin is null or p_checkout is null or p_checkin < (now() at time zone 'Asia/Manila')::date or p_checkout <= p_checkin then
    raise exception 'Choose valid check-in and check-out dates in the future.';
  end if;
  v_nights := p_checkout - p_checkin;
  if v_nights < v_offering.minimum_nights then raise exception 'This stay requires at least % nights.', v_offering.minimum_nights; end if;
  if p_guests < 1 or p_guests > v_offering.guests then raise exception 'Choose a guest count this place can accommodate.'; end if;
  if not (extract(dow from p_checkin)::smallint = any(v_offering.days)) then
    raise exception 'This stay is not available for check-in on that day.';
  end if;
  if v_guest_phone is not null and v_guest_phone !~ '^\+639[0-9]{9}$' then
    raise exception 'Enter a Philippine mobile number in +63 9XX XXX XXXX format.';
  end if;
  if v_payment_method not in ('gcash', 'maya', 'card', 'pay_at_property') then
    raise exception 'Choose a supported payment preference.';
  end if;
  if v_payment_method in ('gcash', 'maya')
    and (v_payment_reference is null or v_payment_reference !~ '^[A-Za-z0-9-]{4,32}$') then
    raise exception 'Enter a 4–32 character mock reference for your e-wallet selection.';
  end if;

  perform pg_advisory_xact_lock(hashtext(p_offering_id));
  if exists (
    select 1 from public.bookings b
    where b.offering_id = p_offering_id and b.status = 'confirmed'
      and b.checkin < p_checkout and b.checkout > p_checkin
  ) then
    raise exception 'This stay is not available for those dates. Choose a different stay or dates.';
  end if;

  v_base := v_offering.price * v_nights;
  if v_promo_code = 'PINAS10' then
    v_discount := round(v_base * 0.1);
  elsif v_promo_code = 'STAYCATION500' then
    v_discount := least(v_base, 500);
  elsif v_promo_code <> '' then
    raise exception 'That promo code is not valid.';
  end if;
  v_total := greatest(0, v_base - v_discount);

  insert into public.bookings (
    offering_id, guest_id, host_id, offering_name, category, location, image,
    checkin, checkout, nights, guests, price, total, guest_name, guest_email,
    notes, status, payment_method, payment_reference, guest_phone,
    base_price_php, vat_amount_php, discount_amount_php, total_price_php
  ) values (
    v_offering.id, v_user_id, v_offering.owner_id, v_offering.name, v_offering.category,
    v_offering.location, v_offering.image, p_checkin, p_checkout, v_nights,
    p_guests, v_offering.price, v_total, v_profile.name,
    v_profile.email, left(coalesce(p_notes, ''), 400), 'pending',
    v_payment_method, v_payment_reference, v_guest_phone,
    v_base, v_vat, v_discount, v_total
  ) returning * into v_booking;
  return v_booking;
end;
$$;

create or replace function public.cancel_booking(p_booking_id uuid)
returns public.bookings
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_booking public.bookings;
begin
  update public.bookings
  set status = 'cancelled',
      payment_status = case when payment_status = 'demo_paid' then 'demo_refunded' else 'not_applicable' end
  where id = p_booking_id
    and (guest_id = auth.uid() or public.is_gather_admin())
    and status in ('pending', 'confirmed')
    and checkin >= (now() at time zone 'Asia/Manila')::date
  returning * into v_booking;
  if not found then raise exception 'This reservation could not be cancelled.'; end if;
  return v_booking;
end;
$$;

create or replace function public.update_booking_admin(
  p_booking_id uuid,
  p_offering_id text,
  p_checkin date,
  p_checkout date,
  p_guests integer,
  p_price integer,
  p_status text,
  p_guest_name text,
  p_guest_email text,
  p_notes text default ''
)
returns public.bookings
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_booking public.bookings;
  v_offering public.offerings;
  v_nights integer;
begin
  if not public.is_gather_admin() then
    raise exception 'Only a Gather administrator can edit booking details.';
  end if;
  if p_status is null or p_status not in ('pending', 'confirmed', 'rejected', 'cancelled') then
    raise exception 'Choose a valid booking status.';
  end if;
  if p_checkin is null or p_checkout is null or p_checkout <= p_checkin then
    raise exception 'Choose valid check-in and check-out dates.';
  end if;
  if p_status <> 'cancelled' and p_checkin < (now() at time zone 'Asia/Manila')::date then
    raise exception 'Active bookings must start today or later.';
  end if;
  if p_guests is null or p_guests < 1 or p_price is null or p_price < 100 or p_price > 999999 then
    raise exception 'Check the guest count and nightly price.';
  end if;
  if char_length(trim(coalesce(p_guest_name, ''))) not between 2 and 80 then
    raise exception 'Guest name must be between 2 and 80 characters.';
  end if;
  if char_length(coalesce(p_guest_email, '')) > 254 or char_length(coalesce(p_notes, '')) > 400 then
    raise exception 'Guest email or notes are too long.';
  end if;
  select * into v_offering from public.offerings where id = p_offering_id;
  if not found then raise exception 'Choose an existing Gather listing.'; end if;
  if p_guests > v_offering.guests then raise exception 'The selected listing cannot accommodate that many guests.'; end if;
  v_nights := p_checkout - p_checkin;
  if p_status <> 'cancelled' then
    if v_nights < v_offering.minimum_nights then raise exception 'This listing requires at least % nights.', v_offering.minimum_nights; end if;
    if not (extract(dow from p_checkin)::smallint = any(v_offering.days)) then
      raise exception 'The listing is not available for check-in on that day.';
    end if;
  end if;
  perform pg_advisory_xact_lock(hashtext(p_offering_id));
  if p_status = 'confirmed' and exists (
    select 1 from public.bookings b
    where b.id <> p_booking_id
      and b.offering_id = p_offering_id
      and b.status = 'confirmed'
      and b.checkin < p_checkout
      and b.checkout > p_checkin
  ) then
    raise exception 'This listing has another confirmed booking during those dates.';
  end if;
  update public.bookings
  set offering_id = v_offering.id,
      host_id = v_offering.owner_id,
      offering_name = v_offering.name,
      category = v_offering.category,
      location = v_offering.location,
      image = v_offering.image,
      checkin = p_checkin,
      checkout = p_checkout,
      nights = v_nights,
      guests = p_guests,
      price = p_price,
      total = p_price * v_nights,
      guest_name = trim(p_guest_name),
      guest_email = nullif(lower(trim(coalesce(p_guest_email, ''))), ''),
      notes = left(coalesce(p_notes, ''), 400),
      status = p_status,
      payment_status = case
        when p_status in ('rejected', 'cancelled') then
          case when payment_status = 'demo_paid' then 'demo_refunded' else 'not_applicable' end
        when p_status = 'pending' then 'unpaid'
        else payment_status
      end
  where id = p_booking_id
  returning * into v_booking;
  if not found then raise exception 'This booking could not be found.'; end if;
  return v_booking;
end;
$$;

create or replace function public.update_booking_status(p_booking_id uuid, p_status text)
returns public.bookings
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_booking public.bookings;
begin
  if p_status is null or p_status not in ('confirmed', 'rejected') then
    raise exception 'Choose accept or reject for this booking request.';
  end if;

  select * into v_booking
  from public.bookings
  where id = p_booking_id
  for update;
  if not found then raise exception 'This booking request could not be found.'; end if;
  if v_booking.status <> 'pending' then raise exception 'Only pending requests can be accepted or rejected.'; end if;
  if p_status = 'confirmed' and v_booking.offering_id is null then
    raise exception 'This listing is no longer available for confirmation.';
  end if;
  if v_booking.host_id is distinct from auth.uid() and not public.is_gather_admin() then
    raise exception 'Only this listing’s host or a Gather administrator can decide the request.';
  end if;

  if p_status = 'confirmed' then
    perform pg_advisory_xact_lock(hashtext(v_booking.offering_id));
    if exists (
      select 1 from public.bookings b
      where b.id <> p_booking_id
        and b.offering_id = v_booking.offering_id
        and b.status = 'confirmed'
        and b.checkin < v_booking.checkout
        and b.checkout > v_booking.checkin
    ) then
      raise exception 'Another confirmed booking overlaps those dates.';
    end if;
  end if;

  update public.bookings
  set status = p_status,
      payment_status = case when p_status = 'rejected' then 'not_applicable' else 'unpaid' end
  where id = p_booking_id
  returning * into v_booking;
  return v_booking;
end;
$$;

create or replace function public.simulate_gcash_payment(p_booking_id uuid)
returns public.bookings
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_booking public.bookings;
begin
  update public.bookings
  set payment_status = 'demo_paid'
  where id = p_booking_id
    and guest_id = auth.uid()
    and status = 'confirmed'
    and payment_status = 'unpaid'
  returning * into v_booking;
  if not found then
    raise exception 'Only the guest can complete the demo GCash step after the host accepts the request.';
  end if;
  return v_booking;
end;
$$;

create or replace function public.delete_offering(p_offering_id text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not exists (
    select 1 from public.offerings
    where id = p_offering_id and (owner_id = auth.uid() or public.is_gather_admin())
  ) then
    raise exception 'You can only remove your own listing or manage listings as an administrator.';
  end if;
  update public.bookings
  set status = 'cancelled',
      payment_status = case when payment_status = 'demo_paid' then 'demo_refunded' else 'not_applicable' end
  where offering_id = p_offering_id and status in ('pending', 'confirmed');
  delete from public.offerings
  where id = p_offering_id and (owner_id = auth.uid() or public.is_gather_admin());
end;
$$;

revoke all on function public.create_booking(text, date, date, integer, text, text, text, text, text) from public;
revoke all on function public.cancel_booking(uuid) from public;
revoke all on function public.update_booking_admin(uuid, text, date, date, integer, integer, text, text, text, text) from public;
revoke all on function public.update_booking_status(uuid, text) from public;
revoke all on function public.simulate_gcash_payment(uuid) from public;
revoke all on function public.delete_offering(text) from public;
revoke all on function public.get_unavailable_dates() from public;
grant execute on function public.create_booking(text, date, date, integer, text, text, text, text, text) to authenticated;
grant execute on function public.cancel_booking(uuid) to authenticated;
grant execute on function public.update_booking_admin(uuid, text, date, date, integer, integer, text, text, text, text) to authenticated;
grant execute on function public.update_booking_status(uuid, text) to authenticated;
grant execute on function public.simulate_gcash_payment(uuid) to authenticated;
grant execute on function public.delete_offering(text) to authenticated;
grant execute on function public.get_unavailable_dates() to anon, authenticated;

grant select on public.offerings to anon, authenticated;
grant insert, update, delete on public.offerings to authenticated;
grant select on public.bookings to authenticated;
grant select on public.profiles to authenticated;
grant select, insert, delete on public.favorites to authenticated;
grant usage on schema public to anon, authenticated;

update public.offerings set image = 'assets/stays/siargao-cloud9.jpg'
where id = 'isla-norte' and image = 'photo-1510414842594-a61c69b5ae57';
update public.offerings set image = 'assets/stays/baguio-camp-john-hay.jpg'
where id = 'amihan-cabin' and image = 'photo-1449158743715-0a90ebb6d2d8';
update public.offerings set image = 'assets/stays/alona-beach-panglao.jpg'
where id = 'bahay-tala' and image = 'photo-1500375592092-40eb2168fd21';
update public.offerings set image = 'assets/stays/coron-twin-lagoon.jpg'
where id = 'coron-cove' and image = 'photo-1507525428034-b723cf961d3e';
update public.offerings set image = 'assets/stays/makati-skyline.jpg'
where id = 'luntian-city-hotel' and image = 'photo-1566073771259-6a8506099945';
update public.offerings set image = 'assets/stays/bgc-burgos-circle.jpg'
where id = 'bgc-serviced-suite' and image = 'photo-1522708323590-d24dbb6b0267';
update public.offerings set image = 'assets/stays/vigan-calle-crisologo.jpg'
where id = 'vigan-heritage-inn' and image = 'photo-1511818966892-d7d671e672a2';
update public.offerings set image = 'assets/stays/tagaytay-taal.jpg'
where id = 'tagaytay-farmstay' and image = 'photo-1500382017468-9049fed747ef';
update public.offerings set image = 'assets/stays/isla-cabana-resort.jpg'
where id = 'isla-norte' and image = 'assets/stays/siargao-cloud9.jpg';
update public.offerings set image = 'assets/stays/the-manor-camp-john-hay.jpg'
where id = 'amihan-cabin' and image = 'assets/stays/baguio-camp-john-hay.jpg';
update public.offerings set image = 'assets/stays/henann-resort-alona-beach.jpg'
where id = 'bahay-tala' and image = 'assets/stays/alona-beach-panglao.jpg';
update public.offerings set image = 'assets/stays/two-seasons-coron-island.jpg'
where id = 'coron-cove' and image = 'assets/stays/coron-twin-lagoon.jpg';
update public.offerings set image = 'assets/stays/the-peninsula-manila-lobby.jpg'
where id = 'luntian-city-hotel' and image = 'assets/stays/peninsula-manila.jpg';
update public.offerings set image = 'assets/stays/shangri-la-the-fort.jpg'
where id = 'bgc-serviced-suite' and image = 'assets/stays/bgc-burgos-circle.jpg';
update public.offerings set image = 'assets/stays/hotel-luna-courtyard.jpg'
where id = 'vigan-heritage-inn' and image = 'assets/stays/hotel-luna-vigan.jpg';
update public.offerings set image = 'assets/stays/taal-vista-hotel-exterior.jpg'
where id = 'tagaytay-farmstay' and image = 'assets/stays/taal-vista-hotel.jpg';
update public.offerings set image = 'assets/stays/dusit-thani-manila.jpg'
where id = 'peninsula-makati' and image = 'assets/stays/makati-skyline.jpg';
update public.offerings set image = 'assets/stays/the-manila-hotel.jpg'
where id = 'manila-hotel-ermita' and image = 'assets/stays/makati-skyline.jpg';
update public.offerings set image = 'assets/stays/okada-manila.jpg'
where id = 'okada-manila' and image = 'assets/stays/makati-skyline.jpg';
update public.offerings set image = 'assets/stays/discovery-shores-boracay.jpg'
where id = 'discovery-shores-boracay' and image = 'assets/stays/alona-beach-panglao.jpg';
update public.offerings set image = 'assets/stays/amorita-resort.jpg'
where id = 'amorita-bohol' and image = 'assets/stays/alona-beach-panglao.jpg';
update public.offerings set image = 'assets/stays/bohol-beach-club.jpg'
where id = 'bohol-beach-club' and image = 'assets/stays/alona-beach-panglao.jpg';
update public.offerings set image = 'assets/stays/shangri-la-mactan-cebu.jpg'
where id = 'shangri-la-mactan' and image = 'assets/stays/alona-beach-panglao.jpg';
update public.offerings set image = 'assets/stays/radisson-blu-cebu.jpg'
where id = 'radisson-blu-cebu' and image = 'assets/stays/makati-skyline.jpg';
update public.offerings set image = 'assets/stays/seda-ayala-center-cebu.jpg'
where id = 'seda-cebu' and image = 'assets/stays/makati-skyline.jpg';
update public.offerings set image = 'assets/stays/anya-resort-tagaytay.jpg'
where id = 'anya-tagaytay' and image = 'assets/stays/tagaytay-taal.jpg';
update public.offerings set image = 'assets/stays/lagen-island-el-nido.jpg'
where id = 'lagen-island-el-nido' and image = 'assets/stays/coron-twin-lagoon.jpg';
update public.offerings set image = 'assets/stays/dusit-thani-residence-davao.jpg'
where id = 'dusit-davao' and image = 'assets/stays/makati-skyline.jpg';
update public.offerings set image = 'assets/stays/seda-centrio-cdo.jpg'
where id = 'seda-centrio-cdo' and image = 'assets/stays/makati-skyline.jpg';
update public.offerings set image = 'assets/stays/las-casas-bataan.jpg'
where id = 'las-casas-bataan' and image = 'assets/stays/vigan-calle-crisologo.jpg';
update public.offerings set image = 'assets/stays/richmonde-hotel-iloilo.jpg'
where id = 'richmonde-iloilo' and image = 'assets/stays/makati-skyline.jpg';
update public.offerings set image = 'assets/stays/crimson-hotel-filinvest.jpg'
where id = 'crimson-filinvest' and image = 'assets/stays/makati-skyline.jpg';
update public.offerings set image = 'assets/stays/belmont-hotel-manila.jpg'
where id = 'belmont-manila' and image = 'assets/stays/makati-skyline.jpg';
update public.offerings set image = 'assets/stays/peninsula-manila.jpg'
where id = 'luntian-city-hotel' and image = 'assets/stays/makati-skyline.jpg';
update public.offerings set image = 'assets/stays/hotel-luna-vigan.jpg'
where id = 'vigan-heritage-inn' and image = 'assets/stays/vigan-calle-crisologo.jpg';
update public.offerings set image = 'assets/stays/taal-vista-hotel.jpg'
where id = 'tagaytay-farmstay' and image = 'assets/stays/tagaytay-taal.jpg';

insert into public.offerings (
  id, name, category, description, location, latitude, longitude, price, rating, reviews,
  guests, bedrooms, bathrooms, icon, image, badge, amenities, days, minimum_nights
) values
  ('isla-norte', 'Isla Norte Beach House', 'Island stays', 'A breezy island hideaway, a swim before breakfast, and nowhere else you need to be.', 'General Luna, Siargao, Philippines', 9.7802, 126.1583, 8100, 4.8, 124, 4, 2, 1, '⌂', 'assets/stays/isla-cabana-resort.jpg', 'Guest favorite', array['Beach access','Air conditioning','Kitchen'], array[0,1,2,3,4,5,6]::smallint[], 2),
  ('amihan-cabin', 'Amihan Mountain Cabin', 'Mountain escapes', 'Cool mornings, pine-scented air, and a slow cup of coffee above the city.', 'Baguio City, Benguet, Philippines', 16.4023, 120.5960, 9900, 4.9, 86, 4, 2, 1, '♧', 'assets/stays/the-manor-camp-john-hay.jpg', 'Exceptional', array['Mountain view','Fire pit','Kitchen'], array[0,1,2,3,4,5,6]::smallint[], 1),
  ('bahay-tala', 'Bahay Tala by the Sea', 'Beachfront stays', 'Barefoot mornings, a hammock in the shade, and the sea just beyond the deck.', 'Panglao Island, Bohol, Philippines', 9.5805, 123.7371, 9900, 4.8, 59, 4, 2, 2, '❋', 'assets/stays/henann-resort-alona-beach.jpg', 'A little slice of paradise', array['Sea view','Pool','Breakfast'], array[0,1,2,3,4,5,6]::smallint[], 2),
  ('coron-cove', 'Coron Cove Cottage', 'Island stays', 'An easy island base for lagoon days, salty swims, and dinner under the stars.', 'Coron, Palawan, Philippines', 11.9986, 120.2043, 23400, 4.7, 207, 3, 2, 1, '〰', 'assets/stays/two-seasons-coron-island.jpg', 'Rare island find', array['Island views','Garden','Airport transfer'], array[0,1,2,3,4,5,6]::smallint[], 2),
  ('luntian-city-hotel', 'Luntian City Hotel', 'City hotels', 'A calm, leafy hideaway in the middle of Makati, close to galleries, cafés, and the business district.', 'Makati City, Metro Manila, Philippines', 14.5547, 121.0244, 16200, 4.6, 318, 2, 1, 1, '⌂', 'assets/stays/the-peninsula-manila-lobby.jpg', 'City favorite', array['Rooftop pool','Breakfast','Wi-Fi'], array[0,1,2,3,4,5,6]::smallint[], 1),
  ('bgc-serviced-suite', 'BGC Garden Suite', 'Serviced apartments', 'A light-filled apartment with room to settle in, steps from parks, restaurants, and city life.', 'Bonifacio Global City, Taguig, Philippines', 14.5502, 121.0497, 17100, 4.7, 142, 3, 1, 1, '⌂', 'assets/stays/shangri-la-the-fort.jpg', 'Room to settle in', array['Kitchen','Work desk','City view'], array[0,1,2,3,4,5,6]::smallint[], 1),
  ('vigan-heritage-inn', 'Casa de Abel Heritage Inn', 'Heritage inns', 'Stay in a lovingly restored Vigan home, with a quiet courtyard just off the cobbled old town.', 'Vigan City, Ilocos Sur, Philippines', 17.5747, 120.3869, 7650, 4.8, 94, 2, 1, 1, '⌂', 'assets/stays/hotel-luna-courtyard.jpg', 'A heritage hideaway', array['Heritage home','Courtyard','Breakfast'], array[0,1,2,3,4,5,6]::smallint[], 1),
  ('tagaytay-farmstay', 'Hapag Farm Stay', 'Farm stays', 'Slow mornings, garden-to-table meals, and cool countryside air with a view of Taal.', 'Tagaytay, Cavite, Philippines', 14.1153, 120.9621, 8550, 4.8, 76, 4, 2, 1, '♧', 'assets/stays/taal-vista-hotel-exterior.jpg', 'Countryside favorite', array['Garden','Farm breakfast','Taal view'], array[0,1,2,3,4,5,6]::smallint[], 1),
  ('peninsula-makati', 'Dusit Thani Manila', 'City hotels', 'A hotel in Makati''s central business district. Send a request to check current room availability and terms.', 'Makati City, Metro Manila, Philippines', 14.5526, 121.0224, 10800, 4.6, 0, 2, 1, 1, '⌂', 'assets/stays/dusit-thani-manila.jpg', 'Explore Makati', array[]::text[], array[0,1,2,3,4,5,6]::smallint[], 1),
  ('manila-hotel-ermita', 'The Manila Hotel', 'Heritage hotels', 'A hotel by Manila Bay and Rizal Park. Send a request to check current room availability and terms.', 'Ermita, Manila, Philippines', 14.5821, 120.9747, 9000, 4.6, 0, 2, 1, 1, '⌂', 'assets/stays/the-manila-hotel.jpg', 'Explore Manila', array[]::text[], array[0,1,2,3,4,5,6]::smallint[], 1),
  ('okada-manila', 'Okada Manila', 'City hotels', 'A hotel and resort complex in Entertainment City. Send a request to check current room availability and terms.', 'Parañaque City, Metro Manila, Philippines', 14.5143, 120.9822, 17100, 4.6, 0, 2, 1, 1, '⌂', 'assets/stays/okada-manila.jpg', 'Explore Parañaque', array[]::text[], array[0,1,2,3,4,5,6]::smallint[], 1),
  ('discovery-shores-boracay', 'Discovery Shores Boracay', 'Beach resorts', 'A resort on Boracay''s White Beach. Send a request to check current room availability and terms.', 'Boracay Island, Aklan, Philippines', 11.9718, 121.9185, 19800, 4.6, 0, 2, 1, 1, '❋', 'assets/stays/discovery-shores-boracay.jpg', 'Explore Boracay', array[]::text[], array[0,1,2,3,4,5,6]::smallint[], 1),
  ('amorita-bohol', 'Amorita Resort', 'Beach resorts', 'A resort above Alona Beach on Panglao Island. Send a request to check current room availability and terms.', 'Panglao Island, Bohol, Philippines', 9.5454, 123.7726, 17100, 4.6, 0, 2, 1, 1, '❋', 'assets/stays/amorita-resort.jpg', 'Explore Panglao', array[]::text[], array[0,1,2,3,4,5,6]::smallint[], 1),
  ('bohol-beach-club', 'Bohol Beach Club', 'Beach resorts', 'A beachfront resort on Panglao Island. Send a request to check current room availability and terms.', 'Panglao Island, Bohol, Philippines', 9.5718, 123.7740, 9900, 4.6, 0, 2, 1, 1, '❋', 'assets/stays/bohol-beach-club.jpg', 'Explore Panglao', array[]::text[], array[0,1,2,3,4,5,6]::smallint[], 1),
  ('shangri-la-mactan', 'Shangri-La Mactan, Cebu', 'Beach resorts', 'A resort on Mactan Island. Send a request to check current room availability and terms.', 'Lapu-Lapu City, Cebu, Philippines', 10.3090, 124.0160, 19800, 4.6, 0, 2, 1, 1, '❋', 'assets/stays/shangri-la-mactan-cebu.jpg', 'Explore Cebu', array[]::text[], array[0,1,2,3,4,5,6]::smallint[], 1),
  ('radisson-blu-cebu', 'Radisson Blu Cebu', 'City hotels', 'A hotel near Cebu City''s North Reclamation Area. Send a request to check current room availability and terms.', 'Cebu City, Cebu, Philippines', 10.3110, 123.9180, 8100, 4.6, 0, 2, 1, 1, '⌂', 'assets/stays/radisson-blu-cebu.jpg', 'Explore Cebu City', array[]::text[], array[0,1,2,3,4,5,6]::smallint[], 1),
  ('seda-cebu', 'Seda Ayala Center Cebu', 'City hotels', 'A hotel in Cebu City''s Cebu Business Park. Send a request to check current room availability and terms.', 'Cebu City, Cebu, Philippines', 10.3170, 123.9060, 6750, 4.6, 0, 2, 1, 1, '⌂', 'assets/stays/seda-ayala-center-cebu.jpg', 'Explore Cebu City', array[]::text[], array[0,1,2,3,4,5,6]::smallint[], 1),
  ('anya-tagaytay', 'Anya Resort Tagaytay', 'Nature retreats', 'A resort in Tagaytay. Send a request to check current room availability and terms.', 'Tagaytay, Cavite, Philippines', 14.1070, 120.9540, 15300, 4.6, 0, 2, 1, 1, '♧', 'assets/stays/anya-resort-tagaytay.jpg', 'Explore Tagaytay', array[]::text[], array[0,1,2,3,4,5,6]::smallint[], 1),
  ('lagen-island-el-nido', 'El Nido Resorts Lagen Island', 'Island resorts', 'A resort on Lagen Island in El Nido. Send a request to check current room availability and terms.', 'El Nido, Palawan, Philippines', 11.1990, 119.4070, 36000, 4.6, 0, 2, 1, 1, '〰', 'assets/stays/lagen-island-el-nido.jpg', 'Explore El Nido', array[]::text[], array[0,1,2,3,4,5,6]::smallint[], 1),
  ('dusit-davao', 'Dusit Thani Residence Davao', 'City hotels', 'A hotel in Davao City''s Lanang district. Send a request to check current room availability and terms.', 'Davao City, Philippines', 7.0880, 125.6100, 10800, 4.6, 0, 2, 1, 1, '⌂', 'assets/stays/dusit-thani-residence-davao.jpg', 'Explore Davao', array[]::text[], array[0,1,2,3,4,5,6]::smallint[], 1),
  ('seda-centrio-cdo', 'Seda Centrio', 'City hotels', 'A hotel in Cagayan de Oro''s Centrio district. Send a request to check current room availability and terms.', 'Cagayan de Oro, Philippines', 8.4830, 124.6480, 5850, 4.6, 0, 2, 1, 1, '⌂', 'assets/stays/seda-centrio-cdo.jpg', 'Explore Cagayan de Oro', array[]::text[], array[0,1,2,3,4,5,6]::smallint[], 1),
  ('richmonde-iloilo', 'Richmonde Hotel Iloilo', 'City hotels', 'A hotel in Iloilo City''s Iloilo Business Park. Send a request to check current room availability and terms.', 'Iloilo City, Philippines', 10.7180, 122.5530, 6300, 4.6, 0, 2, 1, 1, '⌂', 'assets/stays/richmonde-hotel-iloilo.jpg', 'Explore Iloilo', array[]::text[], array[0,1,2,3,4,5,6]::smallint[], 1),
  ('las-casas-bataan', 'Las Casas Filipinas de Acuzar', 'Heritage hotels', 'A heritage resort in Bagac, Bataan. Send a request to check current room availability and terms.', 'Bagac, Bataan, Philippines', 14.7920, 120.5390, 10800, 4.6, 0, 2, 1, 1, '⌂', 'assets/stays/las-casas-bataan.jpg', 'Explore Bataan', array[]::text[], array[0,1,2,3,4,5,6]::smallint[], 1),
  ('crimson-filinvest', 'Crimson Hotel Filinvest City', 'City hotels', 'A hotel in Filinvest City, Alabang. Send a request to check current room availability and terms.', 'Muntinlupa City, Metro Manila, Philippines', 14.4180, 121.0400, 7650, 4.6, 0, 2, 1, 1, '⌂', 'assets/stays/crimson-hotel-filinvest.jpg', 'Explore Alabang', array[]::text[], array[0,1,2,3,4,5,6]::smallint[], 1),
  ('belmont-manila', 'Belmont Hotel Manila', 'City hotels', 'A hotel in Newport City, near Manila''s airport. Send a request to check current room availability and terms.', 'Pasay City, Metro Manila, Philippines', 14.5190, 121.0190, 6750, 4.6, 0, 2, 1, 1, '⌂', 'assets/stays/belmont-hotel-manila.jpg', 'Explore Pasay', array[]::text[], array[0,1,2,3,4,5,6]::smallint[], 1)
on conflict (id) do nothing;

update public.offerings set name = 'Isla Cabana Resort', category = 'Beach resorts', description = 'A resort in General Luna, Siargao. Send a request to check current room availability and terms.', location = 'General Luna, Siargao, Philippines', latitude = 9.7802, longitude = 126.1583, price = 8100, rating = 4.6, reviews = 0, guests = 2, bedrooms = 1, bathrooms = 1, badge = 'Explore Siargao', amenities = array[]::text[], minimum_nights = 1 where id = 'isla-norte' and owner_id is null and price in (9000, 8100);
update public.offerings set name = 'The Manor at Camp John Hay', category = 'Mountain hotels', description = 'A hotel in Baguio''s Camp John Hay. Send a request to check current room availability and terms.', location = 'Baguio City, Benguet, Philippines', latitude = 16.4023, longitude = 120.6091, price = 9900, rating = 4.6, reviews = 0, guests = 2, bedrooms = 1, bathrooms = 1, badge = 'Explore Baguio', amenities = array[]::text[], minimum_nights = 1 where id = 'amihan-cabin' and owner_id is null and price in (11000, 9900);
update public.offerings set name = 'Henann Resort Alona Beach', category = 'Beach resorts', description = 'A resort on Panglao Island. Send a request to check current room availability and terms.', location = 'Panglao Island, Bohol, Philippines', latitude = 9.5500, longitude = 123.7720, price = 9900, rating = 4.6, reviews = 0, guests = 2, bedrooms = 1, bathrooms = 1, badge = 'Explore Bohol', amenities = array[]::text[], minimum_nights = 1 where id = 'bahay-tala' and owner_id is null and price in (11000, 9900);
update public.offerings set name = 'Two Seasons Coron Island Resort', category = 'Island resorts', description = 'A resort on Coron Island. Send a request to check current room availability and terms.', location = 'Coron, Palawan, Philippines', latitude = 11.9360, longitude = 120.2260, price = 23400, rating = 4.6, reviews = 0, guests = 2, bedrooms = 1, bathrooms = 1, badge = 'Explore Palawan', amenities = array[]::text[], minimum_nights = 1 where id = 'coron-cove' and owner_id is null and price in (26000, 23400);
update public.offerings set name = 'The Peninsula Manila', category = 'City hotels', description = 'A hotel in Makati''s central business district. Send a request to check current room availability and terms.', location = 'Makati City, Metro Manila, Philippines', latitude = 14.5547, longitude = 121.0244, price = 16200, rating = 4.6, reviews = 0, guests = 2, bedrooms = 1, bathrooms = 1, badge = 'Explore Manila', amenities = array[]::text[], minimum_nights = 1 where id = 'luntian-city-hotel' and owner_id is null and price in (18000, 16200);
update public.offerings set name = 'Shangri-La The Fort, Manila', category = 'City hotels', description = 'A hotel in Bonifacio Global City. Send a request to check current room availability and terms.', location = 'Bonifacio Global City, Taguig, Philippines', latitude = 14.5502, longitude = 121.0497, price = 17100, rating = 4.6, reviews = 0, guests = 2, bedrooms = 1, bathrooms = 1, badge = 'Explore Taguig', amenities = array[]::text[], minimum_nights = 1 where id = 'bgc-serviced-suite' and owner_id is null and price in (19000, 17100);
update public.offerings set name = 'Hotel Luna', category = 'Heritage hotels', description = 'A hotel in the historic center of Vigan. Send a request to check current room availability and terms.', location = 'Vigan City, Ilocos Sur, Philippines', latitude = 17.5747, longitude = 120.3869, price = 7650, rating = 4.6, reviews = 0, guests = 2, bedrooms = 1, bathrooms = 1, badge = 'Explore Vigan', amenities = array[]::text[], minimum_nights = 1 where id = 'vigan-heritage-inn' and owner_id is null and price in (8500, 7650);
update public.offerings set name = 'Taal Vista Hotel', category = 'Mountain hotels', description = 'A hotel in Tagaytay. Send a request to check current room availability and terms.', location = 'Tagaytay, Cavite, Philippines', latitude = 14.1153, longitude = 120.9621, price = 8550, rating = 4.6, reviews = 0, guests = 2, bedrooms = 1, bathrooms = 1, badge = 'Explore Tagaytay', amenities = array[]::text[], minimum_nights = 1 where id = 'tagaytay-farmstay' and owner_id is null and price in (9500, 8550);

update public.offerings set price = 10800 where id = 'peninsula-makati' and owner_id is null and price in (12000, 10800);
update public.offerings set price = 9000 where id = 'manila-hotel-ermita' and owner_id is null and price in (10000, 9000);
update public.offerings set price = 17100 where id = 'okada-manila' and owner_id is null and price in (19000, 17100);
update public.offerings set price = 19800 where id = 'discovery-shores-boracay' and owner_id is null and price in (22000, 19800);
update public.offerings set price = 17100 where id = 'amorita-bohol' and owner_id is null and price in (19000, 17100);
update public.offerings set price = 9900 where id = 'bohol-beach-club' and owner_id is null and price in (11000, 9900);
update public.offerings set price = 19800 where id = 'shangri-la-mactan' and owner_id is null and price in (22000, 19800);
update public.offerings set price = 8100 where id = 'radisson-blu-cebu' and owner_id is null and price in (9000, 8100);
update public.offerings set price = 6750 where id = 'seda-cebu' and owner_id is null and price in (7500, 6750);
update public.offerings set price = 15300 where id = 'anya-tagaytay' and owner_id is null and price in (17000, 15300);
update public.offerings set price = 36000 where id = 'lagen-island-el-nido' and owner_id is null and price in (40000, 36000);
update public.offerings set price = 10800 where id = 'dusit-davao' and owner_id is null and price in (12000, 10800);
update public.offerings set price = 5850 where id = 'seda-centrio-cdo' and owner_id is null and price in (6500, 5850);
update public.offerings set price = 6300 where id = 'richmonde-iloilo' and owner_id is null and price in (7000, 6300);
update public.offerings set price = 10800 where id = 'las-casas-bataan' and owner_id is null and price in (12000, 10800);
update public.offerings set price = 7650 where id = 'crimson-filinvest' and owner_id is null and price in (8500, 7650);
update public.offerings set price = 6750 where id = 'belmont-manila' and owner_id is null and price in (7500, 6750);