// The API's error handler: { detail, code? } with the error's status. Express 5 sends here whatever an
// async handler throws. Messages made by fail() (expose) are written for people and shown as they
// are, 5xx included; anything else that breaks is logged and answered with a neutral line.
import type { NextFunction, Request, Response } from 'express';
import { msg } from '../config.ts';

type HttpError = Error & { status?: number; statusCode?: number; code?: string; expose?: boolean; type?: string };

// What a body parser (express.json, express.raw) throws, said for people instead of its own words
// ("Unexpected token…", "request entity too large")
const PARSER = /^(entity|request|encoding|charset|parameters|stream)\./;

export function errorHandler(err: HttpError, _req: Request, res: Response, _next: NextFunction) {
    let status = err.status ?? err.statusCode ?? 500;
    let detail: string;
    let code: string | undefined = err.code;
    if (typeof err.type === 'string' && PARSER.test(err.type)) {
        if (err.type === 'entity.too.large') [status, detail] = [413, msg('http.tooLarge')];
        else [status, detail] = [status < 500 ? status : 400, msg('http.unreadable')];
        code = undefined;
    } else if (status < 500 || err.expose === true) detail = err.message;
    else detail = msg('http.internal');
    if (status >= 500 && err.expose !== true) console.error(err);
    if (res.headersSent) return;
    const body: { detail: string; code?: string } = { detail };
    if (typeof code === 'string' && /^[a-z0-9_]+$/.test(code)) body.code = code;
    res.status(status).json(body);
}

/** /api/* that no route answered. */
export function apiNotFound(_req: Request, res: Response) {
    res.status(404).json({ detail: msg('http.notFound') });
}
