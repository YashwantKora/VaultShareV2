import type {
  SharePermission,
  ShareRecord,
  User,
  VaultFile,
  VaultFileDetail,
} from "../types";

const REFRESH_STORAGE_KEY = "vaultshare_refresh_token";

let accessToken: string | null = null;
let refreshPromise: Promise<{ accessToken: string; user: User } | null> | null = null;

function getStoredRefreshToken(): string | null {
  try {
    return window.localStorage.getItem(REFRESH_STORAGE_KEY);
  } catch {
    return null;
  }
}

function setStoredRefreshToken(token: string | null) {
  try {
    if (token) {
      window.localStorage.setItem(REFRESH_STORAGE_KEY, token);
    } else {
      window.localStorage.removeItem(REFRESH_STORAGE_KEY);
    }
  } catch {
    // Ignore storage quota/private-mode errors
  }
}

export function setAccessToken(token: string | null) {
  accessToken = token;
}

export function getAccessToken() {
  return accessToken;
}

export class ApiError extends Error {
  status: number;
  data: Record<string, unknown>;

  constructor(status: number, message: string, data: Record<string, unknown> = {}) {
    super(message);
    this.status = status;
    this.data = data;
  }
}

const API_BASE = (import.meta.env.VITE_API_BASE_URL || "").replace(/\/$/, "");

async function performRefresh(): Promise<{ accessToken: string; user: User } | null> {
  if (!refreshPromise) {
    const storedRefresh = getStoredRefreshToken();
    refreshPromise = fetch(`${API_BASE}/api/auth/refresh`, {
      method: "POST",
      credentials: "include",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(storedRefresh ? { refreshToken: storedRefresh } : {}),
    })
      .then(async (res) => {
        if (!res.ok) {
          setAccessToken(null);
          setStoredRefreshToken(null);
          return null;
        }
        const data = (await res.json()) as {
          accessToken: string;
          refreshToken?: string;
          user: User;
        };
        setAccessToken(data.accessToken);
        if (data.refreshToken) {
          setStoredRefreshToken(data.refreshToken);
        }
        return { accessToken: data.accessToken, user: data.user };
      })
      .catch(() => {
        setAccessToken(null);
        return null;
      })
      .finally(() => {
        refreshPromise = null;
      });
  }
  return refreshPromise;
}

async function tryRefreshToken(): Promise<string | null> {
  const result = await performRefresh();
  return result?.accessToken ?? null;
}

async function apiFetch(
  path: string,
  init: RequestInit = {},
  retryOn401 = true
): Promise<Response> {
  const headers = new Headers(init.headers);
  if (accessToken) {
    headers.set("Authorization", `Bearer ${accessToken}`);
  }
  if (!(init.body instanceof FormData) && init.body && !headers.has("Content-Type")) {
    headers.set("Content-Type", "application/json");
  }

  const url = path.startsWith("http") ? path : `${API_BASE}${path}`;
  const res = await fetch(url, {
    ...init,
    headers,
    credentials: "include",
  });

  if (res.status === 401 && retryOn401 && !path.startsWith("/api/auth/")) {
    const newToken = await tryRefreshToken();
    if (newToken) {
      return apiFetch(path, init, false);
    }
  }

  return res;
}

async function parseJson<T>(res: Response): Promise<T> {
  const contentType = res.headers.get("content-type") || "";
  if (!contentType.includes("application/json")) {
    throw new ApiError(
      res.status,
      "Cannot connect to API backend. Did you configure VITE_API_BASE_URL to your Render backend in Vercel?"
    );
  }
  const data = (await res.json().catch(() => ({}))) as Record<string, unknown>;
  if (!res.ok) {
    throw new ApiError(
      res.status,
      typeof data.error === "string" ? data.error : `Request failed (${res.status})`,
      data
    );
  }
  return data as T;
}

