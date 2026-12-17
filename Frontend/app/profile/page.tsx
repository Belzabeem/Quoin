"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Navbar from "../components/Navbar";
import { useRouter } from "next/navigation";
import {
  fetchCurrentUser,
  getToken,
  isUnauthorized,
  isValidStellarPublicKey,
  normalizeToken,
  normalizeWalletPublicKey,
  removeToken,
  requestNonce,
  setToken,
  walletLogin,
  type NonceChallenge,
  type User,
  type Wallet,
} from "../lib/auth";
import { formatDate, formatDateTime } from "../lib/format";

/**
 * Returns a non-empty display name for a user. Falls back to "U" so the
 * initial-letter badge is never rendered blank (the previous code used
 * `??`, which treats `""` as a valid value and produced an empty circle
 * when the backend returned an empty username/email).
 */
function getDisplayName(user: User): string {
  const username = user.username?.trim();
  if (username) return username;
  const email = user.email?.trim();
  if (email) return email;
  return "U";
}

function UserAvatar({ user }: { user: User }) {
  const [imageFailed, setImageFailed] = useState(false);
  const displayName = getDisplayName(user);
  const initial = displayName.charAt(0).toUpperCase() || "U";
  const avatarUrl = user.avatarUrl?.trim();

  if (avatarUrl && !imageFailed) {
    return (
      // Plain <img> is intentional: avatar URLs are supplied by the
      // backend (or the user) and may point at arbitrary hosts that are
      // not whitelisted for next/image. onError flips back to the
      // initial-letter badge so a broken URL never leaves an empty
      // square behind.
      // eslint-disable-next-line @next/next/no-img-element
      <img
        src={avatarUrl}
        alt={`${displayName}'s avatar`}
        referrerPolicy="no-referrer"
        loading="lazy"
        decoding="async"
        className="h-10 w-10 flex-shrink-0 rounded-full bg-cyan-500/20 object-cover"
        onError={() => setImageFailed(true)}
      />
    );
  }

  return (
    <div
      aria-hidden="true"
      className="flex h-10 w-10 flex-shrink-0 items-center justify-center rounded-full bg-cyan-500/20 font-bold text-cyan-300"
    >
      {initial}
    </div>
  );
}

function CopyKeyButton({ publicKey }: { publicKey: string }) {
  const [status, setStatus] = useState("");

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(publicKey);
      setStatus("Copied");
    } catch {
      setStatus("Copy failed");
    }
    setTimeout(() => setStatus(""), 2000);
  };

  return (
    <span className="flex items-center gap-2">
      <button
        type="button"
        onClick={() => void copy()}
        aria-label={`Copy public key ending in ${publicKey.slice(-4)}`}
        className="rounded border border-white/20 px-2 py-0.5 text-xs text-white/70 hover:text-white"
      >
        Copy
      </button>
      <span role="status" className="text-xs text-green-400">
        {status}
      </span>
    </span>
  );
}

