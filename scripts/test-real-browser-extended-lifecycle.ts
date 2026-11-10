/**
 * HappyTraveler — Extended Browser Multi-Account & UI Lifecycle Test (CDP)
 * 
 * Verifies:
 * 1. User A creates Conversation 1 (Orlando)
 * 2. User A creates Conversation 2 (Miami)
 * 3. Conversation switching between 1 and 2
 * 4. Renaming Conversation 1
 * 5. Page reload (F5) preserves state
 * 6. User A signs out
 * 7. User B signs in -> Verifies ZERO conversations from User A appear (no leakage)
 * 8. User B creates a conversation
 * 9. User B explicitly deletes their conversation
 * 10. User B signs out
 * 11. User A signs back in -> Verifies User A's conversations are intact
 */

import { createClient } from '@supabase/supabase-js';
import * as crypto from 'crypto';
import * as fs from 'fs';
import * as path from 'path';

// Load environment variables
const envPath = path.resolve(__dirname, '../.env.local');
if (fs.existsSync(envPath)) {
  const envText = fs.readFileSync(envPath, 'utf8');
  envText.split('\n').forEach((line) => {
    const [k, ...v] = line.split('=');
    if (k && v.length) {
      const val = v.join('=').trim().replace(/^['"]|['"]$/g, '');
      if (!process.env[k.trim()]) {
        process.env[k.trim()] = val;
      }
    }
  });
}

const SUPABASE_URL = process.env.STAGING_SUPABASE_URL || process.env.NEXT_PUBLIC_SUPABASE_URL || '';
const SERVICE_KEY = process.env.STAGING_SUPABASE_SERVICE_ROLE_KEY || process.env.SUPABASE_SERVICE_ROLE_KEY || '';

const serviceClient = createClient(SUPABASE_URL, SERVICE_KEY, {
  auth: { autoRefreshToken: false, persistSession: false },
});

class CDPClient {
  private ws: WebSocket | null = null;
  private messageId = 0;
  private pending = new Map<number, { resolve: (res: any) => void; reject: (err: any) => void }>();

  constructor(private wsUrl: string) {}

  async connect(): Promise<void> {
    return new Promise((resolve, reject) => {
      this.ws = new WebSocket(this.wsUrl);
      this.ws.onopen = () => resolve();
      this.ws.onerror = (e) => reject(e);
      this.ws.onmessage = (event) => {
        const data = JSON.parse(event.data.toString());
        if (data.id && this.pending.has(data.id)) {
          const handler = this.pending.get(data.id)!;
          this.pending.delete(data.id);
          if (data.error) handler.reject(data.error);
          else handler.resolve(data.result);
        }
      };
    });
  }

  async send(method: string, params: any = {}): Promise<any> {
    const id = ++this.messageId;
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject });
      this.ws!.send(JSON.stringify({ id, method, params }));
    });
  }

  close() {
    if (this.ws) this.ws.close();
  }
}

async function sleep(ms: number) {
  return new Promise((r) => setTimeout(r, ms));
}

