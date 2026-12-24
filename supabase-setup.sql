-- TableTime × Choudhary Sweets (Baijnath, HP) Supabase Setup SQL
-- Run this in your Supabase SQL Editor if setting up a fresh project or upgrading tables.

create table if not exists public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  full_name text not null default 'Customer',
  role text not null default 'customer' check (role in ('customer', 'admin')),
  created_at timestamptz not null default now()
);

create table if not exists public.reservations (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  customer_name text not null,
  contact_phone text not null,
  reservation_date date not null,
  reservation_time text not null,
  duration_minutes integer not null default 90,
  time_range text,
  table_number text,
  token_no text unique,
  guest_count integer not null check (guest_count between 1 and 7),
  seating_preference text not null default 'Any available table',
  special_request text,
  advance_amount integer not null default 200,
  payment_status text not null default 'paid' check (payment_status in ('pending', 'paid', 'refunded')),
  payment_method text not null default 'UPI',
  payment_reference text,
  paid_at timestamptz not null default now(),
  status text not null default 'pending' check (status in ('pending', 'confirmed', 'cancelled')),
  created_at timestamptz not null default now()
);

create table if not exists public.bulk_bookings (
  id uuid primary key default gen_random_uuid(),
  user_id uuid references auth.users (id) on delete set null,
  enquiry_token text unique not null,
  booking_type text not null check (booking_type in ('bulk_order', 'full_hotel')),
  contact_name text not null,
  contact_phone text not null,
  contact_email text,
  event_date date not null,
  event_time_range text not null,
  package_id text not null,
  quantity integer not null check (quantity >= 1),
  estimated_total integer not null,
  suggested_advance integer not null,
  notes text,
  status text not null default 'pending' check (status in ('pending', 'reviewed', 'confirmed', 'cancelled')),
  created_at timestamptz not null default now()
);

-- Safe migrations if reservations already existed:
alter table public.reservations add column if not exists duration_minutes integer not null default 90;
alter table public.reservations add column if not exists time_range text;
alter table public.reservations add column if not exists table_number text;
alter table public.reservations add column if not exists token_no text;
alter table public.reservations add column if not exists advance_amount integer not null default 200;
alter table public.reservations add column if not exists payment_status text not null default 'paid';
alter table public.reservations add column if not exists payment_method text not null default 'UPI';
alter table public.reservations add column if not exists payment_reference text;
alter table public.reservations add column if not exists paid_at timestamptz not null default now();

-- Enable RLS
alter table public.profiles enable row level security;
alter table public.reservations enable row level security;
alter table public.bulk_bookings enable row level security;

-- Auto-create customer profile on signup
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  insert into public.profiles (id, full_name, role)
  values (new.id, coalesce(new.raw_user_meta_data->>'full_name', 'Customer'), 'customer')
  on conflict (id) do nothing;
  return new;
end;
$$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

-- Policies
drop policy if exists "Users read own profile" on public.profiles;
create policy "Users read own profile"
  on public.profiles for select
  using (auth.uid() = id);

drop policy if exists "Users insert own reservation" on public.reservations;
create policy "Users insert own reservation"
  on public.reservations for insert
  with check (auth.uid() = user_id);

drop policy if exists "Customers view own reservations or admins view all" on public.reservations;
create policy "Customers view own reservations or admins view all"
  on public.reservations for select
  using (
    auth.uid() = user_id
    or exists (select 1 from public.profiles p where p.id = auth.uid() and p.role = 'admin')
  );

drop policy if exists "Admins update reservation status" on public.reservations;
create policy "Admins update reservation status"
  on public.reservations for update
  using (exists (select 1 from public.profiles p where p.id = auth.uid() and p.role = 'admin'));

drop policy if exists "Anyone authenticated or guest submits bulk booking" on public.bulk_bookings;
create policy "Anyone authenticated or guest submits bulk booking"
  on public.bulk_bookings for insert
  with check (true);

drop policy if exists "Users view own bulk bookings or admins view all" on public.bulk_bookings;
create policy "Users view own bulk bookings or admins view all"
  on public.bulk_bookings for select
  using (
    (auth.uid() is not null and auth.uid() = user_id)
    or exists (select 1 from public.profiles p where p.id = auth.uid() and p.role = 'admin')
  );
