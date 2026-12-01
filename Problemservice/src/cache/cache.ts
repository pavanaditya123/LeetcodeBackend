import Redis from 'ioredis';
import logger from '../config/logger.config';

export interface Cache {
    get<T>(key: string): Promise<T | undefined>;
    set(key: string, value: unknown, ttlSeconds: number): Promise<void>;
    del(...keys: string[]): Promise<void>;
    /** Atomically bump a counter (used for O(1) invalidation of list pages). */
    incr(key: string): Promise<number>;
    ping(): Promise<boolean>;
    close(): Promise<void>;
}

/** Shared cache for multi-instance deployments. Failures degrade to cache misses. */
export class RedisCache implements Cache {
    constructor(private readonly redis: Redis) {}

    static connect(url: string) {
        const redis = new Redis(url, { maxRetriesPerRequest: 1, enableOfflineQueue: false, lazyConnect: false });
        redis.on('error', (err) => logger.warn('Redis error', { err: String(err) }));
        return new RedisCache(redis);
    }

    get client() {
        return this.redis;
    }

    async get<T>(key: string) {
        try {
            const raw = await this.redis.get(key);
            return raw === null ? undefined : (JSON.parse(raw) as T);
        } catch {
            return undefined;
        }
    }

    async set(key: string, value: unknown, ttlSeconds: number) {
        try {
            await this.redis.set(key, JSON.stringify(value), 'EX', ttlSeconds);
        } catch { /* cache is best-effort */ }
    }

    async del(...keys: string[]) {
        try {
            if (keys.length) await this.redis.del(...keys);
        } catch { /* best-effort */ }
    }

    async incr(key: string) {
        try {
            return await this.redis.incr(key);
        } catch {
            return Date.now(); // still changes the version, so stale pages are skipped
        }
    }

    async ping() {
        try {
            return (await this.redis.ping()) === 'PONG';
        } catch {
            return false;
        }
    }

    async close() {
        await this.redis.quit().catch(() => undefined);
    }
}

/** Single-instance fallback: bounded LRU with TTL. */
export class MemoryCache implements Cache {
    private store = new Map<string, { value: unknown; expires: number }>();

    constructor(private readonly maxEntries = 5_000) {}

    async get<T>(key: string) {
        const hit = this.store.get(key);
        if (!hit) return undefined;
        if (hit.expires < Date.now()) {
            this.store.delete(key);
            return undefined;
        }
        this.store.delete(key); // refresh LRU position
        this.store.set(key, hit);
        return structuredClone(hit.value) as T;
    }

    async set(key: string, value: unknown, ttlSeconds: number) {
        this.store.delete(key);
        this.store.set(key, { value: structuredClone(value), expires: Date.now() + ttlSeconds * 1000 });
        while (this.store.size > this.maxEntries) {
            this.store.delete(this.store.keys().next().value as string);
        }
    }

    async del(...keys: string[]) {
        keys.forEach((k) => this.store.delete(k));
    }

    async incr(key: string) {
        const next = ((await this.get<number>(key)) ?? 0) + 1;
        await this.set(key, next, 365 * 24 * 3600);
        return next;
    }

    async ping() {
        return true;
    }

    async close() {
        this.store.clear();
    }
}