export default function ProfilePage() {
  const router = useRouter();
  const [user, setUser] = useState<User | null>(null);
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [newToken, setNewToken] = useState("");
  const requestRef = useRef<AbortController | null>(null);

  const loadUser = useCallback(async (tokenValue: string) => {
    requestRef.current?.abort();
    const controller = new AbortController();
    requestRef.current = controller;
    setIsLoading(true);
    setError(null);
    try {
      const current = await fetchCurrentUser(tokenValue, controller.signal);
      if (controller.signal.aborted) return;
      setUser(current);
    } catch (err) {
      // Left the page, signed out, or started a newer request.
      if (controller.signal.aborted) return;
      setUser(null);
      if (isUnauthorized(err)) {
        removeToken();
        setError("Your session has expired. Please sign in again.");
      } else {
        // Keep the token so the request can be retried.
        setError(
          err instanceof Error ? err.message : "Failed to load user profile",
        );
      }
    } finally {
      if (!controller.signal.aborted) setIsLoading(false);
  const [publicKey, setPublicKey] = useState("");
  const [signature, setSignature] = useState("");
  const [challenge, setChallenge] = useState<NonceChallenge | null>(null);
  const [isSigningIn, setIsSigningIn] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const hydratedRef = useRef(false);
  // Set synchronously so a double-click / repeated Enter can't start a second
  // sign-in before the `isLoading` re-render disables the button.
  const inFlightRef = useRef(false);
  const tokenInputRef = useRef<HTMLInputElement | null>(null);

  const loadUser = useCallback(async (tokenValue: string) => {
    if (inFlightRef.current) return false;
    inFlightRef.current = true;
    setIsLoading(true);
    setError(null);
    try {
      const current = await fetchCurrentUser(tokenValue);
      setUser(current);
      return true;
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Failed to load user profile",
      );
      setUser(null);
      removeToken();
      return false;
    } finally {
      // Always release the guard so a failed attempt can be retried.
      inFlightRef.current = false;
      setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    const stored = getToken();
    if (hydratedRef.current) return;
    hydratedRef.current = true;

    const stored = normalizeToken(getToken());
    if (!stored) removeToken();
    if (stored) {
      void loadUser(stored);
    }
    return () => requestRef.current?.abort();
  }, [loadUser]);

  const handleLogin = async (event: React.FormEvent) => {
    event.preventDefault();
    const key = normalizeWalletPublicKey(publicKey);
    if (!key || (challenge && !signature.trim())) return;
    if (!isValidStellarPublicKey(key)) {
      setError("Invalid Stellar public key. Check the G… key and try again.");
      setPublicKey(key);
      return;
    }
    setPublicKey(key);

    setIsSigningIn(true);
    setError(null);
    setNotice(null);
    try {
      if (!challenge) {
        setChallenge(await requestNonce(key));
        return;
      }
      const result = await walletLogin({
        publicKey: key,
        // Preserve the exact signature; only trim outer whitespace.
        signature: signature.trim(),
        // Exact signed nonce — never re-derived or altered.
        nonce: challenge.nonce,
      });
      const token = normalizeToken(result.accessToken);
      if (!token) throw new Error("The server did not return a usable token.");
      // Store the token only once the profile lookup has accepted it.
      const current = await fetchCurrentUser(token);
      setToken(token);
      setUser(current);
      setChallenge(null);
      setSignature("");
      setNotice("Signed in.");
    } catch (err) {
      const message = err instanceof Error ? err.message : "Sign-in failed";
      // A used or expired nonce cannot be retried; a bad signature can.
      if (/nonce|expired|used/i.test(message)) {
        setChallenge(null);
        setSignature("");
      }
      setError(message);
    } finally {
      setIsSigningIn(false);
    if (inFlightRef.current) return;
    const value = newToken.trim();
    if (!value) {
      tokenInputRef.current?.focus();
      return;
    }
    setToken(value);
    const ok = await loadUser(value);
    if (!ok) {
      // Leave the entered token in place and return focus to it so the user
      // can correct it and submit again.
      tokenInputRef.current?.focus();
      tokenInputRef.current?.select();
    }
  };

  const handleLogout = () => {
    requestRef.current?.abort();
    setIsLoading(false);
    removeToken();
    setUser(null);
    setError(null);
    setNotice(null);
    setChallenge(null);
    setSignature("");
    router.replace("/");
  };

  return (
    <main className="min-h-screen bg-[#02030a] text-white py-12 px-4 sm:px-6 lg:px-8">
      <Navbar />
      <div className="mx-auto max-w-3xl">
        <h1 className="text-2xl font-bold mb-6">Profile</h1>

        {isLoading && (
          <div className="rounded-2xl border border-white/10 bg-black/20 px-6 py-4 text-white/70">
            Loading your profile...
          </div>
        )}

        {!isLoading && error && !user && (
          <div className="rounded-2xl border border-red-500/30 bg-red-500/10 px-6 py-4 text-red-300 mb-6">
            {error}
            {getToken() && (
              <button
                type="button"
                onClick={() => {
                  const stored = getToken();
                  if (stored) void loadUser(stored);
                }}
                className="ml-3 underline"
              >
                Retry
              </button>
            )}
          <div
            id="profile-login-error"
            role="alert"
            className="rounded-2xl border border-red-500/30 bg-red-500/10 px-6 py-4 text-red-300 mb-6"
          >
            {error} You can correct the token and try again.
          </div>
        )}

        {notice && user && (
          <p role="status" className="mb-4 text-sm text-green-400">
            {notice}
          </p>
        )}

        {!user && (
          <section id="wallet-login" className="rounded-2xl border border-white/10 bg-black/20 px-6 py-8 mb-6">
            <h2 className="text-lg font-semibold mb-2">
              Log in to view your profile
            </h2>
            <p className="text-sm text-white/60 mb-4">
              Enter your Stellar public key, sign the message we give you with
              that wallet, then paste the signature.
            </p>
            <form onSubmit={handleLogin} className="flex flex-col gap-3">
              <label htmlFor="public-key" className="text-sm font-medium">
                Stellar public key
              </label>
              <input
                id="public-key"
                type="text"
                value={publicKey}
                onChange={(event) => {
                  setPublicKey(event.target.value);
                  setChallenge(null);
                  setSignature("");
                }}
                placeholder="G..."
                autoComplete="off"
                spellCheck={false}
                className="w-full rounded-2xl border border-white/10 bg-black/50 px-4 py-3 text-sm outline-none placeholder:text-white/30 focus:border-cyan-400/40"
            <form
              onSubmit={handleLogin}
              aria-busy={isLoading}
              className="flex flex-col gap-3 md:flex-row md:gap-4"
            >
              <label htmlFor="access-token" className="sr-only">
                Access token
              </label>
              <input
                ref={tokenInputRef}
                id="access-token"
                type="text"
                value={newToken}
                readOnly={isLoading}
                autoComplete="off"
                spellCheck={false}
                aria-invalid={error && !user ? true : undefined}
                aria-describedby={error && !user ? "profile-login-error" : undefined}
                onChange={(event) => setNewToken(event.target.value)}
                placeholder="Paste access token..."
                className="flex-1 mt-2 w-full rounded-2xl border border-white/10 bg-black/50 px-4 py-3 text-sm outline-none placeholder:text-white/30 focus:border-cyan-400/40"
              />

              {challenge && (
                <>
                  <p className="text-sm text-white/60">Sign exactly this text:</p>
                  <code className="block break-all rounded-xl bg-black/50 p-3 text-xs text-cyan-300">
                    {challenge.message}
                  </code>
                  <label htmlFor="signature" className="text-sm font-medium">
                    Signature (base64)
                  </label>
                  <textarea
                    id="signature"
                    rows={3}
                    value={signature}
                    onChange={(event) => setSignature(event.target.value)}
                    spellCheck={false}
                    className="w-full rounded-2xl border border-white/10 bg-black/50 px-4 py-3 text-sm outline-none focus:border-cyan-400/40"
                  />
                </>
              )}

              <button
                type="submit"
                disabled={isSigningIn || isLoading}
                disabled={isLoading}
                aria-busy={isLoading}
                className="rounded-full bg-cyan-300 px-6 py-3 text-sm font-semibold text-black transition hover:bg-cyan-200 disabled:opacity-60 disabled:cursor-not-allowed"
              >
                {isSigningIn
                  ? "Please wait..."
                  : challenge
                    ? "Verify and sign in"
                    : "Get message to sign"}
              </button>
            </form>
          </section>
        )}

        {user && (
          <>
            <section className="rounded-2xl border border-white/10 bg-black/20 px-6 py-6 mb-6">
              <div className="flex items-center gap-4 mb-4">
                <UserAvatar user={user} />
                <div>
                  <h2 className="text-lg font-semibold">
                    {user.username?.trim() ||
                      user.email?.trim() ||
                      "Unnamed user"}
                  </h2>
                  <p className="text-sm text-white/60 truncate max-w-xs">
                    {user.id}
                  </p>
                </div>
                <button
                  onClick={handleLogout}
                  className="ml-auto text-sm text-white/70 hover:text-white underline"
                >
                  Log out
                </button>
              </div>
              <dl className="grid gap-2 text-sm text-white/70">
                <div className="grid grid-cols-2 gap-x-4 gap-y-1">
                  <dt className="text-xs uppercase text-white/50">Status</dt>
                  <dd className="flex items-center gap-1.5">
                    {user.isActive ? (
                      <span className="flex h-2 w-2 rounded-full bg-green-500"></span>
                    ) : (
                      <span className="flex h-2 w-2 rounded-full bg-red-500"></span>
                    )}
                    {user.isActive ? "Active" : "Inactive"}
                  </dd>
                  <dt className="text-xs uppercase text-white/50">
                    Member since
                  </dt>
                  <dd>{formatDate(user.createdAt)}</dd>
                  <dt className="text-xs uppercase text-white/50">Email</dt>
                  <dd>{user.email ?? "-"}</dd>
                  <dt className="text-xs uppercase text-white/50">Username</dt>
                  <dd>{user.username ?? "-"}</dd>
                </div>
              </dl>
            </section>

            <section className="rounded-2xl border border-white/10 bg-black/20 px-6 py-6">
                <h3 className="text-sm font-semibold text-white/60 uppercase tracking-wider mb-3">
                  Connected wallets
                  {user.wallets && user.wallets.length > 0
                    ? ` (${user.wallets.length})`
                    : ""}
                </h3>
                {user.wallets && user.wallets.length > 0 ? (
                  <div className="grid gap-3">
                    {user.wallets.map((wallet: Wallet) => (
                      <div
                        key={wallet.id}
                        className="rounded-xl border border-white/10 bg-black/50 p-3 text-sm"
                      >
                        <div className="flex flex-wrap justify-between items-center gap-2 mb-1">
                          <span
                            className="wallet-key font-mono text-xs text-cyan-300"
                            aria-label={`${wallet.isPrimary ? "Primary wallet" : "Wallet"} public key ${wallet.publicKey}`}
                          >
                            {wallet.publicKey}
                          </span>
                          <CopyKeyButton publicKey={wallet.publicKey} />
                          {wallet.isPrimary && (
                            <span className="text-xs bg-green-500/20 text-green-400 px-2 py-0.5 rounded">
                              Primary
                            </span>
                          )}
                        </div>
                        <div className="flex items-center gap-2 text-xs text-white/50">
                          <span>Last used:</span>
                          <span className="truncate">
                            {formatDateTime(wallet.lastUsed)}
                          </span>
                        </div>
                      </div>
                    ))}
                  </div>
                ) : (
                  <div className="wallet-empty-state" role="status">
                    <p className="text-sm text-white/80">
                      No wallet is connected to this account yet.
                    </p>
                    <p className="mt-2 text-sm text-white/50">
                      Connect a Stellar wallet to sign in faster next time and
                      manage on-chain activity from Quoin.
                    </p>
                    <a
                      href="#wallet-login"
                      className="mt-4 inline-flex rounded-full border border-cyan-400/40 bg-cyan-500/10 px-4 py-2 text-sm font-medium text-cyan-300 hover:bg-cyan-500/20"
                    >
                      Connect a wallet
                    </a>
                  </div>
                )}
              </section>
          </>
        )}
      </div>
    </main>
  );
}