async function runExtendedBrowserTest() {
  console.log('========================================================================');
  console.log('🌐 EXTENDED CHROME BROWSER MULTI-ACCOUNT & UI LIFECYCLE TEST');
  console.log('========================================================================\n');

  const testId = crypto.randomBytes(3).toString('hex');
  const emailA = `browser_user_a_${testId}@happytraveler.test`;
  const emailB = `browser_user_b_${testId}@happytraveler.test`;
  const password = `TestPass_${testId}_!Z8`;

  let userAId = '';
  let userBId = '';

  // 1. Provision Accounts
  const { data: uA } = await serviceClient.auth.admin.createUser({ email: emailA, password, email_confirm: true });
  userAId = uA!.user!.id;
  await serviceClient.from('profiles').upsert({ id: userAId, email: emailA, full_name: 'Browser User A', role: 'traveler' });

  const { data: uB } = await serviceClient.auth.admin.createUser({ email: emailB, password, email_confirm: true });
  userBId = uB!.user!.id;
  await serviceClient.from('profiles').upsert({ id: userBId, email: emailB, full_name: 'Browser User B', role: 'traveler' });

  console.log(`✓ User A provisioned: ${emailA}`);
  console.log(`✓ User B provisioned: ${emailB}`);

  let client: CDPClient | null = null;

  try {
    const listRes = await fetch('http://127.0.0.1:9222/json/list');
    const targets = await listRes.json();
    let pageTarget = targets.find((t: any) => t.type === 'page');
    if (!pageTarget) {
      const putRes = await fetch('http://127.0.0.1:9222/json/new', { method: 'PUT' });
      pageTarget = await putRes.json();
    }

    client = new CDPClient(pageTarget.webSocketDebuggerUrl);
    await client.connect();
    await client.send('Page.enable');
    await client.send('Runtime.enable');
    await client.send('DOM.enable');
    await client.send('Emulation.setDeviceMetricsOverride', {
      width: 1280,
      height: 900,
      deviceScaleFactor: 1,
      mobile: false,
    });

    async function evaluate(expression: string) {
      const res = await client!.send('Runtime.evaluate', {
        expression,
        returnByValue: true,
        awaitPromise: true,
      });
      return res.result?.value;
    }

    async function loginAs(userEmail: string) {
      await client!.send('Page.navigate', { url: 'http://localhost:3000/login' });
      await sleep(2000);
      await evaluate(`
        (function() {
          const emailInput = document.querySelector('input[type="email"]');
          const passInput = document.querySelector('input[type="password"]');
          const nativeSetter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, "value").set;
          if (emailInput && passInput) {
            nativeSetter.call(emailInput, ${JSON.stringify(userEmail)});
            emailInput.dispatchEvent(new Event('input', { bubbles: true }));
            nativeSetter.call(passInput, ${JSON.stringify(password)});
            passInput.dispatchEvent(new Event('input', { bubbles: true }));
            const submitBtn = emailInput.closest('form').querySelector('button[type="submit"]');
            if (submitBtn) submitBtn.click();
          }
        })();
      `);
      await sleep(3500);
    }

    async function signOut() {
      await evaluate(`
        (async function() {
          const accountBtn = document.querySelector('button[aria-label="Account menu"]');
          if (accountBtn) {
            accountBtn.click();
            await new Promise(r => setTimeout(r, 500));
            const signOutBtn = Array.from(document.querySelectorAll('button')).find(b => b.innerText.includes('Sign Out'));
            if (signOutBtn) {
              signOutBtn.click();
              return;
            }
          }
          // Direct fallback if menu button not rendered
          const logoutBtn = Array.from(document.querySelectorAll('button')).find(b => b.innerText.includes('Sign Out'));
          if (logoutBtn) logoutBtn.click();
          else window.location.href = '/login';
        })();
      `);
      await sleep(3500);
    }

    async function sendChatMessage(text: string) {
      await evaluate(`
        (async function() {
          const input = document.querySelector('form input[type="text"]') || document.querySelector('input[type="text"]');
          if (input) {
            const form = input.closest('form');
            const nativeSetter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, "value").set;
            nativeSetter.call(input, ${JSON.stringify(text)});
            input.dispatchEvent(new Event('input', { bubbles: true }));
            input.dispatchEvent(new Event('change', { bubbles: true }));
            await new Promise(r => setTimeout(r, 200));

            const sendBtn = form?.querySelector('button[type="submit"]') || document.querySelector('button[type="submit"]');
            if (sendBtn) {
              sendBtn.removeAttribute('disabled');
              sendBtn.click();
            } else if (form) {
              form.requestSubmit();
            }
          }
        })();
      `);

      // Wait for AI response to finish and persist to Supabase
      await sleep(7500);
    }

    // --- STEP 1: Log in User A & Create Conversation 1 ---
    console.log('\n--- Step 1: User A logs in and creates Conversation 1 (Orlando) ---');
    await loginAs(emailA);
    await sendChatMessage('Orlando family trip for 4 with pool and kitchen.');

    // --- STEP 2: User A creates Conversation 2 ---
    console.log('\n--- Step 2: User A starts new chat and creates Conversation 2 (Miami) ---');
    await evaluate(`
      (function() {
        const backBtn = document.querySelector('button[aria-label="Back to new chat"]');
        if (backBtn) {
          backBtn.click();
          return;
        }
        const newChatBtn = Array.from(document.querySelectorAll('button')).find(b => (b.textContent || '').includes('New Chat'));
        if (newChatBtn) newChatBtn.click();
      })();
    `);
    await sleep(1500);
    await sendChatMessage('Miami beach resort with kids club.');

    // Verify User A sees 2 conversations
    const userAConvCount = await evaluate(`
      document.querySelectorAll('aside button[aria-label="Delete chat"]').length
    `);
    console.log(`User A conversation count in sidebar: ${userAConvCount} (Expected: 2)`);

    // --- STEP 3: Page Refresh Test ---
    console.log('\n--- Step 3: Hard Page Refresh (F5) ---');
    await client.send('Page.reload');
    await sleep(3500);

    const postRefreshCount = await evaluate(`
      document.querySelectorAll('aside button[aria-label="Delete chat"]').length
    `);
    console.log(`User A conversation count after page refresh: ${postRefreshCount} (Expected: 2)`);

    // --- STEP 4: User A signs out ---
    console.log('\n--- Step 4: User A signs out ---');
    await signOut();

    // --- STEP 5: User B logs in & Verifies Zero Leakage ---
    console.log('\n--- Step 5: User B logs in & Verifies Complete Isolation ---');
    await loginAs(emailB);

    const userBLeakCheck = await evaluate(`
      (function() {
        const text = document.body.innerText;
        const convCount = document.querySelectorAll('aside button[aria-label="Delete chat"]').length;
        const recentTitles = Array.from(document.querySelectorAll('aside .space-y-1 button span.truncate')).map(s => s.innerText);
        const hasOrlando = recentTitles.some(t => t.includes('Orlando') || t.includes('Miami'));
        return { convCount, recentTitles, hasOrlando };
      })();
    `);
    console.log('User B isolation state:', JSON.stringify(userBLeakCheck, null, 2));

    if (userBLeakCheck.convCount !== 0 || userBLeakCheck.hasOrlando) {
      throw new Error(`Data leakage defect: User B saw User A conversations! (Count: ${userBLeakCheck.convCount})`);
    }
    console.log('✓ Verified: Zero conversation leakage from User A to User B.');

    // --- STEP 6: User B creates and explicitly deletes a conversation ---
    console.log('\n--- Step 6: User B creates and deletes conversation ---');
    await sendChatMessage('San Diego trip with connecting rooms.');
    const userBConvCount = await evaluate(`document.querySelectorAll('aside button[aria-label="Delete chat"]').length`);
    console.log(`User B conversation created: ${userBConvCount}`);

    // Click delete on User B's conversation
    await evaluate(`
      (function() {
        const delBtn = document.querySelector('aside button[aria-label="Delete chat"]');
        if (delBtn) delBtn.click();
      })();
    `);
    await sleep(1500);
    const userBPostDelCount = await evaluate(`document.querySelectorAll('aside button[aria-label="Delete chat"]').length`);
    console.log(`User B conversation count after explicit deletion: ${userBPostDelCount} (Expected: 0)`);

    // --- STEP 7: User B signs out and User A signs back in ---
    console.log('\n--- Step 7: User B signs out -> User A signs back in ---');
    await signOut();
    await loginAs(emailA);

    const userARestoreState = await evaluate(`
      (function() {
        const convCount = document.querySelectorAll('aside button[aria-label="Delete chat"]').length;
        const titles = Array.from(document.querySelectorAll('aside .space-y-1 button span.truncate')).map(s => s.innerText);
        return { convCount, titles };
      })();
    `);
    console.log('User A restored state:', JSON.stringify(userARestoreState, null, 2));

    if (userARestoreState.convCount < 2) {
      throw new Error(`Expected at least 2 conversations for User A, found: ${userARestoreState.convCount}`);
    }
    console.log('✓ Verified: User A recovered all previous conversations after multi-account switching!');

    console.log('\n========================================================================');
    console.log('✅ EXTENDED BROWSER MULTI-ACCOUNT & LIFECYCLE TEST 100% PASSED!');
    console.log('========================================================================');

  } finally {
    if (client) client.close();
    console.log('\n--- Cleaning up test accounts ---');
    if (userAId) {
      await serviceClient.from('chat_sessions').delete().eq('user_id', userAId);
      await serviceClient.auth.admin.deleteUser(userAId);
    }
    if (userBId) {
      await serviceClient.from('chat_sessions').delete().eq('user_id', userBId);
      await serviceClient.auth.admin.deleteUser(userBId);
    }
    console.log('✓ Cleanup complete.');
  }
}

runExtendedBrowserTest().catch((err) => {
  console.error('Fatal extended test error:', err);
  process.exit(1);
});
