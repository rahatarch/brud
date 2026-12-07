import ts from 'typescript';
import type { JsonSchema, TypeRepresentation } from './types.js';

/** Resolves a local type name to a schema; a cycle in progress returns `undefined`. */
export interface SchemaContext {
  readonly resolveLocal: (name: string) => JsonSchema | undefined;
}

const EMPTY_CONTEXT: SchemaContext = { resolveLocal: () => undefined };

/**
 * The opaque schema for a declared type the frontend cannot resolve locally.
 * It widens the accepted input domain without adding authority.
 */
export function opaqueSchema(): JsonSchema {
  return { type: 'object', additionalProperties: true };
}

/** Maps a TypeScript keyword type node to its JSON Schema draft-07 primitive. */
function primitiveSchema(node: ts.TypeNode): JsonSchema | undefined {
  switch (node.kind) {
    case ts.SyntaxKind.StringKeyword:
      return { type: 'string' };
    case ts.SyntaxKind.NumberKeyword:
      return { type: 'number' };
    case ts.SyntaxKind.BooleanKeyword:
      return { type: 'boolean' };
    case ts.SyntaxKind.BigIntKeyword:
      return { type: 'integer' };
    case ts.SyntaxKind.AnyKeyword:
    case ts.SyntaxKind.UnknownKeyword:
      return opaqueSchema();
    case ts.SyntaxKind.UndefinedKeyword:
    case ts.SyntaxKind.VoidKeyword:
    case ts.SyntaxKind.NullKeyword:
      return { type: 'null' };
    case ts.SyntaxKind.ObjectKeyword:
      return { type: 'object', additionalProperties: true };
    default:
      return undefined;
  }
}

function schemaForLiteral(node: ts.LiteralTypeNode): JsonSchema | undefined {
  const literal = node.literal;

  if (ts.isStringLiteral(literal) || ts.isNoSubstitutionTemplateLiteral(literal)) {
    return { type: 'string', const: literal.text };
  }

  if (ts.isNumericLiteral(literal)) {
    return { type: 'number', const: Number(literal.text) };
  }

  switch (literal.kind) {
    case ts.SyntaxKind.TrueKeyword:
      return { type: 'boolean', const: true };
    case ts.SyntaxKind.FalseKeyword:
      return { type: 'boolean', const: false };
    case ts.SyntaxKind.NullKeyword:
      return { type: 'null', const: null };
    default:
      return undefined;
  }
}

/** The literal text of a property name, when it is statically known. */
export function propertyName(name: ts.PropertyName): string | undefined {
  if (ts.isIdentifier(name) || ts.isStringLiteral(name) || ts.isNumericLiteral(name)) {
    return name.text;
  }

  if (ts.isComputedPropertyName(name)) {
    const expression = name.expression;

    if (ts.isStringLiteral(expression) || ts.isNoSubstitutionTemplateLiteral(expression)) {
      return expression.text;
    }
  }

  return undefined;
}

/** Builds an object schema from interface or type-literal members. */
export function schemaForMembers(members: ts.NodeArray<ts.TypeElement>, context: SchemaContext): JsonSchema {
  const properties: Record<string, JsonSchema> = {};
  const required: string[] = [];

  for (const member of members) {
    if (!ts.isPropertySignature(member)) {
      continue;
    }

    const name = propertyName(member.name);

    if (name === undefined) {
      continue;
    }

    properties[name] = schemaForNode(member.type, context) ?? opaqueSchema();

    if (member.questionToken === undefined) {
      required.push(name);
    }
  }

  const schema: { type: 'object'; properties: Record<string, JsonSchema>; required?: string[] } = {
    type: 'object',
    properties,
  };

  if (required.length > 0) {
    schema.required = required;
  }

  return schema;
}

function schemaForTuple(node: ts.TupleTypeNode, context: SchemaContext): JsonSchema {
  const element = node.elements[0];

  return {
    type: 'array',
    items: element === undefined ? opaqueSchema() : schemaForNode(element, context) ?? opaqueSchema(),
  };
}

function schemaForUnion(node: ts.UnionTypeNode, context: SchemaContext): JsonSchema {
  const literals = node.types.every((member) => ts.isLiteralTypeNode(member));

  if (literals) {
    const values = node.types
      .map((member) => (ts.isLiteralTypeNode(member) ? schemaForLiteral(member) : undefined))
      .map((schema) => schema?.const)
      .filter((value): value is string | number | boolean | null => value !== undefined);

    if (values.length === node.types.length) {
      return { enum: values };
    }
  }

  return { anyOf: node.types.map((member) => schemaForNode(member, context) ?? opaqueSchema()) };
}

