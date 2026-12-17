export const API_BASE_URL =
  process.env.NEXT_PUBLIC_API_BASE_URL ?? "http://localhost:3000";

const TOKEN_KEY = "quoin_access_token";

/** Access token persisted in localStorage so it survives reloads. */
export function getToken(): string | null {
  if (typeof window === "undefined") return null;
  return localStorage.getItem(TOKEN_KEY);
}

export function setToken(token: string): void {
  if (typeof window === "undefined") return;
  localStorage.setItem(TOKEN_KEY, token);
}

export function removeToken(): void {
  if (typeof window === "undefined") return;
  localStorage.removeItem(TOKEN_KEY);
}

export interface Wallet {
  id: string;
  publicKey: string;
  isPrimary: boolean;
  lastUsed: string | null;
}

export interface User {
  id: string;
  email: string | null;
  username: string | null;
  isActive: boolean;
  createdAt: string;
  /**
   * Optional avatar image URL returned by the backend profile endpoint.
   * When absent, or when the image fails to load, the UI falls back to a
   * deterministic initial-letter badge.
   */
  avatarUrl?: string | null;
  wallets: Wallet[];
}

/** How long a profile request may run before it is aborted. */
export const PROFILE_TIMEOUT_MS = 10_000;

export class ApiError extends Error {
  readonly status: number;

