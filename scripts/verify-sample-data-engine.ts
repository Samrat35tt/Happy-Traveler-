import fs from 'fs';
import path from 'path';
import { parseFullCsv } from '../lib/engine/csv-parser';
import { syncUploadedHotels, runHappyTravelerEngine } from '../lib/engine/decision-engine';
import { evaluateHotelRAG } from '../lib/engine/rag-engine';
import { HotelRecord, ParsedTripIntent } from '../lib/engine/types';

function assert(condition: boolean, message: string) {
  if (!condition) {
    console.error(`❌ FAILED: ${message}`);
    process.exit(1);
  }
  console.log(`  ✓ ${message}`);
}

async function runVerification() {
  console.log('\n============================================================');
  console.log('🧪 Verifying HappyTraveler Sample Data Ingestion & RAG Engine');
  console.log('============================================================\n');

  // 1. Read the sample CSV
  const csvPath = path.join(process.cwd(), 'public/sample-data/happytraveler-orlando-sample.csv');
  assert(fs.existsSync(csvPath), 'Sample CSV file exists at public/sample-data/happytraveler-orlando-sample.csv');

  const csvContent = fs.readFileSync(csvPath, 'utf-8');
  const parsedRows = parseFullCsv(csvContent);
  assert(parsedRows.length > 10, `CSV parsed into ${parsedRows.length} total rows including header and footer`);

  const rawHeaders = parsedRows[0];
  const headers = rawHeaders.map(h => h.toLowerCase().replace(/["'\s_\/-]/g, ''));

  // 2. Ingest rows using the exact logic from app/api/admin/data/route.ts
  const records: HotelRecord[] = [];

  for (let i = 1; i < parsedRows.length; i++) {
    const cols = parsedRows[i];
    if (cols.length === 0 || !cols[0]) continue;

    const firstCol = cols[0].trim();
    if (
      firstCol.includes('Data Guide') ||
      firstCol.startsWith('Purpose') ||
      firstCol.startsWith('Verification rule') ||
      firstCol.startsWith('Dynamic facts') ||
      firstCol.startsWith('Happy interpretation') ||
      firstCol.startsWith('Recommended next') ||
      firstCol.startsWith('Last verified') ||
      firstCol.startsWith('Source priority')
    ) {
      break; // Stop at metadata guide footer
    }

    const record: Record<string, any> = {};
    headers.forEach((h, idx) => {
      record[h] = cols[idx] !== undefined ? cols[idx] : '';
    });

    const id = record['id'] || `HT-SAMPLE-${(records.length + 1).toString().padStart(4, '0')}`;
    const name = record['name'] || record['hotel'] || cols[0];
    const destination = 'Orlando, FL';
    const location = record['location'] || destination;

    const rawCategory = record['category'] || record['happytravelercategory'] || 'Resort';
    let category = 'Resort';
    if (/villa|house|residence/i.test(rawCategory)) category = 'Villa';
    else if (/boutique/i.test(rawCategory)) category = 'Boutique';
    else if (/hotel/i.test(rawCategory) && !/resort/i.test(rawCategory)) category = 'Hotel';

    const bestFor = record['happysbestfor'] || record['bestfor'] || '';
    const roomSetup = record['familycapacityroomsetup'] || record['roomsetup'] || '';
    const connectingRooms = record['connectingrooms'] || 'Not yet verified';
    const kitchen = record['kitchen'] || 'Not yet verified';
    const laundry = record['laundry'] || 'Not yet verified';
    const kidsClub = record['kidsclubages'] || record['kidsclub'] || 'Not yet verified';
    const teenActivities = record['teenactivities'] || '';
    const babyGear = record['babygearchildcare'] || '';
    const poolFeatures = record['poolswaterfeatures'] || '';
    const accessibility = record['accessibility'] || '';
    const shuttleTransportation = record['themeparktransportation'] || '';
    const airportTransportation = record['airportcarseatinfo'] || '';
    const diningAllergyInfo = record['diningallergyinfo'] || '';

    let mustConfirmChecklist: string[] = [];
    const rawChecklist = record['mustconfirmbeforebooking'];
    if (rawChecklist) {
      mustConfirmChecklist = String(rawChecklist).split(/[,;]/).map(s => s.trim()).filter(Boolean);
    }

    const officialSourceUrl = record['primaryofficialsource'] || '';
    const additionalSourceUrl = record['additionalofficialsource'] || '';
    const lastVerifiedAt = record['lastverified'] || '2026-09-07';

    let startingPrice = 250;
    if (/luxury|multigenerational/i.test(rawCategory)) startingPrice = 580;
    else if (/villa|reunion|large families/i.test(rawCategory)) startingPrice = 360;
    else if (/waterpark|upscale/i.test(rawCategory)) startingPrice = 320;
    else if (/disney/i.test(rawCategory)) startingPrice = 280;
    else if (/value/i.test(rawCategory)) startingPrice = 175;

    let infantCareStatus = 'Not yet verified';
    if (/babysit|nanny|nursery|crib|childproof/i.test(babyGear)) {
      infantCareStatus = 'Available on request';
    }

    let amenities: string[] = [];
    if (poolFeatures && !/none|no\b|not yet/i.test(poolFeatures)) amenities.push('Pool');
    if (/waterslide|water slide|lazy river|water park|waterpark|splash pad|action river/i.test(poolFeatures)) amenities.push('Water Park');
    if (kidsClub && !/none|no supervised|not verified|not yet/i.test(kidsClub)) amenities.push('Kids Club');
    if (kitchen && !/none|not yet/i.test(kitchen)) amenities.push('Kitchen');
    if (laundry && !/none|not yet/i.test(laundry)) amenities.push('In-Suite Laundry');
    if (shuttleTransportation && !/none|not yet/i.test(shuttleTransportation)) amenities.push('Theme Park Shuttle');
    if (babyGear && /crib|babysit/i.test(babyGear)) amenities.push('Infant Care');
    if (teenActivities && !/none|not yet/i.test(teenActivities)) amenities.push('Teen Activities');
    if (accessibility && !/not yet/i.test(accessibility)) amenities.push('Accessible Rooms');
    if (connectingRooms && !/not yet|none/i.test(connectingRooms)) amenities.push('Connecting Rooms');

    amenities = Array.from(new Set(amenities));
    if (amenities.length === 0) amenities = ['Pool', 'Kids Club', 'Family Suites'];

    records.push({
      id,
      name,
      destination,
      location,
      category,
      rating: 4.7,
      review_count: 1250 + i * 40,
      starting_price: startingPrice,
      kids_club_age_range: kidsClub,
      infant_care_status: infantCareStatus,
      connecting_rooms_status: connectingRooms,
      status: 'Active',
      image_url: 'https://images.unsplash.com/photo-1582719478250-c89cae4dc85b',
      amenities,
      best_for: bestFor || undefined,
      room_setup: roomSetup || undefined,
      kitchen_type: kitchen || undefined,
      laundry_type: laundry || undefined,
      teen_activities: teenActivities || undefined,
      baby_gear: babyGear || undefined,
      pool_features: poolFeatures || undefined,
      accessibility: accessibility || undefined,
      shuttle_transportation: shuttleTransportation || undefined,
      airport_transportation: airportTransportation || undefined,
      dining_allergy_info: diningAllergyInfo || undefined,
      must_confirm_checklist: mustConfirmChecklist.length > 0 ? mustConfirmChecklist : undefined,
      official_source_url: officialSourceUrl || undefined,
      additional_source_url: additionalSourceUrl || undefined,
      last_verified_at: lastVerifiedAt || undefined,
      price_is_dynamic: true,
    });
  }

  // 3. Verification of Ingestion
  assert(records.length === 10, `Exactly 10 hotels ingested (Guide footer cleanly halted ingestion at row 11)`);
  assert(Boolean(records[0]?.name?.includes('Four Seasons')), 'First hotel is Four Seasons Resort Orlando');
  assert(Boolean(records[0]?.kids_club_age_range?.includes('4–12')), 'Four Seasons has Kids Club for ages 4–12 verified');
  assert(Boolean(records[0]?.official_source_url?.includes('fourseasons.com')), 'Four Seasons official source URL captured');
  assert(Boolean(records[0]?.must_confirm_checklist && records[0].must_confirm_checklist.length > 0), 'Four Seasons must confirm checklist parsed');

  assert(Boolean(records[1]?.name?.includes('Evermore')), 'Second hotel is Evermore Orlando Resort');
  assert(Boolean(records[1]?.kitchen_type?.includes('Fully equipped')), 'Evermore has verified full kitchens');
  assert(Boolean(records[1]?.laundry_type?.includes('Full washer and dryer')), 'Evermore has verified in-suite laundry');
  assert(Boolean(records[1]?.room_setup?.includes('sleeps up to 32')), 'Evermore room setup sleeps up to 32');

  assert(records[2].name.includes('Art of Animation'), "Third hotel is Disney's Art of Animation Resort");
  assert(Boolean(records[2].kitchen_type?.includes('Kitchenette')), 'Art of Animation has kitchenette verified');
  assert(Boolean(records[2].shuttle_transportation?.includes('Skyliner')), 'Art of Animation has Disney Skyliner verified');

  assert(records[3].name.includes('Orlando World Center Marriott'), 'Fourth hotel is Orlando World Center Marriott');
  assert(Boolean(records[3]?.connecting_rooms_status?.includes('Guaranteed 2 connecting rooms')), 'World Center Marriott has guaranteed connecting rooms');

  // 4. Synchronize into Decision Engine
  syncUploadedHotels(records);
  console.log('\n--- Evaluating RAG Scenarios on Ingested Sample Data ---');

  // Scenario 1: Luxury Kids Club request
  const intent1: ParsedTripIntent = {
    destination: 'Orlando, FL',
    maxBudgetPerNight: null,
    minRating: null,
    kidsAges: [6, 9],
    requiresInfantCare: false,
    requiresConnectingRooms: false,
    preferredCategory: null,
    keyAmenities: ['Kids Club'],
    summaryOfIntent: 'Luxury resort with verified kids club for ages 6 and 9',
  };
  const evalFourSeasons = evaluateHotelRAG(records[0], intent1);
  assert(evalFourSeasons.criteria.kidsClubMatch === true, 'Four Seasons successfully matches ages 6 & 9 for kids club');
  assert(evalFourSeasons.matchScore >= 80, `Four Seasons match score is high (${evalFourSeasons.matchScore}%)`);

  // Scenario 2: Large Family Reunion with Kitchen & Laundry
  const intent2: ParsedTripIntent = {
    destination: 'Orlando, FL',
    maxBudgetPerNight: null,
    minRating: null,
    kidsAges: [5, 10, 15],
    requiresInfantCare: false,
    requiresConnectingRooms: false,
    requiresKitchen: true,
    requiresLaundry: true,
    hasTeens: true,
    preferredCategory: 'Villa',
    keyAmenities: ['Kitchen'],
    summaryOfIntent: 'Large family reunion residence with full kitchen, laundry and teen activities',
  };
  const evalEvermore = evaluateHotelRAG(records[1], intent2);
  assert(evalEvermore.matchReasons.some(r => r.includes('Kitchen')), 'Evermore match reasons cite Verified Kitchen');
  assert(evalEvermore.matchReasons.some(r => r.includes('Laundry')), 'Evermore match reasons cite In-Suite Laundry');
  assert(evalEvermore.matchReasons.some(r => r.includes('Teen')), 'Evermore match reasons cite Teen Activities');

  // Scenario 3: Guaranteed Connecting Rooms for Marriott
  const intent3: ParsedTripIntent = {
    destination: 'Orlando, FL',
    maxBudgetPerNight: null,
    minRating: null,
    kidsAges: [4, 7],
    requiresInfantCare: false,
    requiresConnectingRooms: true,
    preferredCategory: null,
    keyAmenities: ['Water Park'],
    summaryOfIntent: 'Waterpark resort with guaranteed connecting rooms',
  };
  const evalMarriott = evaluateHotelRAG(records[3], intent3);
  assert(evalMarriott.criteria.connectingRoomsMatch === true, 'Orlando World Center Marriott confirms guaranteed connecting rooms');

  // Scenario 4: End-to-end Chat Assistant Query
  console.log('\n--- Testing End-to-End Decision Reply Synthesis ---');
  const chatResult = await runHappyTravelerEngine('Can you recommend a luxury family resort in Orlando with a kids club for my 7 year old child?');
  assert(chatResult.recommendedHotels.length > 0, `Returned ${chatResult.recommendedHotels.length} recommended hotels`);
  assert(chatResult.recommendedHotels[0].destination.includes('Orlando'), 'Top recommended hotel is located in Orlando');
  assert(chatResult.reply.length > 50, 'Concierge response generated successfully');
  console.log(`Assistant reply preview:\n"${chatResult.reply}"\n`);

  console.log('🎉 ALL SAMPLE DATA INGESTION & ENGINE EVALUATION CHECKS PASSED!');
}

runVerification().catch(err => {
  console.error(err);
  process.exit(1);
});
