import { NextFunction, Request, Response } from 'express';
import logger from '../config/logger.config';
import { AppError } from '../utils/errors/app.error';

const isAppError = (err: unknown): err is AppError =>
    typeof err === 'object' && err !== null && typeof (err as AppError).statusCode === 'number';

/** Maps known errors to clean HTTP responses; anything else becomes a safe 500. */
export const errorHandler = (err: unknown, _req: Request, res: Response, _next: NextFunction) => {
    if (isAppError(err)) {
        res.status(err.statusCode).json({ success: false, message: err.message });
        return;
    }
    const e = err as { code?: number; name?: string; message?: string; keyValue?: Record<string, unknown>; type?: string };
    if (e?.code === 11000) {
        const field = Object.keys(e.keyValue ?? {})[0] ?? 'field';
        res.status(409).json({ success: false, message: `A problem with this ${field} already exists` });
        return;
    }
    if (e?.name === 'ValidationError' || e?.name === 'CastError') {
        res.status(400).json({ success: false, message: e.message });
        return;
    }
    if (e?.type === 'entity.parse.failed') {
        res.status(400).json({ success: false, message: 'Malformed JSON body' });
        return;
    }
    if (e?.type === 'entity.too.large') {
        res.status(413).json({ success: false, message: 'Request body too large' });
        return;
    }
    logger.error('Unhandled error', { message: e?.message, name: e?.name });
    res.status(500).json({ success: false, message: 'Internal Server Error' });
};
