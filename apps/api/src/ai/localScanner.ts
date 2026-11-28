export type RiskLevel = "LOW" | "MEDIUM" | "HIGH" | "CRITICAL";
export type SharePermission = "VIEW" | "DOWNLOAD";

export interface ScanFinding {
  category: string;
  label: string;
  severity: RiskLevel;
  count: number;
  redactedSample: string;
  source: "local-rule" | "gemini-ai";
}

export interface ScanReport {
  riskLevel: RiskLevel;
  summary: string;
  findings: ScanFinding[];
  recommendedPermission: SharePermission;
  recommendedExpiryHours: number;
  scanMode: "gemini" | "local-deterministic";
}

function redactMiddle(value: string): string {
  const clean = value.trim();
  if (clean.length <= 6) {
    return "***";
  }
  const head = clean.slice(0, 3);
  const tail = clean.slice(-3);
  return `${head}***${tail}`;
}

function luhnCheck(digits: string): boolean {
  let sum = 0;
  let shouldDouble = false;
  for (let i = digits.length - 1; i >= 0; i--) {
    let digit = Number(digits[i]);
    if (Number.isNaN(digit)) return false;
    if (shouldDouble) {
      digit *= 2;
      if (digit > 9) digit -= 9;
    }
    sum += digit;
    shouldDouble = !shouldDouble;
  }
  return sum % 10 === 0;
}

interface RuleDefinition {
  category: string;
  label: string;
  severity: RiskLevel;
  regex: RegExp;
  validator?: (match: string) => boolean;
}

const RULES: RuleDefinition[] = [
  {
    category: "CREDENTIALS",
    label: "Private Cryptographic Key Block",
    severity: "CRITICAL",
    regex: /-----BEGIN (?:RSA |EC |OPENSSH |DSA |PGP )?PRIVATE KEY-----/g,
  },
  {
    category: "CREDENTIALS",
    label: "API Key / Access Token",
    severity: "CRITICAL",
    regex: /\b(?:sk-[a-zA-Z0-9_-]{20,}|AIza[0-9A-Za-z_-]{30,}|ghp_[A-Za-z0-9]{20,}|AKIA[0-9A-Z]{16}|xox[baprs]-[A-Za-z0-9-]{10,})\b/g,
  },
  {
    category: "CREDENTIALS",
    label: "JSON Web Token (JWT)",
    severity: "HIGH",
    regex: /\beyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\b/g,
  },
  {
    category: "CREDENTIALS",
    label: "Database Connection URI with Credentials",
    severity: "CRITICAL",
    regex: /\b(?:postgres(?:ql)?|mysql|mongodb(?:\+srv)?|redis):\/\/[^:\s]+:[^@\s]+@[^\s]+/gi,
  },
  {
    category: "FINANCIAL",
    label: "Payment Card Number (Luhn Verified)",
    severity: "CRITICAL",
    regex: /\b(?:\d[ -]*?){13,16}\b/g,
    validator: (raw) => {
      const digits = raw.replace(/\D/g, "");
      return digits.length >= 13 && digits.length <= 16 && luhnCheck(digits);
    },
  },
  {
    category: "GOVERNMENT_ID",
    label: "SSN-Format Identifier",
    severity: "HIGH",
    regex: /\b\d{3}-\d{2}-\d{4}\b/g,
  },
  {
    category: "PII",
    label: "Email Address",
    severity: "MEDIUM",
    regex: /\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b/g,
  },
  {
    category: "PII",
    label: "Phone Number",
    severity: "MEDIUM",
    regex: /\b(?:\+?\d{1,3}[\s.-]?)?\(?\d{3}\)?[\s.-]?\d{3}[\s.-]?\d{4}\b/g,
  },
  {
    category: "SECRETS",
    label: "Password / Secret Assignment",
    severity: "HIGH",
    regex: /\b(?:password|passwd|secret|api_key|access_token)\s*[:=]\s*["']?[^\s"']{6,}["']?/gi,
  },
];

const SEVERITY_ORDER: Record<RiskLevel, number> = {
  LOW: 0,
  MEDIUM: 1,
  HIGH: 2,
  CRITICAL: 3,
};

export function highestRisk(a: RiskLevel, b: RiskLevel): RiskLevel {
  return SEVERITY_ORDER[a] >= SEVERITY_ORDER[b] ? a : b;
}

export function recommendDefaultsForRisk(risk: RiskLevel): {
  recommendedPermission: SharePermission;
  recommendedExpiryHours: number;
} {
  switch (risk) {
    case "CRITICAL":
      return { recommendedPermission: "VIEW", recommendedExpiryHours: 6 };
    case "HIGH":
      return { recommendedPermission: "VIEW", recommendedExpiryHours: 24 };
    case "MEDIUM":
      return { recommendedPermission: "VIEW", recommendedExpiryHours: 72 };
    case "LOW":
    default:
      return { recommendedPermission: "DOWNLOAD", recommendedExpiryHours: 168 };
  }
}

/**
 * Deterministic sensitive-information scanner that runs locally on extracted text
 * without leaving the server. Always returns redacted samples.
 */
export function runDeterministicScan(
  text: string,
  fileName: string,
  isImage: boolean
): ScanReport {
  const findings: ScanFinding[] = [];
  let maxRisk: RiskLevel = "LOW";

  if (text.trim().length > 0) {
    for (const rule of RULES) {
      const rawMatches = text.match(rule.regex) ?? [];
      const validMatches = rule.validator
        ? rawMatches.filter(rule.validator)
        : rawMatches;

      if (validMatches.length > 0) {
        maxRisk = highestRisk(maxRisk, rule.severity);
        findings.push({
          category: rule.category,
          label: rule.label,
          severity: rule.severity,
          count: validMatches.length,
          redactedSample: redactMiddle(validMatches[0]),
          source: "local-rule",
        });
      }
    }
  }

  const lowerName = fileName.toLowerCase();
  if (/\.(env|pem|key)$/.test(lowerName) || /secret|credential|password|passport|aadhaar|ssn|tax/i.test(lowerName)) {
    maxRisk = highestRisk(maxRisk, "HIGH");
    findings.push({
      category: "METADATA",
      label: "Sensitive Filename Indicator",
      severity: "HIGH",
      count: 1,
      redactedSample: fileName,
      source: "local-rule",
    });
  }

  const { recommendedPermission, recommendedExpiryHours } = recommendDefaultsForRisk(maxRisk);

  let summary: string;
  if (findings.length > 0) {
    summary = `Detected ${findings.length} sensitive data pattern category(ies) locally (highest risk: ${maxRisk}). ${
      recommendedPermission === "VIEW"
        ? `Recommend View-Only mode with a ${recommendedExpiryHours}h expiry.`
        : "Standard controls recommended."
    }`;
  } else if (isImage) {
    summary =
      "Local text rules cannot inspect pixels inside images. Configure GEMINI_API_KEY to enable multimodal VaultScan OCR & visual inspection.";
  } else {
    summary = "No sensitive patterns matched deterministic local rules.";
  }

  return {
    riskLevel: maxRisk,
    summary,
    findings,
    recommendedPermission,
    recommendedExpiryHours,
    scanMode: "local-deterministic",
  };
}
