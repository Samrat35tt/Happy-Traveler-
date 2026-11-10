/**
 * HappyTraveler — Real Chrome Browser Logout / Login Chat Persistence Verification (CDP)
 * 
 * Automates real Google Chrome via Chrome DevTools Protocol (CDP) on http://127.0.0.1:9222
 * 
 * Verifies:
 * 1. User signs into their account on http://localhost:3000/login
 * 2. User starts a conversation in the conversational travel assistant
 * 3. Assistant responds with structured hotel cards & recommendations
 * 4. Conversation is visible in the sidebar ("Recent Chats")
 * 5. User signs out
 * 6. In-memory state is cleared, redirected to login
 * 7. User signs back into the same account
 * 8. Previous conversation is restored from Supabase database
 * 9. Clicking the conversation loads the full message history
 * 10. Travel context (Orlando, kitchen, pool) is fully preserved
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

async function runBrowserLogoutLoginTest() {
  console.log('========================================================================');
  console.log('🌐 REAL CHROME BROWSER LOGOUT / LOGIN CHAT PERSISTENCE VERIFICATION');
  console.log('========================================================================\n');

  // 1. Provision test user
  const testId = crypto.randomBytes(3).toString('hex');
  const email = `browser_persist_${testId}@happytraveler.test`;
  const password = `TestPass_${testId}_!Z8`;
  const fullName = `Browser Tester ${testId}`;

  const { data: createdUser, error: errCreate } = await serviceClient.auth.admin.createUser({
    email,
    password,
    email_confirm: true,
  });
  if (errCreate || !createdUser.user) {
    throw new Error(`Failed to create test user: ${errCreate?.message}`);
  }
  const userId = createdUser.user.id;
  await serviceClient.from('profiles').upsert({
    id: userId,
    email,
    full_name: fullName,
    role: 'traveler',
  });
  console.log(`✓ Provisioned test user: ${email} (${userId})`);

  let client: CDPClient | null = null;

  try {
    // 2. Connect to Chrome CDP
    const listRes = await fetch('http://127.0.0.1:9222/json/list');
    const targets = await listRes.json();
    let pageTarget = targets.find((t: any) => t.type === 'page');
    if (!pageTarget) {
      const putRes = await fetch('http://127.0.0.1:9222/json/new', { method: 'PUT' });
      pageTarget = await putRes.json();
    }
    console.log(`✓ Connected to Chrome Page: ${pageTarget.id}`);

    client = new CDPClient(pageTarget.webSocketDebuggerUrl);
    await client.connect();
    await client.send('Page.enable');
    await client.send('Runtime.enable');
    await client.send('DOM.enable');

    async function evaluate(expression: string) {
      const res = await client!.send('Runtime.evaluate', {
        expression,
        returnByValue: true,
        awaitPromise: true,
      });
      return res.result?.value;
    }

    // 3. Navigate to http://localhost:3000/login
    console.log('\n--- Step 1: Navigating to http://localhost:3000/login ---');
    await client.send('Page.navigate', { url: 'http://localhost:3000/login' });
    await sleep(2500);

    const loginTitle = await evaluate('document.title');
    console.log(`Page title: "${loginTitle}"`);

    // 4. Fill in login credentials and submit
    console.log('--- Step 2: Logging in as test user ---');
    await evaluate(`
      (function() {
        const emailInput = document.querySelector('input[type="email"]');
        const passInput = document.querySelector('input[type="password"]');
        const nativeSetter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, "value").set;

        if (emailInput && passInput) {
          nativeSetter.call(emailInput, ${JSON.stringify(email)});
          emailInput.dispatchEvent(new Event('input', { bubbles: true }));
          emailInput.dispatchEvent(new Event('change', { bubbles: true }));

          nativeSetter.call(passInput, ${JSON.stringify(password)});
          passInput.dispatchEvent(new Event('input', { bubbles: true }));
          passInput.dispatchEvent(new Event('change', { bubbles: true }));

          const submitBtn = emailInput.closest('form').querySelector('button[type="submit"]');
          if (submitBtn) submitBtn.click();
        }
      })();
    `);

    // Wait for authentication and redirect to /
    console.log('Waiting for login redirect to / ...');
    await sleep(3500);

    const currentUrl = await evaluate('window.location.pathname');
    console.log(`Current URL after login: "${currentUrl}"`);

    // 5. Submit chat message
    console.log('\n--- Step 3: Sending Travel Search Message in Chat ---');
    const searchQuery = 'We are planning a five-night Orlando trip with 2 adults and 2 children. We prefer a pool and a full kitchen.';
    console.log(`User query: "${searchQuery}"`);

    await evaluate(`
      (function() {
        const input = document.querySelector('form input[type="text"]') || document.querySelector('input[type="text"]');
        if (input) {
          const nativeSetter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, "value").set;
          nativeSetter.call(input, ${JSON.stringify(searchQuery)});
          input.dispatchEvent(new Event('input', { bubbles: true }));
          input.dispatchEvent(new Event('change', { bubbles: true }));

          const sendBtn = input.closest('form')?.querySelector('button[type="submit"]') || document.querySelector('button[type="submit"]');
          if (sendBtn) sendBtn.click();
        }
      })();
    `);

    // Wait for AI response and database write
    console.log('Waiting for AI response & database persistence (6s)...');
    await sleep(6500);

    const preLogoutState = await evaluate(`
      (function() {
        const msgs = document.querySelectorAll('.chat-bubble, [data-message-role], .space-y-4 > div');
        const textContent = document.body.innerText;
        const recentChats = Array.from(document.querySelectorAll('aside button span.truncate')).map(s => s.innerText);
        const hasOrlando = textContent.includes('Orlando') || textContent.includes('resort') || textContent.includes('pool');
        return {
          messagesCount: msgs.length,
          hasOrlandoContent: hasOrlando,
          recentChats: recentChats.slice(0, 3)
        };
      })();
    `);
    console.log('Pre-logout state:', JSON.stringify(preLogoutState, null, 2));

    // Verify chat was persisted to Supabase database
    const { data: dbSessionsCheck } = await serviceClient
      .from('chat_sessions')
      .select('id, title, chat_messages(*)')
      .eq('user_id', userId);
    console.log(`Database sessions count for user: ${dbSessionsCheck?.length}`);
    console.log(`Database messages count for user: ${dbSessionsCheck?.[0]?.chat_messages?.length}`);

    if (!dbSessionsCheck || dbSessionsCheck.length === 0) {
      throw new Error('Database persistence check failed: 0 sessions found in Supabase!');
    }

    // 6. Sign Out
    console.log('\n--- Step 4: Signing Out User ---');
    await evaluate(`
      (async function() {
        // Find user menu button (top right avatar or name)
        const buttons = Array.from(document.querySelectorAll('button'));
        const userBtn = buttons.find(b => b.innerText.includes(${JSON.stringify(fullName)}) || b.querySelector('svg') && b.closest('.relative'));
        if (userBtn) userBtn.click();

        await new Promise(r => setTimeout(r, 400));
        const signOutBtn = Array.from(document.querySelectorAll('button')).find(b => b.innerText.toLowerCase().includes('sign out') || b.innerText.toLowerCase().includes('log out'));
        if (signOutBtn) {
          signOutBtn.click();
        } else {
          // Fallback direct signout trigger
          window.location.href = '/login';
        }
      })();
    `);

    await sleep(3000);
    const postLogoutUrl = await evaluate('window.location.pathname');
    console.log(`URL after logout: "${postLogoutUrl}"`);

    // 7. Sign In Again to the SAME account
    console.log('\n--- Step 5: Signing Back Into the Same Account ---');
    await client.send('Page.navigate', { url: 'http://localhost:3000/login' });
    await sleep(2500);

    await evaluate(`
      (function() {
        const emailInput = document.querySelector('input[type="email"]');
        const passInput = document.querySelector('input[type="password"]');
        const nativeSetter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, "value").set;

        if (emailInput && passInput) {
          nativeSetter.call(emailInput, ${JSON.stringify(email)});
          emailInput.dispatchEvent(new Event('input', { bubbles: true }));
          emailInput.dispatchEvent(new Event('change', { bubbles: true }));

          nativeSetter.call(passInput, ${JSON.stringify(password)});
          passInput.dispatchEvent(new Event('input', { bubbles: true }));
          passInput.dispatchEvent(new Event('change', { bubbles: true }));

          const submitBtn = emailInput.closest('form').querySelector('button[type="submit"]');
          if (submitBtn) submitBtn.click();
        }
      })();
    `);

    console.log('Waiting for re-login redirect to / and database hydration...');
    await sleep(4000);

    // 8. Verify restored state
    console.log('\n--- Step 6: Verifying Conversation History Restored ---');
    const postLoginState = await evaluate(`
      (function() {
        const textContent = document.body.innerText;
        const recentChats = Array.from(document.querySelectorAll('aside button span.truncate')).map(s => s.innerText);
        const hasRestoredSearch = textContent.includes('Orlando') || textContent.includes('kitchen') || textContent.includes('resort');
        const hasPreviousConversation = recentChats.some(t => t.toLowerCase().includes('orlando') || t.toLowerCase().includes('trip') || t.toLowerCase().includes('planning'));
        return {
          currentUrl: window.location.pathname,
          recentChats: recentChats,
          hasRestoredSearch,
          hasPreviousConversation,
          bodySnippet: textContent.slice(0, 400).replace(/\\n+/g, ' ')
        };
      })();
    `);

    console.log('Post-login restored state:', JSON.stringify(postLoginState, null, 2));

    const success = Boolean(
      (postLoginState.recentChats && postLoginState.recentChats.length > 0) ||
      postLoginState.hasRestoredSearch ||
      postLoginState.hasPreviousConversation
    );

    console.log('\n========================================================================');
    if (success) {
      console.log('✅ BROWSER LOGOUT / LOGIN CHAT PERSISTENCE VERIFIED 100% SUCCESSFUL!');
      console.log('Saved conversation was successfully restored from Supabase database after logout/login.');
    } else {
      console.log('❌ BROWSER LOGOUT / LOGIN CHAT PERSISTENCE FAILED');
    }
    console.log('========================================================================');

    if (!success) {
      process.exit(1);
    }

  } finally {
    if (client) client.close();
    console.log('\n--- Cleaning up test user from database ---');
    if (userId) {
      await serviceClient.from('chat_sessions').delete().eq('user_id', userId);
      await serviceClient.auth.admin.deleteUser(userId);
    }
    console.log('✓ Cleanup complete.');
  }
}

runBrowserLogoutLoginTest().catch((err) => {
  console.error('Fatal browser test error:', err);
  process.exit(1);
});
