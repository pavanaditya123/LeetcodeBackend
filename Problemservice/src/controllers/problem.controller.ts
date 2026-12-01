import { Request, Response } from 'express';
import { ProblemService } from '../services/problem.service';

export const problemController = (service: ProblemService) => ({
    create: async (req: Request, res: Response) => {
        const problem = await service.create(req.body);
        res.status(201).location(`/api/v1/problems/${problem.id}`).json({ success: true, data: problem });
    },
    get: async (_req: Request, res: Response) => {
        const { value, cache } = await service.get(res.locals.params.id);
        res.setHeader('x-cache', cache).json({ success: true, data: value });
    },
    testCases: async (_req: Request, res: Response) => {
        res.json({ success: true, data: await service.testCases(res.locals.params.id) });
    },
    list: async (_req: Request, res: Response) => {
        const { value, cache } = await service.list(res.locals.query);
        res.setHeader('x-cache', cache).json({ success: true, data: value });
    },
    update: async (req: Request, res: Response) => {
        res.json({ success: true, data: await service.update(res.locals.params.id, req.body) });
    },
    remove: async (_req: Request, res: Response) => {
        await service.delete(res.locals.params.id);
        res.status(204).end();
    },
});
