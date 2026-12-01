import express from 'express';
import { ProblemService } from '../../services/problem.service';
import pingRouter from './ping.router';
import { problemRouter } from './problem.router';

export const v1Router = (service: ProblemService) => {
    const router = express.Router();
    router.use('/ping', pingRouter);
    router.use('/problems', problemRouter(service));
    return router;
};
