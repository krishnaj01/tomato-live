import type { FastifyError, FastifyInstance } from 'fastify';
import {
  hasZodFastifySchemaValidationErrors,
  isResponseSerializationError,
} from 'fastify-type-provider-zod';
import { z } from 'zod';

/** An expected failure that is safe to show to the client. */
export class AppError extends Error {
  constructor(
    readonly statusCode: number,
    readonly code: string,
    message: string,
    readonly details?: unknown,
  ) {
    super(message);
    this.name = 'AppError';
  }
}

/** Every error response in the API has this shape. */
export const errorSchema = z.object({
  error: z.object({
    code: z.string(),
    message: z.string(),
    details: z.unknown().optional(),
  }),
});

function toBody(code: string, message: string, details?: unknown): z.infer<typeof errorSchema> {
  return { error: { code, message, ...(details === undefined ? {} : { details }) } };
}

export function registerErrorHandling(app: FastifyInstance): void {
  app.setNotFoundHandler((request, reply) =>
    reply.code(404).send(toBody('NOT_FOUND', `No route for ${request.method} ${request.url}`)),
  );

  app.setErrorHandler((error: FastifyError | AppError, request, reply) => {
    if (error instanceof AppError) {
      return reply.code(error.statusCode).send(toBody(error.code, error.message, error.details));
    }

    if (hasZodFastifySchemaValidationErrors(error)) {
      const details = error.validation.map((issue) => ({
        path: `${error.validationContext ?? 'request'}${issue.instancePath}`,
        message: issue.message,
      }));
      return reply.code(400).send(toBody('VALIDATION_ERROR', 'Request is invalid', details));
    }

    // Framework errors such as malformed JSON or an oversized body.
    const status = error.statusCode;
    if (status && status >= 400 && status < 500 && !isResponseSerializationError(error)) {
      return reply.code(status).send(toBody('BAD_REQUEST', error.message));
    }

    request.log.error({ err: error }, 'unhandled error');
    return reply.code(500).send(toBody('INTERNAL_ERROR', 'Something went wrong'));
  });
}