export const api = {
  async register(payload: { name: string; email: string; password: string }) {
    const res = await apiFetch("/api/auth/register", {
      method: "POST",
      body: JSON.stringify(payload),
    });
    const data = await parseJson<{ accessToken: string; refreshToken?: string; user: User }>(res);
    setAccessToken(data.accessToken);
    if (data.refreshToken) setStoredRefreshToken(data.refreshToken);
    return data.user;
  },

  async login(payload: { email: string; password: string }) {
    const res = await apiFetch("/api/auth/login", {
      method: "POST",
      body: JSON.stringify(payload),
    });
    const data = await parseJson<{ accessToken: string; refreshToken?: string; user: User }>(res);
    setAccessToken(data.accessToken);
    if (data.refreshToken) setStoredRefreshToken(data.refreshToken);
    return data.user;
  },

  async refreshSession(): Promise<User | null> {
    const result = await performRefresh();
    return result?.user ?? null;
  },

  async logout() {
    const storedRefresh = getStoredRefreshToken();
    await apiFetch(
      "/api/auth/logout",
      {
        method: "POST",
        body: JSON.stringify(storedRefresh ? { refreshToken: storedRefresh } : {}),
      },
      false
    ).catch(() => undefined);
    setAccessToken(null);
    setStoredRefreshToken(null);
  },

  async logoutAll() {
    await apiFetch("/api/auth/logout-all", { method: "POST" }).catch(() => undefined);
    setAccessToken(null);
    setStoredRefreshToken(null);
  },

  async forgotPassword(email: string): Promise<{ message: string }> {
    const res = await apiFetch("/api/auth/forgot-password", {
      method: "POST",
      body: JSON.stringify({ email }),
    });
    return parseJson<{ message: string }>(res);
  },

  async resetPassword(payload: {
    email: string;
    otp: string;
    newPassword: string;
  }): Promise<{ ok: boolean; message: string }> {
    const res = await apiFetch("/api/auth/reset-password", {
      method: "POST",
      body: JSON.stringify(payload),
    });
    return parseJson<{ ok: boolean; message: string }>(res);
  },

  async listFiles(): Promise<VaultFile[]> {
    const res = await apiFetch("/api/files");
    const data = await parseJson<{ files: VaultFile[] }>(res);
    return data.files;
  },

  async uploadFile(file: File): Promise<VaultFile> {
    const form = new FormData();
    form.append("file", file);
    const res = await apiFetch("/api/files", {
      method: "POST",
      body: form,
    });
    const data = await parseJson<{ file: VaultFile }>(res);
    return data.file;
  },

  async getFileDetail(fileId: string): Promise<VaultFileDetail> {
    const res = await apiFetch(`/api/files/${fileId}`);
    const data = await parseJson<{ file: VaultFileDetail }>(res);
    return data.file;
  },

  async deleteFile(fileId: string): Promise<void> {
    const res = await apiFetch(`/api/files/${fileId}`, { method: "DELETE" });
    await parseJson<{ ok: boolean }>(res);
  },

  async createShare(payload: {
    fileId: string;
    recipientId?: string;
    recipientEmail?: string;
    permission: SharePermission;
    expiresInHours?: number;
    expiresAt?: string;
    password?: string;
  }): Promise<ShareRecord> {
    const res = await apiFetch("/api/shares", {
      method: "POST",
      body: JSON.stringify(payload),
    });
    const data = await parseJson<{ share: ShareRecord }>(res);
    return data.share;
  },

  async listSentShares(): Promise<ShareRecord[]> {
    const res = await apiFetch("/api/shares/sent");
    const data = await parseJson<{ shares: ShareRecord[] }>(res);
    return data.shares;
  },

  async listReceivedShares(): Promise<ShareRecord[]> {
    const res = await apiFetch("/api/shares/received");
    const data = await parseJson<{ shares: ShareRecord[] }>(res);
    return data.shares;
  },

  async revokeShare(shareId: string): Promise<void> {
    const res = await apiFetch(`/api/shares/${shareId}/revoke`, { method: "PATCH" });
    await parseJson<{ share: unknown }>(res);
  },

  async unlockShare(shareId: string, password: string): Promise<string> {
    const res = await apiFetch(`/api/shares/${shareId}/unlock`, {
      method: "POST",
      body: JSON.stringify({ password }),
    });
    const data = await parseJson<{ unlockToken: string }>(res);
    return data.unlockToken;
  },

  async fetchShareBlob(
    shareId: string,
    mode: "view" | "download",
    unlockToken?: string
  ): Promise<Blob> {
    const headers: Record<string, string> = {};
    if (unlockToken) {
      headers["X-Share-Unlock"] = unlockToken;
    }
    const res = await apiFetch(`/api/shares/${shareId}/content?mode=${mode}`, {
      headers,
    });
    if (!res.ok) {
      const data = (await res.json().catch(() => ({}))) as Record<string, unknown>;
      throw new ApiError(
        res.status,
        typeof data.error === "string" ? data.error : `Failed to load file (${res.status})`,
        data
      );
    }
    return res.blob();
  },

  async fetchOwnerBlob(fileId: string): Promise<Blob> {
    const res = await apiFetch(`/api/files/${fileId}/content?mode=view`);
    if (!res.ok) {
      throw new ApiError(res.status, "Failed to preview file");
    }
    return res.blob();
  },

  async getAiStatus(): Promise<{ geminiConfigured: boolean; model: string }> {
    const res = await apiFetch("/api/ai/status");
    return parseJson(res);
  },

  async chatVaultAware(payload: {
    message: string;
    previousInteractionId?: string;
    fileId?: string;
    shareId?: string;
  }): Promise<{ reply: string; interactionId: string | null; mode: string }> {
    const res = await apiFetch("/api/ai/chat", {
      method: "POST",
      body: JSON.stringify(payload),
    });
    return parseJson(res);
  },
};
