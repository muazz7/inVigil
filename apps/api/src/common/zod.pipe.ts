import { type ArgumentMetadata, Injectable, type PipeTransform } from '@nestjs/common';
import type { ZodTypeAny, z } from 'zod';

/**
 * Validates a handler parameter against a protocol schema. Using the shared
 * schemas as the validation layer is what stops the API and the client from
 * drifting: there is one definition of every request body, and it lives in
 * `@invigil/protocol`.
 *
 * A ZodError thrown here is turned into VALIDATION_FAILED by the global filter.
 */
@Injectable()
export class ZodValidationPipe<T extends ZodTypeAny> implements PipeTransform {
  constructor(private readonly schema: T) {}

  transform(value: unknown, _metadata: ArgumentMetadata): z.infer<T> {
    return this.schema.parse(value) as z.infer<T>;
  }
}

export const zodPipe = <T extends ZodTypeAny>(schema: T) => new ZodValidationPipe(schema);
