import { sha256Hex } from './signature';

/**
 * Short-lived cache for auth `/me` lookups, so a burst of requests from one
 * user costs one round trip. Keys are token hashes, never raw tokens. The TTL
 * is also the longest a revoked role or disabled account stays effective.
 */
export class IdentityCache<T> {
  private readonly entries = new Map<string, { value: Promise<T>; expiresAt: number }>();

  constructor(private readonly ttlMs = 15_000, private readonly maxEntries = 5_000) {}

  get(token: string, load: () => Promise<T>): Promise<T> {
    const key = sha256Hex(token);
    const now = Date.now();
    const hit = this.entries.get(key);
    if (hit && hit.expiresAt > now) return hit.value;

    this.entries.delete(key);
    if (this.entries.size >= this.maxEntries) {
      const oldest = this.entries.keys().next().value;
      if (oldest !== undefined) this.entries.delete(oldest);
    }
    const value = load();
    const entry = { value, expiresAt: now + this.ttlMs };
    this.entries.set(key, entry);
    // Failures are never cached.
    value.catch(() => {
      if (this.entries.get(key) === entry) this.entries.delete(key);
    });
    return value;
  }

  clear(): void {
    this.entries.clear();
  }
}