  constructor(message: string, status: number) {
    super(message);
    this.name = "ApiError";
/** Trimmed token, or null when the value cannot be a bearer token. */
export function normalizeToken(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const token = value.trim();
  return token && !/\s/.test(token) ? token : null;
}

async function postJson<T>(path: string, payload: unknown): Promise<T> {
  const response = await fetch(`${API_BASE_URL}${path}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
  const body = (await response.json().catch(() => null)) as
    | { data?: T; message?: string }
    | null;
  if (!response.ok) {
    throw new Error(body?.message || `Request failed (${response.status})`);
  }
  return (body?.data ?? body) as T;
}

export interface NonceChallenge {
  nonce: string;
  /** Exact text the wallet has to sign. */
  message: string;
}

export function requestNonce(publicKey: string): Promise<NonceChallenge> {
  return postJson<NonceChallenge>("/auth/nonce", { publicKey });
}

export function walletLogin(credentials: {
  publicKey: string;
  signature: string;
  nonce: string;
}): Promise<{ accessToken: string }> {
  return postJson<{ accessToken: string }>("/auth/wallet/login", credentials);
}

/**
 * Error raised by the wallet auth helpers. Carries the backend `errorCode`
 * (e.g. `INVALID_NONCE`, `INVALID_SIGNATURE`) so the UI can react to the
 * specific outcome instead of string-matching messages.
 */
export class AuthError extends Error {
  readonly code: string | null;
  readonly status: number;

  constructor(message: string, code: string | null, status: number) {
    super(message);
    this.name = "AuthError";
    this.code = code;
    this.status = status;
  }
}

/** True when the server rejected the session, so the token should be dropped. */
export function isUnauthorized(err: unknown): boolean {
  return err instanceof ApiError && err.status === 401;
}

function isOptionalString(value: unknown): boolean {
  return value === null || value === undefined || typeof value === "string";
}

function parseWallet(value: unknown): Wallet | null {
  if (typeof value !== "object" || value === null) return null;
  const w = value as Record<string, unknown>;
  if (
    typeof w.id !== "string" ||
    typeof w.publicKey !== "string" ||
    typeof w.isPrimary !== "boolean" ||
    !isOptionalString(w.lastUsed)
  ) {
    return null;
  }
  return {
    id: w.id,
    publicKey: w.publicKey,
    isPrimary: w.isPrimary,
    lastUsed: (w.lastUsed as string | undefined) ?? null,
  };
}

/** Check the profile response before anything renders it. */
export function parseUser(value: unknown): User {
  const invalid = new ApiError("The server returned an invalid profile.", 200);
  if (typeof value !== "object" || value === null) throw invalid;
  const u = value as Record<string, unknown>;
  if (
    typeof u.id !== "string" ||
    typeof u.isActive !== "boolean" ||
    typeof u.createdAt !== "string" ||
    !isOptionalString(u.email) ||
    !isOptionalString(u.username) ||
    !isOptionalString(u.avatarUrl) ||
    !Array.isArray(u.wallets)
  ) {
    throw invalid;
  }
  const wallets = u.wallets.map(parseWallet);
  if (wallets.some((wallet) => wallet === null)) throw invalid;
  return {
    id: u.id,
    isActive: u.isActive,
    createdAt: u.createdAt,
    email: (u.email as string | undefined) ?? null,
    username: (u.username as string | undefined) ?? null,
    avatarUrl: (u.avatarUrl as string | undefined) ?? null,
    wallets: wallets as Wallet[],
  };
/** How a failed wallet login should be presented to the user. */
export type NonceOutcome = "expired" | "used" | "invalid" | "signature" | "other";

export function classifyAuthError(err: unknown): NonceOutcome {
  if (!(err instanceof AuthError)) return "other";
  if (err.code === "INVALID_SIGNATURE") return "signature";
  if (err.code === "INVALID_NONCE") {
    const msg = err.message.toLowerCase();
    if (msg.includes("expired")) return "expired";
    if (msg.includes("used")) return "used";
    return "invalid";
  }
  return "other";
}

/** Human-readable explanation for each wallet-login outcome. */
export function describeAuthError(err: unknown): string {
  switch (classifyAuthError(err)) {
    case "expired":
      return "This wallet check has expired. Request a new one and sign it again.";
    case "used":
      return "This wallet check was already used. Request a new one to continue.";
    case "invalid":
      return "The server rejected this wallet check. Request a new one and try again.";
    case "signature":
      return "The signature does not match this wallet and message. Make sure you signed the exact message with the same key, then try again.";
    default:
      if (err instanceof AuthError && err.status === 429)
        return "Too many attempts. Wait a minute and try again.";
      return err instanceof Error && err.message
        ? err.message
        : "Something went wrong. Please try again.";
  }
}

type Envelope<T> = { data?: T; message?: string; errorCode?: string } & Partial<T>;

/** POST JSON and unwrap the standard `{ data }` envelope, raising AuthError on failure. */
async function postJson<T>(path: string, payload: unknown, signal?: AbortSignal): Promise<T> {
  const res = await fetch(`${API_BASE_URL}${path}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
    signal,
  });
  let body: Envelope<T> | null = null;
  try {
    body = (await res.json()) as Envelope<T>;
  } catch {
    body = null;
  }
  if (!res.ok) {
    throw new AuthError(
      body?.message || `Request failed (${res.status})`,
      body?.errorCode ?? null,
      res.status,
    );
  }
  return (body?.data ?? body) as T;
}

export interface NonceChallenge {
  nonce: string;
  /** Exact text the wallet must sign. */
  message: string;
  expiresAt: string;
}

/** `POST /auth/nonce` — issue a one-time challenge for `publicKey`. */
export function requestNonce(publicKey: string, signal?: AbortSignal): Promise<NonceChallenge> {
  return postJson<NonceChallenge>("/auth/nonce", { publicKey }, signal);
}

export interface WalletLoginResult {
  accessToken: string;
  refreshToken: string;
  user: { id: string; email: string | null; username: string | null };
}

/**
 * `POST /auth/wallet/login` — verify the wallet's signature over the nonce
 * message. Creates the account on first use and returns session tokens.
 */
export function walletLogin(
  credentials: { publicKey: string; signature: string; nonce: string },
  signal?: AbortSignal,
): Promise<WalletLoginResult> {
  return postJson<WalletLoginResult>("/auth/wallet/login", credentials, signal);
}

/**
 * Fetch the currently authenticated user from `GET /auth/me`.
 *
 * The backend wraps every successful response in the standard envelope
 * `{ success, statusCode, data, timestamp, path }` (see
 * `ResponseEnvelopeInterceptor`), so we read `body.data`. We fall back to
 * the raw body in case the envelope is ever absent.
 *
 * Aborts when `signal` does, or after PROFILE_TIMEOUT_MS.
 */
export async function fetchCurrentUser(
  token: string,
  signal?: AbortSignal,
): Promise<User> {
  const controller = new AbortController();
  let timedOut = false;
  const timer = setTimeout(() => {
    timedOut = true;
    controller.abort();
  }, PROFILE_TIMEOUT_MS);
  const cancel = () => controller.abort();
  signal?.addEventListener("abort", cancel, { once: true });
  if (signal?.aborted) cancel();

  try {
    return await requestCurrentUser(token, controller.signal);
  } catch (err) {
    if (timedOut) {
      throw new ApiError("The request timed out. Please try again.", 0);
    }
    throw err;
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener("abort", cancel);
  }
}

async function requestCurrentUser(
  token: string,
  signal: AbortSignal,
): Promise<User> {
  const response = await fetch(`${API_BASE_URL}/auth/me`, {
    headers: {
      Authorization: `Bearer ${token}`,
    },
    cache: "no-store",
    signal,
  });

  if (!response.ok) {
    const body = (await response.json().catch(() => null)) as {
      message?: string;
    } | null;
    throw new ApiError(
      body?.message || `Failed to load user profile (${response.status})`,
      response.status,
    );
  }

  const body = (await response.json()) as {
    data?: unknown;
    [key: string]: unknown;
  };
  const data = body?.data ?? body;
  return parseUser(data);
}

const BASE32 = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
/** StrKey version byte of an ed25519 public key (`G...`). */
const ED25519_PUBLIC_KEY_VERSION = 6 << 3;

/** CRC16-XModem, the checksum StrKey appends. */
function crc16(bytes: number[]): number {
  let crc = 0;
  for (const byte of bytes) {
    crc ^= byte << 8;
    for (let i = 0; i < 8; i += 1) {
      crc = crc & 0x8000 ? ((crc << 1) ^ 0x1021) & 0xffff : (crc << 1) & 0xffff;
    }
  }
  return crc;
}

/** Validates a Stellar public key's alphabet, version byte and checksum. */
export function isValidStellarPublicKey(key: string): boolean {
  if (key.length !== 56) return false;
  const bytes: number[] = [];
  let buffer = 0;
  let bits = 0;
  for (const char of key) {
    const index = BASE32.indexOf(char);
    if (index < 0) return false;
    buffer = ((buffer << 5) | index) & 0xfff;
    bits += 5;
    if (bits >= 8) {
      bits -= 8;
      bytes.push((buffer >> bits) & 0xff);
    }
  }
  // 56 characters decode to 1 version byte, 32 key bytes and 2 checksum bytes.
  const payload = bytes.slice(0, 33);
  const checksum = bytes[33] | (bytes[34] << 8);
  return payload[0] === ED25519_PUBLIC_KEY_VERSION && crc16(payload) === checksum;
}

export interface RegistrationFields {
  username: string;
  email: string;
  publicKey: string;
}

/** The form in the shape the API expects. */

/**
 * FE-15: trim and uppercase a pasted StrKey before login.
 * Does not alter signatures or nonces — callers must pass those through unchanged.
 */
export function normalizeWalletPublicKey(raw: string): string {
  return raw.trim().toUpperCase();
}

export function normalizeRegistration({
  username,
  email,
  publicKey,
}: RegistrationFields): RegistrationFields {
  return {
    username: username.trim(),
    email: email.trim().toLowerCase(),
    publicKey: publicKey.trim().toUpperCase(),
  };
}

const FIELD_PATTERNS: [keyof RegistrationFields, RegExp][] = [
  ["publicKey", /public ?key/i],
  ["email", /email/i],
  ["username", /username/i],
];

/**
 * Attach the API's validation messages (`details`, or `message`) to the field
 * each one names.
 */
export function serverFieldErrors(body: {
  message?: string;
  details?: unknown;
}): Partial<RegistrationFields> {
  const messages = Array.isArray(body.details)
    ? body.details.filter((d): d is string => typeof d === "string")
    : body.message
      ? [body.message]
      : [];
  const errors: Partial<RegistrationFields> = {};
  for (const message of messages) {
    const match = FIELD_PATTERNS.find(([, pattern]) => pattern.test(message));
    if (match) errors[match[0]] ??= message;
  }
  return errors;
}
