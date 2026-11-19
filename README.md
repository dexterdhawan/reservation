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
