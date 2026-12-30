import assert from 'node:assert/strict';
import test from 'node:test';
import { hasNewPendingForStation } from '../restaurant/kitchen/kdsSound.ts';

test('hasNewPendingForStation triggers only for unseen PENDING items matching the active station', () => {
  const known = new Set(['item_old_kitchen', 'item_old_bar']);

  const existingOrders = [
    {
      items: [
        { id: 'item_old_kitchen', prepStatus: 'PENDING' as const, station: 'KITCHEN' as const },
        { id: 'item_old_bar', prepStatus: 'PENDING' as const, station: 'BAR' as const },
      ],
    },
  ];
  assert.equal(hasNewPendingForStation(existingOrders as never, known, 'ALL'), false);

  const newBarOrder = [
    {
      items: [
        { id: 'item_new_bar', prepStatus: 'PENDING' as const, station: 'BAR' as const },
      ],
    },
  ];
  assert.equal(hasNewPendingForStation(newBarOrder as never, known, 'KITCHEN'), false);
  assert.equal(hasNewPendingForStation(newBarOrder as never, known, 'BAR'), true);
  assert.equal(hasNewPendingForStation(newBarOrder as never, known, 'ALL'), true);

  const newAlreadyPreparing = [
    {
      items: [
        { id: 'item_prep', prepStatus: 'PREPARING' as const, station: 'KITCHEN' as const },
      ],
    },
  ];
  assert.equal(hasNewPendingForStation(newAlreadyPreparing as never, known, 'KITCHEN'), false);

  const newKitchenOrder = [
    {
      items: [
        { id: 'item_new_kitchen', prepStatus: 'PENDING' as const, station: 'KITCHEN' as const },
      ],
    },
  ];
  assert.equal(hasNewPendingForStation(newKitchenOrder as never, known, 'KITCHEN'), true);
  assert.equal(hasNewPendingForStation(newKitchenOrder as never, known, 'BAR'), false);
});
