/**
 * Pure booking, token, table assignment, advance payment, and bulk order helpers
 * for TableTime at Choudhary Sweets, Baijnath (HP).
 * Works in both Node.js (unit tests) and the browser (ES module).
 */

export const ADVANCE_AMOUNT_INR = 200;

export function normalizeSupabaseUrl(rawUrl) {
  const cleaned = String(rawUrl || '').trim();
  if (!cleaned) return '';
  return cleaned
    .replace(/\/+(rest|auth|storage|functions|realtime)\/v1\/?.*$/i, '')
    .replace(/\/+$/, '');
}

export const RESTAURANT_INFO = {
  name: 'Choudhary Sweets',
  fullName: "Choudhary Sweet's & Fast Food",
  addressLine1: 'Pandol Road, Mandher',
  addressLine2: 'Baijnath, Himachal Pradesh 176125',
  landmark: 'Near Baijnath Temple, Kangra Valley',
  phoneDisplay: '+91 98163 29929',
  phoneHref: '+919816329929',
  email: 'info@choudharysweets.example',
  hours: 'Monday–Sunday: 8:00 AM–8:30 PM',
  mapsQuery: 'Choudhary Sweets and Fast Food, Pandol Road, Mandher, Baijnath, Himachal Pradesh 176125',
  mapsUrl: 'https://www.google.com/maps/search/?api=1&query=Choudhary+Sweets+and+Fast+Food,+Pandol+Road,+Mandher,+Baijnath,+Himachal+Pradesh+176125'
};

export const TIME_SLOTS = [
  '9:00 AM',
  '10:30 AM',
  '12:00 PM',
  '1:30 PM',
  '3:00 PM',
  '4:30 PM',
  '6:00 PM',
  '7:00 PM'
];

export const DURATION_OPTIONS = [
  { minutes: 60, label: '1 hour' },
  { minutes: 90, label: '1 hour 30 mins (Standard)' },
  { minutes: 120, label: '2 hours' }
];

export const TABLES = [
  { id: 'T-01', area: 'Indoor seating', capacity: 2 },
  { id: 'T-02', area: 'Indoor seating', capacity: 4 },
  { id: 'T-03', area: 'Indoor seating', capacity: 4 },
  { id: 'T-04', area: 'Indoor seating', capacity: 6 },
  { id: 'T-05', area: 'Window table', capacity: 2 },
  { id: 'T-06', area: 'Window table', capacity: 4 },
  { id: 'T-07', area: 'Window table', capacity: 6 },
  { id: 'T-08', area: 'Outdoor seating', capacity: 4 },
  { id: 'T-09', area: 'Outdoor seating', capacity: 6 },
  { id: 'T-10', area: 'Indoor seating', capacity: 10 }
];

export const BULK_PACKAGES = {
  sweets_classic: {
    id: 'sweets_classic',
    label: 'Classic Himachali Sweets Box (per kg / box)',
    unitPrice: 520,
    unitLabel: 'kg'
  },
  sweets_premium: {
    id: 'sweets_premium',
    label: 'Festival Premium Assorted Mithai (per kg)',
    unitPrice: 780,
    unitLabel: 'kg'
  },
  chaat_snacks: {
    id: 'chaat_snacks',
    label: 'Samosa, Chaat & Momos Party Pack (per guest)',
    unitPrice: 180,
    unitLabel: 'guest'
  },
  full_dining: {
    id: 'full_dining',
    label: 'Full Dining + Sweets Buffet (per guest)',
    unitPrice: 380,
    unitLabel: 'guest'
  }
};

export const FULL_HOTEL_BASE_RATE = 15000;

export function parseTimeToMinutes(timeStr) {
  if (typeof timeStr !== 'string') return null;
  const match = timeStr.trim().match(/^(\d{1,2}):(\d{2})\s*(AM|PM)$/i);
  if (!match) return null;
  let hours = Number(match[1]);
  const minutes = Number(match[2]);
  const period = match[3].toUpperCase();
  if (hours < 1 || hours > 12 || minutes < 0 || minutes > 59) return null;
  if (period === 'PM' && hours !== 12) hours += 12;
  if (period === 'AM' && hours === 12) hours = 0;
  return hours * 60 + minutes;
}

export function formatMinutesToTime(totalMinutes) {
  const normalized = ((totalMinutes % 1440) + 1440) % 1440;
  const h24 = Math.floor(normalized / 60);
  const mins = normalized % 60;
  const period = h24 >= 12 ? 'PM' : 'AM';
  const h12 = h24 % 12 === 0 ? 12 : h24 % 12;
  return `${h12}:${String(mins).padStart(2, '0')} ${period}`;
}

export function computeTimeRange(startTime, durationMinutes = 90) {
  const startMinutes = parseTimeToMinutes(startTime);
  const duration = Number(durationMinutes);
  if (startMinutes === null || !Number.isFinite(duration) || duration <= 0) {
    return null;
  }
  const endMinutes = startMinutes + duration;
  const start = formatMinutesToTime(startMinutes);
  const end = formatMinutesToTime(endMinutes);
  return {
    start,
    end,
    startMinutes,
    endMinutes,
    durationMinutes: duration,
    label: `${start} – ${end}`
  };
}

