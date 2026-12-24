import {
  ArgumentMetadata, ArgumentsHost, BadRequestException, CallHandler, Catch, ExceptionFilter, ExecutionContext,
  HttpException, HttpStatus, Injectable, Logger, NestInterceptor, PipeTransform, StreamableFile,
} from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { diagnoseDbError } from './db-diagnosis';
import type { Request, Response } from 'express';
import { map, Observable } from 'rxjs';
import { ZodError, ZodSchema } from 'zod';

/** Validates & transforms a request part with a zod schema. */
export class ZodPipe implements PipeTransform {
  constructor(private readonly schema: ZodSchema) {}
  transform(value: unknown, _meta: ArgumentMetadata) {
    const r = this.schema.safeParse(value ?? {});
    if (!r.success) {
      throw new BadRequestException({
        code: 'VALIDATION_ERROR',
        message: 'Validation failed',
        details: r.error.issues.map((i) => ({ path: i.path.join('.'), message: i.message })),
      });
    }
    return r.data;
  }
}

export class DomainError extends HttpException {
  constructor(code: string, message: string, status: HttpStatus = HttpStatus.UNPROCESSABLE_ENTITY, details?: unknown) {
    super({ code, message, details }, status);
  }
}

export const notFound = (what = 'Record') => new DomainError('NOT_FOUND', `${what} not found`, HttpStatus.NOT_FOUND);
export const forbidden = (msg = 'You do not have access to this resource') => new DomainError('FORBIDDEN', msg, HttpStatus.FORBIDDEN);
export const conflict = (msg: string) => new DomainError('CONFLICT', msg, HttpStatus.CONFLICT);

/** Wraps successful responses in { success, data, meta }. Paginated services return { items, meta }. */
@Injectable()
export class ResponseInterceptor implements NestInterceptor {
  intercept(_ctx: ExecutionContext, next: CallHandler): Observable<unknown> {
    return next.handle().pipe(
      map((data) => {
        if (data instanceof StreamableFile || data === undefined && _ctx.switchToHttp().getResponse<Response>().headersSent) return data;
        if (data && typeof data === 'object' && '__raw' in (data as object)) return (data as { __raw: unknown }).__raw;
        if (data && typeof data === 'object' && 'items' in data && 'meta' in data) {
          // extra top-level keys (e.g. totals of the filtered set) are passed along inside meta
          const { items, meta, ...extra } = data as { items: unknown; meta: Record<string, unknown> };
          return { success: true, data: items, meta: { ...meta, ...extra } };
        }
        return { success: true, data: data ?? null };
      }),
    );
  }
}

/** Uniform error responses; never leaks stack traces or SQL. Prisma errors are mapped to HTTP codes. */
@Catch()
export class AllExceptionsFilter implements ExceptionFilter {
  private readonly logger = new Logger('HTTP');
  catch(exception: unknown, host: ArgumentsHost) {
    const ctx = host.switchToHttp();
    const res = ctx.getResponse<Response>();
    const req = ctx.getRequest<Request>();
    let status = HttpStatus.INTERNAL_SERVER_ERROR;
    let body: { code: string; message: string; details?: unknown } = { code: 'INTERNAL_ERROR', message: 'An unexpected error occurred' };

    const db = exception instanceof HttpException ? null : diagnoseDbError(exception);
    if (db) {
      // the database is down or not set up: 503 with a clear log line instead of a vague 500
      status = HttpStatus.SERVICE_UNAVAILABLE;
      body = { code: db.code, message: 'The database is not available. Please try again shortly.' };
      this.logger.error(`${req.method} ${req.path}: ${db.code} – ${db.problem} Fix: ${db.fix}`);
    } else if (exception instanceof HttpException) {
      status = exception.getStatus();
      const r = exception.getResponse();
      if (typeof r === 'object' && r && 'code' in r) body = r as typeof body;
      else body = { code: HttpStatus[status] ?? 'ERROR', message: typeof r === 'string' ? r : (r as { message?: string }).message?.toString() ?? exception.message };
    } else if (exception instanceof Prisma.PrismaClientKnownRequestError) {
      if (exception.code === 'P2002') {
        status = HttpStatus.CONFLICT;
        const target = (exception.meta?.target as string[] | string | undefined) ?? '';
        body = { code: 'DUPLICATE', message: `A record with the same ${Array.isArray(target) ? target.join(', ') : target || 'value'} already exists` };
      } else if (exception.code === 'P2025') {
        status = HttpStatus.NOT_FOUND;
        body = { code: 'NOT_FOUND', message: 'Record not found' };
      } else if (exception.code === 'P2003') {
        status = HttpStatus.CONFLICT;
        body = { code: 'REFERENCE_CONSTRAINT', message: 'This record is referenced by other records or references a missing record' };
      } else {
        this.logger.error(`Prisma ${exception.code} on ${req.method} ${req.path}`);
      }
    } else if (exception instanceof ZodError) {
      status = HttpStatus.BAD_REQUEST;
      body = { code: 'VALIDATION_ERROR', message: 'Validation failed', details: exception.issues };
    } else {
      const msg = (exception as Error)?.message ?? '';
      // database CHECK / trigger violations raised by our integrity migration
      if (/not balanced|cannot be deleted|immutable|violates check constraint|duplicate key/i.test(msg)) {
        status = HttpStatus.CONFLICT;
        body = { code: 'INTEGRITY_VIOLATION', message: 'The operation violates a data integrity rule' };
        if (/duplicate key/i.test(msg)) body = { code: 'DUPLICATE', message: 'A record with the same unique value already exists' };
      }
      if (status === 500) this.logger.error(`${req.method} ${req.path}: ${(exception as Error)?.stack ?? exception}`);
    }
    if (res.headersSent) return;
    res.status(status).json({ success: false, error: body });
  }
}

export interface PageMeta {
  page: number;
  pageSize: number;
  total: number;
  totalPages: number;
}
export function paged<T>(items: T[], total: number, page: number, pageSize: number): { items: T[]; meta: PageMeta } {
  return { items, meta: { page, pageSize, total, totalPages: Math.max(1, Math.ceil(total / pageSize)) } };
}

/** Converts Prisma Decimal / Date / BigInt into JSON-friendly values (Decimal -> string). */
export function serialize<T>(v: T): T {
  return JSON.parse(
    JSON.stringify(v, (_k, val) => {
      if (typeof val === 'bigint') return val.toString();
      return val;
    }),
  );
}

export function dateOnly(s: string | Date): Date {
  if (s instanceof Date) return new Date(Date.UTC(s.getUTCFullYear(), s.getUTCMonth(), s.getUTCDate()));
  return new Date(`${s}T00:00:00.000Z`);
}

/** Today's date in Asia/Karachi as a UTC-midnight Date (for DATE columns). */
export function todayPk(): Date {
  const parts = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Karachi', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
  return dateOnly(parts);
}

export function ymd(d: Date): string {
  return d.toISOString().slice(0, 10);
}
