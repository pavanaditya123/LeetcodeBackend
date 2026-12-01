import { NextFunction, Request, Response } from 'express';
import { v4 as uuidV4 } from 'uuid';
import { asyncLocalStorage } from '../utils/helpers/request.helpers';

const VALID_ID = /^[\w-]{8,64}$/;

/**
 * Reuses an incoming x-correlation-id (so one ID follows a request across
 * services) or creates one, stores it in AsyncLocalStorage for the logger,
 * and echoes it back in the response.
 */
export const attachCorrelationIdMiddleware = (req: Request, res: Response, next: NextFunction) => {
    const incoming = req.header('x-correlation-id');
    const correlationId = incoming && VALID_ID.test(incoming) ? incoming : uuidV4();
    req.headers['x-correlation-id'] = correlationId;
    res.setHeader('x-correlation-id', correlationId);
    asyncLocalStorage.run({ correlationId }, () => next());
};
