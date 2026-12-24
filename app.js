import {
  ADVANCE_AMOUNT_INR,
  RESTAURANT_INFO,
  assignTable,
  computeTimeRange,
  estimateBulkOrderTotal,
  generateToken,
  validateAdvancePayment
} from './lib/bookingLogic.js';
import { MENU_CATEGORIES, filterMenuItems } from './lib/menuData.js';
import {
  OperationType,
  collection,
  createUserWithEmailAndPassword,
  doc,
  getDoc,
  getDocs,
  handleFirestoreError,
  initFirebase,
  limit,
  onAuthStateChanged,
  query,
  sendEmailVerification,
  serverTimestamp,
  setDoc,
  signInWithEmailAndPassword,
  signInWithPopup,
  signOut,
  updateProfile,
  where,
  writeBatch
} from './lib/firebase.js';

// Two-tier Google Maps quota & auth failure listener
window.gm_authFailure = () => {
  window.dispatchEvent(new CustomEvent('gmp-quota-exceeded'));
};
const _origConsoleError = console.error;
console.error = (...args) => {
  _origConsoleError.apply(console, args);
  const msg = args.map((a) => String(a)).join(' ');
  if (msg.includes('OverQuotaMapError') || msg.includes('QuotaExceededError')) {
    window.dispatchEvent(new CustomEvent('gmp-quota-exceeded'));
  }
};
window.addEventListener('gmp-quota-exceeded', () => {
  const banner = document.querySelector('#gmpQuotaBanner');
  if (banner) banner.hidden = false;
});

const ADMIN_EMAIL = 'vivekdhawan063@gmail.com';
const config = window.TABLETIME_CONFIG || {};

const $ = (selector) => document.querySelector(selector);
const $$ = (selector) => Array.from(document.querySelectorAll(selector));

const state = {
  auth: null,
  db: null,
  googleProvider: null,
  firebaseReady: false,
  currentUser: null,
  currentProfile: null,
  reservations: [],
  bulkBookings: [],
  lookupToken: '',
  modalToken: '',
  activeMenuCategory: 'all',
  messageTimer: null
};

function isUserAdmin() {
  if (!state.currentUser || !state.currentUser.emailVerified) return false;
  return (
    String(state.currentUser.email || '').toLowerCase() === ADMIN_EMAIL ||
    state.currentProfile?.role === 'admin'
  );
}

function localDateString() {
  const today = new Date();
  const month = String(today.getMonth() + 1).padStart(2, '0');
  const day = String(today.getDate()).padStart(2, '0');
  return `${today.getFullYear()}-${month}-${day}`;
}

function displayDate(value) {
  if (!value) return '';
  const date = new Date(`${value}T00:00:00`);
  if (Number.isNaN(date.getTime())) return value;
  return new Intl.DateTimeFormat(undefined, { dateStyle: 'medium' }).format(date);
}

function toMillis(ts) {
  if (!ts) return 0;
  if (typeof ts.toMillis === 'function') return ts.toMillis();
  if (typeof ts.seconds === 'number') return ts.seconds * 1000;
  const d = new Date(ts);
  return Number.isNaN(d.getTime()) ? 0 : d.getTime();
}

function displayTimestamp(value) {
  if (!value) return '';
  const ms = toMillis(value);
  if (!ms) return '';
  return new Intl.DateTimeFormat(undefined, {
    dateStyle: 'medium',
    timeStyle: 'short'
  }).format(new Date(ms));
}

function formatINR(value) {
  return `₹${Number(value || 0).toLocaleString('en-IN')}`;
}

function showMessage(text, type = 'info') {
  const message = $('#appMessage');
  clearTimeout(state.messageTimer);
  message.textContent = text;
  message.className = `app-message ${type}`;
  message.hidden = false;
  state.messageTimer = setTimeout(() => {
    message.hidden = true;
  }, 7500);
}

function friendlyAuthError(error) {
  const code = error?.code || '';
  if (code === 'auth/popup-closed-by-user') return 'Sign-in popup was closed before completing.';
  if (code === 'auth/popup-blocked') return 'Sign-in popup was blocked by your browser. Please allow popups and try again.';
  if (code === 'auth/operation-not-allowed') {
    return 'Email/Password sign-in is not enabled yet in Firebase Console. Use "Continue with Google" above, or enable Email/Password under Firebase Console → Authentication → Sign-in method.';
  }
  if (code === 'auth/invalid-credential' || code === 'auth/wrong-password' || code === 'auth/user-not-found') {
    return 'Invalid email or password. If you are new, click Create account or use Continue with Google.';
  }
  if (code === 'auth/email-already-in-use') return 'An account with this email already exists. Please sign in.';
  if (code === 'auth/weak-password') return 'Password must be at least 6 characters.';
  if (code === 'auth/invalid-email') return 'Please enter a valid email address.';
  if (code === 'auth/too-many-requests') return 'Too many attempts. Please wait a moment and try again.';
  return error?.message || 'Authentication failed. Please try again.';
}

// ---------- Multi-page Hash Router ----------
const VIEW_HASHES = {
  home: ['home', 'reserve', 'reservations', 'account', ''],
  menu: ['menu'],
  'bulk-booking': ['bulk-booking'],
  about: ['about'],
  terms: ['terms'],
  privacy: ['privacy']
};

