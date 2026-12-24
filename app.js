import {
  ADVANCE_AMOUNT_INR,
  RESTAURANT_INFO,
  assignTable,
  computeTimeRange,
  estimateBulkOrderTotal,
  generateToken,
  normalizeSupabaseUrl,
  validateAdvancePayment
} from './lib/bookingLogic.js';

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

const STORAGE_KEYS = {
  users: 'tabletime_cs_users_v1',
  session: 'tabletime_cs_session_v1',
  reservations: 'tabletime_cs_reservations_v1',
  bulk: 'tabletime_cs_bulk_v1'
};

const config = window.TABLETIME_CONFIG || {};
const supabaseUrl = normalizeSupabaseUrl(config.supabaseUrl);
const supabaseAnonKey = String(config.supabaseAnonKey || '').trim();
const supabaseConfigured = Boolean(
  supabaseUrl &&
    supabaseAnonKey &&
    !supabaseUrl.includes('YOUR_PROJECT') &&
    !supabaseAnonKey.includes('YOUR_SUPABASE')
);
const client =
  supabaseConfigured && window.supabase
    ? window.supabase.createClient(supabaseUrl, supabaseAnonKey)
    : null;

const $ = (selector) => document.querySelector(selector);
const $$ = (selector) => Array.from(document.querySelectorAll(selector));

const state = {
  currentUser: null,
  currentProfile: null,
  reservations: [],
  bulkBookings: [],
  bulkTableMissing: false,
  lookupToken: '',
  modalToken: '',
  messageTimer: null
};

function readStorage(key, fallback) {
  try {
    const raw = window.localStorage.getItem(key);
    return raw ? JSON.parse(raw) : fallback;
  } catch {
    return fallback;
  }
}

function writeStorage(key, value) {
  try {
    window.localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // Ignore storage quota errors in restricted browsing contexts.
  }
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

function displayTimestamp(iso) {
  if (!iso) return '';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return new Intl.DateTimeFormat(undefined, {
    dateStyle: 'medium',
    timeStyle: 'short'
  }).format(date);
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
  }, 7000);
}

// ---------- Multi-page Hash Router ----------
const VIEW_HASHES = {
  home: ['home', 'reserve', 'reservations', 'account', ''],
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
      (view === key);
    if (isActive) link.setAttribute('aria-current', 'page');
    else link.removeAttribute('aria-current');
  }
  if (view === 'about') {
    renderMap();
  }
  if (view === 'bulk-booking') {
    renderBulkList();
  }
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

// ---------- Local Preview Data Store ----------
function loadLocalReservations() {
  const existing = readStorage(STORAGE_KEYS.reservations, null);
  if (Array.isArray(existing)) return existing;
  const seed = [
    {
      id: 'seed-1',
      user_id: 'demo-customer',
      customer_name: 'Aarav Sharma',
      contact_phone: '+91 98160 11223',
      reservation_date: localDateString(),
      reservation_time: '6:00 PM',
      duration_minutes: 90,
      time_range: '6:00 PM – 7:30 PM',
      table_number: 'T-05',
      token_no: `CS-${localDateString().replaceAll('-', '').slice(4, 8)}-108`,
      guest_count: 2,
      seating_preference: 'Window table',
      special_request: 'Window view near Baijnath Temple road',
      advance_amount: ADVANCE_AMOUNT_INR,
      payment_status: 'paid',
      payment_method: 'UPI',
      payment_reference: 'UTR20261224108',
      paid_at: new Date().toISOString(),
      status: 'confirmed',
      created_at: new Date().toISOString()
    }
  ];
  writeStorage(STORAGE_KEYS.reservations, seed);
  return seed;
}

function loadLocalBulkBookings() {
  return readStorage(STORAGE_KEYS.bulk, []);
}

