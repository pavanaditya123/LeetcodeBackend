import { NextFunction, Request, Response } from 'express';
import { ZodTypeAny } from 'zod';

type Part = 'body' | 'query' | 'params';

/**
 * Validates one part of the request with a Zod schema. The parsed (typed,
 * coerced, unknown-keys-stripped) value goes to res.locals[part]; for the
 * body it also replaces req.body. Invalid input gets a 400 listing every issue.
 */
export const validate = (schema: ZodTypeAny, part: Part = 'body') =>
    async (req: Request, res: Response, next: NextFunction) => {
        const result = await schema.safeParseAsync(req[part] ?? {});
        if (!result.success) {
            res.status(400).json({
                success: false,
                message: `Invalid request ${part}`,
                issues: result.error.issues.map((i) => ({ path: i.path.join('.'), message: i.message })),
            });
            return;
        }
        res.locals[part] = result.data;
        if (part === 'body') req.body = result.data;
        next();
    };

export const validateRequestBody = (schema: ZodTypeAny) => validate(schema, 'body');
export const validateQueryParams = (schema: ZodTypeAny) => validate(schema, 'query');
