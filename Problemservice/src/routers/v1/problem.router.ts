import express from 'express';
import { problemController } from '../../controllers/problem.controller';
import { ProblemService } from '../../services/problem.service';
import { validate } from '../../validators';
import {
    createProblemSchema, idParamSchema, listProblemsSchema, updateProblemSchema,
} from '../../validators/problem.validator';

export const problemRouter = (service: ProblemService) => {
    const router = express.Router();
    const c = problemController(service);
    router.get('/', validate(listProblemsSchema, 'query'), c.list);
    router.post('/', validate(createProblemSchema), c.create);
    router.get('/:id', validate(idParamSchema, 'params'), c.get);
    // Hidden test cases, for the judge/evaluator service. Put this behind
    // service-to-service auth at the gateway.
    router.get('/:id/testcases', validate(idParamSchema, 'params'), c.testCases);
    router.patch('/:id', validate(idParamSchema, 'params'), validate(updateProblemSchema), c.update);
    router.delete('/:id', validate(idParamSchema, 'params'), c.remove);
    return router;
};
