import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { STATIC_MIGRATIONS } from '../server/db/migrationSource.ts';
import { getKnex } from '../server/db.ts';
import { maskIdNumber } from '../server/services/restaurant/hotelSharedUtils.ts';
import { exportWorkspaceCsv, globalWorkspaceSearch } from '../server/services/workspaceService.ts';
import type { AuthContext } from '../server/auth.ts';

after(async () => {
  try {
    await getKnex().destroy();
  } catch {
    // ignore if uninitialized
  }
});

test('Every migration file on disk is registered in STATIC_MIGRATIONS', () => {
  const migDir = path.resolve(process.cwd(), 'src/server/migrations');
  const diskFiles = fs
    .readdirSync(migDir)
    .filter((f) => f.endsWith('.ts'))
    .sort();
  const registered = Object.keys(STATIC_MIGRATIONS).sort();
  assert.deepEqual(
    registered,
    diskFiles,
    'Every file in src/server/migrations/ must be registered in src/server/db/migrationSource.ts',
  );
});

test('maskIdNumber masks plaintext identity numbers and is idempotent', () => {
  assert.equal(maskIdNumber(''), '');
  assert.equal(maskIdNumber('1234'), '••••');
  const masked = maskIdNumber('CI-00481920');
  assert.ok(masked.includes('••'), `expected masked output, got: ${masked}`);
  assert.ok(!masked.includes('004819'), 'plaintext middle digits must not leak');
  assert.equal(maskIdNumber(masked), masked, 're-masking must be idempotent');
});

test('workspaceService fails closed when planFeatures is missing for non-super-admins', async () => {
  const incompleteAuth = {
    sessionId: 'sess_test',
    userId: 'usr_test',
    email: 'staff@test.ci',
    emailAddress: 'staff@test.ci',
    username: 'staff',
    fullName: 'Staff Test',
    role: 'OWNER',
    userStatus: 'ACTIVE',
    restaurantId: 'resto_nonexistent',
    restaurantName: 'Test',
    restaurantSlug: 'test',
    restaurantLogoUrl: null,
    restaurantStatus: 'ACTIVE',
    planCode: null,
    planName: null,
    planFeatures: null,
    permissions: ['hotel:read', 'orders:read', 'finance:read'],
  } as AuthContext;

  await assert.rejects(
    () => exportWorkspaceCsv(incompleteAuth, 'stays'),
    /Module non inclus/i,
  );

  const searchRes = await globalWorkspaceSearch(incompleteAuth, 'alpha');
  assert.equal(searchRes.total, 0);
});
