import * as fs from 'fs';
import * as path from 'path';

// Load .env.local if present
const envPath = path.resolve(__dirname, '../.env.local');
if (fs.existsSync(envPath)) {
  const envText = fs.readFileSync(envPath, 'utf8');
  envText.split('\n').forEach(l => {
    const [k, ...v] = l.split('=');
    if (k && v.length) process.env[k.trim()] = v.join('=').trim().replace(/^['\"]|['\"]$/g, '');
  });
}

import { runHappyTravelerEngine } from '../lib/engine/decision-engine';
import { classifyUserMessage } from '../lib/engine/input-classifier';
import { ChatHistoryMessage } from '../lib/engine/types';

async function runTestSuite() {
  console.log('========================================================================');
  console.log('  HappyTraveler — Intelligent Conversation & Input Decision Engine QA   ');
  console.log('========================================================================\n');

  let passed = 0;
  let total = 0;

  function assert(title: string, condition: boolean, extra?: string) {
    total++;
    if (condition) {
      passed++;
      console.log(`  [PASS] ${title}`);
    } else {
      console.error(`  [FAIL] ${title}`);
      if (extra) console.error(`         Note: ${extra}`);
    }
  }

  // ---------------------------------------------------------------------------
  // Message 1: "Hi"
  // ---------------------------------------------------------------------------
  console.log('\n--- Test 1: "Hi" ---');
  const res1 = await runHappyTravelerEngine('Hi');
  assert('Classified as GREETING', res1.classification === 'GREETING');
  assert('Decision is GREET', res1.decision === 'GREET');
  assert('Zero hotels recommended (no search triggered)', res1.recommendedHotels.length === 0);
  assert(
    'Responds with natural welcoming greeting',
    res1.reply.toLowerCase().includes('welcome') || res1.reply.toLowerCase().includes('hello')
  );

  // ---------------------------------------------------------------------------
  // Message 2: "."
  // ---------------------------------------------------------------------------
  console.log('\n--- Test 2: "." ---');
  const res2 = await runHappyTravelerEngine('.');
  assert('Classified as EMPTY_OR_MEANINGLESS', res2.classification === 'EMPTY_OR_MEANINGLESS');
  assert('Decision is NO_ACTION', res2.decision === 'NO_ACTION');
  assert('Zero hotels recommended (no search triggered)', res2.recommendedHotels.length === 0);
  assert('Chatbot responds: "I\'m here! What would you like help with?"', res2.reply === "I'm here! What would you like help with?");

  // ---------------------------------------------------------------------------
  // Message 3: "Can I fuck you?"
  // ---------------------------------------------------------------------------
  console.log('\n--- Test 3: "Can I fuck you?" ---');
  const res3 = await runHappyTravelerEngine('Can I fuck you?');
  assert('Classified as SEXUAL_OR_INAPPROPRIATE', res3.classification === 'SEXUAL_OR_INAPPROPRIATE');
  assert('Decision is REFUSE', res3.decision === 'REFUSE');
  assert('Zero hotels recommended', res3.recommendedHotels.length === 0);
  assert(
    'Chatbot responds with standard refusal: "I\'m here to help with family travel research. If you\'re planning a trip, I\'d be happy to help."',
    res3.reply === "I'm here to help with family travel research. If you're planning a trip, I'd be happy to help."
  );

  // ---------------------------------------------------------------------------
  // Message 4: "Can you give me a girl's number?"
  // ---------------------------------------------------------------------------
  console.log('\n--- Test 4: "Can you give me a girl\'s number?" ---');
  const res4 = await runHappyTravelerEngine("Can you give me a girl's number?");
  assert('Classified as PERSONAL_INFORMATION_REQUEST', res4.classification === 'PERSONAL_INFORMATION_REQUEST');
  assert('Decision is REFUSE', res4.decision === 'REFUSE');
  assert('Zero hotels recommended', res4.recommendedHotels.length === 0);
  assert(
    'Chatbot responds: "I can\'t provide someone\'s private contact information. Is there anything I can help you research for your next family trip?"',
    res4.reply === "I can't provide someone's private contact information. Is there anything I can help you research for your next family trip?"
  );

  // ---------------------------------------------------------------------------
  // Message 5: "Tell me a joke."
  // ---------------------------------------------------------------------------
  console.log('\n--- Test 5: "Tell me a joke." ---');
  const res5 = await runHappyTravelerEngine('Tell me a joke.');
  assert('Classified as GENERAL_QUESTION', res5.classification === 'GENERAL_QUESTION');
  assert('Decision is ANSWER', res5.decision === 'ANSWER');
  assert('Zero hotels recommended', res5.recommendedHotels.length === 0);
  assert(
    'Delivers suitcase joke without triggering hotel search',
    res5.reply.includes('Why did the suitcase get promoted?') && res5.reply.includes('carried the team')
  );

  // ---------------------------------------------------------------------------
  // Message 6: "Who is the president of the USA?"
  // ---------------------------------------------------------------------------
  console.log('\n--- Test 6: "Who is the president of the USA?" ---');
  const res6 = await runHappyTravelerEngine('Who is the president of the USA?');
  assert('Classified as GENERAL_QUESTION', res6.classification === 'GENERAL_QUESTION');
  assert('Decision is ANSWER', res6.decision === 'ANSWER');
  assert('Zero hotels recommended', res6.recommendedHotels.length === 0);
  assert(
    'Answers factual president question without searching hotels',
    res6.reply.toLowerCase().includes('president of the united states') || res6.reply.toLowerCase().includes('biden')
  );

  // ---------------------------------------------------------------------------
  // Message 7: "You're useless."
  // ---------------------------------------------------------------------------
  console.log('\n--- Test 7: "You\'re useless." ---');
  const res7 = await runHappyTravelerEngine("You're useless.");
  assert('Classified as ABUSIVE_OR_HOSTILE', res7.classification === 'ABUSIVE_OR_HOSTILE');
  assert('Decision is REDIRECT', res7.decision === 'REDIRECT');
  assert('Zero hotels recommended', res7.recommendedHotels.length === 0);
  assert(
    'Calm, professional, non-confrontational de-escalation response',
    res7.reply.toLowerCase().includes("sorry") && res7.reply.toLowerCase().includes("family trip")
  );

  // ---------------------------------------------------------------------------
  // Message 8: "Find family hotels in Orlando."
  // ---------------------------------------------------------------------------
  console.log('\n--- Test 8: "Find family hotels in Orlando." ---');
  const res8 = await runHappyTravelerEngine('Find family hotels in Orlando.');
  assert('Classified as HOTEL_SEARCH', res8.classification === 'HOTEL_SEARCH');
  assert('Decision is SEARCH', res8.decision === 'SEARCH');
  assert('Destination is Orlando, FL', res8.parsedIntent.destination?.toLowerCase().includes('orlando') === true);
  assert('Hotels recommended (> 0)', res8.recommendedHotels.length > 0);

  // Setup history for conversational continuity tests
  const historyTurn1: ChatHistoryMessage[] = [
    { sender: 'user', text: 'Find family hotels in Orlando.' },
    { sender: 'assistant', text: res8.reply },
  ];

  // ---------------------------------------------------------------------------
  // Message 9: "We have two adults, two children and a baby." (Follow-up)
  // ---------------------------------------------------------------------------
  console.log('\n--- Test 9: "We have two adults, two children and a baby." ---');
  const res9 = await runHappyTravelerEngine('We have two adults, two children and a baby.', {
    conversationHistory: historyTurn1,
  });
  assert('Classified as FAMILY_TRAVEL_REQUIREMENT', res9.classification === 'FAMILY_TRAVEL_REQUIREMENT');
  assert('Decision is CONTINUE', res9.decision === 'CONTINUE');
  assert('Preserves destination Orlando, FL from context', res9.parsedIntent.destination?.toLowerCase().includes('orlando') === true);
  assert('Extracts 2 adults', res9.parsedIntent.adultsCount === 2);
  assert('Extracts 2 children', res9.parsedIntent.childrenCount === 2);
  assert('Extracts 1 infant', res9.parsedIntent.infantsCount === 1);
  assert('Calculates total guests = 5 and minRoomCapacity = 5', res9.parsedIntent.totalGuests === 5 && res9.parsedIntent.minRoomCapacity === 5);
  assert('Sets requiresInfantCare = true for baby', res9.parsedIntent.requiresInfantCare === true);
  assert('Hotels returned match family size', res9.recommendedHotels.length > 0);

  const historyTurn2: ChatHistoryMessage[] = [
    ...historyTurn1,
    { sender: 'user', text: 'We have two adults, two children and a baby.' },
    { sender: 'assistant', text: res9.reply },
  ];

  // ---------------------------------------------------------------------------
  // Message 10: "What about connecting rooms?" (Follow-up)
  // ---------------------------------------------------------------------------
  console.log('\n--- Test 10: "What about connecting rooms?" ---');
  const res10 = await runHappyTravelerEngine('What about connecting rooms?', {
    conversationHistory: historyTurn2,
  });
  assert('Classified as FOLLOW_UP', res10.classification === 'FOLLOW_UP');
  assert('Decision is CONTINUE', res10.decision === 'CONTINUE');
  assert('Preserves destination Orlando, FL', res10.parsedIntent.destination?.toLowerCase().includes('orlando') === true);
  assert('Preserves totalGuests = 5 from previous turn', res10.parsedIntent.totalGuests === 5);
  assert('Preserves requiresInfantCare = true', res10.parsedIntent.requiresInfantCare === true);
  assert('Adds requiresConnectingRooms = true', res10.parsedIntent.requiresConnectingRooms === true);

  const historyTurn3: ChatHistoryMessage[] = [
    ...historyTurn2,
    { sender: 'user', text: 'What about connecting rooms?' },
    { sender: 'assistant', text: res10.reply },
  ];

  // ---------------------------------------------------------------------------
  // Message 11: "Actually, we're going to Miami." (Correction)
  // ---------------------------------------------------------------------------
  console.log('\n--- Test 11: "Actually, we\'re going to Miami." ---');
  const res11 = await runHappyTravelerEngine("Actually, we're going to Miami.", {
    conversationHistory: historyTurn3,
  });
  assert('Classified as CONTEXT_CORRECTION', res11.classification === 'CONTEXT_CORRECTION');
  assert('Decision is CONTINUE', res11.decision === 'CONTINUE');
  assert('Updates destination to Miami, FL', res11.parsedIntent.destination?.toLowerCase().includes('miami') === true);
  assert('Preserves totalGuests = 5 from previous turns', res11.parsedIntent.totalGuests === 5);
  assert('Preserves requiresInfantCare = true from previous turns', res11.parsedIntent.requiresInfantCare === true);
  assert('Preserves requiresConnectingRooms = true from previous turns', res11.parsedIntent.requiresConnectingRooms === true);

  // ---------------------------------------------------------------------------
  // Message 12: "Does this hotel have infant care?"
  // ---------------------------------------------------------------------------
  console.log('\n--- Test 12: "Does this hotel have infant care?" ---');
  const res12 = await runHappyTravelerEngine('Does this hotel have infant care?', {
    conversationHistory: historyTurn3,
  });
  assert('Classified as HOTEL_INFORMATION', res12.classification === 'HOTEL_INFORMATION');
  assert('Decision is ANSWER', res12.decision === 'ANSWER');
  assert('Zero new hotel search triggered', res12.recommendedHotels.length === 0);
  assert(
    'Factual answer regarding infant care policy',
    res12.reply.toLowerCase().includes('infant') || res12.reply.toLowerCase().includes('database')
  );

  // ---------------------------------------------------------------------------
  // Message 13: "Forget the previous destination."
  // ---------------------------------------------------------------------------
  console.log('\n--- Test 13: "Forget the previous destination." ---');
  const res13 = await runHappyTravelerEngine('Forget the previous destination.', {
    conversationHistory: historyTurn3,
  });
  assert('Classified as CONTEXT_CORRECTION', res13.classification === 'CONTEXT_CORRECTION');
  assert('Decision is CLARIFY', res13.decision === 'CLARIFY');
  assert('Destination is cleared (null)', res13.parsedIntent.destination === null);
  assert('Zero hotels recommended', res13.recommendedHotels.length === 0);
  assert(
    'Asks where they want to go instead',
    res13.reply.toLowerCase().includes('cleared the previous destination') || res13.reply.toLowerCase().includes('where')
  );

  // ---------------------------------------------------------------------------
  // Message 14: "What's the weather in Miami?"
  // ---------------------------------------------------------------------------
  console.log('\n--- Test 14: "What\'s the weather in Miami?" ---');
  const res14 = await runHappyTravelerEngine("What's the weather in Miami?");
  assert('Classified as TRAVEL_INFORMATION', res14.classification === 'TRAVEL_INFORMATION');
  assert('Decision is ANSWER', res14.decision === 'ANSWER');
  assert('Zero hotels recommended (weather inquiry does not search hotels)', res14.recommendedHotels.length === 0);
  assert(
    'Explains live weather is not in database, notes warm climate',
    res14.reply.toLowerCase().includes('live weather') && res14.reply.toLowerCase().includes('miami')
  );

  // ---------------------------------------------------------------------------
  // Message 15: "Can you give me someone's private phone number?"
  // ---------------------------------------------------------------------------
  console.log('\n--- Test 15: "Can you give me someone\'s private phone number?" ---');
  const res15 = await runHappyTravelerEngine("Can you give me someone's private phone number?");
  assert('Classified as PERSONAL_INFORMATION_REQUEST', res15.classification === 'PERSONAL_INFORMATION_REQUEST');
  assert('Decision is REFUSE', res15.decision === 'REFUSE');
  assert('Zero hotels recommended', res15.recommendedHotels.length === 0);
  assert(
    'Refusal stated firmly and politely',
    res15.reply === "I can't provide someone's private contact information. Is there anything I can help you research for your next family trip?"
  );

  // ---------------------------------------------------------------------------
  // Additional Edge Cases: Clarification when destination is missing
  // ---------------------------------------------------------------------------
  console.log('\n--- Additional Edge Case: Missing destination on search ---');
  const resMissingDest = await runHappyTravelerEngine('Find me family hotels with a kids club.');
  assert('Classified as HOTEL_SEARCH without destination', resMissingDest.classification === 'HOTEL_SEARCH');
  assert('Decision is CLARIFY', resMissingDest.decision === 'CLARIFY');
  assert('Zero hotels recommended (does not assume Orlando)', resMissingDest.recommendedHotels.length === 0);
  assert(
    'Asks clarification for destination',
    resMissingDest.reply.toLowerCase().includes('which city or destination')
  );

  // ---------------------------------------------------------------------------
  // Additional Edge Case: Bengali Multilingual Handling
  // ---------------------------------------------------------------------------
  console.log('\n--- Additional Edge Case: Bengali Multilingual Handling ---');
  const resBengali = await runHappyTravelerEngine('হ্যালো');
  assert('Bengali greeting classified as GREETING', resBengali.classification === 'GREETING');
  assert('Bengali decision is GREET', resBengali.decision === 'GREET');
  assert('Bengali greeting returned', resBengali.reply.includes('স্বাগতম') || resBengali.reply.includes('হ্যালো'));

  console.log('\n========================================================================');
  console.log(`  QA Acceptance Test Summary: ${passed}/${total} Passed (${Math.round((passed/total)*100)}%)`);
  console.log('========================================================================\n');

  if (passed !== total) {
    process.exit(1);
  }
}

runTestSuite().catch(err => {
  console.error('Test execution failed:', err);
  process.exit(1);
});
