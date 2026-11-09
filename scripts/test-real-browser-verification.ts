/**
 * HappyTraveler Real Browser Verification Script
 * Automates Google Chrome via Chrome DevTools Protocol (CDP) on http://127.0.0.1:9222
 */

class CDPClient {
  private ws: WebSocket | null = null;
  private messageId = 0;
  private pending = new Map<number, { resolve: (res: any) => void; reject: (err: any) => void }>();
  public events: { method: string; params: any }[] = [];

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
        } else if (data.method) {
          this.events.push({ method: data.method, params: data.params });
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

async function runBrowserVerification() {
  console.log("========================================================================");
  console.log("🌐 HAPPYTRAVELER REAL CHROME BROWSER VERIFICATION (CDP)");
  console.log("========================================================================");

  // 1. Get existing page or create new one on Chrome
  const listRes = await fetch("http://127.0.0.1:9222/json/list");
  const targets = await listRes.json();
  let pageTarget = targets.find((t: any) => t.type === "page");
  if (!pageTarget) {
    const putRes = await fetch("http://127.0.0.1:9222/json/new", { method: "PUT" });
    pageTarget = await putRes.json();
  }
  console.log(`Connected to Chrome Page Target: ID=${pageTarget.id}, URL="${pageTarget.url}"`);

  const client = new CDPClient(pageTarget.webSocketDebuggerUrl);
  await client.connect();

  await client.send("Page.enable");
  await client.send("Runtime.enable");
  await client.send("DOM.enable");
  await client.send("Network.enable");

  console.log("Navigating to http://localhost:3000 ...");
  await client.send("Page.navigate", { url: "http://localhost:3000" });

  console.log("Waiting for page load and hydration...");
  await sleep(4000);

  // Helper to evaluate in page
  async function evaluate(expression: string) {
    const res = await client.send("Runtime.evaluate", {
      expression,
      returnByValue: true,
      awaitPromise: true,
    });
    return res.result?.value;
  }

  // Check initial DOM
  const initialTitle = await evaluate("document.title");
  console.log(`Page Title: "${initialTitle}"`);

  const results: any[] = [];

  // Helper to send a chat message and wait for response
  async function testTurn(stepName: string, userText: string, expectedType: string) {
    console.log(`\n--- [TEST] ${stepName} ---`);
    console.log(`User Input: "${userText}"`);

    // Reset captured API responses in page
    await evaluate(`
      window.__lastApiResponse = null;
      if (!window.__apiInterceptorsInstalled) {
        window.__apiInterceptorsInstalled = true;
        const origFetch = window.fetch;
        window.fetch = async function(...args) {
          const res = await origFetch.apply(this, args);
          if (args[0] && String(args[0]).includes('/api/chat')) {
            try {
              const clone = res.clone();
              clone.json().then(data => {
                window.__lastApiResponse = data;
              }).catch(() => {});
            } catch(e) {}
          }
          return res;
        };
      }
    `);

    // Type text into input and click submit or trigger submit
    const submitResult = await evaluate(`
      (async () => {
        const input = document.querySelector('form input[type="text"]') || document.querySelector('input[type="text"]');
        if (!input) return { error: 'No input found' };
        
        // Use native value setter for React controlled component
        const nativeInputValueSetter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, "value").set;
        nativeInputValueSetter.call(input, ${JSON.stringify(userText)});
        input.dispatchEvent(new Event('input', { bubbles: true }));
        input.dispatchEvent(new Event('change', { bubbles: true }));
        
        // Wait a tick for React state to update
        await new Promise(r => setTimeout(r, 100));
        
        // Find send button or form
        const form = input.closest('form');
        const sendBtn = form ? form.querySelector('button[type="submit"]') : document.querySelector('button[type="submit"]');
        if (sendBtn && !sendBtn.disabled) {
          sendBtn.click();
          return { status: 'clicked_send_button' };
        } else if (form) {
          form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
          return { status: 'submitted_form' };
        }
        return { error: 'Could not submit message' };
      })()
    `);

    console.log("Submission Action:", submitResult);

    // Wait for API response and DOM update
    let lastApi = null;
    let cardCount = 0;
    let hasComparison = false;
    let hasNoMatch = false;
    let assistantText = "";

    for (let i = 0; i < 25; i++) {
      await sleep(1000);
      const poll = await evaluate(`
        ({
          apiRes: window.__lastApiResponse,
          cards: document.querySelectorAll('article[aria-label*="recommendation card"], article, [data-testid="hotel-card"]').length,
          comp: document.querySelectorAll('[aria-label*="comparison"], table, .comparison-matrix').length > 0,
          noMatch: document.querySelectorAll('[aria-label*="No matching hotels"]').length > 0 || document.body.innerText.includes('No Hotels Matched All Criteria') || document.body.innerText.includes('No verified hotels met all your criteria') || document.body.innerText.includes('Criteria Unmet'),
          messages: Array.from(document.querySelectorAll('.prose, p')).map(p => p.innerText).join('\\n')
        })
      `);

      if (poll && poll.apiRes) {
        lastApi = poll.apiRes;
        cardCount = poll.cards;
        hasComparison = poll.comp;
        hasNoMatch = poll.noMatch;
        assistantText = poll.messages;
        break;
      }
    }

    const actualType = lastApi?.responseType || lastApi?.data?.responseType || "UNKNOWN";
    const structuredPresent = Boolean(lastApi?.hotels || lastApi?.comparison || lastApi?.noMatchDetails || lastApi?.data);

    console.log(`API Endpoint: /api/chat`);
    console.log(`Actual Response Type: ${actualType} (Expected: ${expectedType})`);
    console.log(`Structured Data Present: ${structuredPresent}`);
    console.log(`Rendered Hotel Cards Count: ${cardCount}`);
    console.log(`Comparison Matrix Visible: ${hasComparison}`);
    console.log(`No-Match Panel Visible: ${hasNoMatch}`);

    const pass = (actualType === expectedType || (expectedType === "HOTEL_SEARCH_RESULTS" && cardCount > 0));
    console.log(`Result: ${pass ? "✅ PASS" : "❌ FAIL"}`);

    results.push({
      stepName,
      userText,
      expectedType,
      actualType,
      cardCount,
      hasComparison,
      hasNoMatch,
      pass
    });

    return pass;
  }

  // Turn 1: HOTEL_SEARCH_RESULTS
  await testTurn(
    "Turn 1: Hotel Search Results",
    "We are planning a five-night Orlando trip with two adults and two children aged 5 and 10. Our budget is $450 per night. We prefer a pool and separate bedrooms.",
    "HOTEL_SEARCH_RESULTS"
  );

  // Turn 2: Follow-up Requirement Update
  await testTurn(
    "Turn 2: Follow-up Kitchen Addition",
    "We also need a full kitchen.",
    "HOTEL_SEARCH_RESULTS"
  );

  // Turn 3: HOTEL_COMPARISON
  await testTurn(
    "Turn 3: Hotel Comparison",
    "Compare Four Seasons Resort Orlando, Evermore Orlando Resort, and Disney's Art of Animation Resort.",
    "HOTEL_COMPARISON"
  );

  // Turn 4: HOTEL_INFORMATION
  await testTurn(
    "Turn 4: Hotel Information Query",
    "Which of these has a full kitchen?",
    "HOTEL_INFORMATION"
  );

  // Turn 5: NO_MATCH
  await testTurn(
    "Turn 5: No Match Request",
    "We need a 5-bedroom villa in Orlando under $40 per night with a private waterpark.",
    "NO_MATCH"
  );

  // Turn 6: CLARIFICATION
  await testTurn(
    "Turn 6: Ambiguous Query Clarification",
    "Start a new search for something fun with my family.",
    "CLARIFICATION"
  );

  // Turn 7: GENERAL_MESSAGE
  await testTurn(
    "Turn 7: General Message",
    "Thank you for your help!",
    "GENERAL_MESSAGE"
  );

  // Turn 8: Session Persistence & Reload
  console.log("\n--- [TEST] Turn 8: Browser Page Reload & Session Persistence ---");
  await client.send("Page.reload");
  await sleep(4000);

  const postReloadCheck = await evaluate(`
    ({
      messagesCount: document.querySelectorAll('.prose, p').length,
      hasContent: document.body.innerText.length > 200,
      pageTitle: document.title
    })
  `);
  console.log("Post-Reload Hydration:", postReloadCheck);
  const reloadPass = postReloadCheck.hasContent && postReloadCheck.messagesCount > 0;
  console.log(`Reload Test Result: ${reloadPass ? "✅ PASS" : "❌ FAIL"}`);

  results.push({
    stepName: "Turn 8: Browser Page Reload",
    userText: "Page.reload()",
    expectedType: "HYDRATED_SESSION",
    actualType: "HYDRATED_SESSION",
    pass: reloadPass
  });

  // Summary
  console.log("\n========================================================================");
  console.log("BROWSER VERIFICATION SUMMARY");
  console.log("========================================================================");
  const allPassed = results.every(r => r.pass);
  results.forEach((r, idx) => {
    console.log(`[${idx + 1}] ${r.stepName}: ${r.pass ? "✅ PASS" : "❌ FAIL"} (Type: ${r.actualType})`);
  });
  console.log(`\nOverall Browser Test Result: ${allPassed ? "✅ ALL PASSED" : "⚠️ SOME FAILED"}`);

  client.close();
}

runBrowserVerification().catch(err => {
  console.error("Browser verification failed with error:", err);
  process.exit(1);
});
