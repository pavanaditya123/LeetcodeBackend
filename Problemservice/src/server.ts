import { Server } from 'http';
import { createApp } from './app';
import { Cache, MemoryCache, RedisCache } from './cache/cache';
import { serverConfig } from './config';
import { connectDB, disconnectDB } from './config/db.config';
import logger from './config/logger.config';

async function start() {
    const cache: Cache = serverConfig.REDIS_URL ? RedisCache.connect(serverConfig.REDIS_URL) : new MemoryCache();
    logger.info(`Cache: ${serverConfig.REDIS_URL ? 'redis (shared)' : 'in-memory (single instance)'}`);

    await connectDB(); // fail fast before taking traffic
    const server: Server = createApp({ cache }).listen(serverConfig.PORT, () => {
        logger.info(`Problem service listening on :${serverConfig.PORT}`);
    });
    server.keepAliveTimeout = 65_000; // longer than typical LB idle timeouts, avoids 502s
    server.headersTimeout = 66_000;

    let shuttingDown = false;
    const shutdown = async (signal: string) => {
        if (shuttingDown) return;
        shuttingDown = true;
        logger.info(`${signal} received: draining connections`);
        const force = setTimeout(() => {
            logger.error('Shutdown timed out, forcing exit');
            process.exit(1);
        }, serverConfig.SHUTDOWN_TIMEOUT_MS);
        force.unref();
        server.close(async () => {
            await Promise.allSettled([disconnectDB(), cache.close()]);
            logger.info('Shutdown complete');
            process.exit(0);
        });
        server.closeIdleConnections();
    };
    process.on('SIGTERM', () => void shutdown('SIGTERM'));
    process.on('SIGINT', () => void shutdown('SIGINT'));
}

start().catch((err) => {
    logger.error('Failed to start', { err: String(err) });
    process.exit(1);
});
