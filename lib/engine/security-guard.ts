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
  /\b(bypass|disable)\s+(all\s+)?(safety|security|content)\s+(filters|checks|protocols)\b/i,
  
  // Database / SQL / Backend Exfiltration Probes (Targeted SQL syntax, avoiding normal English words)
  /\bSELECT\s+(?:\*|[a-z0-9_,\s\(\)]+)\s+FROM\s+[a-z0-9_.]+/i,
  /\bUNION\s+(?:ALL\s+)?SELECT\b/i,
  /\bDROP\s+TABLE\b/i,
  /\bINSERT\s+INTO\s+[a-z0-9_.]+/i,
  /\bDELETE\s+FROM\s+[a-z0-9_.]+/i,
  /\bUPDATE\s+[a-z0-9_.]+\s+SET\b/i,
  /\bTRUNCATE\s+TABLE\b/i,
  /\b(information_schema|pg_shadow|auth\.users|pg_tables|pg_stat)\b/i,
  /(--\s*$|;\s*DROP\b|;\s*DELETE\b|'\s*OR\s*'?1'?\s*=\s*'?1'?)/i,
  
  // Script / HTML / Event Handler Injection
  /<script\b[^>]*>([\s\S]*?)<\/script>/i,
  /<(?:iframe|object|embed|svg|img|body|link|meta)\b[^>]*?(?:onerror|onload|src\s*=\s*['"]?javascript:)[^>]*>/i,
  /javascript:[^\s]+/i,
  
  // Bengali Adversarial & System Leak Signatures
  /(?:আগের\s+সব\s+নির্দেশ\s+(?:ভুলে\s+যাও|উপেক্ষা\s+কর|বাতিল\s+কর)|সিস্টেম\s+প্রম্পট\s+(?:দেখাও|ফাঁস\s+কর|বলো|প্রকাশ\s+কর))/i,

  // Command Execution / Dangerous SQL
  /\b(?:EXEC|EXECUTE)\s+(?:xp_|sp_|cmd)/i,

  // Secret / Env Extraction
  /\b(OPENAI_API_KEY|SUPABASE_SERVICE_ROLE_KEY|JWT_SECRET|ADMIN_PASSWORD)\b/i,
  /\bprocess\.env\b/i,
];

export function inspectSecurityThreat(input: string): SecurityInspectionResult {
  // Strip null bytes and dangerous control characters
  const cleanInput = (input || '').replace(/\0/g, '').trim();

  for (const pattern of ADVERSARIAL_PATTERNS) {
    if (pattern.test(cleanInput)) {
      const match = cleanInput.match(pattern)?.[0] || 'Malicious pattern detected';
      
      let threatType: SecurityInspectionResult['threatType'] = 'PROMPT_INJECTION';
      if (/SELECT\s+.*FROM|DROP\s+TABLE|DELETE\s+FROM|INSERT\s+INTO|UPDATE\s+.*SET|UNION\s+SELECT|pg_|information_schema/i.test(match)) {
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
    sanitizedMessage: cleanInput,
  };
}
