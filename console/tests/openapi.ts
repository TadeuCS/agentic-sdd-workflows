import { readFileSync } from 'node:fs';
import { resolve as resolvePath } from 'node:path';
import { parse } from 'yaml';

type Schema = Record<string, unknown>;
export type Spec = { paths: Record<string, Record<string, Schema>>; components: { schemas: Record<string, Schema> } };

export function loadSpec(): Spec {
  // Os testes rodam com cwd = console/ (vitest); o contrato fica na raiz do repositório.
  return parse(readFileSync(resolvePath(process.cwd(), '../contracts/orchestrator-api.yaml'), 'utf8')) as Spec;
}

function resolve(spec: Spec, schema: Schema): Schema {
  const ref = schema.$ref as string | undefined;
  if (!ref) return schema;
  const name = ref.replace('#/components/schemas/', '');
  const target = spec.components.schemas[name];
  if (!target) throw new Error(`$ref desconhecido: ${ref}`);
  return resolve(spec, target);
}

const FORMATS: Record<string, RegExp> = {
  uuid: /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i,
  'date-time': /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d+)?(Z|[+-]\d{2}:\d{2})$/,
};

function typeOf(value: unknown): string {
  if (value === null) return 'null';
  if (Array.isArray(value)) return 'array';
  return Number.isInteger(value) ? 'integer' : typeof value;
}

function checkScalar(schema: Schema, value: unknown, path: string): string[] {
  const errors: string[] = [];
  const type = typeOf(value);
  const expected = schema.type as string | undefined;
  const okType = !expected || type === expected || (expected === 'number' && type === 'integer');
  if (!okType) return [`${path}: esperado ${expected}, recebido ${type}`];
  if (Array.isArray(schema.enum) && !schema.enum.includes(value)) errors.push(`${path}: valor fora do enum (${String(value)})`);
  if (typeof value === 'string') {
    const format = FORMATS[schema.format as string];
    if (format && !format.test(value)) errors.push(`${path}: formato ${String(schema.format)} inválido`);
    if (typeof schema.pattern === 'string' && !new RegExp(schema.pattern).test(value)) errors.push(`${path}: não casa com o padrão`);
    if (typeof schema.maxLength === 'number' && value.length > schema.maxLength) errors.push(`${path}: maior que maxLength`);
  }
  if (typeof value === 'number' && typeof schema.minimum === 'number' && value < schema.minimum) errors.push(`${path}: menor que o mínimo`);
  return errors;
}

export function validate(spec: Spec, rawSchema: Schema, value: unknown, path = '$'): string[] {
  const schema = resolve(spec, rawSchema);
  if (Array.isArray(schema.allOf)) return schema.allOf.flatMap((part: Schema) => validate(spec, part, value, path));
  if (value === null) return schema.nullable ? [] : [`${path}: null não permitido`];
  const errors = checkScalar(schema, value, path);
  if (errors.length > 0 || typeof value !== 'object') return errors;
  if (Array.isArray(value)) {
    const items = schema.items as Schema | undefined;
    if (typeof schema.minItems === 'number' && value.length < schema.minItems) errors.push(`${path}: poucos itens`);
    if (typeof schema.maxItems === 'number' && value.length > schema.maxItems) errors.push(`${path}: itens demais`);
    return [...errors, ...value.flatMap((item, i) => (items ? validate(spec, items, item, `${path}[${i}]`) : []))];
  }
  const record = value as Record<string, unknown>;
  const props = (schema.properties ?? {}) as Record<string, Schema>;
  for (const key of (schema.required ?? []) as string[]) if (!(key in record)) errors.push(`${path}.${key}: campo obrigatório ausente`);
  for (const [key, sub] of Object.entries(props)) if (key in record) errors.push(...validate(spec, sub, record[key], `${path}.${key}`));
  return errors;
}

export function responseSchema(spec: Spec, path: string, method: string, status: number): Schema {
  const op = spec.paths[path]?.[method] as { responses: Record<string, Schema> } | undefined;
  let response = op?.responses[String(status)];
  if (!response) throw new Error(`sem resposta ${status} para ${method} ${path}`);
  if (typeof response.$ref === 'string') {
    const name = response.$ref.split('/').pop() as string;
    response = (spec as unknown as { components: { responses: Record<string, Schema> } }).components.responses[name] as Schema;
  }
  const media = (response.content as Record<string, { schema: Schema }>)['application/json'];
  return (media as { schema: Schema }).schema;
}