export function rangesOverlap(rangeA, rangeB) {
  if (!rangeA || !rangeB) return false;
  return rangeA.startMinutes < rangeB.endMinutes && rangeB.startMinutes < rangeA.endMinutes;
}

export function generateToken(prefix = 'CS', dateStr = '', existingTokens = [], randomFn = Math.random) {
  const cleanDate = String(dateStr || '').replaceAll('-', '');
  const tag = cleanDate.length === 8 ? cleanDate.slice(4, 8) : '0000';
  const used = new Set((existingTokens || []).map((t) => String(t).toUpperCase()));

  for (let attempt = 0; attempt < 50; attempt += 1) {
    const code = String(Math.floor(100 + randomFn() * 900));
    const candidate = `${prefix}-${tag}-${code}`.toUpperCase();
    if (!used.has(candidate)) return candidate;
  }
  return `${prefix}-${tag}-${String(Date.now()).slice(-4)}`.toUpperCase();
}

export function assignTable(
  existingReservations,
  dateStr,
  startTime,
  durationMinutes,
  guestCount,
  preference = 'Any available table'
) {
  const requestedRange = computeTimeRange(startTime, durationMinutes);
  const guests = Math.max(1, Number(guestCount) || 1);
  if (!requestedRange) return null;

  const activeBookings = (existingReservations || []).filter(
    (b) => b.reservation_date === dateStr && b.status !== 'cancelled'
  );

  const busyTableIds = new Set();
  for (const booking of activeBookings) {
    if (!booking.table_number) continue;
    const bookingRange = computeTimeRange(
      booking.reservation_time,
      booking.duration_minutes || 90
    );
    if (rangesOverlap(requestedRange, bookingRange)) {
      busyTableIds.add(booking.table_number);
    }
  }

  const eligibleBySize = TABLES.filter((t) => t.capacity >= (guests >= 7 ? 7 : guests));
  const pool = eligibleBySize.length ? eligibleBySize : [TABLES[TABLES.length - 1]];

  const preferredPool =
    preference && preference !== 'Any available table'
      ? pool.filter((t) => t.area === preference)
      : pool;

  const freePreferred = preferredPool.find((t) => !busyTableIds.has(t.id));
  if (freePreferred) {
    return {
      tableNumber: freePreferred.id,
      area: freePreferred.area,
      matchedPreference: true,
      available: true,
      timeRange: requestedRange.label
    };
  }

  const freeAny = pool.find((t) => !busyTableIds.has(t.id));
  if (freeAny) {
    return {
      tableNumber: freeAny.id,
      area: freeAny.area,
      matchedPreference: false,
      available: true,
      timeRange: requestedRange.label
    };
  }

  return {
    tableNumber: 'WAITLIST',
    area: preference || 'Any available table',
    matchedPreference: false,
    available: false,
    timeRange: requestedRange.label
  };
}

export function validateAdvancePayment({ method, reference, confirmed, amount = ADVANCE_AMOUNT_INR }) {
  const allowedMethods = new Set(['UPI', 'Card', 'NetBanking']);
  if (!allowedMethods.has(method)) {
    return { ok: false, error: 'Choose a valid advance payment method (UPI, Card, or NetBanking).' };
  }
  const cleanRef = String(reference || '').trim();
  if (cleanRef.length < 4 || cleanRef.length > 64) {
    return { ok: false, error: 'Enter a payment / UPI reference ID (at least 4 characters).' };
  }
  if (!confirmed) {
    return { ok: false, error: 'Please confirm the ₹200 advance payment to reserve your table.' };
  }
  if (Number(amount) !== ADVANCE_AMOUNT_INR) {
    return { ok: false, error: `Advance amount must be ₹${ADVANCE_AMOUNT_INR}.` };
  }
  return {
    ok: true,
    amount: ADVANCE_AMOUNT_INR,
    method,
    reference: cleanRef
  };
}

export function estimateBulkOrderTotal({ bookingType, quantity, packageId }) {
  const qty = Math.max(1, Math.floor(Number(quantity) || 0));
  const pkg = BULK_PACKAGES[packageId] || BULK_PACKAGES.sweets_classic;
  const itemsTotal = qty * pkg.unitPrice;
  const hallCharge = bookingType === 'full_hotel' ? FULL_HOTEL_BASE_RATE : 0;
  const estimatedTotal = itemsTotal + hallCharge;
  const suggestedAdvance = Math.round(estimatedTotal * 0.2);
  return {
    bookingType,
    quantity: qty,
    packageLabel: pkg.label,
    unitLabel: pkg.unitLabel,
    itemsTotal,
    hallCharge,
    estimatedTotal,
    suggestedAdvance
  };
}
