# TableTime Restaurant Reservation System

This version supports customer accounts, sign-in and sign-out, database-backed reservation requests, and a separate administrator view. It uses HTML, CSS and JavaScript in the browser, Supabase for authentication and the PostgreSQL database, and can be hosted as a static website.

## What the website includes

- Customer registration with full name, email and password
- Email/password sign-in and sign-out
- Customer role by default; only an administrator can see all reservations
- Customer reservation requests with date, time, guest count, seating choice and optional request
- Reservation states: pending, confirmed and cancelled
- Admin view of all requests, customer phone numbers and status controls
- Row Level Security policies so customers see only their own reservations and cannot grant themselves admin access

## Free setup

The application files are ready, but the connected site needs your own Supabase project credentials. Supabase's free tier currently includes Auth and a Postgres database with usage limits. Free projects may pause after a week of low activity, so this is suitable for a school project/demo, not a service that must stay available for customers at all times. See [Supabase pricing](https://supabase.com/pricing) and [free project pausing](https://supabase.com/docs/guides/platform/free-project-pausing).

### 1. Create the database and login service

1. Create a free project at [supabase.com](https://supabase.com/).
2. Open **SQL Editor** in that project.
3. Open `supabase-setup.sql` from this project, copy all its SQL into the editor and run it.
4. In Supabase **Authentication → URL Configuration**, add your local address `http://localhost:8000` to the allowed redirect URLs.
5. In **Project Settings → API**, copy the Project URL and the public anon/publishable key.
6. Put those values in `config.js`:

```js
window.TABLETIME_CONFIG = {
  supabaseUrl: 'https://YOUR_PROJECT_ID.supabase.co',
  supabaseAnonKey: 'YOUR_PUBLIC_ANON_OR_PUBLISHABLE_KEY'
};
```

The anon/publishable key is intended for a browser app when Row Level Security is enabled. Never use or publish the `service_role` key. The SQL creates default customer accounts, protects role data, and applies database policies to reservation rows.

### 2. Create an administrator account

1. Start the website and create an account using the email you want to use as the administrator.
2. If email confirmation is enabled, confirm that account using the email received.
3. Open Supabase **SQL Editor** and run this query after replacing the email with that account's exact email:

```sql
update public.profiles
set role = 'admin'
where id = (select id from auth.users where email = 'your-admin-email@example.com');
```

4. Sign out of the site and sign back in. The account should show the Administrator badge and the **All reservations** panel.

Only assign the admin role through the Supabase SQL Editor. There is no public admin registration form, and normal users cannot change their own role.

### 3. Run it on your computer

From this project folder, open a terminal in `outputs/restaurant-table-reservation` and run:

```bash
python3 -m http.server 8000
```

Then open `http://localhost:8000` in your browser. Keep that terminal open while using the site. Using a local web server avoids browser restrictions that can affect authentication redirects when opening the HTML file directly.

### 4. Host it free for a class demo

For a free personal/non-commercial project demo, you can upload this folder to a GitHub repository and import it into Vercel as a static site. Vercel Hobby is limited to personal/non-commercial use; check its current terms before using it for a real restaurant. Add your deployed URL to the Supabase allowed redirect URLs as well. See [Vercel Hobby plan](https://vercel.com/docs/plans/hobby).

For deployment, make sure `config.js` contains only the Project URL and public anon/publishable key. The database role checks and data access rules are in `supabase-setup.sql`, not in a hidden frontend password.

## Password and admin security

Passwords are handled by Supabase Auth; this project does not store raw passwords. The browser contains only the public anon/publishable key. Admin status is stored in the protected `profiles` table and checked again by database Row Level Security. A hidden admin button alone would not secure a website, so these database policies are essential.

## Important project boundary

The app records a customer's request and lets an admin update its status. It does not calculate real table availability, prevent two requests for the same time, send email/SMS notifications, take payments, or replace a restaurant's operating system. The status `pending` means the restaurant has not yet reviewed the request.
