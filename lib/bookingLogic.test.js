import test from 'node:test';
import assert from 'node:assert/strict';
import {
  ADVANCE_AMOUNT_INR,
  assignTable,
  computeTimeRange,
  estimateBulkOrderTotal,
  formatMinutesToTime,
  generateToken,
  normalizeSupabaseUrl,
  parseTimeToMinutes,
  rangesOverlap,
  validateAdvancePayment
} from './bookingLogic.js';

test('normalizeSupabaseUrl strips accidental /rest/v1 and trailing slashes', () => {
  assert.equal(
    normalizeSupabaseUrl('https://abc123.supabase.co/rest/v1'),
    'https://abc123.supabase.co'
  );
  assert.equal(
    normalizeSupabaseUrl('https://abc123.supabase.co/rest/v1/'),
    'https://abc123.supabase.co'
  );
  assert.equal(
    normalizeSupabaseUrl('https://abc123.supabase.co/auth/v1/'),
    'https://abc123.supabase.co'
  );
  assert.equal(
    normalizeSupabaseUrl('  https://abc123.supabase.co///  '),
    'https://abc123.supabase.co'
  );
  assert.equal(normalizeSupabaseUrl(''), '');
});

test('parseTimeToMinutes and formatMinutesToTime round-trip AM/PM accurately', () => {
  assert.equal(parseTimeToMinutes('12:00 AM'), 0);
  assert.equal(parseTimeToMinutes('9:00 AM'), 540);
  assert.equal(parseTimeToMinutes('12:00 PM'), 720);
  assert.equal(parseTimeToMinutes('6:00 PM'), 1080);
  assert.equal(parseTimeToMinutes('bad time'), null);

  assert.equal(formatMinutesToTime(0), '12:00 AM');
  assert.equal(formatMinutesToTime(720), '12:00 PM');
  assert.equal(formatMinutesToTime(1170), '7:30 PM');
});

test('computeTimeRange computes exact dining window labels', () => {
  const morning = computeTimeRange('10:30 AM', 90);
  assert.equal(morning.label, '10:30 AM – 12:00 PM');

  const evening = computeTimeRange('6:00 PM', 90);
  assert.equal(evening.label, '6:00 PM – 7:30 PM');

  const twoHour = computeTimeRange('7:00 PM', 120);
  assert.equal(twoHour.label, '7:00 PM – 9:00 PM');

  assert.equal(computeTimeRange('invalid', 90), null);
});

test('rangesOverlap detects conflicts and allows back-to-back bookings', () => {
  const slot1 = computeTimeRange('12:00 PM', 90); // 12:00 - 1:30
  const slot2 = computeTimeRange('1:30 PM', 90);  // 1:30 - 3:00 (back-to-back)
  const slot3 = computeTimeRange('1:00 PM', 60);  // 1:00 - 2:00 (overlaps)

  assert.equal(rangesOverlap(slot1, slot2), false);
  assert.equal(rangesOverlap(slot1, slot3), true);
});

test('generateToken produces readable unique tokens', () => {
  const fixed = () => 0.5;
  const first = generateToken('CS', '2026-12-24', [], fixed);
  assert.equal(first, 'CS-1224-550');

  const second = generateToken('CS', '2026-12-24', ['CS-1224-550'], () => 0.25);
  assert.equal(second, 'CS-1224-325');
  assert.notEqual(first, second);
});

test('assignTable avoids overlapping table numbers and respects preferences', () => {
  const existing = [
    {
      reservation_date: '2026-12-24',
      reservation_time: '6:00 PM',
      duration_minutes: 90,
      table_number: 'T-05',
      status: 'confirmed'
    },
    {
      reservation_date: '2026-12-24',
      reservation_time: '6:00 PM',
      duration_minutes: 90,
      table_number: 'T-06',
      status: 'pending'
    }
  ];

  // T-05 and T-06 are busy; T-07 (Window, capacity 6) should be assigned.
  const assignment = assignTable(existing, '2026-12-24', '6:00 PM', 90, 2, 'Window table');
  assert.equal(assignment.tableNumber, 'T-07');
  assert.equal(assignment.matchedPreference, true);
  assert.equal(assignment.timeRange, '6:00 PM – 7:30 PM');

  // Cancelled booking should free its table.
  const cancelled = [{ ...existing[0], status: 'cancelled' }];
  const freeAgain = assignTable(cancelled, '2026-12-24', '6:00 PM', 90, 2, 'Window table');
  assert.equal(freeAgain.tableNumber, 'T-05');

  // Large party (7+) receives T-10.
  const large = assignTable([], '2026-12-24', '12:00 PM', 90, 7, 'Any available table');
  assert.equal(large.tableNumber, 'T-10');
});

test('validateAdvancePayment enforces ₹200 confirmation and reference', () => {
  assert.equal(ADVANCE_AMOUNT_INR, 200);
  assert.equal(validateAdvancePayment({ method: 'UPI', reference: '12', confirmed: true }).ok, false);
  assert.equal(validateAdvancePayment({ method: 'UPI', reference: 'UTR123456', confirmed: false }).ok, false);
  assert.equal(validateAdvancePayment({ method: 'Cash', reference: 'UTR123456', confirmed: true }).ok, false);

  const valid = validateAdvancePayment({ method: 'UPI', reference: 'UTR987654321', confirmed: true });
  assert.equal(valid.ok, true);
  assert.equal(valid.amount, 200);
  assert.equal(valid.reference, 'UTR987654321');
});

test('estimateBulkOrderTotal calculates bulk sweets and full hotel totals correctly', () => {
  const bulk = estimateBulkOrderTotal({
    bookingType: 'bulk_order',
    quantity: 10,
    packageId: 'sweets_classic'
  });
  assert.equal(bulk.hallCharge, 0);
  assert.equal(bulk.estimatedTotal, 5200);
  assert.equal(bulk.suggestedAdvance, 1040);

  const hotel = estimateBulkOrderTotal({
    bookingType: 'full_hotel',
    quantity: 50,
    packageId: 'full_dining'
  });
  assert.equal(hotel.hallCharge, 15000);
  assert.equal(hotel.estimatedTotal, 34000);
  assert.equal(hotel.suggestedAdvance, 6800);
});
