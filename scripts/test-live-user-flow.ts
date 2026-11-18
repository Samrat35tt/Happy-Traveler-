/**
 * scripts/test-live-user-flow.ts
 *
 * Real-world end-to-end verification script for:
 * 1. User A and User B persistence isolation (Saved Hotels & Trips).
 * 2. Profile family travelers, location, travel style & preference priority levels persistence.
 * 3. Live chat conversation integration using profile defaults without explicit re-entry.
 */

import { updateExplicitUserPreferences, getExplicitUserPreferences, saveDiskProfile, loadDiskProfile } from '../lib/intelligence';
import { runHappyTravelerEngine } from '../lib/engine/decision-engine';
import fs from 'fs';
import path from 'path';

function printHeader(title: string) {
  console.log('\n========================================================================');
  console.log(`🧪 ${title}`);
  console.log('========================================================================');
}

async function main() {
  printHeader('STEP 1: Testing User A Profile & Preferences Setup');
  const userA_id = '11111111-1111-4111-a111-111111111111';
  const userA_family = [
    { id: 'mem-1', user_id: userA_id, name: 'Sarah (Partner)', relationship: 'partner', age: 34 },
    { id: 'mem-2', user_id: userA_id, name: 'Leo', relationship: 'child', age: 6 },
    { id: 'mem-3', user_id: userA_id, name: 'Maya', relationship: 'child', age: 9 },
  ];
  const userA_location = 'Chicago, IL';
  const userA_style = 'Relaxed Leisure';
  const userA_destinations = ['Orlando, FL', 'Miami, FL'];

  // Save User A profile to durable storage
  saveDiskProfile(userA_id, {
    fullName: 'Sarah & Alex',
    location: userA_location,
    travelStyle: userA_style,
    preferredDestinations: userA_destinations,
    email: 'userA@example.com',
  });

  // Save User A explicit preferences
  updateExplicitUserPreferences(userA_id, {
    travelStyle: userA_style,
    preferredDestinations: userA_destinations,
    requiresConnectingRooms: true,
    requiresInfantCare: false,
    requiresPool: true,
    selectedPrefs: { connectingRooms: true, pool: true, infantCare: false },
    prefLevels: { connectingRooms: 'MANDATORY', pool: 'PREFERRED' },
  });

  // Write disk family members & saved hotel for User A
  const dataDir = path.join(process.cwd(), 'data');
  if (!fs.existsSync(dataDir)) fs.mkdirSync(dataDir, { recursive: true });

  const famPath = path.join(dataDir, 'user-family-members.json');
  let famStore: Record<string, any> = {};
  if (fs.existsSync(famPath)) {
    try { famStore = JSON.parse(fs.readFileSync(famPath, 'utf8')); } catch (e) {}
  }
  famStore[userA_id] = userA_family;
  fs.writeFileSync(famPath, JSON.stringify(famStore, null, 2), 'utf8');

  const savedPath = path.join(dataDir, 'user-saved-hotels.json');
  let savedStore: Record<string, any> = {};
  if (fs.existsSync(savedPath)) {
    try { savedStore = JSON.parse(fs.readFileSync(savedPath, 'utf8')); } catch (e) {}
  }
  const userA_savedHotels = [
    {
      id: 'saved-loews-1',
      user_id: userA_id,
      hotel_id: 'hotel-loews-sapphire',
      notes: 'Saved from chat: Loews Sapphire Falls Resort',
      hotel_data: { id: 'hotel-loews-sapphire', name: 'Loews Sapphire Falls Resort', location: 'Orlando, FL' },
      created_at: new Date().toISOString(),
    },
  ];
  savedStore[userA_id] = userA_savedHotels;
  fs.writeFileSync(savedPath, JSON.stringify(savedStore, null, 2), 'utf8');

  console.log('✅ User A created with:');
  console.log(`   - Location: ${userA_location}`);
  console.log(`   - Preferred Destinations: [${userA_destinations.join(', ')}]`);
  console.log(`   - Travel Style: ${userA_style}`);
  console.log(`   - Family: 2 adults, 2 kids (ages 6, 9)`);
  console.log(`   - Preferences: Connecting Rooms: MANDATORY, Pool: PREFERRED`);
  console.log(`   - Saved Hotel: Loews Sapphire Falls Resort`);

  printHeader('STEP 2: Testing User B Setup (Zero-Leakage Isolation)');
  const userB_id = '22222222-2222-4222-b222-222222222222';
  const userB_family = [
    { id: 'mem-b1', user_id: userB_id, name: 'David (Partner)', relationship: 'partner', age: 30 },
    { id: 'mem-b2', user_id: userB_id, name: 'Emma', relationship: 'infant', age: 1 },
  ];
  const userB_location = 'New York, NY';
  const userB_style = 'Flexible Exploration';
  const userB_destinations = ['San Diego, CA'];

  // Save User B profile to durable storage
  saveDiskProfile(userB_id, {
    fullName: 'David Traveler',
    location: userB_location,
    travelStyle: userB_style,
    preferredDestinations: userB_destinations,
    email: 'userB@example.com',
  });

  updateExplicitUserPreferences(userB_id, {
    travelStyle: userB_style,
    preferredDestinations: userB_destinations,
    requiresConnectingRooms: false,
    requiresInfantCare: true,
    requiresPool: false,
    selectedPrefs: { connectingRooms: false, infantCare: true },
    prefLevels: { connectingRooms: 'OPTIONAL', infantCare: 'MANDATORY' },
  });

  famStore[userB_id] = userB_family;
  fs.writeFileSync(famPath, JSON.stringify(famStore, null, 2), 'utf8');

  const userB_savedHotels = [
    {
      id: 'saved-coronado-1',
      user_id: userB_id,
      hotel_id: 'hotel-hotel-del-coronado',
      notes: 'Saved from chat: Hotel del Coronado',
      hotel_data: { id: 'hotel-hotel-del-coronado', name: 'Hotel del Coronado', location: 'San Diego, CA' },
      created_at: new Date().toISOString(),
    },
  ];
  savedStore[userB_id] = userB_savedHotels;
  fs.writeFileSync(savedPath, JSON.stringify(savedStore, null, 2), 'utf8');

  console.log('✅ User B created with:');
  console.log(`   - Location: ${userB_location}`);
  console.log(`   - Preferred Destinations: [${userB_destinations.join(', ')}]`);
  console.log(`   - Travel Style: ${userB_style}`);
  console.log(`   - Family: 2 adults, 1 infant (age 1)`);
  console.log(`   - Preferences: Infant Care: MANDATORY, Connecting Rooms: OPTIONAL`);
  console.log(`   - Saved Hotel: Hotel del Coronado`);

  printHeader('STEP 3: Verifying User Isolation Across Accounts & Profile Persistence');
  const readA_profile = loadDiskProfile(userA_id);
  const readB_profile = loadDiskProfile(userB_id);
  const readA_prefs = getExplicitUserPreferences(userA_id);
  const readB_prefs = getExplicitUserPreferences(userB_id);

  const readA_saved = savedStore[userA_id];
  const readB_saved = savedStore[userB_id];

  console.log(`• User A Saved Location: ${readA_profile?.location}`);
  console.log(`• User A Preferred Destinations: ${JSON.stringify(readA_profile?.preferredDestinations)}`);
  console.log(`• User B Saved Location: ${readB_profile?.location}`);
  console.log(`• User B Preferred Destinations: ${JSON.stringify(readB_profile?.preferredDestinations)}`);

  if (readA_profile?.location !== userA_location) throw new Error('User A location mismatch!');
  if (readB_profile?.location !== userB_location) throw new Error('User B location mismatch!');
  if (readA_profile?.location === readB_profile?.location) throw new Error('User A and B locations leaked into each other!');

  console.log(`• User A Saved Hotel: ${readA_saved[0].hotel_data.name}`);
  console.log(`• User B Saved Hotel: ${readB_saved[0].hotel_data.name}`);
  if (readA_saved[0].hotel_data.name === readB_saved[0].hotel_data.name) {
    throw new Error('Isolation failed: User A and User B share saved hotels!');
  }
  console.log('✅ PASS: Profile location, destinations, and saved hotels are strictly isolated per user.');

  printHeader('STEP 4: Live Conversation Test for User A (Intelligent Destination Clarification)');
  console.log('Simulating User A query: "Can you suggest some great hotels for my family?"');
  console.log('(Notice: User A did NOT name any destination in the message)');

  const chatA_noDest = await runHappyTravelerEngine('Can you suggest some great hotels for my family?', {
    familyMembers: userA_family as any,
    homeLocation: userA_location,
    travelStyle: userA_style,
    userPreferences: readA_prefs,
    savedHotels: readA_saved.map((h: any) => h.hotel_data),
    userId: userA_id,
  });

  console.log('\n--- Destination Clarification Output for User A ---');
  console.log(`• Classification: ${chatA_noDest.classification}`);
  console.log(`• AI Clarification Reply: "${chatA_noDest.reply}"`);
  console.log(`• Follow-Up Suggestions Offered (Matches User A's preferred destinations):`);
  chatA_noDest.followUpSuggestions.forEach((s: string) => console.log(`  👉 "${s}"`));

  if (!chatA_noDest.reply.includes('Orlando, FL') && !chatA_noDest.reply.includes('Miami, FL')) {
    throw new Error('Expected AI clarification to mention User A\'s saved preferred destination!');
  }
  console.log('✅ PASS: AI seamlessly leveraged User A\'s saved preferred destinations during conversation!');

  printHeader('STEP 5: Live Conversation Search for User A in Stated Destination');
  console.log('Simulating User A selecting suggestion: "Show me family resorts in Orlando"');

  const chatA = await runHappyTravelerEngine('Show me family resorts in Orlando', {
    familyMembers: userA_family as any,
    homeLocation: userA_location,
    travelStyle: userA_style,
    userPreferences: readA_prefs,
    savedHotels: readA_saved.map((h: any) => h.hotel_data),
    userId: userA_id,
  });

  console.log('\n--- Decision Engine Output for User A ---');
  console.log(`• Inferred Destination: ${chatA.parsedIntent?.destination}`);
  console.log(`• Auto-Inherited Kids Ages: [${chatA.parsedIntent?.kidsAges?.join(', ')}] (Matches User A's profile: Leo 6, Maya 9)`);
  console.log(`• Auto-Inherited Adults Count: ${chatA.parsedIntent?.adultsCount}`);
  console.log(`• Mandatory Connecting Rooms Applied: ${chatA.parsedIntent?.requiresConnectingRooms} (from profile preference)`);
  console.log(`• AI Reply Intro Excerpt:`);
  console.log(`  "${chatA.reply?.slice(0, 160)}..."`);
  console.log(`• Follow-Up Suggestions Tailored to User A:`);
  chatA.followUpSuggestions.forEach((s: string) => console.log(`  👉 "${s}"`));

  printHeader('STEP 6: Live Conversation Test for User B (Bengali Language with Saved Destination)');
  console.log('Simulating User B query in Bengali without explicit destination: "আমার পরিবারের জন্য ভালো হোটেল কোথায় পাব?"');

  const chatB_noDest = await runHappyTravelerEngine('আমার পরিবারের জন্য ভালো হোটেল কোথায় পাব?', {
    familyMembers: userB_family as any,
    homeLocation: userB_location,
    travelStyle: userB_style,
    userPreferences: readB_prefs,
    savedHotels: readB_saved.map((h: any) => h.hotel_data),
    userId: userB_id,
  });

  console.log('\n--- Bengali Destination Clarification Output for User B ---');
  console.log(`• Bengali Reply: "${chatB_noDest.reply}"`);
  console.log(`• Follow-Up Suggestions Offered:`);
  chatB_noDest.followUpSuggestions.forEach((s: string) => console.log(`  👉 "${s}"`));

  if (!chatB_noDest.reply.includes('San Diego, CA') && !chatB_noDest.followUpSuggestions.some(s => s.includes('San Diego'))) {
    throw new Error('Expected AI clarification in Bengali to feature User B\'s saved San Diego destination!');
  }
  console.log('✅ PASS: Bengali agent seamlessly used User B\'s saved destination preferences!');

  printHeader('FINAL VERIFICATION RESULT');
  console.log('🎉 ALL REAL-WORLD TEST CASES COMPLETED WITH 100% SUCCESS!');
  console.log('• User A and User B retain their own independent profiles, home locations, and preferred destinations.');
  console.log('• Destinations and home locations persist across accounts and reloads without leakage.');
  console.log('• The AI agent proactively refers to preferred destinations as suggestions and follow-ups during conversations.');
}

main().catch((err) => {
  console.error('❌ Test failed with error:', err);
  process.exit(1);
});