function resolveView(hash) {
  const clean = String(hash || '').replace(/^#/, '');
  for (const [view, hashes] of Object.entries(VIEW_HASHES)) {
    if (hashes.includes(clean)) return { view, anchor: clean };
  }
  return { view: 'home', anchor: '' };
}

function applyRoute() {
  const { view, anchor } = resolveView(window.location.hash);
  for (const el of $$('[data-view]')) {
    el.hidden = el.dataset.view !== view;
  }
  for (const link of $$('header nav a[data-nav]')) {
    const key = link.dataset.nav;
    const isActive =
      (view === 'home' && anchor === 'reservations' && key === 'bookings') ||
      (view === 'home' && anchor === 'account' && key === 'account') ||
      (view === 'home' && (!anchor || anchor === 'home' || anchor === 'reserve') && key === 'home') ||
      (view !== 'home' && view === key);
    if (isActive) link.setAttribute('aria-current', 'page');
    else link.removeAttribute('aria-current');
  }
  if (view === 'menu') renderMenu();
  if (view === 'about') renderMap();
  if (view === 'bulk-booking') renderBulkList();

  if (view === 'home' && anchor && anchor !== 'home') {
    const target = document.getElementById(anchor);
    if (target) {
      requestAnimationFrame(() => target.scrollIntoView({ behavior: 'smooth' }));
    }
  } else {
    window.scrollTo({ top: 0, behavior: 'auto' });
  }
}

// ---------- Google Maps Embed ----------
let mapRendered = false;
function renderMap() {
  if (mapRendered) return;
  const container = $('#mapContainer');
  if (!container) return;
  container.replaceChildren();
  const apiKey = String(config.googleMapsApiKey || '').trim();

  if (apiKey) {
    const iframe = document.createElement('iframe');
    iframe.className = 'map-iframe';
    iframe.title = `${RESTAURANT_INFO.fullName}, Baijnath, Himachal Pradesh`;
    iframe.loading = 'lazy';
    iframe.allowFullscreen = true;
    iframe.referrerPolicy = 'strict-origin-when-cross-origin';
    const params = new URLSearchParams({
      key: apiKey,
      q: RESTAURANT_INFO.mapsQuery
    });
    iframe.src = `https://www.google.com/maps/embed/v1/place?${params.toString()}`;
    container.append(iframe);
  } else {
    const fallback = document.createElement('div');
    fallback.className = 'map-fallback';
    const eyebrow = document.createElement('p');
    eyebrow.className = 'eyebrow';
    eyebrow.textContent = 'Google Maps Location';
    const title = document.createElement('h3');
    title.textContent = RESTAURANT_INFO.fullName;
    const addr = document.createElement('p');
    addr.textContent = `${RESTAURANT_INFO.addressLine1}, ${RESTAURANT_INFO.addressLine2} (${RESTAURANT_INFO.landmark})`;
    const link = document.createElement('a');
    link.className = 'button';
    link.href = RESTAURANT_INFO.mapsUrl;
    link.target = '_blank';
    link.rel = 'noopener noreferrer';
    link.textContent = 'Open in Google Maps';
    fallback.append(eyebrow, title, addr, link);
    container.append(fallback);
  }
  mapRendered = true;
}

// ---------- UI Role & Session ----------
function setRoleLayout() {
  const admin = isUserAdmin();
  $('#accountHeading').textContent = admin
    ? 'Administrator account'
    : state.currentUser
      ? 'Your TableTime account'
      : 'Sign in or create an account';
  $('#accountIntro').textContent = admin
    ? 'Review every table reservation, arrival Token No., ₹200 advance payment reference, bulk enquiries, and update booking statuses.'
    : 'Sign in with Google or email to reserve a table, save your Token No. and ₹200 advance receipts, and manage bookings in one place.';
  $('#roleBadge').textContent = admin ? 'Administrator' : 'Customer';
  $('#bookingsHeading').textContent = admin ? 'All reservations' : 'My bookings';
  $('#bookingsEyebrow').textContent = admin ? 'Administrator panel' : 'Reservation history';
}

async function ensureUserProfile(user) {
  if (!state.db || !user || !user.emailVerified) {
    return {
      fullName: user?.displayName || 'Customer',
      email: user?.email || '',
      role: String(user?.email || '').toLowerCase() === ADMIN_EMAIL && user?.emailVerified ? 'admin' : 'customer'
    };
  }
  const path = `users/${user.uid}`;
  const userRef = doc(state.db, 'users', user.uid);
  try {
    const snap = await getDoc(userRef);
    if (snap.exists()) return snap.data();

    const profile = {
      fullName: String(user.displayName || user.email?.split('@')[0] || 'Customer').trim().slice(0, 100),
      email: String(user.email || '').trim().slice(0, 200),
      role: 'customer',
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp()
    };
    await setDoc(userRef, profile);
    return {
      ...profile,
      role: String(user.email || '').toLowerCase() === ADMIN_EMAIL ? 'admin' : 'customer'
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

async function applySession(user) {
  state.currentUser = user || null;
  state.currentProfile = null;
  const signedIn = Boolean(user);
  const verified = Boolean(user?.emailVerified);

  $('#signedOutPanel').hidden = signedIn;
  $('#signedInPanel').hidden = !signedIn;
  $('#logoutButton').hidden = !signedIn;
  $('#accountNav').hidden = signedIn;
  $('#verifyBanner').hidden = !(signedIn && !verified);
  $('#signinPrompt').hidden = verified;
  $('#reservationForm').hidden = !verified;
  $('#refreshBookings').hidden = !verified;

  if (!signedIn) {
    $('#signedInName').textContent = '';
    $('#signedInEmail').textContent = '';
    $('#signinPrompt').textContent =
      'Please sign in above before requesting a table reservation.';
    state.reservations = [];
    state.bulkBookings = [];
    setRoleLayout();
    renderBookings();
    renderBulkList();
    return;
  }

  $('#signedInName').textContent = user.displayName || user.email?.split('@')[0] || 'Customer';
  $('#signedInEmail').textContent = user.email || '';

  if (!verified) {
    $('#signinPrompt').textContent =
      'Verify your email address using the link sent to your inbox (or sign in with Google) to reserve a table.';
    state.reservations = [];
    state.bulkBookings = [];
    setRoleLayout();
    renderBookings();
    return;
  }

  try {
    state.currentProfile = await ensureUserProfile(user);
  } catch {
    state.currentProfile = {
      fullName: user.displayName || 'Customer',
      email: user.email || '',
      role: 'customer'
    };
  }

  const displayName = state.currentProfile?.fullName || user.displayName || 'Customer';
  $('#signedInName').textContent = displayName;
  $('#customerName').value = displayName;
  $('#bulkName').value = $('#bulkName').value || displayName;
  $('#bulkEmail').value = $('#bulkEmail').value || user.email || '';
  setRoleLayout();
  await renderBookings();
  if (resolveView(window.location.hash).view === 'bulk-booking') {
    await renderBulkList();
  }
  updateSlotPreview();
}

// ---------- Firestore Data Fetching ----------
async function fetchReservations() {
  if (!state.db || !state.currentUser?.emailVerified) {
    state.reservations = [];
    return [];
  }
  const path = 'reservations';
  try {
    const q = isUserAdmin()
      ? query(collection(state.db, path), limit(100))
      : query(collection(state.db, path), where('userId', '==', state.currentUser.uid), limit(50));
    const snap = await getDocs(q);
    const items = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
    items.sort((a, b) => toMillis(b.createdAt) - toMillis(a.createdAt));
    state.reservations = items;
    return items;
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

async function fetchBulkBookings() {
  if (!state.db || !state.currentUser?.emailVerified) {
    state.bulkBookings = [];
    return [];
  }
  const path = 'bulkBookings';
  try {
    const q = isUserAdmin()
      ? query(collection(state.db, path), limit(100))
      : query(collection(state.db, path), where('userId', '==', state.currentUser.uid), limit(50));
    const snap = await getDocs(q);
    const items = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
    items.sort((a, b) => toMillis(b.createdAt) - toMillis(a.createdAt));
    state.bulkBookings = items;
    return items;
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

// ---------- Slot Preview ----------
function getFormSlotValues() {
  return {
    date: $('#date').value,
    time: $('#time').value,
    duration: Number($('#duration').value) || 90,
    guests: Number($('#guests').value) || 0,
    preference: $('#preference').value || 'Any available table'
  };
}

function updateSlotPreview() {
  const preview = $('#slotPreview');
  const main = $('#slotPreviewMain');
  const sub = $('#slotPreviewSub');
  if (!preview || !main || !sub) return;

  const { date, time, duration, guests, preference } = getFormSlotValues();
  if (!date || !time || !guests) {
    preview.classList.remove('unavailable');
    main.textContent =
      'Select date, arrival time, and number of guests to preview your table number and reserved time window.';
    sub.textContent =
      'Tables are allocated automatically based on party size, seating preference, and existing bookings.';
    return;
  }

  const normalizedForLogic = state.reservations.map((r) => ({
    reservation_date: r.reservationDate,
    reservation_time: r.reservationTime,
    duration_minutes: r.durationMinutes,
    table_number: r.tableNumber,
    status: r.status
  }));

  const assignment = assignTable(normalizedForLogic, date, time, duration, guests, preference);
  if (!assignment) {
    preview.classList.remove('unavailable');
    main.textContent = 'Select a valid arrival time slot.';
    return;
  }

  if (!assignment.available) {
    preview.classList.add('unavailable');
    main.textContent = `All tables are booked for ${assignment.timeRange} on ${displayDate(date)}.`;
    sub.textContent = 'Please try another arrival time or shorter duration.';
    return;
  }

  preview.classList.remove('unavailable');
  main.textContent = `Table ${assignment.tableNumber} (${assignment.area}) will be yours from ${assignment.timeRange}`;
  sub.textContent = assignment.matchedPreference
    ? `On ${displayDate(date)} · ₹200 advance locks this table & generates your arrival Token No.`
    : `Your chosen preference is full at this slot — Table ${assignment.tableNumber} (${assignment.area}) is available instead.`;
}

// ---------- Render Booking Card ----------
function buildBookingCard(booking, { isAdmin = false, isPublicLookup = false } = {}) {
  const card = document.createElement('article');
  card.className = 'booking';

  const detail = document.createElement('div');
  detail.className = 'booking-details';

  const head = document.createElement('div');
  head.className = 'booking-head';
  const title = document.createElement('h3');
  const guests = Number(booking.guestCount) || 1;
  title.textContent = `${booking.customerName} · ${guests >= 7 ? '7+' : guests} guest${guests === 1 ? '' : 's'}`;
  head.append(title);

  if (booking.tokenNo) {
    const tokenTag = document.createElement('span');
    tokenTag.className = 'token-tag';
    tokenTag.textContent = `Token: ${booking.tokenNo}`;
    head.append(tokenTag);
  }
  detail.append(head);

  const rangeInfo =
    booking.timeRange ||
    computeTimeRange(booking.reservationTime, booking.durationMinutes || 90)?.label ||
    booking.reservationTime;
  const tableStrip = document.createElement('div');
  tableStrip.className = 'table-window-strip';
  tableStrip.textContent = booking.tableNumber
    ? `Table ${booking.tableNumber} · Yours from ${rangeInfo}`
    : `Reserved window: ${rangeInfo}`;
  detail.append(tableStrip);

  const summary = document.createElement('p');
  summary.textContent = `${displayDate(booking.reservationDate)} · ${booking.seatingPreference || 'Any available table'}`;
  detail.append(summary);

  const paymentLine = document.createElement('p');
  paymentLine.className = 'payment-line';
  const advAmount = booking.advanceAmount ?? ADVANCE_AMOUNT_INR;
  const statusLabel =
    booking.paymentStatus === 'paid'
      ? 'Paid'
      : booking.paymentStatus === 'refunded'
        ? 'Refunded'
        : 'Pending';
  if (isPublicLookup) {
    paymentLine.textContent = `₹${advAmount} Advance ${statusLabel}`;
  } else {
    const payMethod = booking.paymentMethod || 'UPI';
    const payRef = booking.paymentReference ? ` · Ref: ${booking.paymentReference}` : '';
    const paidTime = booking.paidAt ? ` · Paid ${displayTimestamp(booking.paidAt)}` : '';
    paymentLine.textContent = `₹${advAmount} Advance ${statusLabel} (${payMethod}${payRef})${paidTime}`;
  }
  detail.append(paymentLine);

  if (isAdmin && booking.contactPhone) {
    const contact = document.createElement('p');
    contact.textContent = `Customer phone: ${booking.contactPhone}`;
    detail.append(contact);
  }
  if (!isPublicLookup && booking.specialRequest) {
    const req = document.createElement('p');
    req.textContent = `Special request: ${booking.specialRequest}`;
    detail.append(req);
  }

  const actions = document.createElement('div');
  actions.className = 'booking-actions';
  if (isAdmin && !isPublicLookup) {
    const status = document.createElement('select');
    status.className = 'status-select';
    status.setAttribute('aria-label', `Update status for ${booking.customerName}'s reservation`);
    for (const value of ['pending', 'confirmed', 'cancelled']) {
      const option = document.createElement('option');
      option.value = value;
      option.textContent = value;
      option.selected = booking.status === value;
      status.append(option);
    }
    status.addEventListener('change', () => updateReservationStatus(booking, status.value, status));
    actions.append(status);
  } else {
    const badge = document.createElement('span');
    badge.className = `badge ${booking.status}`;
    badge.textContent = booking.status;
    actions.append(badge);

    if (
      !isPublicLookup &&
      state.currentUser &&
      booking.userId === state.currentUser.uid &&
      booking.status !== 'cancelled'
    ) {
      const cancelBtn = document.createElement('button');
      cancelBtn.type = 'button';
      cancelBtn.className = 'cancel-btn';
      cancelBtn.textContent = 'Cancel booking';
      cancelBtn.addEventListener('click', () => updateReservationStatus(booking, 'cancelled', cancelBtn));
      actions.append(cancelBtn);
    }
  }

  card.append(detail, actions);
  return card;
}

async function renderBookings() {
  const bookingList = $('#bookingList');
  const emptyState = $('#emptyState');
  bookingList.replaceChildren();

  if (!state.currentUser || !state.currentUser.emailVerified) {
    emptyState.textContent = state.currentUser
      ? 'Verify your email address to view your reservations.'
      : 'Sign in above to view your reservations, or enter a Token No. to verify a booking.';
    emptyState.hidden = false;
    return;
  }

  try {
    await fetchReservations();
  } catch {
    emptyState.textContent = 'Could not load reservations from Firebase. Please try again.';
    emptyState.hidden = false;
    return;
  }

  if (!state.reservations.length) {
    emptyState.textContent = isUserAdmin()
      ? 'There are no reservations yet.'
      : 'No reservations yet. Use the form above to reserve a table with ₹200 advance.';
    emptyState.hidden = false;
    return;
  }

  emptyState.hidden = true;
  const admin = isUserAdmin();
  for (const booking of state.reservations) {
    bookingList.append(buildBookingCard(booking, { isAdmin: admin }));
  }
}

async function lookupToken(rawToken) {
  const box = $('#tokenLookupResult');
  const clearBtn = $('#clearLookupBtn');
  box.replaceChildren();

  const target = String(rawToken || '').trim().toUpperCase();
  state.lookupToken = target;
  if (!target) {
    box.hidden = true;
    clearBtn.hidden = true;
    return;
  }

  clearBtn.hidden = false;
  box.hidden = false;

  if (!/^[A-Z0-9\-]{4,24}$/.test(target)) {
    const empty = document.createElement('div');
    empty.className = 'empty-state';
    empty.textContent = 'Enter a valid Token No. using letters, numbers, and hyphens (e.g. CS-1224-482).';
    box.append(empty);
    return;
  }

  if (!state.db) {
    const empty = document.createElement('div');
    empty.className = 'empty-state';
    empty.textContent = 'Service is still loading. Please try again in a moment.';
    box.append(empty);
    return;
  }

  const loading = document.createElement('div');
  loading.className = 'empty-state';
  loading.textContent = `Checking Token No. ${target}…`;
  box.append(loading);

  try {
    const snap = await getDoc(doc(state.db, 'tokenLookups', target));
    box.replaceChildren();
    if (!snap.exists()) {
      const empty = document.createElement('div');
      empty.className = 'empty-state';
      empty.textContent = `No reservation found for Token No. "${target}". Please double-check your token.`;
      box.append(empty);
      return;
    }
    box.append(buildBookingCard(snap.data(), { isPublicLookup: true }));
  } catch (error) {
    box.replaceChildren();
    const empty = document.createElement('div');
    empty.className = 'empty-state';
    empty.textContent = 'Could not verify token right now. Please try again.';
    box.append(empty);
    handleFirestoreError(error, OperationType.GET, `tokenLookups/${target}`);
  }
}

// ---------- Reservation Status Update (Atomic Batch) ----------
async function updateReservationStatus(booking, newStatus, control) {
  if (!state.db || !state.currentUser?.emailVerified) return;
  control.disabled = true;
  const resPath = `reservations/${booking.id}`;
  try {
    const batch = writeBatch(state.db);
    batch.update(doc(state.db, 'reservations', booking.id), {
      status: newStatus,
      updatedAt: serverTimestamp()
    });
    if (booking.tokenNo) {
      batch.update(doc(state.db, 'tokenLookups', booking.tokenNo), {
        status: newStatus,
        updatedAt: serverTimestamp()
      });
    }
    await batch.commit();
    showMessage(`Reservation marked ${newStatus}.`, 'success');
    await renderBookings();
    updateSlotPreview();
  } catch (error) {
    control.disabled = false;
    showMessage('Status could not be updated. Please check permissions and try again.', 'error');
    handleFirestoreError(error, OperationType.UPDATE, resPath);
  }
}

// ---------- Bulk Status Update ----------
async function updateBulkStatus(booking, newStatus, control) {
  if (!state.db || !state.currentUser?.emailVerified) return;
  control.disabled = true;
  const path = `bulkBookings/${booking.id}`;
  try {
    const batch = writeBatch(state.db);
    batch.update(doc(state.db, 'bulkBookings', booking.id), {
      status: newStatus,
      updatedAt: serverTimestamp()
    });
    await batch.commit();
    showMessage(`Enquiry marked ${newStatus}.`, 'success');
    await renderBulkList();
  } catch (error) {
    control.disabled = false;
    showMessage('Could not update enquiry status.', 'error');
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

// ---------- Modal Pass ----------
function openPassModal({ eyebrow, title, tokenLabel, token, metaLines, message }) {
  state.modalToken = token;
  $('#modalEyebrow').textContent = eyebrow;
  $('#successTitle').textContent = title;
  $('#modalTokenLabel').textContent = tokenLabel;
  $('#modalTokenValue').textContent = token;
  const meta = $('#modalMeta');
  meta.replaceChildren();
  for (const line of metaLines) {
    const div = document.createElement('div');
    div.textContent = line;
    meta.append(div);
  }
  $('#confirmationText').textContent = message;
  const modal = $('#successModal');
  modal.classList.add('open');
  modal.setAttribute('aria-hidden', 'false');
}

function closePassModal() {
  const modal = $('#successModal');
  modal.classList.remove('open');
  modal.setAttribute('aria-hidden', 'true');
}

// ---------- Auth Event Handlers ----------
$('#googleSignInBtn').addEventListener('click', async () => {
  if (!state.auth || !state.googleProvider) {
    showMessage('Firebase is still loading. Please try again in a moment.', 'error');
    return;
  }
  try {
    await signInWithPopup(state.auth, state.googleProvider);
    showMessage('Signed in with Google.', 'success');
  } catch (error) {
    showMessage(friendlyAuthError(error), 'error');
  }
});

$('#loginForm').addEventListener('submit', async (event) => {
  event.preventDefault();
  if (!state.auth) return;
  const form = event.currentTarget;
  const data = Object.fromEntries(new FormData(form));
  try {
    await signInWithEmailAndPassword(state.auth, String(data.email || '').trim(), data.password);
    form.reset();
    showMessage('You are signed in.', 'success');
  } catch (error) {
    showMessage(friendlyAuthError(error), 'error');
  }
});

$('#signupForm').addEventListener('submit', async (event) => {
  event.preventDefault();
  if (!state.auth) return;
  const form = event.currentTarget;
  const data = Object.fromEntries(new FormData(form));
  const fullName = String(data.fullName || '').trim().slice(0, 100);
  const email = String(data.email || '').trim();
  try {
    const cred = await createUserWithEmailAndPassword(state.auth, email, data.password);
    if (fullName) {
      await updateProfile(cred.user, { displayName: fullName });
    }
    try {
      await sendEmailVerification(cred.user);
    } catch {
      // Verification email dispatch may be throttled on repeated attempts.
    }
    form.reset();
    showMessage('Account created! Please verify your email inbox (or sign in with Google).', 'success');
  } catch (error) {
    showMessage(friendlyAuthError(error), 'error');
  }
});

$('#resendVerifyBtn').addEventListener('click', async () => {
  if (!state.currentUser) return;
  try {
    await sendEmailVerification(state.currentUser);
    showMessage('Verification email sent. Check your inbox and spam folder.', 'success');
  } catch (error) {
    showMessage(friendlyAuthError(error), 'error');
  }
});

$('#refreshVerifyBtn').addEventListener('click', async () => {
  if (!state.currentUser) return;
  try {
    await state.currentUser.reload();
    await state.currentUser.getIdToken(true);
    await applySession(state.currentUser);
    if (state.currentUser.emailVerified) {
      showMessage('Email verified! You can now reserve tables.', 'success');
    } else {
      showMessage('Your email is not verified yet. Please click the link in your inbox first.', 'info');
    }
  } catch (error) {
    showMessage(friendlyAuthError(error), 'error');
  }
});

$('#logoutButton').addEventListener('click', async () => {
  if (!state.auth) return;
  try {
    await signOut(state.auth);
    showMessage('You are signed out.', 'success');
  } catch (error) {
    showMessage(friendlyAuthError(error), 'error');
  }
});

// ---------- Reservation Submission (Atomic Batch) ----------
$('#reservationForm').addEventListener('submit', async (event) => {
  event.preventDefault();
  if (!state.db || !state.currentUser?.emailVerified) {
    showMessage('Please sign in with a verified account before reserving a table.', 'error');
    return;
  }

  const form = event.currentTarget;
  const data = Object.fromEntries(new FormData(form));
  const guestCount = Number(data.guests);
  const durationMinutes = Number(data.duration) || 90;
  const customerName = String(data.customerName || '').trim().slice(0, 100);
  const contactPhone = String(data.phone || '').trim().slice(0, 30);

  if (!customerName || contactPhone.length < 6) {
    showMessage('Please enter your full name and a valid phone number.', 'error');
    return;
  }
  if (!Number.isInteger(guestCount) || guestCount < 1 || guestCount > 7) {
    showMessage('Choose a valid number of guests.', 'error');
    return;
  }
  if (![60, 90, 120].includes(durationMinutes)) {
    showMessage('Choose a valid reserved duration.', 'error');
    return;
  }

  const paymentCheck = validateAdvancePayment({
    method: data.paymentMethod,
    reference: data.paymentRef,
    confirmed: $('#paymentConfirm').checked,
    amount: ADVANCE_AMOUNT_INR
  });
  if (!paymentCheck.ok) {
    showMessage(paymentCheck.error, 'error');
    return;
  }

  const normalizedForLogic = state.reservations.map((r) => ({
    reservation_date: r.reservationDate,
    reservation_time: r.reservationTime,
    duration_minutes: r.durationMinutes,
    table_number: r.tableNumber,
    status: r.status
  }));
  const assignment = assignTable(
    normalizedForLogic,
    data.date,
    data.time,
    durationMinutes,
    guestCount,
    data.preference
  );
  if (!assignment || !assignment.available) {
    showMessage('No table is available for that time window. Please choose another slot.', 'error');
    return;
  }

  const existingTokens = state.reservations.map((b) => b.tokenNo).filter(Boolean);
  const tokenNo = generateToken('CS', data.date, existingTokens);
  const reservationRef = doc(collection(state.db, 'reservations'));
  const lookupRef = doc(state.db, 'tokenLookups', tokenNo);
  const nowTs = serverTimestamp();

  const reservationDoc = {
    userId: state.currentUser.uid,
    customerName,
    contactPhone,
    reservationDate: data.date,
    reservationTime: data.time,
    durationMinutes,
    timeRange: assignment.timeRange,
    tableNumber: assignment.tableNumber,
    tokenNo,
    guestCount,
    seatingPreference: assignment.area,
    specialRequest: String(data.request || '').trim().slice(0, 500),
    advanceAmount: paymentCheck.amount,
    paymentStatus: 'paid',
    paymentMethod: paymentCheck.method,
    paymentReference: paymentCheck.reference.slice(0, 64),
    paidAt: nowTs,
    status: 'confirmed',
    createdAt: nowTs,
    updatedAt: nowTs
  };

  const lookupDoc = {
    reservationId: reservationRef.id,
    userId: state.currentUser.uid,
    tokenNo,
    customerName,
    reservationDate: data.date,
    timeRange: assignment.timeRange,
    tableNumber: assignment.tableNumber,
    guestCount,
    seatingPreference: assignment.area,
    advanceAmount: paymentCheck.amount,
    paymentStatus: 'paid',
    status: 'confirmed',
    createdAt: nowTs,
    updatedAt: nowTs
  };

  const submitBtn = $('#submitReservationBtn');
  submitBtn.disabled = true;
  try {
    const batch = writeBatch(state.db);
    batch.set(reservationRef, reservationDoc);
    batch.set(lookupRef, lookupDoc);
    await batch.commit();
  } catch (error) {
    submitBtn.disabled = false;
    showMessage('Reservation could not be saved. Please check your details and try again.', 'error');
    handleFirestoreError(error, OperationType.CREATE, `reservations/${reservationRef.id}`);
  }
  submitBtn.disabled = false;

  openPassModal({
    eyebrow: '₹200 Advance Confirmed',
    title: `Table ${assignment.tableNumber} Reserved`,
    tokenLabel: 'Show this Token No. on arrival',
    token: tokenNo,
    metaLines: [
      `Table: ${assignment.tableNumber} (${assignment.area})`,
      `Reserved Time: ${displayDate(data.date)}, ${assignment.timeRange}`,
      `Guests: ${guestCount >= 7 ? '7+' : guestCount}`,
      `Advance Paid: ₹${paymentCheck.amount} (${paymentCheck.method} · Ref: ${paymentCheck.reference})`,
      `Location: ${RESTAURANT_INFO.name}, ${RESTAURANT_INFO.addressLine1}, Baijnath`
    ],
    message: `${customerName}, Table ${assignment.tableNumber} is yours from ${assignment.timeRange}. Please show Token No. ${tokenNo} at Choudhary Sweets upon arrival.`
  });

  form.reset();
  $('#customerName').value = state.currentProfile?.fullName || state.currentUser.displayName || '';
  $('#date').min = localDateString();
  $('#date').value = localDateString();
  $('#duration').value = '90';
  await renderBookings();
  updateSlotPreview();
});

// Live preview bindings
['#date', '#time', '#duration', '#guests', '#preference'].forEach((sel) => {
  const el = $(sel);
  if (el) el.addEventListener('change', updateSlotPreview);
});

$('#paymentMethod').addEventListener('change', () => {
  const method = $('#paymentMethod').value;
  const hint = $('#paymentHint');
  if (method === 'UPI') {
    hint.textContent = 'UPI handle: choudharysweets.baijnath@upi · Enter your UTR reference after sending ₹200 (demo payment mode: no real charge is made).';
  } else if (method === 'Card') {
    hint.textContent = 'Enter your card authorization / transaction reference ID for ₹200 (demo payment mode: do not enter card numbers).';
  } else {
    hint.textContent = 'Enter your NetBanking transaction reference ID for ₹200 (demo payment mode: no real charge is made).';
  }
});

// Token Lookup
$('#tokenLookupForm').addEventListener('submit', (event) => {
  event.preventDefault();
  lookupToken($('#tokenLookupInput').value);
});
$('#clearLookupBtn').addEventListener('click', () => {
  $('#tokenLookupInput').value = '';
  lookupToken('');
});

// ---------- Bulk Order / Full Hotel Booking ----------
function setBulkMode(mode) {
  $('#bulkType').value = mode;
  const isHotel = mode === 'full_hotel';
  $('#tabBulkOrder').classList.toggle('active', !isHotel);
  $('#tabBulkOrder').setAttribute('aria-selected', String(!isHotel));
  $('#tabFullHotel').classList.toggle('active', isHotel);
  $('#tabFullHotel').setAttribute('aria-selected', String(isHotel));
  $('#estimateTitle').textContent = isHotel
    ? 'Full Hotel / Private Event'
    : 'Bulk Sweets & Catering';
  if (isHotel) {
    $('#bulkPackage').value = 'full_dining';
    if (Number($('#bulkQuantity').value) < 25) $('#bulkQuantity').value = '50';
  } else {
    $('#bulkPackage').value = 'sweets_classic';
  }
  updateBulkEstimate();
}

function updateBulkEstimate() {
  const bookingType = $('#bulkType').value;
  const packageId = $('#bulkPackage').value;
  const quantity = Number($('#bulkQuantity').value) || 1;
  const est = estimateBulkOrderTotal({ bookingType, quantity, packageId });

  $('#bulkQtyLabel').textContent =
    est.unitLabel === 'kg' ? 'Quantity (kg of sweets)' : 'Estimated number of guests';
  $('#estSubtotal').textContent = formatINR(est.itemsTotal);
  $('#estHallRow').hidden = est.hallCharge === 0;
  $('#estHall').textContent = formatINR(est.hallCharge);
  $('#estTotal').textContent = formatINR(est.estimatedTotal);
  $('#estAdvance').textContent = formatINR(est.suggestedAdvance);
}

async function renderBulkList() {
  const list = $('#bulkList');
  const empty = $('#bulkEmptyState');
  list.replaceChildren();

  if (!state.currentUser || !state.currentUser.emailVerified) {
    empty.textContent = 'Sign in with a verified account to submit and view bulk order or full hotel enquiries.';
    empty.hidden = false;
    return;
  }

  try {
    await fetchBulkBookings();
  } catch {
    empty.textContent = 'Could not load enquiries right now.';
    empty.hidden = false;
    return;
  }

  if (!state.bulkBookings.length) {
    empty.textContent = 'No bulk order or full hotel enquiries submitted yet.';
    empty.hidden = false;
    return;
  }
  empty.hidden = true;
  const admin = isUserAdmin();

  for (const item of state.bulkBookings) {
    const card = document.createElement('article');
    card.className = 'booking';

    const detail = document.createElement('div');
    detail.className = 'booking-details';
    const head = document.createElement('div');
    head.className = 'booking-head';
    const title = document.createElement('h3');
    title.textContent = `${item.bookingType === 'full_hotel' ? 'Full Hotel Booking' : 'Bulk Order'} · ${item.contactName}`;
    const tag = document.createElement('span');
    tag.className = 'token-tag';
    tag.textContent = `Token: ${item.enquiryToken}`;
    head.append(title, tag);
    detail.append(head);

    const summary = document.createElement('p');
    summary.textContent = `${displayDate(item.eventDate)} · ${item.eventTimeRange} · Qty: ${item.quantity}`;
    detail.append(summary);

    const est = document.createElement('p');
    est.className = 'payment-line';
    est.textContent = `Estimated Total: ${formatINR(item.estimatedTotal)} · Suggested 20% Advance: ${formatINR(item.suggestedAdvance)}`;
    detail.append(est);

    if (admin && item.contactPhone) {
      const contact = document.createElement('p');
      contact.textContent = `Phone: ${item.contactPhone}`;
      detail.append(contact);
    }
    if (item.notes) {
      const notes = document.createElement('p');
      notes.textContent = `Notes: ${item.notes}`;
      detail.append(notes);
    }

    const actions = document.createElement('div');
    actions.className = 'booking-actions';
    if (admin) {
      const status = document.createElement('select');
      status.className = 'status-select';
      status.setAttribute('aria-label', `Update status for ${item.contactName}'s enquiry`);
      for (const value of ['pending', 'reviewed', 'confirmed', 'cancelled']) {
        const opt = document.createElement('option');
        opt.value = value;
        opt.textContent = value;
        opt.selected = item.status === value;
        status.append(opt);
      }
      status.addEventListener('change', () => updateBulkStatus(item, status.value, status));
      actions.append(status);
    } else {
      const badge = document.createElement('span');
      badge.className = `badge ${item.status || 'pending'}`;
      badge.textContent = item.status || 'pending';
      actions.append(badge);
    }

    card.append(detail, actions);
    list.append(card);
  }
}

$('#tabBulkOrder').addEventListener('click', () => setBulkMode('bulk_order'));
$('#tabFullHotel').addEventListener('click', () => setBulkMode('full_hotel'));
$('#bulkPackage').addEventListener('change', updateBulkEstimate);
$('#bulkQuantity').addEventListener('input', updateBulkEstimate);

$('#bulkForm').addEventListener('submit', async (event) => {
  event.preventDefault();
  if (!state.db || !state.currentUser?.emailVerified) {
    showMessage('Please sign in with a verified account (e.g. Google) to submit a bulk or full hotel enquiry.', 'error');
    window.location.hash = '#account';
    return;
  }

  const form = event.currentTarget;
  const data = Object.fromEntries(new FormData(form));
  const contactName = String(data.contactName || '').trim().slice(0, 100);
  const contactPhone = String(data.contactPhone || '').trim().slice(0, 30);
  if (!contactName || contactPhone.length < 6) {
    showMessage('Please enter your contact name and a valid phone number.', 'error');
    return;
  }

  const est = estimateBulkOrderTotal({
    bookingType: data.bookingType,
    quantity: data.quantity,
    packageId: data.packageId
  });
  const existingTokens = state.bulkBookings.map((b) => b.enquiryToken).filter(Boolean);
  const enquiryToken = generateToken('BLK', data.eventDate, existingTokens);
  const bookingRef = doc(collection(state.db, 'bulkBookings'));
  const nowTs = serverTimestamp();

  const entry = {
    userId: state.currentUser.uid,
    enquiryToken,
    bookingType: data.bookingType,
    contactName,
    contactPhone,
    contactEmail: String(data.contactEmail || '').trim().slice(0, 200),
    eventDate: data.eventDate,
    eventTimeRange: String(data.eventTimeRange || '').slice(0, 50),
    packageId: data.packageId,
    quantity: Math.min(1000, Math.max(1, est.quantity)),
    estimatedTotal: est.estimatedTotal,
    suggestedAdvance: est.suggestedAdvance,
    notes: `${data.occasion}${String(data.notes || '').trim() ? ` — ${String(data.notes).trim()}` : ''}`.slice(0, 900),
    status: 'pending',
    createdAt: nowTs,
    updatedAt: nowTs
  };

  try {
    await setDoc(bookingRef, entry);
  } catch (error) {
    showMessage('Could not submit enquiry. Please try again.', 'error');
    handleFirestoreError(error, OperationType.CREATE, `bulkBookings/${bookingRef.id}`);
  }

  openPassModal({
    eyebrow: 'Enquiry Received',
    title: entry.bookingType === 'full_hotel' ? 'Full Hotel Request Logged' : 'Bulk Order Logged',
    tokenLabel: 'Enquiry Token No.',
    token: enquiryToken,
    metaLines: [
      `Date & Time: ${displayDate(entry.eventDate)} · ${entry.eventTimeRange}`,
      `Package: ${est.packageLabel}`,
      `Quantity: ${entry.quantity} ${est.unitLabel}`,
      `Estimated Total: ${formatINR(entry.estimatedTotal)}`,
      `Suggested 20% Advance: ${formatINR(entry.suggestedAdvance)}`
    ],
    message: `Thank you, ${entry.contactName}. Our team at Choudhary Sweets will call ${entry.contactPhone} to confirm your final quote.`
  });

  form.reset();
  $('#bulkDate').min = localDateString();
  $('#bulkDate').value = localDateString();
  $('#bulkQuantity').value = entry.bookingType === 'full_hotel' ? '50' : '10';
  setBulkMode(entry.bookingType);
  await renderBulkList();
});

// Modal & misc bindings
$('#refreshBookings').addEventListener('click', renderBookings);
$('#closeModal').addEventListener('click', closePassModal);
$('#successModal').addEventListener('click', (event) => {
  if (event.target === $('#successModal')) closePassModal();
});
$('#copyTokenBtn').addEventListener('click', async () => {
  if (!state.modalToken) return;
  try {
    await navigator.clipboard.writeText(state.modalToken);
    showMessage(`Copied Token No. ${state.modalToken}`, 'success');
  } catch {
    showMessage(`Token No.: ${state.modalToken}`, 'info');
  }
});

// ---------- HP & Sweets Menu ----------
let menuFiltersBuilt = false;
function buildMenuFilters() {
  const filters = $('#menuFilters');
  if (!filters || menuFiltersBuilt) return;
  filters.replaceChildren();
  for (const cat of MENU_CATEGORIES) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = `mode-tab${cat.id === state.activeMenuCategory ? ' active' : ''}`;
    btn.setAttribute('role', 'tab');
    btn.setAttribute('aria-selected', String(cat.id === state.activeMenuCategory));
    btn.dataset.menuCategory = cat.id;
    btn.textContent = cat.label;
    btn.addEventListener('click', () => {
      state.activeMenuCategory = cat.id;
      for (const tab of $$('#menuFilters .mode-tab')) {
        const active = tab.dataset.menuCategory === cat.id;
        tab.classList.toggle('active', active);
        tab.setAttribute('aria-selected', String(active));
      }
      renderMenu();
    });
    filters.append(btn);
  }
  menuFiltersBuilt = true;
}

function renderMenu() {
  const grid = $('#menuGrid');
  const countEl = $('#menuCount');
  if (!grid) return;
  buildMenuFilters();

  const items = filterMenuItems(state.activeMenuCategory);
  if (countEl) {
    countEl.textContent = `${items.length} pure-veg dish${items.length === 1 ? '' : 'es'}`;
  }

  grid.replaceChildren();
  const categoriesToShow =
    state.activeMenuCategory === 'all'
      ? MENU_CATEGORIES.filter((c) => c.id !== 'all')
      : MENU_CATEGORIES.filter((c) => c.id === state.activeMenuCategory);

  for (const cat of categoriesToShow) {
    const groupItems = items.filter((item) => item.category === cat.id);
    if (!groupItems.length) continue;

    const section = document.createElement('section');
    section.className = 'menu-group';

    const head = document.createElement('div');
    head.className = 'menu-group-head';
    const title = document.createElement('h2');
    title.textContent = cat.label;
    const sub = document.createElement('span');
    sub.textContent = `${groupItems.length} item${groupItems.length === 1 ? '' : 's'}`;
    head.append(title, sub);

    const cards = document.createElement('div');
    cards.className = 'menu-grid';

    for (const item of groupItems) {
      const card = document.createElement('article');
      card.className = 'menu-card';

      const top = document.createElement('div');
      top.className = 'menu-card-top';

      const nameRow = document.createElement('div');
      nameRow.className = 'menu-name-row';

      if (item.veg) {
        const veg = document.createElement('span');
        veg.className = 'veg-mark';
        veg.setAttribute('aria-label', 'Vegetarian');
        veg.title = 'Pure Vegetarian';
        nameRow.append(veg);
      }

      const name = document.createElement('h3');
      name.textContent = item.name;
      nameRow.append(name);

      if (item.popular) {
        const pop = document.createElement('span');
        pop.className = 'menu-popular';
        pop.textContent = 'Popular';
        nameRow.append(pop);
      }

      const price = document.createElement('span');
      price.className = 'menu-price';
      price.textContent = formatINR(item.price);

      top.append(nameRow, price);

      const serving = document.createElement('p');
      serving.className = 'menu-serving';
      serving.textContent = item.serving;

      const desc = document.createElement('p');
      desc.className = 'menu-desc';
      desc.textContent = item.description;

      card.append(top, serving, desc);
      cards.append(card);
    }

    section.append(head, cards);
    grid.append(section);
  }
}

// ---------- Boot ----------
async function init() {
  const today = localDateString();
  $('#date').min = today;
  $('#date').value = today;
  $('#bulkDate').min = today;
  $('#bulkDate').value = today;

  updateBulkEstimate();
  renderMenu();
  window.addEventListener('hashchange', applyRoute);
  applyRoute();

  try {
    const fb = await initFirebase();
    state.auth = fb.auth;
    state.db = fb.db;
    state.googleProvider = fb.googleProvider;
    state.firebaseReady = true;

    onAuthStateChanged(state.auth, (user) => {
      applySession(user);
    });
  } catch (error) {
    $('#setupNotice').hidden = false;
    showMessage(`Firebase initialization failed: ${error.message}`, 'error');
    console.error(error);
  }
}

init();
