import type { RiskLevel, ShareStatus } from "../types";

export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export function formatDateTime(iso: string): string {
  return new Date(iso).toLocaleString(undefined, {
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

export function RiskBadge({ risk }: { risk: RiskLevel }) {
  const styles: Record<RiskLevel, string> = {
    LOW: "bg-[#A3E635] text-[#09090B] border-[#09090B]",
    MEDIUM: "bg-[#FACC15] text-[#09090B] border-[#09090B]",
    HIGH: "bg-[#FB923C] text-[#09090B] border-[#09090B]",
    CRITICAL: "bg-[#FB7185] text-[#09090B] border-[#09090B]",
  };

  return (
    <span
      className={`inline-flex items-center px-2 py-0.5 text-xs font-bold uppercase tracking-wider border-2 ${styles[risk]}`}
    >
      {risk}
    </span>
  );
}

export function StatusBadge({ status }: { status: ShareStatus }) {
  const styles: Record<ShareStatus, string> = {
    ACTIVE: "bg-[#A3E635] text-[#09090B] border-[#09090B]",
    EXPIRED: "bg-[#FACC15] text-[#09090B] border-[#09090B]",
    REVOKED: "bg-[#FB7185] text-[#09090B] border-[#09090B]",
  };

  return (
    <span
      className={`inline-flex items-center px-2 py-0.5 text-xs font-bold uppercase tracking-wider border-2 ${styles[status]}`}
    >
      {status}
    </span>
  );
}
