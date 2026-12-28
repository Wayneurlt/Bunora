import { BadRequestException, PipeTransform } from '@nestjs/common';
import type { ZodType } from 'zod';

/** Validates and normalises a request body/query with a shared zod schema. */
export class ZodPipe<T extends ZodType> implements PipeTransform {
  constructor(private readonly schema: T) {}

  transform(value: unknown) {
    const result = this.schema.safeParse(value ?? {});
    if (!result.success) {
      const fieldErrors: Record<string, string> = {};
      for (const issue of result.error.issues) {
        const key = issue.path.join('.') || '_';
        if (!fieldErrors[key]) fieldErrors[key] = issue.message;
      }
      throw new BadRequestException({
        code: 'VALIDATION_FAILED',
        message: 'Some fields need your attention.',
        fieldErrors,
      });
    }
    return result.data as ReturnType<T['parse']>;
  }
}
