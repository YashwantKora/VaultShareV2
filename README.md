# VaultShare

AI-powered secure file-sharing web application built with **React + Vite + TypeScript**, **Node.js + Express + TypeScript**, **PostgreSQL + Prisma**, and **Google Gemini (`@google/genai`)** in a dark **Neo-Brutalist** UI.

## Security & Cryptography Architecture

- **Password Hashing:** `Argon2id` (`@node-rs/argon2`) for registered user passwords, OTP reset codes, and optional per-share passwords.
- **Password Reset (OTP):** 6-digit single-use OTP (`10m` expiry, max 5 attempts) dispatched via Brevo HTTPS API (`BREVO_API_KEY` + `BREVO_SENDER_EMAIL`) or Resend (`RESEND_API_KEY`), with dev console fallback; resets revoke all active refresh sessions.
- **Session Management:** Short-lived JWT access tokens (`15m`) + rotating `HttpOnly` refresh cookies (`7d`) backed by SHA-256 token hashes in PostgreSQL, plus **Sign Out All Devices** (`POST /api/auth/logout-all`).
- **Anti-Enumeration & Transport Hardening:** No public user directory listing (share by exact registered email), rate limiting on auth/OTP/share-unlock endpoints, strict `CLIENT_ORIGIN` CORS, magic-byte file signature verification, and `Content-Security-Policy: default-src 'none'; sandbox` on streamed files.
- **Encryption at Rest:** **AES-256-GCM Envelope Encryption** (`node:crypto`). Each uploaded file receives a unique 256-bit Data Encryption Key (DEK) and 96-bit IV. Ciphertext is verified with a 128-bit GCM auth tag, and the DEK is wrapped using `FILE_MASTER_KEY`.
- **Controlled Access:** Server-side checks on every request verify registered recipient identity, `revokedAt`, `expiresAt`, optional share password unlock token, and `VIEW` vs `DOWNLOAD` permission. View-only shares render inline (canvas PDF rendering + dynamic recipient watermark) and reject `?mode=download` with `HTTP 403`.

## Planned AI Features

- **VaultScan:** Hybrid local deterministic rules (API keys, private keys, JWTs, Luhn-checked card numbers, PII) + `gemini-3.8-flash` multimodal classification (`store: false` so files are not retained).
- **VaultBrief:** Generates a short summary, category, and key takeaways (`store: false`).
- **VaultAware:** Multi-turn security advisor chatbot (`previous_interaction_id`) grounded only in sanitized risk/share metadata.

> **Note on `GEMINI_API_KEY`:** If `GEMINI_API_KEY` is left blank in `.env`, VaultScan still runs local deterministic detection, VaultBrief provides a text-excerpt/setup fallback, and VaultAware serves offline security-playbook advice. Add a key from Google AI Studio anytime to enable full `gemini-3.8-flash` capabilities.

## Quick Start

1. **Start PostgreSQL (Docker):**
   ```bash
   docker compose up -d
   ```
2. **Install dependencies & run Prisma migrations:**
   ```bash
   npm install
   npm run db:generate
   npm run db:migrate
   ```
3. **Run API + Web App:**
   ```bash
   npm run dev
   ```
   - Web UI: `http://localhost:5173`
   - API Health: `http://localhost:4000/api/health`

## Verification

```bash
npm test
npm run build
```
