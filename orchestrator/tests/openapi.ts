import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { parse } from 'yaml';

type Schema = Record<string, unknown>;

const specPath = fileURLToPath(new URL('../../contracts/orchestrator-api.yaml', import.meta.url));
export const spec = parse(readFileSync(specPath, 'utf8')) as Schema;

function resolve(schema: Schema): Schema {
  const ref = schema['$ref'];
  if (typeof ref !== 'string') return schema;
  let node: unknown = spec;
  for (const part of ref.replace('#/', '').split('/')) node = (node as Schema)[part];
  return resolve(node as Schema);
}

/** Validates `value` against an OpenAPI schema; returns a list of violations (empty = valid). */
export function validate(schemaIn: Schema, value: unknown, path = '$'): string[] {
  const schema = resolve(schemaIn);
  if (Array.isArray(schema['allOf'])) {
    return (schema['allOf'] as Schema[]).flatMap((s) => validate(s, value, path));
  }
  if (value === null) return schema['nullable'] ? [] : [`${path}: null não permitido`];
  const errors: string[] = [];
  const type = schema['type'];
  if (type === 'object') {
    if (typeof value !== 'object' || Array.isArray(value)) return [`${path}: esperado object`];
    const obj = value as Schema;
    for (const key of (schema['required'] as string[] | undefined) ?? []) {
      if (!(key in obj)) errors.push(`${path}.${key}: campo obrigatório ausente`);
    }
    const props = (schema['properties'] as Record<string, Schema> | undefined) ?? {};
    for (const [key, sub] of Object.entries(props)) {
      if (key in obj) errors.push(...validate(sub, obj[key], `${path}.${key}`));
    }
    if (schema['additionalProperties'] === false) {
      for (const key of Object.keys(obj)) if (!(key in props)) errors.push(`${path}.${key}: campo extra`);
    }
  } else if (type === 'array') {
    if (!Array.isArray(value)) return [`${path}: esperado array`];
    const { minItems, maxItems } = schema as { minItems?: number; maxItems?: number };
    if (minItems !== undefined && value.length < minItems) errors.push(`${path}: menos de ${minItems} itens`);
    if (maxItems !== undefined && value.length > maxItems) errors.push(`${path}: mais de ${maxItems} itens`);
    value.forEach((item, i) => errors.push(...validate(schema['items'] as Schema, item, `${path}[${i}]`)));
  } else if (type === 'string') {
    if (typeof value !== 'string') return [`${path}: esperado string`];
    if (schema['format'] === 'date-time' && Number.isNaN(Date.parse(value))) errors.push(`${path}: date-time inválido`);
    if (schema['format'] === 'uuid' && !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value)) {
      errors.push(`${path}: uuid inválido`);
    }
    if (typeof schema['maxLength'] === 'number' && value.length > schema['maxLength']) errors.push(`${path}: longo demais`);
  } else if (type === 'integer') {
    if (!Number.isInteger(value)) return [`${path}: esperado integer`];
    if (typeof schema['minimum'] === 'number' && (value as number) < schema['minimum']) errors.push(`${path}: abaixo do mínimo`);
  } else if (type === 'boolean' && typeof value !== 'boolean') {
    return [`${path}: esperado boolean`];
  }
  if (Array.isArray(schema['enum']) && !schema['enum'].includes(value)) errors.push(`${path}: valor fora do enum (${String(value)})`);
  return errors;
}

export function responseSchema(pathKey: string, method: string, status: string): Schema {
  const paths = spec['paths'] as Record<string, Record<string, Schema>>;
  const op = paths[pathKey]?.[method] as { responses: Record<string, Schema> };
  const response = resolve(op.responses[status] as Schema) as { content: { 'application/json': { schema: Schema } } };
  return response.content['application/json'].schema;
}

export function component(name: string): Schema {
  return resolve({ $ref: `#/components/schemas/${name}` });
}
