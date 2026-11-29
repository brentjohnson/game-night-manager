import { readFileSync } from 'node:fs';
import { Ajv2020 } from 'ajv/dist/2020.js';
import addFormatsImport from 'ajv-formats';
import { parse } from 'yaml';
import { specPath } from '../../src/http/app.js';

type Spec = {
  paths: Record<
    string,
    Record<string, { operationId?: string; responses?: Record<string, ResponseObj> }>
  >;
};
type ResponseObj = { $ref?: string; content?: Record<string, { schema: object }> };

const spec = parse(readFileSync(specPath, 'utf8')) as Spec & Record<string, unknown>;
const ajv = new Ajv2020({ strict: false, allErrors: true });
// ajv-formats is CommonJS; depending on the loader its function arrives as the default export
// or nested one level deeper under `default`.
type AddFormats = (ajv: Ajv2020) => unknown;
const formatsModule = addFormatsImport as unknown as AddFormats & { default?: AddFormats };
const addFormats: AddFormats = formatsModule.default ?? formatsModule;
addFormats(ajv);
ajv.addSchema({ ...spec, $id: 'spec' });

function resolve<T>(obj: T & { $ref?: string }): T {
  if (!obj.$ref) return obj;
  const path = obj.$ref.replace(/^#\//, '').split('/');
  return path.reduce<any>((node, key) => node[key], spec) as T;
}

/**
 * Contract check: assert that a response body matches the schema the spec declares for this
 * operation, status code and content type. Catches drift between code and contract.
 */
export function expectMatchesSpec(
  operationId: string,
  status: number,
  contentType: string,
  body: unknown,
) {
  for (const [path, item] of Object.entries(spec.paths)) {
    for (const [method, op] of Object.entries(item)) {
      if (op.operationId !== operationId) continue;
      const response = op.responses?.[String(status)];
      if (!response) throw new Error(`${operationId} does not declare a ${status} response`);
      const media = resolve(response).content?.[contentType];
      if (!media) throw new Error(`${operationId} ${status} does not declare ${contentType}`);
      const pointer = `spec#/paths/${path.replaceAll('~', '~0').replaceAll('/', '~1')}/${method}`;
      const ref = response.$ref
        ? `spec#/${response.$ref.replace(/^#\//, '')}/content/${contentType.replace('/', '~1')}/schema`
        : `${pointer}/responses/${status}/content/${contentType.replace('/', '~1')}/schema`;
      const validate = ajv.getSchema(ref) ?? ajv.compile({ $ref: ref });
      if (!validate(body)) {
        throw new Error(
          `Response for ${operationId} ${status} violates the spec:\n${ajv.errorsText(validate.errors, { separator: '\n' })}\n${JSON.stringify(body, null, 2)}`,
        );
      }
      return;
    }
  }
  throw new Error(`Unknown operationId ${operationId}`);
}
