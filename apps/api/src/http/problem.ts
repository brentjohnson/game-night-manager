import type { FastifyError, FastifyReply, FastifyRequest } from 'fastify';
import {
  AppError,
  ConflictError,
  ForbiddenError,
  NotFoundError,
  PreconditionFailedError,
  UnauthorizedError,
} from '../application/errors.js';
import { DomainRuleError, DomainValidationError } from '../domain/shared/errors.js';
import type { Schemas } from './openapi-types.js';

type Problem = Schemas['Problem'];

const TITLES: Record<number, string> = {
  400: 'Bad Request',
  401: 'Unauthorized',
  403: 'Forbidden',
  404: 'Not Found',
  409: 'Conflict',
  412: 'Precondition Failed',
  415: 'Unsupported Media Type',
  429: 'Too Many Requests',
  500: 'Internal Server Error',
};

export function problem(
  status: number,
  code: string,
  detail?: string,
  extra?: Partial<Problem>,
): Problem {
  return {
    type: 'about:blank',
    title: TITLES[status] ?? 'Error',
    status,
    code,
    ...(detail !== undefined && { detail }),
    ...extra,
  };
}

function appErrorStatus(err: AppError): number {
  if (err instanceof UnauthorizedError) return 401;
  if (err instanceof ForbiddenError) return 403;
  if (err instanceof NotFoundError) return 404;
  if (err instanceof ConflictError) return 409;
  if (err instanceof PreconditionFailedError) return 412;
  return 400;
}

/** Translate any thrown error into an RFC 9457 Problem Details response. */
export function toProblem(err: FastifyError | Error): Problem {
  const fe = err as FastifyError & { errors?: unknown[] };

  // Request failed validation against the OpenAPI spec.
  if (fe.validation) {
    return problem(400, 'VALIDATION_FAILED', 'The request does not match the API specification.', {
      errors: fe.validation.map((v) => ({
        field:
          v.instancePath ||
          (v.params as { missingProperty?: string })?.missingProperty ||
          undefined,
        message: v.message ?? 'Invalid value.',
      })),
    });
  }
  if (err instanceof DomainValidationError) {
    return problem(400, err.code, err.message, {
      errors: [{ message: err.message, ...(err.field && { field: err.field }) }],
    });
  }
  if (err instanceof DomainRuleError) return problem(409, err.code, err.message);
  if (err instanceof AppError) return problem(appErrorStatus(err), err.code, err.message);

  // fastify-openapi-glue's SecurityError: no security scheme accepted the request.
  if (fe.name === 'Unauthorized' && fe.statusCode === 401) {
    const inner = fe.errors?.find((e): e is AppError => e instanceof AppError);
    return problem(401, 'UNAUTHORIZED', inner?.message ?? 'Missing or invalid access token.');
  }
  // Other Fastify client errors (unsupported media type, malformed JSON, body too large...).
  if (fe.statusCode && fe.statusCode >= 400 && fe.statusCode < 500) {
    return problem(fe.statusCode, fe.code ?? 'BAD_REQUEST', fe.message);
  }
  return problem(500, 'INTERNAL_ERROR', 'Something went wrong on our side.');
}

export function errorHandler(err: FastifyError, request: FastifyRequest, reply: FastifyReply) {
  const body = toProblem(err);
  if (body.status >= 500) request.log.error({ err }, 'Unhandled error');
  else request.log.info({ code: body.code, status: body.status }, 'Request rejected');
  return reply
    .status(body.status)
    .type('application/problem+json')
    .send({ ...body, instance: request.id });
}
