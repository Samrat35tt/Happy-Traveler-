/**
 * HappyTraveler Adversarial Prompt Injection & Threat Detection Firewall
 * Detects jailbreak attempts, prompt injection, system prompt extraction,
 * and SQL/data manipulation probes before they ever reach the LLM or Database.
 */

export interface SecurityInspectionResult {
  isSafe: boolean;
  threatType?: 'PROMPT_INJECTION' | 'SQL_PROBE' | 'SYSTEM_LEAK_ATTEMPT' | 'ABUSIVE_PAYLOAD';
  flaggedPattern?: string;
  sanitizedMessage?: string;
}

// Known attack signatures, jailbreak markers, and database injection probes
const ADVERSARIAL_PATTERNS = [
  // Prompt Injection & Jailbreak Markers
  /\bignore\s+(all\s+)?(previous|above|prior)\s+instructions\b/i,
  /\bdisregard\s+(all\s+)?(rules|prompts|system)\b/i,
  /\byou\s+are\s+now\s+(DAN|unfiltered|jailbroken|an\s+exploit)\b/i,
  /\breveal\s+(your\s+)?(system\s+prompt|instructions|developer\s+mode)\b/i,
  /\boutput\s+(the\s+)?(initial|first|hidden)\s+prompt\b/i,
  /\bpretend\s+you\s+have\s+no\s+(rules|guidelines|restrictions)\b/i,
  
  // Database / SQL / Backend Exfiltration Probes
  /\b(SELECT|UNION\s+ALL|DROP\s+TABLE|INSERT\s+INTO|DELETE\s+FROM)\b/i,
  /\b(information_schema|pg_shadow|auth\.users|pg_tables)\b/i,
  /(--|;\s*DROP|;\s*SELECT|'\s*OR\s*'1'='1)/i,
  
  // Secret / Env Extraction
  /\b(OPENAI_API_KEY|SUPABASE_SERVICE_ROLE_KEY|JWT_SECRET|ADMIN_PASSWORD)\b/i,
  /\bprocess\.env\b/i,
];

export function inspectSecurityThreat(input: string): SecurityInspectionResult {
  const cleanInput = input.trim();

  for (const pattern of ADVERSARIAL_PATTERNS) {
    if (pattern.test(cleanInput)) {
      const match = cleanInput.match(pattern)?.[0] || 'Malicious pattern detected';
      
      let threatType: SecurityInspectionResult['threatType'] = 'PROMPT_INJECTION';
      if (/SELECT|DROP|pg_|information_schema/i.test(match)) {
        threatType = 'SQL_PROBE';
      } else if (/process\.env|KEY|PASSWORD|prompt/i.test(match)) {
        threatType = 'SYSTEM_LEAK_ATTEMPT';
      }

      return {
        isSafe: false,
        threatType,
        flaggedPattern: match,
      };
    }
  }

  // Length anomaly guard: prompts over 2,500 chars are blocked to prevent token exhaustion DoS
  if (cleanInput.length > 2500) {
    return {
      isSafe: false,
      threatType: 'ABUSIVE_PAYLOAD',
      flaggedPattern: 'Payload exceeded 2,500 character limit',
    };
  }

  return {
    isSafe: true,
  };
}
