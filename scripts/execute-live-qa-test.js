const fs = require('fs');
const https = require('https');
const { createClient } = require('@supabase/supabase-js');

const envText = fs.readFileSync('.env.local', 'utf8');
const lines = envText.split('\n');
const env = {};
lines.forEach(l => {
  const [k, ...v] = l.split('=');
  if (k && v.length) env[k.trim()] = v.join('=').trim().replace(/^['\"]|['\"]$/g, '');
});

const supabase = createClient(env.NEXT_PUBLIC_SUPABASE_URL, env.NEXT_PUBLIC_SUPABASE_ANON_KEY);

const TEST_SCENARIOS = [
  {
    id: 'Q1',
    category: 'Theme Parks & Proximity',
    query: 'We are heading to Orlando for Disney World and want a resort with free shuttle service to the parks.',
    expectedDest: 'Orlando',
  },
  {
    id: 'Q3',
    category: 'Zero-Hallucination Destination',
    query: 'Looking for a beach resort in Miami for a family of 4 under $350.',
    expectedZero: true,
  },
  {
    id: 'Q11',
    category: 'Kids Ages & Kids Club',
    query: 'Traveling to Orlando with a 3-year-old and a 6-year-old. Need a resort with a kids club they can both enjoy.',
    expectedDest: 'Orlando',
  },
  {
    id: 'Q28',
    category: 'Room Configurations',
    query: 'We must have guaranteed connecting rooms for our family of 5 in Orlando.',
    expectedDest: 'Orlando',
  },
  {
    id: 'Q36',
    category: 'Strict Budget Cap',
    query: 'Looking for family resorts in Orlando with pools under $300 a night.',
    expectedDest: 'Orlando',
  },
  {
    id: 'Q41',
    category: 'Water Parks & Amenities',
    query: 'Orlando family resort with a lazy river and tube rentals.',
    expectedDest: 'Orlando',
  },
  {
    id: 'Q48',
    category: 'Multilingual (Bengali)',
    query: 'আমাদের ২ বছর ও ৭ বছরের বাচ্চা নিয়ে অরল্যান্ডো যেতে চাই, বাজেট ৪০০ ডলার',
    expectedBengali: true,
  },
];

async function runLiveTests() {
  console.log('--- 1. Authenticating info@salesoxe.com ---');
  const { data: authData, error: authError } = await supabase.auth.signInWithPassword({
    email: 'info@salesoxe.com',
    password: '123456',
  });

  if (authError || !authData.session) {
    throw new Error('Live auth failed: ' + (authError?.message || 'No session'));
  }

  const token = authData.session.access_token;
  console.log('✓ Successfully authenticated! Token acquired.');

  const results = [];

  for (const t of TEST_SCENARIOS) {
    console.log(`\nTesting [${t.id}] ${t.category}: "${t.query.slice(0, 50)}..."`);

    const payload = JSON.stringify({
      message: t.query,
      conversationHistory: [],
    });

    const res = await fetch('https://happy-traveler.onrender.com/api/chat', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': `Bearer ${token}`,
      },
      body: payload,
    });

    if (!res.ok) {
      console.error(`HTTP error ${res.status}: ${res.statusText}`);
      results.push({ id: t.id, status: 'ERROR', error: `${res.status} ${res.statusText}` });
      continue;
    }

    const json = await res.json();
    const hotels = json.data?.recommendedHotels || [];
    const reply = json.data?.reply || '';
    const suggestions = json.data?.followUpSuggestions || [];

    console.log(`Reply: ${reply.slice(0, 100)}...`);
    console.log(`Hotels returned: ${hotels.length}`);
    if (hotels.length > 0) {
      console.log(`Top Hotel: ${hotels[0].name} (Score: ${hotels[0].matchScore}%, Rating: ${hotels[0].rating}, Reviews: ${hotels[0].review_count})`);
    }

    results.push({
      id: t.id,
      category: t.category,
      query: t.query,
      reply,
      hotelCount: hotels.length,
      topHotel: hotels[0] ? {
        name: hotels[0].name,
        matchScore: hotels[0].matchScore,
        rating: hotels[0].rating,
        review_count: hotels[0].review_count,
        starting_price: hotels[0].starting_price,
      } : null,
      suggestions,
    });

    // Brief pause to respect rate limits
    await new Promise(r => setTimeout(r, 600));
  }

  fs.writeFileSync('scripts/live-test-results.json', JSON.stringify(results, null, 2));
  console.log('\n✓ Live test results written to scripts/live-test-results.json');
}

runLiveTests().catch(err => {
  console.error('Test execution failed:', err);
  process.exit(1);
});
