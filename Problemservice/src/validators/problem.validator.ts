import { z } from 'zod';

const difficulty = z.enum(['Easy', 'Medium', 'Hard']);
const testCase = z.object({ input: z.string().min(1), output: z.string().min(1) });

export const createProblemSchema = z.object({
    title: z.string().trim().min(1).max(100),
    description: z.string().trim().min(1),
    difficulty: difficulty.default('Easy'),
    editorial: z.string().trim().optional(),
    testCases: z.array(testCase).min(1, 'At least one test case is required').max(500),
});

export const updateProblemSchema = createProblemSchema
    .partial()
    .refine((v) => Object.keys(v).length > 0, 'Provide at least one field to update');

export const listProblemsSchema = z.object({
    difficulty: difficulty.optional(),
    limit: z.coerce.number().int().min(1).max(100).default(20),
    cursor: z.string().max(200).optional(),
});

export const idParamSchema = z.object({
    id: z.string().regex(/^[a-f\d]{24}$/i, 'Invalid problem id'),
});
