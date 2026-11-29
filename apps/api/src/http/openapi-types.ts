import type { components, operations } from '@gnm/api-spec';
import type { FastifyReply, FastifyRequest } from 'fastify';

/** Types generated from the OpenAPI spec. Regenerate with `pnpm spec:build`. */
export type Schemas = components['schemas'];
export type OperationId = keyof operations;

type Content<T> = T extends { content: infer C } ? C : never;
type JsonOf<C> = C extends { 'application/json': infer B } ? B : never;

/** JSON request body of an operation. */
export type RequestBody<Op extends OperationId> = operations[Op] extends {
  requestBody: infer R;
}
  ? JsonOf<Content<R>>
  : never;

/** JSON response body of an operation for a status code. */
export type ResponseBody<
  Op extends OperationId,
  Status extends keyof operations[Op]['responses'],
> = JsonOf<Content<operations[Op]['responses'][Status]>>;

type Parameters<Op extends OperationId> = operations[Op]['parameters'];
type Defined<T> = [Exclude<T, undefined>] extends [never]
  ? Record<string, never>
  : Exclude<T, undefined>;

/** Path parameters of an operation. */
export type PathParams<Op extends OperationId> = Defined<
  Parameters<Op> extends { path?: infer P } ? P : never
>;

/** Query string of an operation. */
export type QueryParams<Op extends OperationId> = Defined<
  Parameters<Op> extends { query?: infer Q } ? Q : never
>;

/** A handler for one operation. Fastify has already validated the request against the spec. */
export type Handler<Op extends OperationId> = (
  request: FastifyRequest<{
    Body: RequestBody<Op>;
    Params: PathParams<Op>;
    Querystring: QueryParams<Op>;
  }>,
  reply: FastifyReply,
) => Promise<unknown>;

/** One handler per operationId; the compiler fails if the spec gains an operation without one. */
export type ServiceHandlers = { [Op in OperationId]: Handler<Op> };
