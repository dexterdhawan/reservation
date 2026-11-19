-- Run this once in Supabase Dashboard → SQL Editor for a new TableTime project.
-- Passwords are managed by Supabase Auth and are never stored in this table.

create schema if not exists private;
revoke all on schema private from public, anon, authenticated;
grant usage on schema private to authenticated;

create table if not exists public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  full_name text not null default '',
  role text not null default 'customer' check (role in ('customer', 'admin')),
  created_at timestamptz not null default now()
);

create table if not exists public.reservations (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  customer_name text not null check (char_length(customer_name) between 1 and 100),
  contact_phone text not null check (char_length(contact_phone) between 3 and 30),
  reservation_date date not null check (reservation_date >= current_date),
  reservation_time text not null check (reservation_time in ('12:00 PM','1:00 PM','2:00 PM','6:30 PM','7:30 PM','8:30 PM','9:30 PM')),
  guest_count smallint not null check (guest_count between 1 and 7),
  seating_preference text not null check (seating_preference in ('Any available table','Indoor seating','Outdoor seating','Window table')),
  special_request text check (special_request is null or char_length(special_request) <= 500),
  status text not null default 'pending' check (status in ('pending','confirmed','cancelled')),
  created_at timestamptz not null default now()
);

create index if not exists reservations_user_created_idx
  on public.reservations (user_id, created_at desc);
create index if not exists reservations_created_idx
  on public.reservations (created_at desc);

create or replace function private.is_admin()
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
revoke all on function private.is_admin() from public, anon;
grant execute on function private.is_admin() to authenticated;

create or replace function private.create_profile_for_new_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.profiles (id, full_name)
  values (new.id, coalesce(new.raw_user_meta_data ->> 'full_name', ''))
  on conflict (id) do nothing;
  return new;
end;
$$;

drop trigger if exists on_auth_user_created_tabletime on auth.users;
create trigger on_auth_user_created_tabletime
  after insert on auth.users
  for each row execute function private.create_profile_for_new_user();

alter table public.profiles enable row level security;
alter table public.reservations enable row level security;

revoke all on public.profiles from anon, authenticated;
revoke all on public.reservations from anon, authenticated;
grant select on public.profiles to authenticated;
grant select, insert on public.reservations to authenticated;
grant update (status) on public.reservations to authenticated;

drop policy if exists "Profile visible to owner or admin" on public.profiles;
create policy "Profile visible to owner or admin"
  on public.profiles for select to authenticated
  using (id = (select auth.uid()) or (select private.is_admin()));

drop policy if exists "Customer sees own reservations and admin sees all" on public.reservations;
create policy "Customer sees own reservations and admin sees all"
  on public.reservations for select to authenticated
  using (user_id = (select auth.uid()) or (select private.is_admin()));

drop policy if exists "Customer creates own reservation" on public.reservations;
create policy "Customer creates own reservation"
  on public.reservations for insert to authenticated
  with check (user_id = (select auth.uid()) and status = 'pending');

drop policy if exists "Admin updates reservation status" on public.reservations;
create policy "Admin updates reservation status"
  on public.reservations for update to authenticated
  using ((select private.is_admin()))
  with check ((select private.is_admin()));

-- Important: sign up your intended administrator account first, then replace
-- the email below and run this statement in the SQL Editor. Do not expose SQL
-- dashboard credentials or a service_role key in the website.
-- update public.profiles
-- set role = 'admin'
-- where id = (select id from auth.users where email = 'admin@example.com');
