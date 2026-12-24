import assert from 'node:assert/strict';
import test from 'node:test';
import { MENU_CATEGORIES, MENU_ITEMS, filterMenuItems } from './menuData.js';

test('menu contains between 15 and 20 authentic pure-veg items', () => {
  assert.ok(
    MENU_ITEMS.length >= 15 && MENU_ITEMS.length <= 20,
    `Expected 15-20 dishes, got ${MENU_ITEMS.length}`
  );
  const validCategoryIds = new Set(
    MENU_CATEGORIES.filter((c) => c.id !== 'all').map((c) => c.id)
  );
  const seenIds = new Set();

  for (const item of MENU_ITEMS) {
    assert.ok(item.id && !seenIds.has(item.id), `Duplicate or missing id: ${item.id}`);
    seenIds.add(item.id);
    assert.ok(validCategoryIds.has(item.category), `Invalid category: ${item.category}`);
    assert.ok(typeof item.name === 'string' && item.name.trim().length > 0);
    assert.ok(typeof item.description === 'string' && item.description.trim().length > 0);
    assert.ok(typeof item.price === 'number' && item.price > 0);
    assert.equal(item.veg, true);
  }
});

test('filterMenuItems filters by category and defaults to all items', () => {
  assert.equal(filterMenuItems('all').length, MENU_ITEMS.length);
  assert.equal(filterMenuItems().length, MENU_ITEMS.length);
  const himachali = filterMenuItems('himachali');
  assert.ok(himachali.length >= 4);
  assert.ok(himachali.every((item) => item.category === 'himachali'));
  assert.equal(filterMenuItems('nonexistent').length, 0);
});
