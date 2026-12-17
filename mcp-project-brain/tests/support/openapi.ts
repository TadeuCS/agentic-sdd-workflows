import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { parse } from "yaml";

type Schema = {
  $ref?: string;
  type?: string;
  nullable?: boolean;
  enum?: unknown[];
  required?: string[];
  properties?: Record<string, Schema>;
  items?: Schema;
};

const SNAPSHOT = fileURLToPath(
  new URL("../../../contracts/project-brain-api.snapshot.yaml", import.meta.url),
);
const doc = parse(readFileSync(SNAPSHOT, "utf8")) as {
  components: { schemas: Record<string, Schema> };
};

export function loadSchema(name: string): Schema {
  const schema = doc.components.schemas[name];
  if (!schema) throw new Error(`Schema ausente no snapshot: ${name}`);
  return schema;
}

function typeOf(value: unknown): string {
  if (Array.isArray(value)) return "array";
  if (value === null) return "null";
  if (Number.isInteger(value)) return "integer";
  return typeof value;
}

/** Valida `value` contra o schema do snapshot; devolve a lista de violacoes (vazia = valido). */
export function validate(value: unknown, schema: Schema, path = "$"): string[] {
  if (schema.$ref) {
    return validate(value, loadSchema(schema.$ref.split("/").pop() as string), path);
  }
  if (value === null) return schema.nullable ? [] : [`${path}: null nao permitido`];
  const actual = typeOf(value);
  const ok =
    schema.type === undefined ||
    actual === schema.type ||
    (schema.type === "number" && actual === "integer");
  if (!ok) return [`${path}: esperado ${schema.type}, recebido ${actual}`];
  const errors: string[] = [];
  if (schema.enum && !schema.enum.includes(value)) {
    errors.push(`${path}: valor fora do enum (${String(value)})`);
  }
  if (schema.type === "object") {
    const obj = value as Record<string, unknown>;
    for (const key of schema.required ?? []) {
      if (!(key in obj)) errors.push(`${path}.${key}: campo obrigatorio ausente`);
    }
    for (const [key, sub] of Object.entries(schema.properties ?? {})) {
      if (key in obj) errors.push(...validate(obj[key], sub, `${path}.${key}`));
    }
  }
  if (schema.type === "array" && schema.items) {
    (value as unknown[]).forEach((item, i) =>
      errors.push(...validate(item, schema.items as Schema, `${path}[${i}]`)),
    );
  }
  return errors;
}
