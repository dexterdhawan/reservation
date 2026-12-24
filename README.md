# TableTime — Choudhary Sweet's & Fast Food Reservations

Online table reservation, arrival Token No. verification, and bulk order / full hotel booking platform for **Choudhary Sweet's & Fast Food** (Pandol Road, Mandher, Baijnath, Himachal Pradesh 176125).

Powered by HTML, CSS, vanilla ES modules, **Firebase Authentication** (Google Sign-In & Email/Password), **Cloud Firestore**, and the **Google Maps Embed API**.

## What the website includes

- **Authentication**: Continue with Google (enabled out of the box) plus optional Email/Password sign-in with email verification
- **Role-based access**: Customers see and manage only their own reservations; `vivekdhawan063@gmail.com` (once verified) and Firestore `role: 'admin'` accounts access the administrator view
- **Smart table allocation**: Automatic table number assignment with exact reserved time window (`start–end`) and conflict detection
- **Arrival Token No.**: Unique booking token generated on confirmation with a public zero-PII Token No. lookup
- **₹200 advance payment tracking**: Records demo payment method and transaction reference ID (adjusted in the final bill)
- **Bulk Order & Full Hotel Booking**: Dedicated page (`#bulk-booking`) with live cost estimator and enquiry tracking
- **About, Map & Legal pages**: Restaurant purpose, full address, contact details, interactive Google Map (`#about`), Terms & Conditions (`#terms`), Privacy Policy (`#privacy`), and a 4-column footer

## Build & Deployment

- **Development (AI Studio)**: `npm start` runs `server.js` (Express) on port `3000`.
- **Static production build (Vercel)**: `npm run build` outputs the deployable static site into `dist/` (configured in `vercel.json`).
- **Environment variables**: See `.env.example` for optional `VITE_GOOGLE_MAPS_API_KEY`. Firebase client config lives in `firebase-applet-config.json`.
- **Security rules**: Hardened Firestore rules are stored in `firestore.rules`. Review them and enable **Email/Password** in **Firebase Console → Authentication → Sign-in method** if you want email/password login alongside Google Sign-In.

## Tests & Checks

- `npm test` — Runs unit tests for booking logic (`node:test`)
- `npm run lint` — Syntax-checks JS modules (`node --check`)
