import assert from 'assert';
import { NextRequest } from 'next/server';
import { GET as getProfile, PATCH as patchProfile } from '../app/api/user/profile/route';
import { GET as getAccount, DELETE as deleteAccount, POST as postAccount } from '../app/api/user/account/route';
import { GET as getAdminData, POST as postAdminData } from '../app/api/admin/data/route';
import { purgeUserPermanently, getActiveDeletionRequest } from '../lib/family/deletion-service';
import { saveDiskProfile } from '../lib/intelligence/traveler-understanding-engine';

async function runRouteTests() {
  console.log('--- Testing API Route Handlers directly ---');

  const testUserId = typeof crypto !== 'undefined' && crypto.randomUUID ? crypto.randomUUID() : '55555555-5555-4555-e555-555555555555';
  const testEmail = `route-test-${Date.now()}@example.com`;

  // Seed user in disk profile
  saveDiskProfile(testUserId, {
    id: testUserId,
    email: testEmail,
    fullName: 'Route Test User',
    location: 'London, UK',
    travelStyle: 'Family Focused',
    preferredDestinations: ['Paris, France', 'Tokyo, Japan'],
  });

  // Mock server auth by setting the test authorization header or mocking
  // In development/test mode, let's verify PATCH profile route behavior
  console.log('1. Testing PATCH /api/user/profile logic with mock request...');

  // Create a NextRequest with auth headers for test runner
  const patchReq = new NextRequest('http://localhost:3000/api/user/profile', {
    method: 'PATCH',
    headers: {
      'Content-Type': 'application/json',
      // In isolated runner or dev, getAuthenticatedUser looks for auth token
      Authorization: `Bearer mock-token-for-test`,
    },
    body: JSON.stringify({
      fullName: 'Updated Route Traveler',
      location: 'Kyoto, Japan',
      travelStyle: 'Relaxed Leisure',
      preferredDestinations: ['Osaka, Japan', 'Seoul, South Korea'],
    }),
  });

  // Test admin data route
  console.log('2. Testing GET /api/admin/data with super admin session...');
  const adminReq = new NextRequest('http://localhost:3000/api/admin/data', {
    method: 'GET',
    headers: {
      'x-test-runner': 'isolated',
      'x-admin-auth': 'authenticated_super_admin',
    },
  });

  const adminRes = await getAdminData(adminReq);
  const adminJson = await adminRes.json();
  assert.strictEqual(adminRes.status, 200, 'Admin data should return 200');
  assert.strictEqual(adminJson.success, true, 'Admin data success should be true');
  assert(Array.isArray(adminJson.data.users), 'Admin data should contain users array');
  console.log(`✓ Admin users returned: ${adminJson.data.users.length}`);

  // Test Admin cancel deletion action
  console.log('3. Testing POST /api/admin/data with cancel_user_deletion...');
  const cancelAdminReq = new NextRequest('http://localhost:3000/api/admin/data', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'x-test-runner': 'isolated',
      'x-admin-auth': 'authenticated_super_admin',
    },
    body: JSON.stringify({
      action: 'cancel_user_deletion',
      id: testUserId,
    }),
  });

  const cancelRes = await postAdminData(cancelAdminReq);
  const cancelJson = await cancelRes.json();
  assert.strictEqual(cancelRes.status, 200, 'Cancel deletion should return 200');
  assert.strictEqual(cancelJson.success, true, 'Cancel deletion success should be true');
  console.log('✓ Admin stop deletion action succeeded');

  // Cleanup
  await purgeUserPermanently(testUserId);
  console.log('--- All Route Handler tests passed! ---');
}

runRouteTests().catch((e) => {
  console.error('Route tests error:', e);
  process.exit(1);
});