function loadLocalUsers() {
  const users = readStorage(STORAGE_KEYS.users, null);
  if (Array.isArray(users)) return users;
  const seedUsers = [
    {
      id: 'demo-customer',
      full_name: 'Aarav Sharma',
      email: 'guest@choudharysweets.example',
      password: 'password123',
      role: 'customer'
    },
    {
      id: 'demo-admin',
      full_name: 'Choudhary Sweets Manager',
      email: 'admin@choudharysweets.example',
      password: 'password123',
      role: 'admin'
    }
  ];
  writeStorage(STORAGE_KEYS.users, seedUsers);
  return seedUsers;
}

// ---------- UI Role & Session ----------
function setRoleLayout() {
  const isAdmin = state.currentProfile?.role === 'admin';
  $('#accountHeading').textContent = isAdmin ? 'Administrator account' : 'Your TableTime account';
  $('#accountIntro').textContent = isAdmin
    ? 'Review every table reservation, arrival Token No., ₹200 advance payment reference, and update booking statuses.'
    : 'Sign in to reserve a table, save your Token No. and ₹200 advance receipts, and manage bookings in one place.';
  $('#roleBadge').textContent = isAdmin ? 'Administrator' : 'Customer';
  $('#bookingsHeading').textContent = isAdmin ? 'All reservations' : 'My bookings';
  $('#bookingsEyebrow').textContent = isAdmin ? 'Administrator panel' : 'Reservation history';
}

function applySession(user, profile) {
  state.currentUser = user || null;
  state.currentProfile = profile || null;
  const signedIn = Boolean(state.currentUser);
  $('#signedOutPanel').hidden = signedIn;
  $('#signedInPanel').hidden = !signedIn;
  $('#logoutButton').hidden = !signedIn;
  $('#accountNav').hidden = signedIn;
  $('#signinPrompt').hidden = signedIn;
  $('#reservationForm').hidden = !signedIn;
  $('#refreshBookings').hidden = !signedIn;

  if (!signedIn) {
    $('#signedInName').textContent = '';
    $('#signedInEmail').textContent = '';
    setRoleLayout();
    renderBookings();
    return;
  }

  const displayName =
    state.currentProfile?.full_name ||
    state.currentUser.user_metadata?.full_name ||
    state.currentUser.full_name ||
    'Customer';
  $('#signedInName').textContent = displayName;
  $('#signedInEmail').textContent = state.currentUser.email || '';
  $('#customerName').value = displayName;
  $('#bulkName').value = $('#bulkName').value || displayName;
  $('#bulkEmail').value = $('#bulkEmail').value || state.currentUser.email || '';
  setRoleLayout();
  renderBookings();
  updateSlotPreview();
}

// ---------- Reservations Fetching ----------
async function fetchReservations() {
  if (!client) {
    state.reservations = loadLocalReservations();
    return state.reservations;
  }
  const { data, error } = await client
    .from('reservations')
    .select('*')
    .order('created_at', { ascending: false });
  if (error) {
    throw error;
  }
  state.reservations = data || [];
  return state.reservations;
}

