import mongoose from 'mongoose';
import { MongoMemoryServer } from 'mongodb-memory-server';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../src/app';
import { MemoryCache } from '../src/cache/cache';
import { Problem } from '../src/models/problem.model';

let mongo: MongoMemoryServer;
let app: ReturnType<typeof createApp>;

const problem = (n: number, difficulty = 'Easy') => ({
    title: `Problem ${n}`,
    description: `Solve problem ${n}`,
    difficulty,
    testCases: [{ input: `${n}`, output: `${n * 2}` }],
});

beforeAll(async () => {
    mongo = await MongoMemoryServer.create();
    await mongoose.connect(mongo.getUri());
    await Problem.syncIndexes();
});

afterAll(async () => {
    await mongoose.disconnect();
    await mongo.stop();
});

beforeEach(async () => {
    await Problem.deleteMany({});
    app = createApp({ cache: new MemoryCache() });
});

describe('CRUD', () => {
    it('creates, reads, updates and deletes a problem', async () => {
        const created = await request(app).post('/api/v1/problems').send(problem(1)).expect(201);
        const id = created.body.data.id;
        expect(created.headers.location).toBe(`/api/v1/problems/${id}`);

        const got = await request(app).get(`/api/v1/problems/${id}`).expect(200);
        expect(got.body.data).toMatchObject({ title: 'Problem 1', difficulty: 'Easy', testCaseCount: 1 });

        const patched = await request(app).patch(`/api/v1/problems/${id}`).send({ difficulty: 'Hard' }).expect(200);
        expect(patched.body.data.difficulty).toBe('Hard');

        await request(app).delete(`/api/v1/problems/${id}`).expect(204);
        await request(app).get(`/api/v1/problems/${id}`).expect(404);
    });

    it('never exposes hidden test cases on public reads', async () => {
        const { body } = await request(app).post('/api/v1/problems').send(problem(2)).expect(201);
        const got = await request(app).get(`/api/v1/problems/${body.data.id}`).expect(200);
        expect(got.body.data.testCases).toBeUndefined();
        const list = await request(app).get('/api/v1/problems').expect(200);
        expect(list.body.data.items[0].testCases).toBeUndefined();
        const internal = await request(app).get(`/api/v1/problems/${body.data.id}/testcases`).expect(200);
        expect(internal.body.data).toEqual([{ input: '2', output: '4' }]);
    });

    it('returns 409 for a duplicate title', async () => {
        await request(app).post('/api/v1/problems').send(problem(3)).expect(201);
        const dup = await request(app).post('/api/v1/problems').send(problem(3)).expect(409);
        expect(dup.body.message).toMatch(/title/);
    });
});

describe('validation', () => {
    it('rejects bad bodies with every issue listed', async () => {
        const res = await request(app).post('/api/v1/problems')
            .send({ title: '', difficulty: 'Impossible', testCases: [] }).expect(400);
        const paths = res.body.issues.map((i: { path: string }) => i.path);
        expect(paths).toEqual(expect.arrayContaining(['title', 'description', 'difficulty', 'testCases']));
    });

    it('rejects bad ids, bad query params and malformed JSON', async () => {
        await request(app).get('/api/v1/problems/not-an-id').expect(400);
        await request(app).get('/api/v1/problems?limit=1000').expect(400);
        await request(app).post('/api/v1/problems').set('content-type', 'application/json').send('{"oops"').expect(400);
    });
});

describe('cursor pagination', () => {
    it('walks every page exactly once, newest first, with a difficulty filter', async () => {
        const docs = Array.from({ length: 45 }, (_, i) => ({
            ...problem(i, i % 3 === 0 ? 'Medium' : 'Easy'),
            createdAt: new Date(Date.UTC(2026, 0, 1, 0, 0, Math.floor(i / 2))), // pairs share a timestamp
        }));
        await Problem.insertMany(docs);

        const seen: string[] = [];
        let cursor: string | null = null;
        let pages = 0;
        do {
            const url = `/api/v1/problems?difficulty=Medium&limit=4${cursor ? `&cursor=${cursor}` : ''}`;
            const { body } = await request(app).get(url).expect(200);
            for (const item of body.data.items) {
                expect(item.difficulty).toBe('Medium');
                seen.push(item.title);
            }
            cursor = body.data.nextCursor;
            pages++;
        } while (cursor);

        expect(seen).toHaveLength(15);
        expect(new Set(seen).size).toBe(15); // no duplicates despite timestamp ties
        expect(pages).toBe(4);
    });

    it('uses an index, not a collection scan, for filtered pages', async () => {
        await Problem.insertMany(Array.from({ length: 20 }, (_, i) => problem(i, 'Hard')));
        const plan = await Problem.find({ difficulty: 'Hard' }).sort({ createdAt: -1, _id: -1 }).limit(5).explain('queryPlanner') as any;
        expect(JSON.stringify(plan)).toContain('difficulty_1_createdAt_-1__id_-1');
        expect(JSON.stringify(plan.queryPlanner.winningPlan)).not.toContain('COLLSCAN');
    });
});

describe('caching', () => {
    it('serves repeat reads from cache and invalidates on write', async () => {
        const { body } = await request(app).post('/api/v1/problems').send(problem(7)).expect(201);
        const id = body.data.id;
        expect((await request(app).get(`/api/v1/problems/${id}`)).headers['x-cache']).toBe('MISS');
        expect((await request(app).get(`/api/v1/problems/${id}`)).headers['x-cache']).toBe('HIT');
        expect((await request(app).get('/api/v1/problems')).headers['x-cache']).toBe('MISS');
        expect((await request(app).get('/api/v1/problems')).headers['x-cache']).toBe('HIT');

        await request(app).patch(`/api/v1/problems/${id}`).send({ title: 'Renamed' }).expect(200);
        const after = await request(app).get(`/api/v1/problems/${id}`);
        expect(after.headers['x-cache']).toBe('MISS');
        expect(after.body.data.title).toBe('Renamed');
        const list = await request(app).get('/api/v1/problems');
        expect(list.headers['x-cache']).toBe('MISS'); // version bump invalidated every list page
        expect(list.body.data.items[0].title).toBe('Renamed');
    });
});

describe('operations', () => {
    it('propagates an incoming correlation id and creates one otherwise', async () => {
        const res = await request(app).get('/api/v1/ping').set('x-correlation-id', 'trace-12345678').expect(200);
        expect(res.headers['x-correlation-id']).toBe('trace-12345678');
        const fresh = await request(app).get('/api/v1/ping').expect(200);
        expect(fresh.headers['x-correlation-id']).toMatch(/^[0-9a-f-]{36}$/);
    });

    it('exposes health, readiness and Prometheus metrics', async () => {
        await request(app).get('/health').expect(200);
        expect((await request(app).get('/ready').expect(200)).body).toEqual({ db: true, cache: true });
        await request(app).get('/api/v1/problems').expect(200);
        const metrics = await request(app).get('/metrics').expect(200);
        expect(metrics.text).toContain('http_request_duration_seconds_bucket');
        expect(metrics.text).toContain('route="/api/v1/problems/"');
    });

    it('rate limits per client', async () => {
        const limited = createApp({ cache: new MemoryCache(), rateLimitMax: 3 });
        for (let i = 0; i < 3; i++) await request(limited).get('/api/v1/ping').expect(200);
        await request(limited).get('/api/v1/ping').expect(429);
        await request(limited).get('/health').expect(200); // ops endpoints are never limited
    });
});
