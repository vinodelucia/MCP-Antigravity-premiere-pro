import { z } from 'zod';

/**
 * Converts Zod schemas into MCP-compatible JSON Schema objects so validation and tool schemas share one source of truth.
 */
export function zodToJsonSchema(schema: z.ZodTypeAny): Record<string, unknown> {
  if (schema instanceof z.ZodOptional) {
    return zodToJsonSchema(schema._def.innerType);
  }
  if (schema instanceof z.ZodDefault) {
    const inner = zodToJsonSchema(schema._def.innerType);
    return { ...inner, default: schema._def.defaultValue() };
  }
  if (schema instanceof z.ZodNullable) {
    return zodToJsonSchema(schema._def.innerType);
  }

  const desc = schema.description ? { description: schema.description } : {};

  if (schema instanceof z.ZodString) {
    return { type: 'string', ...desc };
  }
  if (schema instanceof z.ZodNumber) {
    const out: Record<string, unknown> = { type: 'number', ...desc };
    for (const check of schema._def.checks) {
      if (check.kind === 'int') out.type = 'integer';
      if (check.kind === 'min') out.minimum = check.value;
      if (check.kind === 'max') out.maximum = check.value;
    }
    return out;
  }
  if (schema instanceof z.ZodBoolean) {
    return { type: 'boolean', ...desc };
  }
  if (schema instanceof z.ZodLiteral) {
    return { const: schema._def.value, ...desc };
  }
  if (schema instanceof z.ZodEnum) {
    return { type: 'string', enum: schema._def.values, ...desc };
  }
  if (schema instanceof z.ZodArray) {
    return {
      type: 'array',
      items: zodToJsonSchema(schema._def.type),
      ...desc
    };
  }
  if (schema instanceof z.ZodRecord) {
    return {
      type: 'object',
      additionalProperties: zodToJsonSchema(schema._def.valueType),
      ...desc
    };
  }
  if (schema instanceof z.ZodUnion || schema instanceof z.ZodDiscriminatedUnion) {
    const options = Array.from(schema._def.options as z.ZodTypeAny[]);
    return {
      anyOf: options.map((opt) => zodToJsonSchema(opt)),
      ...desc
    };
  }
  if (schema instanceof z.ZodObject) {
    const shape = schema._def.shape();
    const properties: Record<string, unknown> = {};
    const required: string[] = [];
    for (const [key, val] of Object.entries(shape)) {
      const zodVal = val as z.ZodTypeAny;
      properties[key] = zodToJsonSchema(zodVal);
      if (!(zodVal instanceof z.ZodOptional) && !(zodVal instanceof z.ZodDefault)) {
        required.push(key);
      }
    }
    const out: Record<string, unknown> = {
      type: 'object',
      properties,
      ...desc
    };
    if (required.length > 0) {
      out.required = required;
    }
    return out;
  }

  return { ...desc };
}
