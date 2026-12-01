// All runtime configuration, read once from the environment.
import dotenv from 'dotenv';

dotenv.config({ quiet: true } as dotenv.DotenvConfigOptions);

const num = (value: string | undefined, fallback: number) => {
    const parsed = Number(value);
    return Number.isFinite(parsed) && value !== '' && value !== undefined ? parsed : fallback;
};

export const serverConfig = {
    PORT: num(process.env.PORT, 3001),
    NODE_ENV: process.env.NODE_ENV || 'development',
    DB_URL: process.env.DB_URL || 'mongodb://localhost:27017/leetcode_problem_db',
    /** Connections per instance. Total = pool size x instances, keep it under Mongo's limit. */
    MONGO_POOL_SIZE: num(process.env.MONGO_POOL_SIZE, 20),
    /** Optional. With Redis, cache and rate limits are shared by every instance. */
    REDIS_URL: process.env.REDIS_URL || '',
    CACHE_TTL_SECONDS: num(process.env.CACHE_TTL_SECONDS, 300),
    RATE_LIMIT_WINDOW_MS: num(process.env.RATE_LIMIT_WINDOW_MS, 60_000),
    RATE_LIMIT_MAX: num(process.env.RATE_LIMIT_MAX, 300),
    LOG_LEVEL: process.env.LOG_LEVEL || 'info',
    LOG_TO_FILE: process.env.LOG_TO_FILE !== 'false',
    SHUTDOWN_TIMEOUT_MS: num(process.env.SHUTDOWN_TIMEOUT_MS, 10_000),
};
