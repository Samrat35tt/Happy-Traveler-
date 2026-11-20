import assert from 'assert';
import fs from 'fs';
import path from 'path';
import {
  requestUserAccountDeletion,
  cancelUserAccountDeletion,
  getActiveDeletionRequest,
  processScheduledAccountDeletions,
  purgeUserPermanently,
  loadDeletionRequests,
  saveDeletionRequests,
  calculateDaysRemaining,
} from '../lib/family/deletion-service';
import {
  loadDiskProfile,
  saveDiskProfile,
  getExplicitUserPreferences,
  updateExplicitUserPreferences,
} from '../lib/intelligence/traveler-understanding-engine';

async function runVerification() {
  console.log('================================================================');
  console.log(' HappyTraveler Verification: Account Deletion (30-Day Grace Period) & Location Persistence');
  console.log('================================================================\n');

  const testUserId = typeof crypto !== 'undefined' && crypto.randomUUID ? crypto.randomUUID() : '33333333-3333-4333-c333-333333333333';
  const testEmail = `traveler-${Date.now()}@example.com`;

  // ─────────────────────────────────────────────────────────────────────────
  // TEST 1: Location & Preferred Destinations Persistence across reloads
  // ─────────────────────────────────────────────────────────────────────────
  console.log('[TEST 1] Verifying Location and Preferred Destinations Persistence...');

  const initialProfile = {
    id: testUserId,
    email: testEmail,
    fullName: 'Test Traveler Person',
    location: 'Barcelona, Spain',
    travelStyle: 'Family Focused',
    preferredDestinations: ['Mallorca, Spain', 'Rome, Italy', 'Cancun, Mexico'],
    preferredLanguage: 'en',
  };

  // 1.1 Persist to disk profile
  saveDiskProfile(testUserId, initialProfile);
  // 1.2 Persist to explicit preferences
  updateExplicitUserPreferences(testUserId, {
    travelStyle: initialProfile.travelStyle,
    preferredDestinations: initialProfile.preferredDestinations,
  });

  // Simulate page reload: re-read from disk and explicit preferences
  const reloadedDisk = loadDiskProfile(testUserId);
  const reloadedPrefs = getExplicitUserPreferences(testUserId);

  assert.strictEqual(reloadedDisk.location, 'Barcelona, Spain', 'Location should persist on disk reload');
  assert.deepStrictEqual(
    reloadedPrefs.preferredDestinations,
    ['Mallorca, Spain', 'Rome, Italy', 'Cancun, Mexico'],
    'Preferred destinations should persist in explicit preferences'
  );
  assert.deepStrictEqual(
    reloadedDisk.preferredDestinations,
    ['Mallorca, Spain', 'Rome, Italy', 'Cancun, Mexico'],
    'Preferred destinations should persist on disk reload'
  );
  console.log('✓ TEST 1 PASSED: Location ("Barcelona, Spain") and 3 destinations persist across simulated reloads.\n');

  // ─────────────────────────────────────────────────────────────────────────
  // TEST 2: Request Account Deletion creates 30-day grace period
  // ─────────────────────────────────────────────────────────────────────────
  console.log('[TEST 2] Verifying Account Deletion Request with 30-Day Grace Period...');

  const delRecord = await requestUserAccountDeletion(
    testUserId,
    'Relocating abroad',
    testEmail,
    initialProfile.fullName
  );

  assert(delRecord.id.startsWith('del_'), 'Deletion record should have valid id');
  assert.strictEqual(delRecord.status, 'PENDING', 'Deletion status should be PENDING');
  assert.strictEqual(delRecord.userId, testUserId, 'UserId should match');
  assert.strictEqual(delRecord.reason, 'Relocating abroad', 'Reason should be recorded');

  const requestedAtTime = new Date(delRecord.requestedAt).getTime();
  const scheduledTime = new Date(delRecord.scheduledFor).getTime();
  const diffDays = Math.round((scheduledTime - requestedAtTime) / (24 * 60 * 60 * 1000));
  assert.strictEqual(diffDays, 30, 'Scheduled purge date must be exactly 30 days after request');

  const daysRem = calculateDaysRemaining(delRecord.scheduledFor);
  assert(daysRem === 30 || daysRem === 29, `Days remaining should be ~30 (got ${daysRem})`);

  // Verify active deletion lookup
  const activeReq = getActiveDeletionRequest(testUserId);
  assert(activeReq !== null, 'Active deletion request should be returned');
  assert.strictEqual(activeReq?.id, delRecord.id, 'Active request ID should match');
  assert.strictEqual(activeReq?.daysRemaining, daysRem, 'Days remaining should be calculated');

  // Verify disk profile is updated with DELETION_REQUESTED
  const diskProfilesFile = path.join(process.cwd(), 'data', 'user-profiles.json');
  const diskProfilesData = JSON.parse(fs.readFileSync(diskProfilesFile, 'utf-8'));
  assert.strictEqual(
    diskProfilesData[testUserId]?.accountStatus,
    'DELETION_REQUESTED',
    'User profile accountStatus must be DELETION_REQUESTED'
  );
  console.log(`✓ TEST 2 PASSED: 30-day grace period initiated. Scheduled purge in ${diffDays} days (${delRecord.scheduledFor}).\n`);

  // ─────────────────────────────────────────────────────────────────────────
  // TEST 3: Admin & User Cancellation / Stop Deletion
  // ─────────────────────────────────────────────────────────────────────────
  console.log('[TEST 3] Verifying Stop Deletion / Cancellation functionality...');

  const cancelResult = await cancelUserAccountDeletion(testUserId, 'ADMIN');
  assert.strictEqual(cancelResult.success, true, 'Cancellation should succeed');
  assert(cancelResult.message.includes('stopped by admin'), 'Message should indicate admin stopped deletion');

  // Verify no active deletion request exists anymore
  const activeReqAfterCancel = getActiveDeletionRequest(testUserId);
  assert.strictEqual(activeReqAfterCancel, null, 'Active deletion request should be null after cancellation');

  // Verify disk profile is restored to ACTIVE
  const diskProfilesAfterCancel = JSON.parse(fs.readFileSync(diskProfilesFile, 'utf-8'));
  assert.strictEqual(
    diskProfilesAfterCancel[testUserId]?.accountStatus,
    'ACTIVE',
    'User profile accountStatus must be restored to ACTIVE'
  );
  console.log('✓ TEST 3 PASSED: Account deletion stopped, request marked CANCELLED, user reactivated to ACTIVE.\n');

  // ─────────────────────────────────────────────────────────────────────────
  // TEST 4: Automatic Purge after 30 Days (Zero manual intervention required)
  // ─────────────────────────────────────────────────────────────────────────
  console.log('[TEST 4] Verifying Automated 30-Day Purge Execution...');

  const purgeTestUserId = typeof crypto !== 'undefined' && crypto.randomUUID ? crypto.randomUUID() : '44444444-4444-4444-d444-444444444444';
  saveDiskProfile(purgeTestUserId, {
    id: purgeTestUserId,
    email: `autopurge-${Date.now()}@example.com`,
    fullName: 'Auto Purge User',
    accountStatus: 'DELETION_REQUESTED',
  });

  // Create an expired deletion request scheduled 31 days ago (requested 61 days ago)
  const expiredScheduledDate = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString(); // 1 day ago (grace period ended)
  const expiredRequestedDate = new Date(Date.now() - 31 * 24 * 60 * 60 * 1000).toISOString();
  const expiredReqId = `del_expired_${Date.now()}`;

  const store = loadDeletionRequests();
  store[expiredReqId] = {
    id: expiredReqId,
    userId: purgeTestUserId,
    status: 'PENDING',
    reason: 'Grace period completed test',
    requestedAt: expiredRequestedDate,
    scheduledFor: expiredScheduledDate,
  };
  saveDeletionRequests(store);

  // Run the automatic scheduler
  const autoPurgeResult = await processScheduledAccountDeletions();
  console.log(`Auto purge processed: ${autoPurgeResult.processed} users purged.`);

  assert(
    autoPurgeResult.purgedUserIds.includes(purgeTestUserId),
    `User ${purgeTestUserId} should be purged by automatic scheduler`
  );

  // Verify user profile is deleted from disk
  const diskProfilesAfterAutoPurge = JSON.parse(fs.readFileSync(diskProfilesFile, 'utf-8'));
  assert.strictEqual(
    diskProfilesAfterAutoPurge[purgeTestUserId],
    undefined,
    'User profile must be completely wiped from durable storage after 30-day purge'
  );

  // Verify deletion request record is marked COMPLETED
  const updatedStore = loadDeletionRequests();
  assert.strictEqual(
    updatedStore[expiredReqId].status,
    'COMPLETED',
    'Expired deletion request must be marked COMPLETED'
  );
  assert(
    Boolean(updatedStore[expiredReqId].completedAt),
    'completedAt timestamp must be recorded'
  );

  console.log('✓ TEST 4 PASSED: Expired request automatically purged from all systems without manual intervention.\n');

  // Cleanup test user
  await purgeUserPermanently(testUserId);

  console.log('================================================================');
  console.log(' ALL 4 VERIFICATION SUITES PASSED (100% SUCCESS)');
  console.log('================================================================');
}

runVerification().catch((err) => {
  console.error('VERIFICATION FAILED:', err);
  process.exit(1);
});
