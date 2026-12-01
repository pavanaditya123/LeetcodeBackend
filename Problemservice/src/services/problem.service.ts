import { Cache } from '../cache/cache';
import { serverConfig } from '../config';
import { ListQuery, ProblemInput, ProblemRepository } from '../repositories/problem.repository';
import { NotFoundError } from '../utils/errors/app.error';

const LIST_VERSION_KEY = 'problems:list:version';

/**
 * Business logic + read-through caching.
 *
 * - A problem by id is cached under `problem:<id>` and deleted on write.
 * - List pages are cached under a key that includes a version number. Any
 *   write bumps the version, which invalidates every cached page at once in
 *   O(1) with no key scanning. Old pages simply expire by TTL.
 */
export class ProblemService {
    constructor(
        private readonly repo: ProblemRepository,
        private readonly cache: Cache,
        private readonly ttl = serverConfig.CACHE_TTL_SECONDS,
    ) {}

    async create(input: ProblemInput) {
        const created = await this.repo.create(input);
        await this.cache.incr(LIST_VERSION_KEY);
        return created;
    }

    async get(id: string) {
        const key = `problem:${id}`;
        const cached = await this.cache.get(key);
        if (cached) return { value: cached, cache: 'HIT' as const };
        const problem = await this.repo.findById(id);
        if (!problem) throw new NotFoundError(`Problem ${id} not found`);
        await this.cache.set(key, problem, this.ttl);
        return { value: problem, cache: 'MISS' as const };
    }

    async testCases(id: string) {
        const cases = await this.repo.findTestCases(id);
        if (!cases) throw new NotFoundError(`Problem ${id} not found`);
        return cases;
    }

    async list(query: ListQuery) {
        const version = (await this.cache.get<number>(LIST_VERSION_KEY)) ?? 0;
        const key = `problems:list:v${version}:${query.difficulty ?? 'all'}:${query.limit}:${query.cursor ?? ''}`;
        const cached = await this.cache.get(key);
        if (cached) return { value: cached, cache: 'HIT' as const };
        const page = await this.repo.list(query);
        await this.cache.set(key, page, this.ttl);
        return { value: page, cache: 'MISS' as const };
    }

    async update(id: string, patch: Partial<ProblemInput>) {
        const updated = await this.repo.update(id, patch);
        if (!updated) throw new NotFoundError(`Problem ${id} not found`);
        await Promise.all([this.cache.del(`problem:${id}`), this.cache.incr(LIST_VERSION_KEY)]);
        return updated;
    }

    async delete(id: string) {
        const deleted = await this.repo.delete(id);
        if (!deleted) throw new NotFoundError(`Problem ${id} not found`);
        await Promise.all([this.cache.del(`problem:${id}`), this.cache.incr(LIST_VERSION_KEY)]);
    }
}
