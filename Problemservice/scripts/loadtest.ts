/**
 * Self-contained load test: starts an in-memory MongoDB, seeds problems,
 * boots the real app, and hammers the hot read paths with autocannon.
 *
 *   npm run loadtest                       # 10k problems, 100 connections, 10s per scenario
 *   SEED=50000 CONNECTIONS=200 npm run loadtest
 */
import autocannon from 'autocannon';
import { AddressInfo } from 'net';
import mongoose from 'mongoose';
import { MongoMemoryServer } from 'mongodb-memory-server';

process.env.NODE_ENV = 'test';
process.env.LOG_TO_FILE = 'false';

const SEED = Number(process.env.SEED ?? 10_000);
const CONNECTIONS = Number(process.env.CONNECTIONS ?? 100);
const DURATION = Number(process.env.DURATION ?? 10);

async function main() {
    const { createApp } = await import('../src/app');
    const { MemoryCache } = await import('../src/cache/cache');
    const { Problem } = await import('../src/models/problem.model');

    const mongo = await MongoMemoryServer.create();
    await mongoose.connect(mongo.getUri(), { maxPoolSize: 50 });
    await Problem.syncIndexes();

    console.log(`seeding ${SEED} problems...`);
    const levels = ['Easy', 'Medium', 'Hard'] as const;
    for (let start = 0; start < SEED; start += 5_000) {
        await Problem.insertMany(Array.from({ length: Math.min(5_000, SEED - start) }, (_, k) => {
            const i = start + k;
            return {
                title: `Problem ${i}`,
                description: `Description for problem ${i}. `.repeat(10),
                difficulty: levels[i % 3],
                testCases: Array.from({ length: 20 }, (_, t) => ({ input: `${i}-${t}`, output: `${t}` })),
            };
        }), { ordered: false });
    }
    const sample = await Problem.findOne({}, { _id: 1 }).skip(Math.floor(SEED / 2)).lean();
    const deep = await Problem.find({ difficulty: 'Medium' }, { createdAt: 1 }).sort({ createdAt: -1, _id: -1 }).skip(Math.floor(SEED / 3) - 21).limit(1).lean();
    const { encodeCursor } = await import('../src/repositories/problem.repository');
    const deepCursor = encodeCursor(deep[0].createdAt, deep[0]._id);

    const results: Record<string, unknown>[] = [];
    for (const cached of [false, true]) {
        const cache = new MemoryCache();
        if (!cached) { cache.get = async () => undefined; } // force every read to hit Mongo
        const server = createApp({ cache, rateLimitMax: 1e9 }).listen(0);
        const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}/api/v1/problems`;
        const scenarios = [
            ['GET /problems/:id', `${base}/${sample!._id}`],
            ['GET /problems?difficulty=Medium (page 1)', `${base}?difficulty=Medium&limit=20`],
            ['GET /problems?difficulty=Medium (deep page)', `${base}?difficulty=Medium&limit=20&cursor=${deepCursor}`],
        ] as const;
        for (const [name, url] of scenarios) {
            const r = await autocannon({ url, connections: CONNECTIONS, duration: DURATION });
            const row = {
                scenario: name,
                cache: cached ? 'on' : 'off',
                'req/s (avg)': Math.round(r.requests.average),
                'p50 ms': r.latency.p50,
                'p99 ms': r.latency.p99,
                errors: r.errors + r.non2xx,
            };
            results.push(row);
            console.log(JSON.stringify(row));
        }
        await new Promise((res) => server.close(res));
    }
    console.table(results);
    await mongoose.disconnect();
    await mongo.stop();
}

main().catch((err) => {
    console.error(err);
    process.exit(1);
});
