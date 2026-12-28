import { HttpException, HttpStatus } from '@nestjs/common';

/** Business-rule violation with a stable machine-readable code and a human message. */
export class BusinessRuleError extends HttpException {
  constructor(code: string, message: string, status: HttpStatus = HttpStatus.UNPROCESSABLE_ENTITY, extra?: Record<string, unknown>) {
    super({ code, message, ...extra }, status);
  }
}

export class NotFound extends HttpException {
  constructor(what = 'Record') {
    super({ code: 'NOT_FOUND', message: `${what} not found.` }, HttpStatus.NOT_FOUND);
  }
}

export class Forbidden extends HttpException {
  constructor(message = 'You do not have permission to perform this action.', code = 'FORBIDDEN') {
    super({ code, message }, HttpStatus.FORBIDDEN);
  }
}

export class Conflict extends HttpException {
  constructor(message: string, code = 'CONFLICT', extra?: Record<string, unknown>) {
    super({ code, message, ...extra }, HttpStatus.CONFLICT);
  }
}
