import { Types } from 'mongoose';
import { IProblem, ItestCase, Problem } from '../models/problem.model';

export type Difficulty = 'Easy' | 'Medium' | 'Hard';

export type ProblemInput = {
    title: string;
    description: string;
    difficulty: Difficulty;
    editorial?: string;
    testCases: ItestCase[];
};

export type ProblemView = Omit<ProblemInput, 'testCases'> & {
    id: string;
    testCaseCount: number;
    createdAt: Date;
    updatedAt: Date;
};

export type ListQuery = { difficulty?: Difficulty; limit: number; cursor?: string };
export type ListPage = { items: Omit<ProblemView, 'editorial' | 'testCaseCount'>[]; nextCursor: string | null };

// Hidden test cases never leave this service through public reads.
const PUBLIC_FIELDS = { title: 1, description: 1, difficulty: 1, editorial: 1, createdAt: 1, updatedAt: 1, testCaseCount: { $size: '$testCases' } };
const LIST_FIELDS = { title: 1, difficulty: 1, createdAt: 1, updatedAt: 1 };

type Raw = Partial<IProblem> & { _id: Types.ObjectId; testCaseCount?: number };

function toView(doc: Raw) {
    const { _id, ...rest } = doc as Raw & { __v?: number };
    delete (rest as { __v?: number }).__v;
    return { id: _id.toString(), ...rest };
}

/** Cursor = base64url("<createdAt ms>:<_id>"), the position of the last item seen. */
export function encodeCursor(createdAt: Date, id: Types.ObjectId | string) {
    return Buffer.from(`${new Date(createdAt).getTime()}:${id}`).toString('base64url');
}

export function decodeCursor(cursor: string) {
    const [ms, id] = Buffer.from(cursor, 'base64url').toString().split(':');
    const time = Number(ms);
    if (!Number.isFinite(time) || !id || !Types.ObjectId.isValid(id)) return null;
    return { createdAt: new Date(time), id: new Types.ObjectId(id) };
}

export class ProblemRepository {
    async create(input: ProblemInput) {
        const doc = await Problem.create(input);
        return this.findById(doc._id.toString()) as Promise<ProblemView>;
    }

    async findById(id: string): Promise<ProblemView | null> {
        const [doc] = await Problem.aggregate<Raw>([
            { $match: { _id: new Types.ObjectId(id) } },
            { $project: PUBLIC_FIELDS },
        ]);
        return doc ? (toView(doc) as ProblemView) : null;
    }

    async findTestCases(id: string): Promise<ItestCase[] | null> {
        const doc = await Problem.findById(id, { testCases: { input: 1, output: 1 } }).lean();
        return doc ? doc.testCases.map(({ input, output }) => ({ input, output })) : null;
    }

    /**
     * Keyset (cursor) pagination: every page is an index range scan starting
     * right after the last item seen, so page 10,000 costs the same as page 1.
     * (skip/offset would scan and throw away every earlier row.)
     */
    async list({ difficulty, limit, cursor }: ListQuery): Promise<ListPage> {
        const filter: Record<string, unknown> = {};
        if (difficulty) filter.difficulty = difficulty;
        if (cursor) {
            const pos = decodeCursor(cursor);
            if (pos) {
                filter.$or = [
                    { createdAt: { $lt: pos.createdAt } },
                    { createdAt: pos.createdAt, _id: { $lt: pos.id } },
                ];
            }
        }
        const docs = await Problem.find(filter, LIST_FIELDS)
            .sort({ createdAt: -1, _id: -1 })
            .limit(limit + 1) // one extra tells us whether another page exists
            .lean<Raw[]>();
        const hasMore = docs.length > limit;
        const page = hasMore ? docs.slice(0, limit) : docs;
        const last = page[page.length - 1];
        return {
            items: page.map((d) => toView(d) as ListPage['items'][number]),
            nextCursor: hasMore && last ? encodeCursor(last.createdAt as Date, last._id) : null,
        };
    }

    async update(id: string, patch: Partial<ProblemInput>) {
        const updated = await Problem.findByIdAndUpdate(id, patch, { runValidators: true, returnDocument: 'after', projection: { _id: 1 } }).lean();
        return updated ? this.findById(id) : null;
    }

    async delete(id: string) {
        const res = await Problem.deleteOne({ _id: id });
        return res.deletedCount === 1;
    }
}
