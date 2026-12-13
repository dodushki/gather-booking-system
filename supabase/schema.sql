-- Additive hotel and room-booking layer for Gather.
-- Run after supabase-schema.sql on an existing Gather project. It preserves
-- the current offerings workflow while adding inventory-backed hotel bookings.

create extension if not exists pgcrypto;

create table if not exists public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  name text not null check (char_length(name) between 2 and 80),
  email text,
  role text not null default 'guest' check (role in ('guest', 'host', 'admin')),
  created_at timestamptz not null default now()
);
alter table public.profiles add column if not exists full_name text;
alter table public.profiles add column if not exists phone text;
alter table public.profiles add column if not exists avatar_url text;
update public.profiles
set full_name = coalesce(nullif(trim(full_name), ''), name)
where full_name is null or trim(full_name) = '';

create or replace function public.sync_gather_profile_names()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.full_name is null or trim(new.full_name) = '' then
    new.full_name := new.name;
  end if;
  if new.name is null or trim(new.name) = '' then
    new.name := new.full_name;
  end if;
  return new;
end;
$$;

drop trigger if exists sync_gather_profile_names on public.profiles;
create trigger sync_gather_profile_names
before insert or update of name, full_name on public.profiles
for each row execute function public.sync_gather_profile_names();

create table if not exists public.properties (
  id uuid primary key default gen_random_uuid(),
  host_id uuid references public.profiles (id) on delete set null,
  legacy_offering_id text references public.offerings (id) on delete set null,
  name text not null check (char_length(name) between 2 and 120),
  slug text not null unique check (slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$'),
  description text not null default '' check (char_length(description) <= 4000),
  region text not null,
  province text not null,
  city text not null,
  barangay_address text not null,
  latitude double precision,
  longitude double precision,
  star_rating numeric(2,1) check (star_rating between 1 and 5),
  property_type text not null check (property_type in (
    'Hotel', 'Beach Resort', 'Staycation Condo', 'Private Villa / Kubo', 'Boutique Inn'
  )),
  amenities jsonb not null default '[]'::jsonb check (jsonb_typeof(amenities) = 'array'),
  payment_methods text[] not null default array['gcash','maya','card','pay_at_property'],
  images text[] not null default '{}',
  check_in_time time not null default '15:00',
  check_out_time time not null default '11:00',
  cancellation_policy text not null default 'Contact the property for its cancellation terms.',
  free_cancellation boolean not null default false,
  is_active boolean not null default true,
  is_sample boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (
    (latitude is null and longitude is null)
    or (latitude between 4 and 22 and longitude between 115 and 128)
  )
);

alter table public.properties add column if not exists is_sample boolean not null default false;
alter table public.properties add column if not exists is_active boolean not null default true;
alter table public.properties add column if not exists updated_at timestamptz not null default now();
alter table public.properties add column if not exists payment_methods text[] not null default array['gcash','maya','card','pay_at_property'];
alter table public.properties add column if not exists free_cancellation boolean not null default false;
alter table public.properties add column if not exists legacy_offering_id text references public.offerings (id) on delete set null;
create unique index if not exists properties_legacy_offering_id_unique
  on public.properties (legacy_offering_id)
  where legacy_offering_id is not null;
alter table public.properties drop constraint if exists properties_payment_methods_check;
alter table public.properties add constraint properties_payment_methods_check
  check (payment_methods <@ array['gcash','maya','card','pay_at_property']::text[]);

create table if not exists public.rooms (
  id uuid primary key default gen_random_uuid(),
  property_id uuid not null references public.properties (id) on delete cascade,
  name text not null check (char_length(name) between 2 and 120),
  description text not null default '' check (char_length(description) <= 2000),
  price_per_night_php integer not null check (price_per_night_php between 500 and 2000000),
  original_price_php integer,
  max_adults smallint not null default 2 check (max_adults between 1 and 20),
  max_children smallint not null default 0 check (max_children between 0 and 20),
  total_inventory smallint not null default 1 check (total_inventory between 1 and 1000),
  bed_type text not null default 'Double bed',
  amenities jsonb not null default '[]'::jsonb check (jsonb_typeof(amenities) = 'array'),
  images text[] not null default '{}',
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (property_id, name)
);

create index if not exists properties_destination_idx
  on public.properties (region, province, city)
  where is_active = true;
create index if not exists properties_host_idx on public.properties (host_id);
create index if not exists rooms_property_active_idx on public.rooms (property_id, is_active);
alter table public.rooms add column if not exists original_price_php integer;
alter table public.rooms drop constraint if exists rooms_original_price_php_check;
alter table public.rooms add constraint rooms_original_price_php_check
  check (original_price_php is null or original_price_php >= price_per_night_php);

-- Existing Gather bookings retain their legacy columns. The additional columns
-- let old and hotel bookings share the existing account, cancellation, and host UI.
create table if not exists public.bookings (
  id uuid primary key default gen_random_uuid(),
  offering_id text,
  guest_id uuid not null references public.profiles (id) on delete restrict,
  host_id uuid references public.profiles (id) on delete set null,
  offering_name text not null,
  category text not null,
  location text not null,
  image text not null,
  checkin date not null,
  checkout date not null,
  nights integer not null check (nights > 0),
  guests integer not null check (guests between 1 and 40),
  price integer not null check (price > 0),
  total integer not null check (total > 0),
  guest_name text not null,
  guest_email text,
  notes text not null default '',
  status text not null default 'pending'
    check (status in ('pending', 'confirmed', 'rejected', 'cancelled')),
  payment_status text not null default 'unpaid'
    check (payment_status in ('unpaid', 'demo_paid', 'demo_refunded', 'not_applicable')),
  created_at timestamptz not null default now(),
  user_id uuid references public.profiles (id) on delete restrict,
  property_id uuid references public.properties (id) on delete restrict,
  room_id uuid references public.rooms (id) on delete restrict,
  booking_reference text,
  check_in date,
  check_out date,
  guests_count integer,
  rooms_count integer,
  total_price_php integer,
  payment_method text,
  payment_reference text,
  guest_phone text,
  special_requests text,
  base_price_php integer,
  vat_amount_php integer not null default 0,
  discount_amount_php integer not null default 0,
  check (checkout > checkin),
  check (nights = checkout - checkin)
);

alter table public.bookings add column if not exists user_id uuid references public.profiles (id) on delete restrict;
alter table public.bookings add column if not exists property_id uuid references public.properties (id) on delete restrict;
alter table public.bookings add column if not exists room_id uuid references public.rooms (id) on delete restrict;
alter table public.bookings add column if not exists booking_reference text;
alter table public.bookings add column if not exists check_in date;
alter table public.bookings add column if not exists check_out date;
alter table public.bookings add column if not exists guests_count integer;
alter table public.bookings add column if not exists rooms_count integer;
alter table public.bookings add column if not exists total_price_php integer;
alter table public.bookings add column if not exists payment_method text;
alter table public.bookings add column if not exists payment_reference text;
alter table public.bookings add column if not exists guest_phone text;
alter table public.bookings add column if not exists special_requests text;
alter table public.bookings add column if not exists base_price_php integer;
alter table public.bookings add column if not exists vat_amount_php integer not null default 0;
alter table public.bookings add column if not exists discount_amount_php integer not null default 0;

-- The legacy total = nightly price × nights constraint cannot represent the
-- hotel receipt, which may include an optional tax and promo discount.
alter table public.bookings drop constraint if exists bookings_total_check;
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
update public.bookings
set user_id = coalesce(user_id, guest_id),
    check_in = coalesce(check_in, checkin),
    check_out = coalesce(check_out, checkout),
    guests_count = coalesce(guests_count, guests),
    rooms_count = coalesce(rooms_count, 1),
    base_price_php = coalesce(base_price_php, price * nights),
    total_price_php = coalesce(total_price_php, total),
    payment_method = coalesce(payment_method, 'pay_at_property'),
    special_requests = coalesce(special_requests, notes),
    booking_reference = coalesce(
      booking_reference,
      'PH-' || to_char(created_at at time zone 'Asia/Manila', 'YYYY') || '-' ||
      upper(substr(replace(id::text, '-', ''), 1, 4))
    );

alter table public.bookings alter column user_id set not null;
alter table public.bookings alter column check_in set not null;
alter table public.bookings alter column check_out set not null;
alter table public.bookings alter column guests_count set not null;
alter table public.bookings alter column rooms_count set default 1;
alter table public.bookings alter column rooms_count set not null;
alter table public.bookings alter column total_price_php set not null;
alter table public.bookings alter column payment_method set default 'pay_at_property';
alter table public.bookings alter column payment_method set not null;
alter table public.bookings alter column booking_reference set not null;

alter table public.bookings drop constraint if exists bookings_rooms_count_check;
alter table public.bookings add constraint bookings_rooms_count_check check (rooms_count between 1 and 20);
alter table public.bookings drop constraint if exists bookings_payment_method_check;
alter table public.bookings add constraint bookings_payment_method_check
  check (payment_method in ('gcash', 'maya', 'card', 'pay_at_property'));
alter table public.bookings drop constraint if exists bookings_total_price_php_check;
alter table public.bookings add constraint bookings_total_price_php_check check (total_price_php >= 0);
alter table public.bookings drop constraint if exists bookings_total_nonnegative_check;
alter table public.bookings add constraint bookings_total_nonnegative_check check (total >= 0);
alter table public.bookings drop constraint if exists bookings_price_breakdown_check;
alter table public.bookings add constraint bookings_price_breakdown_check
  check (base_price_php >= 0 and vat_amount_php >= 0 and discount_amount_php >= 0);
alter table public.bookings drop constraint if exists bookings_date_alias_check;
alter table public.bookings add constraint bookings_date_alias_check
  check (check_in = checkin and check_out = checkout);
alter table public.bookings drop constraint if exists bookings_total_alias_check;
alter table public.bookings add constraint bookings_total_alias_check
  check (total = total_price_php);
alter table public.bookings drop constraint if exists bookings_reference_format_check;
alter table public.bookings add constraint bookings_reference_format_check
  check (booking_reference ~ '^PH-[0-9]{4}-[A-Z0-9]{4}$');

create unique index if not exists bookings_reference_idx on public.bookings (booking_reference);
create index if not exists bookings_room_dates_idx
  on public.bookings (room_id, check_in, check_out)
  where status in ('pending', 'confirmed');
create index if not exists bookings_property_dates_idx
  on public.bookings (property_id, check_in, check_out)
  where status in ('pending', 'confirmed');

create or replace function public.sync_gather_booking_fields()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if tg_op = 'INSERT' then
    new.user_id := coalesce(new.user_id, new.guest_id);
    new.guest_id := coalesce(new.guest_id, new.user_id);
    new.check_in := coalesce(new.check_in, new.checkin);
    new.checkin := coalesce(new.checkin, new.check_in);
    new.check_out := coalesce(new.check_out, new.checkout);
    new.checkout := coalesce(new.checkout, new.check_out);
    new.guests_count := coalesce(new.guests_count, new.guests);
    new.guests := coalesce(new.guests, new.guests_count);
    new.rooms_count := coalesce(new.rooms_count, 1);
    new.total_price_php := coalesce(new.total_price_php, new.total);
    new.total := coalesce(new.total, new.total_price_php);
    new.base_price_php := coalesce(new.base_price_php, new.price * new.nights);
    new.payment_method := coalesce(new.payment_method, 'pay_at_property');
    new.special_requests := coalesce(new.special_requests, new.notes, '');
    new.notes := coalesce(new.notes, new.special_requests, '');
    if new.booking_reference is null then
      new.booking_reference :=
        'PH-' || to_char(coalesce(new.created_at, now()) at time zone 'Asia/Manila', 'YYYY') || '-' ||
        upper(substr(encode(extensions.gen_random_bytes(3), 'hex'), 1, 4));
    end if;
  else
    if new.checkin is distinct from old.checkin then new.check_in := new.checkin;
    elsif new.check_in is distinct from old.check_in then new.checkin := new.check_in;
    end if;
    if new.checkout is distinct from old.checkout then new.check_out := new.checkout;
    elsif new.check_out is distinct from old.check_out then new.checkout := new.check_out;
    end if;
    if new.guests is distinct from old.guests then new.guests_count := new.guests;
    elsif new.guests_count is distinct from old.guests_count then new.guests := new.guests_count;
    end if;
    if new.total is distinct from old.total then new.total_price_php := new.total;
    elsif new.total_price_php is distinct from old.total_price_php then new.total := new.total_price_php;
    end if;
    if new.notes is distinct from old.notes then new.special_requests := new.notes;
    elsif new.special_requests is distinct from old.special_requests then new.notes := new.special_requests;
    end if;
    if new.guest_id is distinct from old.guest_id then new.user_id := new.guest_id;
    elsif new.user_id is distinct from old.user_id then new.guest_id := new.user_id;
    end if;
  end if;
  return new;
end;
$$;

drop trigger if exists sync_gather_booking_fields on public.bookings;
create trigger sync_gather_booking_fields
before insert or update on public.bookings
for each row execute function public.sync_gather_booking_fields();

create table if not exists public.reviews (
  id uuid primary key default gen_random_uuid(),
  booking_id uuid references public.bookings (id) on delete set null,
  property_id uuid not null references public.properties (id) on delete cascade,
  user_id uuid references public.profiles (id) on delete set null,
  reviewer_name text not null default 'Guest',
  rating numeric(2,1) not null check (rating between 1 and 5),
  cleanliness_score numeric(2,1) check (cleanliness_score between 1 and 5),
  location_score numeric(2,1) check (location_score between 1 and 5),
  value_score numeric(2,1) check (value_score between 1 and 5),
  service_score numeric(2,1) check (service_score between 1 and 5),
  comment text not null check (char_length(comment) between 10 and 2000),
  is_verified boolean not null default false,
  is_published boolean not null default false,
  created_at timestamptz not null default now(),
  unique (booking_id),
  unique (property_id, reviewer_name, comment)
);

create table if not exists public.wishlists (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles (id) on delete cascade,
  property_id uuid not null references public.properties (id) on delete cascade,
  created_at timestamptz not null default now(),
  unique (user_id, property_id)
);

create index if not exists reviews_property_published_idx
  on public.reviews (property_id, created_at desc)
  where is_published = true;
create index if not exists wishlists_user_idx on public.wishlists (user_id, created_at desc);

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
alter table public.properties enable row level security;
alter table public.rooms enable row level security;
alter table public.bookings enable row level security;
alter table public.reviews enable row level security;
alter table public.wishlists enable row level security;

drop policy if exists "Gather property profiles are private" on public.profiles;
create policy "Gather property profiles are private"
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

drop policy if exists "Active Gather properties are public" on public.properties;
create policy "Active Gather properties are public"
  on public.properties for select to anon, authenticated using (is_active = true);
drop policy if exists "Hosts can view their own Gather properties" on public.properties;
create policy "Hosts can view their own Gather properties"
  on public.properties for select to authenticated
  using (host_id = (select auth.uid()) or public.is_gather_admin());
drop policy if exists "Hosts can create their own Gather properties" on public.properties;
create policy "Hosts can create their own Gather properties"
  on public.properties for insert to authenticated
  with check (
    public.is_gather_admin()
    or (
      host_id = (select auth.uid())
      and exists (
        select 1 from public.profiles p
        where p.id = (select auth.uid()) and p.role = 'host'
      )
    )
  );
drop policy if exists "Hosts can update their own Gather properties" on public.properties;
create policy "Hosts can update their own Gather properties"
  on public.properties for update to authenticated
  using (host_id = (select auth.uid()) or public.is_gather_admin())
  with check (host_id = (select auth.uid()) or public.is_gather_admin());
drop policy if exists "Hosts can delete their own Gather properties" on public.properties;
create policy "Hosts can delete their own Gather properties"
  on public.properties for delete to authenticated
  using (host_id = (select auth.uid()) or public.is_gather_admin());

drop policy if exists "Rooms of active Gather properties are public" on public.rooms;
create policy "Rooms of active Gather properties are public"
  on public.rooms for select to anon, authenticated
  using (
    is_active = true and exists (
      select 1 from public.properties p
      where p.id = property_id and p.is_active = true
    )
  );
drop policy if exists "Hosts can create rooms for their properties" on public.rooms;
create policy "Hosts can create rooms for their properties"
  on public.rooms for insert to authenticated
  with check (
    public.is_gather_admin()
    or exists (
      select 1 from public.properties p
      where p.id = property_id and p.host_id = (select auth.uid())
    )
  );
drop policy if exists "Hosts can update rooms for their properties" on public.rooms;
create policy "Hosts can update rooms for their properties"
  on public.rooms for update to authenticated
  using (
    public.is_gather_admin()
    or exists (
      select 1 from public.properties p
      where p.id = property_id and p.host_id = (select auth.uid())
    )
  )
  with check (
    public.is_gather_admin()
    or exists (
      select 1 from public.properties p
      where p.id = property_id and p.host_id = (select auth.uid())
    )
  );
drop policy if exists "Hosts can delete rooms for their properties" on public.rooms;
create policy "Hosts can delete rooms for their properties"
  on public.rooms for delete to authenticated
  using (
    public.is_gather_admin()
    or exists (
      select 1 from public.properties p
      where p.id = property_id and p.host_id = (select auth.uid())
    )
  );

drop policy if exists "Gather guests hosts and admins can read related bookings" on public.bookings;
create policy "Gather guests hosts and admins can read related bookings"
  on public.bookings for select to authenticated
  using (
    guest_id = (select auth.uid())
    or host_id = (select auth.uid())
    or public.is_gather_admin()
  );

drop policy if exists "Published Gather reviews are public" on public.reviews;
create policy "Published Gather reviews are public"
  on public.reviews for select to anon, authenticated using (is_published = true);
drop policy if exists "Guests can read their own Gather reviews" on public.reviews;
create policy "Guests can read their own Gather reviews"
  on public.reviews for select to authenticated using (user_id = (select auth.uid()));
drop policy if exists "Guests can review their completed Gather stays" on public.reviews;
create policy "Guests can review their completed Gather stays"
  on public.reviews for insert to authenticated
  with check (
    user_id = (select auth.uid())
    and is_verified = true
    and is_published = false
    and exists (
      select 1 from public.bookings b
      where b.id = booking_id
        and b.user_id = (select auth.uid())
        and b.property_id = property_id
        and b.status = 'confirmed'
        and b.check_out < (now() at time zone 'Asia/Manila')::date
    )
  );

drop policy if exists "Guests can read their own Gather wishlists" on public.wishlists;
create policy "Guests can read their own Gather wishlists"
  on public.wishlists for select to authenticated using (user_id = (select auth.uid()));
drop policy if exists "Guests can save Gather properties" on public.wishlists;
create policy "Guests can save Gather properties"
  on public.wishlists for insert to authenticated with check (user_id = (select auth.uid()));
drop policy if exists "Guests can remove saved Gather properties" on public.wishlists;
create policy "Guests can remove saved Gather properties"
  on public.wishlists for delete to authenticated using (user_id = (select auth.uid()));

create or replace function public.get_property_availability(
  p_check_in date,
  p_check_out date
)
returns table(property_id uuid, available_rooms integer)
language sql
stable
security definer
set search_path = ''
as $$
  select p.id,
    coalesce(sum(case
      when r.id is null then 0
      else greatest(r.total_inventory - coalesce(reserved.rooms, 0), 0)
    end), 0)::integer
  from public.properties p
  left join public.rooms r
    on r.property_id = p.id and r.is_active = true
  left join lateral (
    select coalesce(sum(b.rooms_count), 0)::integer as rooms
    from public.bookings b
    where b.room_id = r.id
      and b.status in ('pending', 'confirmed')
      and b.check_in < p_check_out
      and b.check_out > p_check_in
  ) reserved on true
  where p.is_active = true
    and p_check_in is not null
    and p_check_out is not null
    and p_check_out > p_check_in
  group by p.id;
$$;

create or replace function public.check_room_availability(
  p_room_id uuid,
  p_check_in date,
  p_check_out date,
  p_requested_rooms integer
)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce((
    select r.is_active
      and p.is_active
      and p_check_in is not null
      and p_check_out is not null
      and p_check_out > p_check_in
      and p_requested_rooms between 1 and 20
      and r.total_inventory - coalesce((
        select sum(b.rooms_count)
        from public.bookings b
        where b.room_id = r.id
          and b.status in ('pending', 'confirmed')
          and b.check_in < p_check_out
          and b.check_out > p_check_in
      ), 0) >= p_requested_rooms
    from public.rooms r
    join public.properties p on p.id = r.property_id
    where r.id = p_room_id
  ), false);
$$;

create or replace function public.get_room_availability(
  p_room_id uuid,
  p_check_in date,
  p_check_out date
)
returns integer
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce((
    select greatest(
      r.total_inventory - coalesce((
        select sum(b.rooms_count)::integer
        from public.bookings b
        where b.room_id = r.id
          and b.status in ('pending', 'confirmed')
          and b.check_in < p_check_out
          and b.check_out > p_check_in
      ), 0),
      0
    )
    from public.rooms r
    join public.properties p on p.id = r.property_id
    where r.id = p_room_id
      and r.is_active = true
      and p.is_active = true
      and p_check_in is not null
      and p_check_out is not null
      and p_check_out > p_check_in
  ), 0);
$$;
revoke all on function public.get_room_availability(uuid, date, date) from public;

create or replace function public.create_property_booking(
  p_room_id uuid,
  p_check_in date,
  p_check_out date,
  p_guests_count integer,
  p_rooms_count integer,
  p_guest_name text,
  p_guest_phone text,
  p_special_requests text,
  p_payment_method text,
  p_payment_reference text default null,
  p_include_vat boolean default true,
  p_promo_code text default null
)
returns public.bookings
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user_id uuid := auth.uid();
  v_guest public.profiles;
  v_property public.properties;
  v_room public.rooms;
  v_booking public.bookings;
  v_nights integer;
  v_base integer;
  v_vat integer := 0;
  v_discount integer := 0;
  v_total integer;
  v_promo text := upper(trim(coalesce(p_promo_code, '')));
begin
  if v_user_id is null or coalesce((auth.jwt() ->> 'is_anonymous')::boolean, false) then
    raise exception 'Create or sign in to a Gather account before booking.';
  end if;
  if p_check_in is null or p_check_out is null
    or p_check_in < (now() at time zone 'Asia/Manila')::date
    or p_check_out <= p_check_in then
    raise exception 'Choose valid future check-in and check-out dates.';
  end if;
  if p_guests_count is null or p_guests_count < 1 or p_guests_count > 40
    or p_rooms_count is null or p_rooms_count < 1 or p_rooms_count > 20 then
    raise exception 'Choose valid guest and room counts.';
  end if;
  if char_length(trim(coalesce(p_guest_name, ''))) not between 2 and 80 then
    raise exception 'Guest name must be between 2 and 80 characters.';
  end if;
  if coalesce(p_guest_phone, '') !~ '^\+63[0-9]{10}$' then
    raise exception 'Enter a Philippine mobile number in +63 format.';
  end if;
  if p_payment_method is null or p_payment_method not in ('gcash', 'maya', 'card', 'pay_at_property') then
    raise exception 'Choose a supported payment option.';
  end if;
  if p_payment_method in ('gcash', 'maya') then
    if coalesce(p_payment_reference, '') !~ '^[A-Za-z0-9-]{4,32}$' then
      raise exception 'Enter a 4–32 character mock e-wallet reference.';
    end if;
  elsif nullif(trim(coalesce(p_payment_reference, '')), '') is not null then
    raise exception 'A mock wallet reference is only used for GCash or Maya.';
  end if;
  if char_length(coalesce(p_special_requests, '')) > 1000 then
    raise exception 'Special requests cannot exceed 1000 characters.';
  end if;
  if v_promo not in ('', 'PINAS10', 'STAYCATION500') then
    raise exception 'That promo code is not valid.';
  end if;

  select * into v_guest from public.profiles where id = v_user_id;
  if not found then raise exception 'Your Gather profile could not be found.'; end if;
  select r.* into v_room
  from public.rooms r
  where r.id = p_room_id and r.is_active = true
  for update;
  if not found then raise exception 'This room is no longer available.'; end if;
  select * into v_property
  from public.properties
  where id = v_room.property_id and is_active = true;
  if not found then raise exception 'This property is no longer accepting bookings.'; end if;
  if v_property.payment_methods is null or not p_payment_method = any(v_property.payment_methods) then
    raise exception 'This property does not support the selected payment option.';
  end if;
  if p_guests_count > (v_room.max_adults + v_room.max_children) * p_rooms_count then
    raise exception 'The selected room count cannot accommodate that many guests.';
  end if;

  v_nights := p_check_out - p_check_in;
  v_base := v_room.price_per_night_php * v_nights * p_rooms_count;
  if coalesce(p_include_vat, true) then v_vat := round(v_base * 0.12)::integer; end if;
  if v_promo = 'PINAS10' then
    v_discount := round(v_base * 0.10)::integer;
  elsif v_promo = 'STAYCATION500' then
    v_discount := least(v_base, 500);
  end if;
  v_total := greatest(0, v_base + v_vat - v_discount);

  -- Serialize reservations for the same room, then recheck inventory inside
  -- this transaction so concurrent requests cannot oversell the inventory.
  perform pg_advisory_xact_lock(hashtext(p_room_id::text));
  if not public.check_room_availability(p_room_id, p_check_in, p_check_out, p_rooms_count) then
    raise exception 'The selected room is no longer available for those dates.';
  end if;

  insert into public.bookings (
    offering_id, guest_id, host_id, offering_name, category, location, image,
    checkin, checkout, nights, guests, price, total, guest_name, guest_email,
    notes, status, payment_status, user_id, property_id, room_id,
    check_in, check_out, guests_count, rooms_count, total_price_php,
    payment_method, payment_reference, guest_phone, special_requests,
    base_price_php, vat_amount_php, discount_amount_php
  ) values (
    null, v_user_id, v_property.host_id, v_property.name, v_property.property_type,
    concat_ws(', ', v_property.barangay_address, v_property.city, v_property.province),
    coalesce(v_room.images[1], v_property.images[1], ''),
    p_check_in, p_check_out, v_nights, p_guests_count,
    v_room.price_per_night_php, v_total, trim(p_guest_name), v_guest.email,
    left(coalesce(p_special_requests, ''), 1000), 'pending', 'unpaid',
    v_user_id, v_property.id, v_room.id, p_check_in, p_check_out,
    p_guests_count, p_rooms_count, v_total, p_payment_method,
    nullif(trim(coalesce(p_payment_reference, '')), ''), p_guest_phone,
    left(coalesce(p_special_requests, ''), 1000), v_base, v_vat, v_discount
  ) returning * into v_booking;
  return v_booking;
end;
$$;

create or replace function public.update_property_booking_status(
  p_booking_id uuid,
  p_status text
)
returns public.bookings
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_booking public.bookings;
  v_remaining integer;
begin
  if p_status not in ('confirmed', 'rejected', 'cancelled') then
    raise exception 'Choose a valid booking decision.';
  end if;
  select * into v_booking
  from public.bookings
  where id = p_booking_id and property_id is not null
  for update;
  if not found then raise exception 'This property booking could not be found.'; end if;
  if v_booking.host_id is distinct from auth.uid() and not public.is_gather_admin() then
    raise exception 'Only this property host or a Gather administrator can update the booking.';
  end if;
  if p_status = 'confirmed' and v_booking.status <> 'pending' then
    raise exception 'Only pending property bookings can be confirmed.';
  end if;
  if p_status in ('rejected', 'cancelled') and v_booking.status not in ('pending', 'confirmed') then
    raise exception 'Only active property bookings can be cancelled or declined.';
  end if;
  if p_status = 'confirmed' then
    perform pg_advisory_xact_lock(hashtext(v_booking.room_id::text));
    select r.total_inventory - coalesce(sum(b.rooms_count), 0)
    into v_remaining
    from public.rooms r
    left join public.bookings b
      on b.room_id = r.id
      and b.id <> v_booking.id
      and b.status in ('pending', 'confirmed')
      and b.check_in < v_booking.check_out
      and b.check_out > v_booking.check_in
    where r.id = v_booking.room_id
    group by r.total_inventory;
    if coalesce(v_remaining, 0) < v_booking.rooms_count then
      raise exception 'Room inventory is no longer available for these dates.';
    end if;
  end if;
  update public.bookings
  set status = p_status,
      payment_status = case
        when p_status in ('rejected', 'cancelled') then
          case when payment_status = 'demo_paid' then 'demo_refunded' else 'not_applicable' end
        else payment_status
      end
  where id = p_booking_id
  returning * into v_booking;
  return v_booking;
end;
$$;

create or replace function public.delete_property_listing(p_property_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_property public.properties;
begin
  select * into v_property
  from public.properties
  where id = p_property_id
  for update;
  if not found then raise exception 'This property could not be found.'; end if;
  if v_property.host_id is distinct from auth.uid() and not public.is_gather_admin() then
    raise exception 'Only this property host or a Gather administrator can delete it.';
  end if;
  if v_property.legacy_offering_id is not null then
    perform public.delete_offering(v_property.legacy_offering_id);
  end if;
  update public.bookings
  set status = 'cancelled',
      payment_status = case when payment_status = 'demo_paid' then 'demo_refunded' else 'not_applicable' end
  where property_id = p_property_id and status in ('pending', 'confirmed');
  update public.properties
  set is_active = false, legacy_offering_id = null, updated_at = now()
  where id = p_property_id;
end;
$$;

revoke all on function public.check_room_availability(uuid, date, date, integer) from public;
revoke all on function public.get_property_availability(date, date) from public;
revoke all on function public.create_property_booking(uuid, date, date, integer, integer, text, text, text, text, text, boolean, text) from public;
revoke all on function public.update_property_booking_status(uuid, text) from public;
revoke all on function public.delete_property_listing(uuid) from public;
grant execute on function public.check_room_availability(uuid, date, date, integer) to anon, authenticated;
grant execute on function public.get_room_availability(uuid, date, date) to anon, authenticated;
grant execute on function public.get_property_availability(date, date) to anon, authenticated;
grant execute on function public.create_property_booking(uuid, date, date, integer, integer, text, text, text, text, text, boolean, text) to authenticated;
grant execute on function public.update_property_booking_status(uuid, text) to authenticated;
grant execute on function public.delete_property_listing(uuid) to authenticated;

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('property-images', 'property-images', true, 5242880, array['image/jpeg', 'image/png', 'image/webp'])
on conflict (id) do update
set public = excluded.public,
    file_size_limit = excluded.file_size_limit,
    allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists "Gather property images are publicly readable" on storage.objects;
create policy "Gather property images are publicly readable"
  on storage.objects for select to anon, authenticated
  using (bucket_id = 'property-images');
drop policy if exists "Hosts can upload Gather property images" on storage.objects;
create policy "Hosts can upload Gather property images"
  on storage.objects for insert to authenticated
  with check (
    bucket_id = 'property-images'
    and (storage.foldername(name))[1] = (select auth.uid())::text
    and exists (
      select 1 from public.profiles p
      where p.id = (select auth.uid()) and p.role in ('host', 'admin')
    )
  );
drop policy if exists "Hosts can update Gather property images" on storage.objects;
create policy "Hosts can update Gather property images"
  on storage.objects for update to authenticated
  using (
    bucket_id = 'property-images'
    and (
      (storage.foldername(name))[1] = (select auth.uid())::text
      or public.is_gather_admin()
    )
  )
  with check (
    bucket_id = 'property-images'
    and (
      (storage.foldername(name))[1] = (select auth.uid())::text
      or public.is_gather_admin()
    )
  );
drop policy if exists "Hosts can remove Gather property images" on storage.objects;
create policy "Hosts can remove Gather property images"
  on storage.objects for delete to authenticated
  using (
    bucket_id = 'property-images'
    and (
      (storage.foldername(name))[1] = (select auth.uid())::text
      or public.is_gather_admin()
    )
  );

grant usage on schema public to anon, authenticated;
grant select on public.properties, public.rooms, public.reviews to anon, authenticated;
grant select, insert, update, delete on public.properties, public.rooms to authenticated;
grant select on public.bookings to authenticated;
grant select, insert on public.reviews to authenticated;
grant select, insert, delete on public.wishlists to authenticated;

-- These sample properties are fictional placeholders. Their Unsplash images,
-- prices, ratings, addresses, availability, and sample reviews are not verified.
insert into public.properties (
  name, slug, description, region, province, city, barangay_address,
  latitude, longitude, star_rating, property_type, amenities, images,
  cancellation_policy, is_active, is_sample
) values
  (
    'Amihan Sands Resort', 'amihan-sands-boracay',
    'Sample Boracay resort listing with beachfront access and island-inspired rooms.',
    'Western Visayas', 'Aklan', 'Malay', 'Station 2, Balabag',
    11.9674, 121.9248, 4.5, 'Beach Resort',
    '["Free Wi-Fi","Beachfront","Swimming Pool","Air Conditioning"]'::jsonb,
    array[
      'https://images.unsplash.com/photo-1571896349842-33c89424de2d?auto=format&fit=crop&w=1400&q=85',
      'https://images.unsplash.com/photo-1540541338287-41700207dee6?auto=format&fit=crop&w=1400&q=85',
      'https://images.unsplash.com/photo-1576013551627-0cc20b96c2a7?auto=format&fit=crop&w=1400&q=85',
      'https://images.unsplash.com/photo-1578774204375-826dc5d996ed?auto=format&fit=crop&w=1400&q=85',
      'https://images.unsplash.com/photo-1573843981267-be1999ff37cd?auto=format&fit=crop&w=1400&q=85'
    ],
    'Sample flexible policy: request cancellation terms from the property before booking.', true, true
  ),
  (
    'Luntian Cove Lodge', 'luntian-cove-el-nido',
    'Sample Palawan lodge listing near El Nido town, with a quiet garden and island views.',
    'MIMAROPA', 'Palawan', 'El Nido', 'Barangay Buena Suerte',
    11.1784, 119.3912, 4.6, 'Boutique Inn',
    '["Free Wi-Fi","Backup Generator","Free Breakfast","Air Conditioning"]'::jsonb,
    array[
      'https://images.unsplash.com/photo-1530789253388-582c481c54b0?auto=format&fit=crop&w=1400&q=85',
      'https://images.unsplash.com/photo-1510798831971-661eb04b3739?auto=format&fit=crop&w=1400&q=85',
      'https://images.unsplash.com/photo-1445019980597-93fa8acb246c?auto=format&fit=crop&w=1400&q=85',
      'https://images.unsplash.com/photo-1520250497591-112f2f40a3f4?auto=format&fit=crop&w=1400&q=85',
      'https://images.unsplash.com/photo-1542314831-068cd1dbfeeb?auto=format&fit=crop&w=1400&q=85'
    ],
    'Sample flexible policy: request cancellation terms from the property before booking.', true, true
  ),
  (
    'Harborlight Cebu Hotel', 'harborlight-cebu',
    'Sample Cebu City hotel listing for travelers exploring the city and nearby Mactan.',
    'Central Visayas', 'Cebu', 'Cebu City', 'Cebu Business Park, Luz',
    10.3170, 123.9050, 4.4, 'Hotel',
    '["Free Wi-Fi","Backup Generator","Swimming Pool","Free Breakfast","Air Conditioning","Free Parking"]'::jsonb,
    array[
      'https://images.unsplash.com/photo-1566073771259-6a8506099945?auto=format&fit=crop&w=1400&q=85',
      'https://images.unsplash.com/photo-1564501049412-61c2a3083791?auto=format&fit=crop&w=1400&q=85',
      'https://images.unsplash.com/photo-1578683010236-d716f9a3f461?auto=format&fit=crop&w=1400&q=85',
      'https://images.unsplash.com/photo-1571896349842-33c89424de2d?auto=format&fit=crop&w=1400&q=85',
      'https://images.unsplash.com/photo-1582719508461-905c673771fd?auto=format&fit=crop&w=1400&q=85'
    ],
    'Sample flexible policy: request cancellation terms from the property before booking.', true, true
  ),
  (
    'Pine & Hearth Inn', 'pine-hearth-baguio',
    'Sample Baguio boutique inn listing with cool-weather rooms and a shared lounge.',
    'Cordillera Administrative Region', 'Benguet', 'Baguio City', 'Camp John Hay',
    16.4023, 120.6091, 4.7, 'Boutique Inn',
    '["Free Wi-Fi","Backup Generator","Free Breakfast","Pet-Friendly","Free Parking"]'::jsonb,
    array[
      'https://images.unsplash.com/photo-1449158743715-0a90ebb6d2d8?auto=format&fit=crop&w=1400&q=85',
      'https://images.unsplash.com/photo-1449158743715-0a90ebb6d2d8?auto=format&fit=crop&w=1400&q=85',
      'https://images.unsplash.com/photo-1510798831971-661eb04b3739?auto=format&fit=crop&w=1400&q=85',
      'https://images.unsplash.com/photo-1445019980597-93fa8acb246c?auto=format&fit=crop&w=1400&q=85',
      'https://images.unsplash.com/photo-1470770841072-f978cf4d019e?auto=format&fit=crop&w=1400&q=85'
    ],
    'Sample flexible policy: request cancellation terms from the property before booking.', true, true
  ),
  (
    'Taalview Garden Resort', 'taalview-garden-tagaytay',
    'Sample Tagaytay resort listing with garden grounds and a view toward Taal Lake.',
    'CALABARZON', 'Cavite', 'Tagaytay', 'Barangay Sungay East',
    14.1153, 120.9621, 4.5, 'Beach Resort',
    '["Free Wi-Fi","Swimming Pool","Free Breakfast","Air Conditioning","Free Parking"]'::jsonb,
    array[
      'https://images.unsplash.com/photo-1571896349842-33c89424de2d?auto=format&fit=crop&w=1400&q=85',
      'https://images.unsplash.com/photo-1564013799919-ab600027ffc6?auto=format&fit=crop&w=1400&q=85',
      'https://images.unsplash.com/photo-1576013551627-0cc20b96c2a7?auto=format&fit=crop&w=1400&q=85',
      'https://images.unsplash.com/photo-1520250497591-112f2f40a3f4?auto=format&fit=crop&w=1400&q=85',
      'https://images.unsplash.com/photo-1578774204375-826dc5d996ed?auto=format&fit=crop&w=1400&q=85'
    ],
    'Sample flexible policy: request cancellation terms from the property before booking.', true, true
  ),
  (
    'Makati Citystay Suites', 'makati-citystay',
    'Sample Makati serviced-suite listing close to transit, dining, and business districts.',
    'National Capital Region', 'Metro Manila', 'Makati City', 'Barangay San Lorenzo',
    14.5547, 121.0244, 4.3, 'Staycation Condo',
    '["Free Wi-Fi","Backup Generator","Swimming Pool","Air Conditioning","Free Parking"]'::jsonb,
    array[
      'https://images.unsplash.com/photo-1522708323590-d24dbb6b0267?auto=format&fit=crop&w=1400&q=85',
      'https://images.unsplash.com/photo-1564013799919-ab600027ffc6?auto=format&fit=crop&w=1400&q=85',
      'https://images.unsplash.com/photo-1578683010236-d716f9a3f461?auto=format&fit=crop&w=1400&q=85',
      'https://images.unsplash.com/photo-1611892440504-42a792e24d32?auto=format&fit=crop&w=1400&q=85',
      'https://images.unsplash.com/photo-1564501049412-61c2a3083791?auto=format&fit=crop&w=1400&q=85'
    ],
    'Sample flexible policy: request cancellation terms from the property before booking.', true, true
  ),
  (
    'Cloudline Siargao Villas', 'cloudline-siargao',
    'Sample Siargao villa listing for island days, shared meals, and an easy ride to General Luna.',
    'Caraga', 'Surigao del Norte', 'General Luna', 'Barangay Catangnan',
    9.7802, 126.1583, 4.8, 'Private Villa / Kubo',
    '["Free Wi-Fi","Backup Generator","Beachfront","Air Conditioning","Pet-Friendly"]'::jsonb,
    array[
      'https://images.unsplash.com/photo-1530789253388-582c481c54b0?auto=format&fit=crop&w=1400&q=85',
      'https://images.unsplash.com/photo-1533104816931-20fa691ff6ca?auto=format&fit=crop&w=1400&q=85',
      'https://images.unsplash.com/photo-1500375592092-40eb2168fd21?auto=format&fit=crop&w=1400&q=85',
      'https://images.unsplash.com/photo-1540541338287-41700207dee6?auto=format&fit=crop&w=1400&q=85',
      'https://images.unsplash.com/photo-1571896349842-33c89424de2d?auto=format&fit=crop&w=1400&q=85'
    ],
    'Sample flexible policy: request cancellation terms from the property before booking.', true, true
  ),
  (
    'Quezon Coastline Hotel', 'quezon-coastline-lucena',
    'Sample Lucena hotel listing for travelers visiting Quezon Province and nearby coastal towns.',
    'CALABARZON', 'Quezon', 'Lucena City', 'Barangay Isabang',
    13.9411, 121.6236, 4.2, 'Hotel',
    '["Free Wi-Fi","Backup Generator","Swimming Pool","Free Breakfast","Air Conditioning","Free Parking"]'::jsonb,
    array[
      'https://images.unsplash.com/photo-1566073771259-6a8506099945?auto=format&fit=crop&w=1400&q=85',
      'https://images.unsplash.com/photo-1564501049412-61c2a3083791?auto=format&fit=crop&w=1400&q=85',
      'https://images.unsplash.com/photo-1578683010236-d716f9a3f461?auto=format&fit=crop&w=1400&q=85',
      'https://images.unsplash.com/photo-1571896349842-33c89424de2d?auto=format&fit=crop&w=1400&q=85',
      'https://images.unsplash.com/photo-1582719508461-905c673771fd?auto=format&fit=crop&w=1400&q=85'
    ],
    'Sample flexible policy: request cancellation terms from the property before booking.', true, true
  )
on conflict (slug) do nothing;

insert into public.rooms (
  property_id, name, description, price_per_night_php, max_adults, max_children,
  total_inventory, bed_type, amenities, images
)
select p.id, seed.name, seed.description, seed.price, seed.adults, seed.children,
       seed.inventory, seed.bed_type, seed.amenities::jsonb, p.images
from (values
  ('amihan-sands-boracay','Island Standard Room','Sample room, one double bed.',4250,2,1,8,'Double bed','["Air Conditioning","Free Wi-Fi"]'),
  ('amihan-sands-boracay','Sea View Deluxe','Sample room with balcony and sea-facing view.',6900,2,2,4,'King bed','["Air Conditioning","Free Wi-Fi","Balcony"]'),
  ('luntian-cove-el-nido','Garden Standard','Sample garden-side room with breakfast option.',3800,2,1,6,'Double bed','["Air Conditioning","Free Wi-Fi"]'),
  ('luntian-cove-el-nido','Cove View Suite','Sample suite with a private sitting area.',7200,2,2,3,'King bed','["Air Conditioning","Free Wi-Fi","Breakfast"]'),
  ('harborlight-cebu','City Standard Room','Sample city hotel room with work desk.',3200,2,1,10,'Double bed','["Air Conditioning","Free Wi-Fi","Work desk"]'),
  ('harborlight-cebu','Harbor Deluxe','Sample larger room with breakfast option.',5600,2,2,5,'Queen bed','["Air Conditioning","Free Wi-Fi","Breakfast"]'),
  ('pine-hearth-baguio','Pine Standard Room','Sample cool-weather room with garden access.',2900,2,1,7,'Double bed','["Free Wi-Fi","Heating"]'),
  ('pine-hearth-baguio','Hearth Family Room','Sample family room with two beds.',5200,4,2,3,'Two double beds','["Free Wi-Fi","Heating","Breakfast"]'),
  ('taalview-garden-tagaytay','Garden Standard Room','Sample garden-side room for a weekend stay.',3500,2,1,8,'Double bed','["Air Conditioning","Free Wi-Fi"]'),
  ('taalview-garden-tagaytay','Taal View Suite','Sample suite with a view toward Taal Lake.',6500,2,2,4,'King bed','["Air Conditioning","Free Wi-Fi","Balcony"]'),
  ('makati-citystay','City Studio','Sample furnished studio for short city stays.',3900,2,1,12,'Queen bed','["Air Conditioning","Free Wi-Fi","Kitchenette"]'),
  ('makati-citystay','One-Bedroom Suite','Sample suite with a separate living area.',6800,2,2,6,'King bed','["Air Conditioning","Free Wi-Fi","Kitchenette"]'),
  ('cloudline-siargao','Island Kubo','Sample native-inspired room near the coast.',3600,2,1,6,'Double bed','["Air Conditioning","Free Wi-Fi"]'),
  ('cloudline-siargao','Surfside Villa','Sample private villa with a shaded porch.',7900,4,2,3,'King bed','["Air Conditioning","Free Wi-Fi","Porch"]'),
  ('quezon-coastline-lucena','Lucena Standard Room','Sample city hotel room with air conditioning.',2400,2,1,10,'Double bed','["Air Conditioning","Free Wi-Fi"]'),
  ('quezon-coastline-lucena','Family Suite','Sample family suite with breakfast option.',4600,4,2,4,'Two double beds','["Air Conditioning","Free Wi-Fi","Breakfast"]')
) as seed(slug, name, description, price, adults, children, inventory, bed_type, amenities)
join public.properties p on p.slug = seed.slug
on conflict (property_id, name) do nothing;

update public.rooms r
set original_price_php = 5000
from public.properties p
where r.property_id = p.id
  and p.slug = 'amihan-sands-boracay'
  and r.name = 'Island Standard Room'
  and r.original_price_php is null;

-- These unverified sample reviews remain unpublished until replaced by real,
-- consented guest reviews that are tied to completed reservations.
insert into public.reviews (
  property_id, reviewer_name, rating, cleanliness_score, location_score,
  value_score, service_score, comment, is_verified, is_published
)
select p.id, 'Sample guest', seed.rating, seed.cleanliness, seed.location,
       seed.value, seed.service, seed.comment, false, false
from (values
  ('amihan-sands-boracay',4.6,4.7,4.8,4.2,4.6,'Sample review placeholder. Replace with a verified guest review before publishing.'),
  ('luntian-cove-el-nido',4.7,4.8,4.6,4.4,4.7,'Sample review placeholder. Replace with a verified guest review before publishing.'),
  ('harborlight-cebu',4.4,4.5,4.4,4.5,4.3,'Sample review placeholder. Replace with a verified guest review before publishing.'),
  ('pine-hearth-baguio',4.8,4.9,4.7,4.6,4.8,'Sample review placeholder. Replace with a verified guest review before publishing.'),
  ('taalview-garden-tagaytay',4.5,4.6,4.7,4.4,4.5,'Sample review placeholder. Replace with a verified guest review before publishing.'),
  ('makati-citystay',4.3,4.4,4.5,4.2,4.3,'Sample review placeholder. Replace with a verified guest review before publishing.'),
  ('cloudline-siargao',4.8,4.7,4.9,4.6,4.8,'Sample review placeholder. Replace with a verified guest review before publishing.'),
  ('quezon-coastline-lucena',4.2,4.3,4.2,4.4,4.1,'Sample review placeholder. Replace with a verified guest review before publishing.')
) as seed(slug, rating, cleanliness, location, value, service, comment)
join public.properties p on p.slug = seed.slug
on conflict (property_id, reviewer_name, comment) do nothing;

do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime')
    and not exists (
      select 1 from pg_publication_tables
      where pubname = 'supabase_realtime'
        and schemaname = 'public'
        and tablename = 'rooms'
    ) then
    execute 'alter publication supabase_realtime add table public.rooms';
  end if;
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
