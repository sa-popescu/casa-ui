// The values of a setup step's form: what each field starts with, and the
// answer sent back to Home Assistant. No React here, so it can be tested.

import type { HaFlowField } from '../../../services/haSetupProtocol';

export type HaFlowValue = string | boolean | string[];
export type HaFlowValues = Record<string, HaFlowValue | Record<string, HaFlowValue>>;

function startValue(field: HaFlowField): HaFlowValue {
  const value = field.default;
  switch (field.kind) {
    case 'boolean':
      return value === true;
    case 'multiselect':
      return Array.isArray(value) ? value.filter((item): item is string => typeof item === 'string') : [];
    case 'number':
      return typeof value === 'number' && Number.isFinite(value) ? String(value) : '';
    default:
      return typeof value === 'string' || typeof value === 'number' ? String(value) : '';
  }
}

export function initialFlowValues(fields: readonly HaFlowField[]): HaFlowValues {
  const values: HaFlowValues = {};
  for (const field of fields) {
    if (field.kind === 'section') {
      const inner: Record<string, HaFlowValue> = {};
      for (const child of field.fields) inner[child.name] = startValue(child);
      values[field.name] = inner;
    } else {
      values[field.name] = startValue(field);
    }
  }
  return values;
}

/** A field Casa UI cannot draw, here or inside a section. */
export function unsupportedFields(fields: readonly HaFlowField[]): HaFlowField[] {
  return fields.flatMap((field) => (field.kind === 'section' ? unsupportedFields(field.fields) : field.kind === 'unsupported' ? [field] : []));
}

function answerOf(field: HaFlowField, value: HaFlowValue | undefined): { value?: unknown; missing?: true; invalid?: true } {
  switch (field.kind) {
    case 'unsupported':
      return field.required ? { missing: true } : {};
    case 'constant':
      return field.required ? { value: field.default } : {};
    case 'boolean':
      return { value: value === true };
    case 'multiselect': {
      const list = Array.isArray(value) ? value : [];
      return list.length === 0 && field.required ? { missing: true } : { value: list };
    }
    case 'number': {
      const text = typeof value === 'string' ? value.trim().replace(',', '.') : '';
      if (!text) return field.required ? { missing: true } : {};
      const number = Number(text);
      if (!Number.isFinite(number)) return { invalid: true };
      if ((field.min !== null && number < field.min) || (field.max !== null && number > field.max)) return { invalid: true };
      return { value: number };
    }
    default: {
      const text = typeof value === 'string' ? value : '';
      if (!text.trim()) return field.required ? { missing: true } : {};
      return { value: field.kind === 'password' ? text : text.trim() };
    }
  }
}

/** The answer to a step, or the first field that still needs something. */
export function flowUserInput(
  fields: readonly HaFlowField[],
  values: HaFlowValues,
): { input: Record<string, unknown> } | { problem: HaFlowField; kind: 'missing' | 'invalid' } {
  const input: Record<string, unknown> = {};
  for (const field of fields) {
    if (field.kind === 'section') {
      const inner = values[field.name];
      const section: Record<string, unknown> = {};
      for (const child of field.fields) {
        const answer = answerOf(child, typeof inner === 'object' && !Array.isArray(inner) ? inner[child.name] : undefined);
        if (answer.missing) return { problem: child, kind: 'missing' };
        if (answer.invalid) return { problem: child, kind: 'invalid' };
        if ('value' in answer) section[child.name] = answer.value;
      }
      input[field.name] = section;
      continue;
    }
    const own = values[field.name];
    const answer = answerOf(field, typeof own === 'object' && !Array.isArray(own) ? undefined : own);
    if (answer.missing) return { problem: field, kind: 'missing' };
    if (answer.invalid) return { problem: field, kind: 'invalid' };
    if ('value' in answer) input[field.name] = answer.value;
  }
  return { input };
}
