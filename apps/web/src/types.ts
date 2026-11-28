export type RiskLevel = "LOW" | "MEDIUM" | "HIGH" | "CRITICAL";
export type SharePermission = "VIEW" | "DOWNLOAD";
export type ShareStatus = "ACTIVE" | "EXPIRED" | "REVOKED";

export interface User {
  id: string;
  name: string;
  email: string;
  createdAt?: string;
}

export interface ScanFinding {
  category: string;
  label: string;
  severity: RiskLevel;
  count: number;
  redactedSample: string;
  source: "local-rule" | "gemini-ai";
}

export interface AiScan {
  id: string;
  riskLevel: RiskLevel;
  summary: string;
  findings: ScanFinding[];
  recommendedPermission: SharePermission;
  recommendedExpiryHours: number;
  scanMode: string;
  createdAt: string;
}

export interface VaultFile {
  id: string;
  originalName: string;
  mimeType: string;
  sizeBytes: number;
  sha256: string;
  briefSummary: string | null;
  briefCategory: string | null;
  briefKeyPoints: string[] | null;
  briefMode: string | null;
  createdAt: string;
  aiScan: AiScan | null;
  activeShareCount?: number;
  totalShareCount?: number;
}

export interface ShareRecord {
  id: string;
  fileId: string;
  permission: SharePermission;
  expiresAt: string;
  revokedAt: string | null;
  hasPassword: boolean;
  accessCount: number;
  lastAccessedAt: string | null;
  createdAt: string;
  status: ShareStatus;
  recipient?: User;
  owner?: User;
  file?: {
    id: string;
    originalName: string;
    mimeType: string;
    sizeBytes: number;
    briefSummary?: string | null;
    briefCategory?: string | null;
    briefKeyPoints?: string[] | null;
    briefMode?: string | null;
    aiScan?: { riskLevel: RiskLevel; summary?: string; scanMode?: string } | null;
  };
}

export interface AuditLogItem {
  id: string;
  action: string;
  metadata: Record<string, unknown> | null;
  createdAt: string;
  actor: User;
}

export interface VaultFileDetail extends VaultFile {
  shares: ShareRecord[];
  auditLogs: AuditLogItem[];
}
