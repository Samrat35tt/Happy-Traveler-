const fs = require('fs');
const https = require('https');

const token = process.env.SUPABASE_ACCESS_TOKEN;
if (!token) {
  console.error("Error: SUPABASE_ACCESS_TOKEN environment variable is required.");
  process.exit(1);
}
const projectRef = process.env.SUPABASE_PROJECT_REF || 'qbhjfzagbczzmlpucyqu';

const sqlPath = process.argv[2] || 'supabase/complete_setup.sql';
const sql = fs.readFileSync(sqlPath, 'utf8');

console.log(`Executing SQL from ${sqlPath} on remote project ${projectRef}...`);

const postData = JSON.stringify({ query: sql });

const req = https.request(
  {
    hostname: 'api.supabase.com',
    port: 443,
    path: `/v1/projects/${projectRef}/database/query`,
    method: 'POST',
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
      'Content-Length': Buffer.byteLength(postData),
    },
  },
  (res) => {
    let body = '';
    res.on('data', (chunk) => (body += chunk));
    res.on('end', () => {
      console.log(`HTTP Status: ${res.statusCode}`);
      try {
        const parsed = JSON.parse(body);
        if (res.statusCode >= 200 && res.statusCode < 300) {
          console.log('✅ Remote SQL execution succeeded!');
          console.log(`Result preview:`, Array.isArray(parsed) ? `Returned ${parsed.length} items` : parsed);
        } else {
          console.error('❌ SQL execution failed with error:', parsed);
        }
      } catch (e) {
        console.log('Response body:', body);
      }
    });
  }
);

req.on('error', (e) => {
  console.error(`Request error: ${e.message}`);
});

req.write(postData);
req.end();
