import { ArgumentsHost, Catch, ExceptionFilter, HttpException, HttpStatus, Logger } from '@nestjs/common';
import type { Request, Response } from 'express';
import { Prisma } from '../../generated/prisma/client';

interface ErrorBody {
  statusCode: number;
  code: string;
  message: string;
  fieldErrors?: Record<string, string>;
  [k: string]: unknown;
}

/**
 * Centralised error handling: every error leaves the API in one shape
 * `{ statusCode, code, message, fieldErrors? }` and internal details never leak.
 */
@Catch()
export class AllExceptionsFilter implements ExceptionFilter {
  private readonly logger = new Logger('HTTP');

  catch(exception: unknown, host: ArgumentsHost) {
    const ctx = host.switchToHttp();
    const res = ctx.getResponse<Response>();
    const req = ctx.getRequest<Request>();
    const body = this.toBody(exception);

    if (body.statusCode >= 500) {
      this.logger.error(`${req.method} ${req.url} → ${body.statusCode}`, exception instanceof Error ? exception.stack : String(exception));
    }
    res.status(body.statusCode).json(body);
  }

  private toBody(exception: unknown): ErrorBody {
    if (exception instanceof HttpException) {
      const status = exception.getStatus();
      const resp = exception.getResponse();
      if (typeof resp === 'object' && resp !== null) {
        const r = resp as Record<string, unknown>;
        const message = Array.isArray(r.message) ? r.message.join(', ') : String(r.message ?? exception.message);
        return { ...r, statusCode: status, code: String(r.code ?? HttpStatus[status] ?? 'ERROR'), message };
      }
      return { statusCode: status, code: HttpStatus[status] ?? 'ERROR', message: String(resp) };
    }

    if (exception instanceof Prisma.PrismaClientKnownRequestError) {
      switch (exception.code) {
        case 'P2002': {
          const target = (exception.meta?.target as string[] | string | undefined) ?? [];
          const fields = (Array.isArray(target) ? target : [target]).filter((f) => f !== 'businessId');
          const fieldErrors = Object.fromEntries(fields.map((f) => [f, 'This value is already in use.']));
          return { statusCode: 409, code: 'DUPLICATE', message: `A record with this ${fields.join(', ') || 'value'} already exists.`, fieldErrors };
        }
        case 'P2025':
          return { statusCode: 404, code: 'NOT_FOUND', message: 'Record not found.' };
        case 'P2003':
          return { statusCode: 409, code: 'IN_USE', message: 'This record is referenced by other records and cannot be changed this way.' };
        case 'P2034':
          return { statusCode: 409, code: 'RETRY', message: 'The record was changed by someone else. Please try again.' };
      }
    }

    return { statusCode: 500, code: 'INTERNAL_ERROR', message: 'Something went wrong on our side. The error has been logged.' };
  }
}