function schemaForTypeReference(node: ts.TypeReferenceNode, context: SchemaContext): JsonSchema | undefined {
  const name = node.typeName.getText();
  const args = node.typeArguments ?? [];

  if (name === 'Array' || name === 'ReadonlyArray') {
    return { type: 'array', items: args[0] === undefined ? opaqueSchema() : schemaForNode(args[0], context) ?? opaqueSchema() };
  }

  if (name === 'Record') {
    return { type: 'object', additionalProperties: true };
  }

  if (name === 'Date') {
    return { type: 'string', format: 'date-time' };
  }

  if (name === 'Promise' || name === 'Readonly' || name === 'Partial' || name === 'Required') {
    return args[0] === undefined ? undefined : schemaForNode(args[0], context);
  }

  return context.resolveLocal(name);
}

/**
 * Maps a locally visible type node to JSON Schema draft-07. A type the frontend
 * cannot resolve to a local declaration returns `undefined`, which the caller
 * turns into an opaque schema.
 */
export function schemaForNode(node: ts.TypeNode | undefined, context: SchemaContext = EMPTY_CONTEXT): JsonSchema | undefined {
  if (node === undefined) {
    return undefined;
  }

  const primitive = primitiveSchema(node);

  if (primitive !== undefined) {
    return primitive;
  }

  if (ts.isLiteralTypeNode(node)) {
    return schemaForLiteral(node);
  }

  if (ts.isTypeLiteralNode(node)) {
    return schemaForMembers(node.members, context);
  }

  if (ts.isTupleTypeNode(node)) {
    return schemaForTuple(node, context);
  }

  if (ts.isArrayTypeNode(node)) {
    return { type: 'array', items: schemaForNode(node.elementType, context) ?? opaqueSchema() };
  }

  if (ts.isUnionTypeNode(node)) {
    return schemaForUnion(node, context);
  }

  if (ts.isParenthesizedTypeNode(node)) {
    return schemaForNode(node.type, context);
  }

  if (ts.isTypeReferenceNode(node)) {
    return schemaForTypeReference(node, context);
  }

  return undefined;
}

/**
 * Builds the schema and representation for a declared type. An unresolved type
 * yields the opaque schema; an absent type is recorded as such with no schema.
 */
export function describeType(
  node: ts.TypeNode | undefined,
  context: SchemaContext = EMPTY_CONTEXT,
): { readonly representation: TypeRepresentation; readonly schema: JsonSchema | undefined } {
  if (node === undefined) {
    return { representation: { text: '', resolution: 'absent' }, schema: undefined };
  }

  const text = node.getText();
  const schema = schemaForNode(node, context);

  if (schema !== undefined) {
    return { representation: { text, resolution: 'resolved' }, schema };
  }

  return { representation: { text, resolution: 'opaque' }, schema: opaqueSchema() };
}

/** Infers a schema for an untyped literal initializer, or `undefined` when it is not a literal. */
export function schemaForLiteralExpression(expression: ts.Expression | undefined): JsonSchema | undefined {
  if (expression === undefined) {
    return undefined;
  }

  if (ts.isStringLiteral(expression) || ts.isNoSubstitutionTemplateLiteral(expression)) {
    return { type: 'string' };
  }

  if (ts.isNumericLiteral(expression)) {
    return { type: 'number' };
  }

  if (expression.kind === ts.SyntaxKind.TrueKeyword || expression.kind === ts.SyntaxKind.FalseKeyword) {
    return { type: 'boolean' };
  }

  if (expression.kind === ts.SyntaxKind.NullKeyword) {
    return { type: 'null' };
  }

  if (ts.isArrayLiteralExpression(expression)) {
    const first = expression.elements[0];

    return { type: 'array', items: schemaForLiteralExpression(first) ?? opaqueSchema() };
  }

  if (ts.isObjectLiteralExpression(expression)) {
    const properties: Record<string, JsonSchema> = {};

    for (const member of expression.properties) {
      if (ts.isPropertyAssignment(member)) {
        const name = propertyName(member.name);

        if (name !== undefined) {
          properties[name] = schemaForLiteralExpression(member.initializer) ?? opaqueSchema();
        }
      }
    }

    return { type: 'object', properties };
  }

  return undefined;
}
