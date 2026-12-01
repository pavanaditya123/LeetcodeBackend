import compression from 'compression';
import express from 'express';
import rateLimit from 'express-rate-limit';
import helmet from 'helmet';
import { RedisStore, type RedisReply } from 'rate-limit-redis';
import { Cache, RedisCache } from './cache/cache';
import { serverConfig } from './config';
import { isDBReady } from './config/db.config';
import { attachCorrelationIdMiddleware } from './middlewares/correlation.middleware';
import { errorHandler } from './middlewares/error.middleware';
import { metricsMiddleware, registry } from './middlewares/metrics.middleware';
import { ProblemRepository } from './repositories/problem.repository';
import { v1Router } from './routers/v1/index.router';
import { ProblemService } from './services/problem.service';

type AppOptions = { cache: Cache; rateLimitMax?: number };

/** Builds the Express app without listening, so tests and the server share one setup. */
export function createApp({ cache, rateLimitMax = serverConfig.RATE_LIMIT_MAX }: AppOptions) {
    const app = express();
    app.disable('x-powered-by');
    app.set('trust proxy', 1); // behind a load balancer: rate-limit by the real client IP

    // Ops endpoints first: not rate limited, not counted as API traffic.
    app.get('/health', (_req, res) => {
        res.json({ status: 'ok' });
    });
    app.get('/ready', async (_req, res) => {
        const db = isDBReady();
        const cacheOk = await cache.ping();
        res.status(db && cacheOk ? 200 : 503).json({ db, cache: cacheOk });
    });
    app.get('/metrics', async (_req, res) => {
        res.type(registry.contentType).send(await registry.metrics());
    });

    app.use(helmet());
    app.use(compression());
    app.use(express.json({ limit: '1mb' }));
    app.use(attachCorrelationIdMiddleware);
    app.use(metricsMiddleware);
    app.use('/api', rateLimit({
        windowMs: serverConfig.RATE_LIMIT_WINDOW_MS,
        limit: rateLimitMax,
        standardHeaders: 'draft-7',
        legacyHeaders: false,
        // With Redis, every instance shares one counter per client.
        store: cache instanceof RedisCache
            ? new RedisStore({ sendCommand: (command: string, ...args: string[]) => cache.client.call(command, ...args) as Promise<RedisReply> })
            : undefined,
    }));

    const service = new ProblemService(new ProblemRepository(), cache);
    app.use('/api/v1', v1Router(service));
    app.use((_req, res) => {
        res.status(404).json({ success: false, message: 'Route not found' });
    });
    app.use(errorHandler);
    return app;
}