async function fetchBulkBookings() {
  if (!client || state.bulkTableMissing) {
    state.bulkBookings = loadLocalBulkBookings();
    return state.bulkBookings;
  }
  const { data, error } = await client
    .from('bulk_bookings')
    .select('*')
    .order('created_at', { ascending: false });
  if (error) {
    state.bulkTableMissing = true;
    state.bulkBookings = loadLocalBulkBookings();
    return state.bulkBookings;
  }
  state.bulkBookings = data || [];
  return state.bulkBookings;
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

  const assignment = assignTable(state.reservations, date, time, duration, guests, preference);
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

// ---------- Render Booking Card Helper ----------
function buildBookingCard(booking, isAdmin) {
  const card = document.createElement('article');
  card.className = 'booking';

  const detail = document.createElement('div');
  detail.className = 'booking-details';

  const head = document.createElement('div');
  head.className = 'booking-head';
  const title = document.createElement('h3');
  title.textContent = `${booking.customer_name} · ${booking.guest_count >= 7 ? '7+' : booking.guest_count} guest${booking.guest_count === 1 ? '' : 's'}`;
  head.append(title);

  if (booking.token_no) {
    const tokenTag = document.createElement('span');
    tokenTag.className = 'token-tag';
    tokenTag.textContent = `Token: ${booking.token_no}`;
    head.append(tokenTag);
  }
  detail.append(head);

  const rangeInfo =
    booking.time_range ||
    computeTimeRange(booking.reservation_time, booking.duration_minutes || 90)?.label ||
    booking.reservation_time;
  const tableStrip = document.createElement('div');
  tableStrip.className = 'table-window-strip';
  tableStrip.textContent = booking.table_number
    ? `Table ${booking.table_number} · Yours from ${rangeInfo}`
    : `Reserved window: ${rangeInfo}`;
  detail.append(tableStrip);

  const summary = document.createElement('p');
  summary.textContent = `${displayDate(booking.reservation_date)} · ${booking.seating_preference || 'Any available table'}`;
  detail.append(summary);

  const paymentLine = document.createElement('p');
  paymentLine.className = 'payment-line';
  const advAmount = booking.advance_amount ?? ADVANCE_AMOUNT_INR;
  const payMethod = booking.payment_method || 'UPI';
  const payRef = booking.payment_reference ? ` · Ref: ${booking.payment_reference}` : '';
  const paidTime = booking.paid_at ? ` · Paid ${displayTimestamp(booking.paid_at)}` : '';
  paymentLine.textContent = `₹${advAmount} Advance ${booking.payment_status === 'paid' ? 'Paid' : booking.payment_status || 'Paid'} (${payMethod}${payRef})${paidTime}`;
  detail.append(paymentLine);

  if (isAdmin && booking.contact_phone) {
    const contact = document.createElement('p');
    contact.textContent = `Customer phone: ${booking.contact_phone}`;
    detail.append(contact);
  }
  if (booking.special_request) {
    const req = document.createElement('p');
    req.textContent = `Special request: ${booking.special_request}`;
    detail.append(req);
  }

  const actions = document.createElement('div');
  actions.className = 'booking-actions';
  if (isAdmin) {
    const status = document.createElement('select');
    status.className = 'status-select';
    status.setAttribute('aria-label', `Update status for ${booking.customer_name}'s reservation`);
    for (const value of ['pending', 'confirmed', 'cancelled']) {
      const option = document.createElement('option');
      option.value = value;
      option.textContent = value;
      option.selected = booking.status === value;
      status.append(option);
    }
    status.addEventListener('change', () => updateStatus(booking.id, status.value, status));
    actions.append(status);
  } else {
    const badge = document.createElement('span');
    badge.className = `badge ${booking.status}`;
    badge.textContent = booking.status;
    actions.append(badge);
  }

  card.append(detail, actions);
  return card;
}

async function renderBookings() {
  const bookingList = $('#bookingList');
  const emptyState = $('#emptyState');
  bookingList.replaceChildren();

  if (client && !state.currentUser) {
    renderTokenLookupResult();
    emptyState.textContent = 'Sign in to view your reservations.';
    emptyState.hidden = false;
    return;
  }

  try {
    await fetchReservations();
  } catch (error) {
    emptyState.textContent = 'Could not load reservations. Please try again.';
    emptyState.hidden = false;
    showMessage(error.message, 'error');
    return;
  }

  renderTokenLookupResult();

  if (!state.currentUser) {
    emptyState.textContent = 'Sign in to view your reservations, or enter a Token No. above to verify a booking.';
    emptyState.hidden = false;
    return;
  }

  const isAdmin = state.currentProfile?.role === 'admin';
  const visible = isAdmin
    ? state.reservations
    : state.reservations.filter((b) => b.user_id === state.currentUser.id);

  if (!visible.length) {
    emptyState.textContent = isAdmin
      ? 'There are no reservations yet.'
      : 'No reservations yet. Use the form above to reserve a table with ₹200 advance.';
    emptyState.hidden = false;
    return;
  }

  emptyState.hidden = true;
  for (const booking of visible) {
    bookingList.append(buildBookingCard(booking, isAdmin));
  }
}

function renderTokenLookupResult() {
  const box = $('#tokenLookupResult');
  const clearBtn = $('#clearLookupBtn');
  box.replaceChildren();
  if (!state.lookupToken) {
    box.hidden = true;
    clearBtn.hidden = true;
    return;
  }
  clearBtn.hidden = false;
  box.hidden = false;

  const target = state.lookupToken.trim().toUpperCase();
  const match = state.reservations.find(
    (b) => String(b.token_no || '').toUpperCase() === target
  );
  if (!match) {
    const empty = document.createElement('div');
    empty.className = 'empty-state';
    empty.textContent = `No reservation found for Token No. "${target}". Please double-check your token.`;
    box.append(empty);
    return;
  }
  box.append(buildBookingCard(match, false));
}

// ---------- Admin Status Update ----------
async function updateStatus(id, status, control) {
  control.disabled = true;
  if (!client) {
    const list = loadLocalReservations().map((item) =>
      item.id === id ? { ...item, status } : item
    );
    writeStorage(STORAGE_KEYS.reservations, list);
    control.disabled = false;
    showMessage(`Reservation marked ${status}.`, 'success');
    await renderBookings();
    updateSlotPreview();
    return;
  }

  const { error } = await client.from('reservations').update({ status }).eq('id', id);
  control.disabled = false;
  if (error) {
    showMessage(`Status was not updated: ${error.message}`, 'error');
    await renderBookings();
    return;
  }
  showMessage(`Reservation marked ${status}.`, 'success');
  await renderBookings();
  updateSlotPreview();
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

// ---------- Auth Handlers ----------
async function signInLocal(email, password) {
  const users = loadLocalUsers();
  const match = users.find(
    (u) => u.email.toLowerCase() === email.trim().toLowerCase() && u.password === password
  );
  if (!match) {
    showMessage('Invalid email or password. Try the demo buttons above or create a new account.', 'error');
    return;
  }
  writeStorage(STORAGE_KEYS.session, match.id);
  applySession(
    { id: match.id, email: match.email, full_name: match.full_name },
    { full_name: match.full_name, role: match.role }
  );
  showMessage(`Signed in as ${match.full_name}.`, 'success');
}

$('#loginForm').addEventListener('submit', async (event) => {
  event.preventDefault();
  const data = Object.fromEntries(new FormData(event.currentTarget));
  if (!client) {
    await signInLocal(data.email, data.password);
    event.currentTarget.reset();
    return;
  }
  const { error } = await client.auth.signInWithPassword({
    email: data.email.trim(),
    password: data.password
  });
  if (error) showMessage(error.message, 'error');
  else {
    event.currentTarget.reset();
    showMessage('You are signed in.', 'success');
  }
});

$('#signupForm').addEventListener('submit', async (event) => {
  event.preventDefault();
  const data = Object.fromEntries(new FormData(event.currentTarget));
  const fullName = data.fullName.trim();
  const email = data.email.trim();
  if (!client) {
    const users = loadLocalUsers();
    if (users.some((u) => u.email.toLowerCase() === email.toLowerCase())) {
      showMessage('An account with this email already exists. Please sign in.', 'error');
      return;
    }
    const newUser = {
      id: `local-${Date.now()}`,
      full_name: fullName,
      email,
      password: data.password,
      role: 'customer'
    };
    users.push(newUser);
    writeStorage(STORAGE_KEYS.users, users);
    writeStorage(STORAGE_KEYS.session, newUser.id);
    event.currentTarget.reset();
    applySession(
      { id: newUser.id, email: newUser.email, full_name: newUser.full_name },
      { full_name: newUser.full_name, role: 'customer' }
    );
    showMessage('Account created. You are now signed in.', 'success');
    return;
  }

  const { data: result, error } = await client.auth.signUp({
    email,
    password: data.password,
    options: { data: { full_name: fullName }, emailRedirectTo: window.location.origin }
  });
  if (error) showMessage(error.message, 'error');
  else {
    event.currentTarget.reset();
    if (result.session) showMessage('Account created. You are signed in.', 'success');
    else showMessage('Account created. Check your email to confirm it, then sign in.', 'success');
  }
});

$('#demoCustomerBtn').addEventListener('click', () => {
  signInLocal('guest@choudharysweets.example', 'password123');
});

$('#demoAdminBtn').addEventListener('click', () => {
  signInLocal('admin@choudharysweets.example', 'password123');
});

$('#logoutButton').addEventListener('click', async () => {
  if (!client) {
    window.localStorage.removeItem(STORAGE_KEYS.session);
    applySession(null, null);
    showMessage('You are signed out.', 'success');
    return;
  }
  const { error } = await client.auth.signOut();
  if (error) showMessage(error.message, 'error');
  else showMessage('You are signed out.', 'success');
});

// ---------- Reservation Submission ----------
$('#reservationForm').addEventListener('submit', async (event) => {
  event.preventDefault();
  if (!state.currentUser) {
    showMessage('Sign in before requesting a reservation.', 'error');
    return;
  }

  const form = event.currentTarget;
  const data = Object.fromEntries(new FormData(form));
  const guestCount = Number(data.guests);
  const durationMinutes = Number(data.duration) || 90;

  if (!Number.isInteger(guestCount) || guestCount < 1 || guestCount > 7) {
    showMessage('Choose a valid number of guests.', 'error');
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

  const assignment = assignTable(
    state.reservations,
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

  const existingTokens = state.reservations.map((b) => b.token_no).filter(Boolean);
  const tokenNo = generateToken('CS', data.date, existingTokens);
  const paidAt = new Date().toISOString();

  const reservation = {
    id: `res-${Date.now()}`,
    user_id: state.currentUser.id,
    customer_name: data.customerName.trim(),
    contact_phone: data.phone.trim(),
    reservation_date: data.date,
    reservation_time: data.time,
    duration_minutes: durationMinutes,
    time_range: assignment.timeRange,
    table_number: assignment.tableNumber,
    token_no: tokenNo,
    guest_count: guestCount,
    seating_preference: assignment.area,
    special_request: data.request.trim() || null,
    advance_amount: paymentCheck.amount,
    payment_status: 'paid',
    payment_method: paymentCheck.method,
    payment_reference: paymentCheck.reference,
    paid_at: paidAt,
    status: 'confirmed',
    created_at: paidAt
  };

  if (!client) {
    const next = [reservation, ...loadLocalReservations()];
    writeStorage(STORAGE_KEYS.reservations, next);
  } else {
    const payload = { ...reservation };
    delete payload.id;
    let { error } = await client.from('reservations').insert(payload);
    if (error && /column .* does not exist|schema cache/i.test(error.message || '')) {
      const legacyPayload = {
        user_id: reservation.user_id,
        customer_name: reservation.customer_name,
        contact_phone: reservation.contact_phone,
        reservation_date: reservation.reservation_date,
        reservation_time: reservation.reservation_time,
        guest_count: reservation.guest_count,
        seating_preference: reservation.seating_preference,
        special_request: `Token: ${reservation.token_no} | Table: ${reservation.table_number} (${reservation.time_range}) | ₹200 Paid (${reservation.payment_method} Ref: ${reservation.payment_reference})${reservation.special_request ? ` | ${reservation.special_request}` : ''}`
      };
      ({ error } = await client.from('reservations').insert(legacyPayload));
    }
    if (error) {
      showMessage(`Reservation could not be saved: ${error.message}`, 'error');
      return;
    }
  }

  openPassModal({
    eyebrow: '₹200 Advance Confirmed',
    title: `Table ${reservation.table_number} Reserved`,
    tokenLabel: 'Show this Token No. on arrival',
    token: tokenNo,
    metaLines: [
      `Table: ${reservation.table_number} (${reservation.seating_preference})`,
      `Reserved Time: ${displayDate(reservation.reservation_date)}, ${reservation.time_range}`,
      `Guests: ${guestCount >= 7 ? '7+' : guestCount}`,
      `Advance Paid: ₹${reservation.advance_amount} (${reservation.payment_method} · Ref: ${reservation.payment_reference})`,
      `Paid At: ${displayTimestamp(paidAt)}`,
      `Location: ${RESTAURANT_INFO.name}, ${RESTAURANT_INFO.addressLine1}, Baijnath`
    ],
    message: `${reservation.customer_name}, Table ${reservation.table_number} is yours from ${reservation.time_range}. Please show Token No. ${tokenNo} at Choudhary Sweets upon arrival.`
  });

  form.reset();
  $('#customerName').value = state.currentProfile?.full_name || state.currentUser.full_name || '';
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
  state.lookupToken = $('#tokenLookupInput').value.trim();
  renderTokenLookupResult();
});
$('#clearLookupBtn').addEventListener('click', () => {
  state.lookupToken = '';
  $('#tokenLookupInput').value = '';
  renderTokenLookupResult();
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

  await fetchBulkBookings();
  if (!state.bulkBookings.length) {
    empty.hidden = false;
    return;
  }
  empty.hidden = true;
  for (const item of state.bulkBookings) {
    const card = document.createElement('article');
    card.className = 'booking';

    const detail = document.createElement('div');
    detail.className = 'booking-details';
    const head = document.createElement('div');
    head.className = 'booking-head';
    const title = document.createElement('h3');
    title.textContent = `${item.booking_type === 'full_hotel' ? 'Full Hotel Booking' : 'Bulk Order'} · ${item.contact_name}`;
    const tag = document.createElement('span');
    tag.className = 'token-tag';
    tag.textContent = `Token: ${item.enquiry_token}`;
    head.append(title, tag);
    detail.append(head);

    const summary = document.createElement('p');
    summary.textContent = `${displayDate(item.event_date)} · ${item.event_time_range} · Qty: ${item.quantity}`;
    detail.append(summary);

    const est = document.createElement('p');
    est.className = 'payment-line';
    est.textContent = `Estimated Total: ${formatINR(item.estimated_total)} · Suggested 20% Advance: ${formatINR(item.suggested_advance)}`;
    detail.append(est);

    if (item.notes) {
      const notes = document.createElement('p');
      notes.textContent = `Notes: ${item.notes}`;
      detail.append(notes);
    }

    const actions = document.createElement('div');
    actions.className = 'booking-actions';
    const badge = document.createElement('span');
    badge.className = `badge ${item.status || 'pending'}`;
    badge.textContent = item.status || 'pending';
    actions.append(badge);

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
  const form = event.currentTarget;
  const data = Object.fromEntries(new FormData(form));
  const est = estimateBulkOrderTotal({
    bookingType: data.bookingType,
    quantity: data.quantity,
    packageId: data.packageId
  });
  const existingTokens = state.bulkBookings.map((b) => b.enquiry_token).filter(Boolean);
  const enquiryToken = generateToken('BLK', data.eventDate, existingTokens);

  const entry = {
    id: `bulk-${Date.now()}`,
    user_id: state.currentUser?.id || null,
    enquiry_token: enquiryToken,
    booking_type: data.bookingType,
    contact_name: data.contactName.trim(),
    contact_phone: data.contactPhone.trim(),
    contact_email: data.contactEmail.trim() || null,
    event_date: data.eventDate,
    event_time_range: data.eventTimeRange,
    package_id: data.packageId,
    quantity: est.quantity,
    estimated_total: est.estimatedTotal,
    suggested_advance: est.suggestedAdvance,
    notes: `${data.occasion}${data.notes.trim() ? ` — ${data.notes.trim()}` : ''}`,
    status: 'pending',
    created_at: new Date().toISOString()
  };

  if (!client || state.bulkTableMissing) {
    const next = [entry, ...loadLocalBulkBookings()];
    writeStorage(STORAGE_KEYS.bulk, next);
  } else {
    const payload = { ...entry };
    delete payload.id;
    const { error } = await client.from('bulk_bookings').insert(payload);
    if (error) {
      state.bulkTableMissing = true;
      const next = [entry, ...loadLocalBulkBookings()];
      writeStorage(STORAGE_KEYS.bulk, next);
    }
  }

  openPassModal({
    eyebrow: 'Enquiry Received',
    title: entry.booking_type === 'full_hotel' ? 'Full Hotel Request Logged' : 'Bulk Order Logged',
    tokenLabel: 'Enquiry Token No.',
    token: enquiryToken,
    metaLines: [
      `Date & Time: ${displayDate(entry.event_date)} · ${entry.event_time_range}`,
      `Package: ${est.packageLabel}`,
      `Quantity: ${est.quantity} ${est.unitLabel}`,
      `Estimated Total: ${formatINR(est.estimatedTotal)}`,
      `Suggested 20% Advance: ${formatINR(est.suggestedAdvance)}`
    ],
    message: `Thank you, ${entry.contact_name}. Our team at Choudhary Sweets will call ${entry.contact_phone} to confirm your final quote.`
  });

  form.reset();
  $('#bulkDate').min = localDateString();
  $('#bulkDate').value = localDateString();
  $('#bulkQuantity').value = entry.booking_type === 'full_hotel' ? '50' : '10';
  setBulkMode(entry.booking_type);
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

// ---------- Boot ----------
function init() {
  const today = localDateString();
  $('#date').min = today;
  $('#date').value = today;
  $('#bulkDate').min = today;
  $('#bulkDate').value = today;

  updateBulkEstimate();
  if (!client || window.location.hash === '#bulk-booking') {
    renderBulkList();
  }
  window.addEventListener('hashchange', applyRoute);
  applyRoute();

  if (!client) {
    $('#setupNotice').hidden = false;
    $('#demoQuickLogin').hidden = false;
    const savedId = readStorage(STORAGE_KEYS.session, null);
    if (savedId) {
      const user = loadLocalUsers().find((u) => u.id === savedId);
      if (user) {
        applySession(
          { id: user.id, email: user.email, full_name: user.full_name },
          { full_name: user.full_name, role: user.role }
        );
        return;
      }
    }
    applySession(null, null);
    return;
  }

  client.auth.onAuthStateChange((_event, session) => {
    queueMicrotask(async () => {
      if (!session?.user) {
        applySession(null, null);
        return;
      }
      try {
        const { data: profile } = await client
          .from('profiles')
          .select('full_name, role')
          .eq('id', session.user.id)
          .single();
        applySession(session.user, profile || { full_name: session.user.user_metadata?.full_name, role: 'customer' });
      } catch {
        applySession(session.user, { full_name: session.user.user_metadata?.full_name || 'Customer', role: 'customer' });
      }
    });
  });

  client.auth.getSession().then(async ({ data, error }) => {
    if (error) showMessage(error.message, 'error');
    const session = data?.session || null;
    if (!session?.user) {
      applySession(null, null);
      return;
    }
    try {
      const { data: profile } = await client
        .from('profiles')
        .select('full_name, role')
        .eq('id', session.user.id)
        .single();
      applySession(session.user, profile || { full_name: session.user.user_metadata?.full_name, role: 'customer' });
    } catch {
      applySession(session.user, { full_name: session.user.user_metadata?.full_name || 'Customer', role: 'customer' });
    }
  });
}

init();
