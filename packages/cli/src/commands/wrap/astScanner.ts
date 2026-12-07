import ts from 'typescript';
import { describeType, opaqueSchema, propertyName, schemaForMembers, schemaForNode, schemaForLiteralExpression, type SchemaContext } from './schema.js';
import { sanitizeDoc } from './sanitize.js';
import { mirrorPath } from './topology.js';
import {
  NIR_VERSION,
  type BindingParameter,
  type DefaultValue,
  type DocumentationProvenance,
  type FormatFamily,
  type GenerationMetadata,
  type JsonSchema,
  type NormalizedInterfaceRepresentation,
  type OperationSignature,
  type SkippedOperation,
  type UnitSource,
  type WrapDiagnostic,
} from './types.js';

/** A node that declares an argument list and a return type. */
type CallableNode = ts.FunctionDeclaration | ts.FunctionExpression | ts.ArrowFunction | ts.MethodDeclaration;

/** A local type declaration usable for schema resolution. */
type LocalDeclaration = { readonly kind: 'interface'; readonly members: ts.NodeArray<ts.TypeElement> } | { readonly kind: 'alias'; readonly type: ts.TypeNode };

interface SourceFileWithDiagnostics extends ts.SourceFile {
  readonly parseDiagnostics?: readonly ts.Diagnostic[];
}

interface NodeWithJsDoc extends ts.Node {
  readonly jsDoc?: readonly ts.JSDoc[];
}

interface ScanState {
  readonly sourceFile: ts.SourceFile;
  readonly path: string;
  readonly formatFamily: FormatFamily;
  readonly context: SchemaContext;
  readonly operations: Map<string, OperationSignature>;
  readonly skipped: SkippedOperation[];
  readonly diagnostics: WrapDiagnostic[];
  readonly localCallables: Map<string, CallableNode>;
}

const SCRIPT_KIND: Readonly<Record<string, ts.ScriptKind>> = {
  '.ts': ts.ScriptKind.TS,
  '.js': ts.ScriptKind.JS,
  '.mjs': ts.ScriptKind.JS,
  '.cjs': ts.ScriptKind.JS,
};

/** Real provenance derived from the parser in use, not a fixed label. */
function generation(): GenerationMetadata {
  return {
    nirVersion: NIR_VERSION,
    frontend: 'typescript-ast',
    compilerFingerprint: `brud-wrap/typescript-${ts.version}`,
  };
}

function extensionOf(path: string): string {
  const dot = path.lastIndexOf('.');

  return dot > 0 ? path.slice(dot) : '';
}

function modifiersOf(node: ts.Node): readonly ts.Modifier[] {
  return ts.canHaveModifiers(node) ? ts.getModifiers(node) ?? [] : [];
}

function hasModifier(node: ts.Node, kind: ts.SyntaxKind): boolean {
  return modifiersOf(node).some((modifier) => modifier.kind === kind);
}

function jsDocOf(node: ts.Node): ts.JSDoc | undefined {
  const own = (node as NodeWithJsDoc).jsDoc;

  if (own !== undefined && own.length > 0) {
    return own[0];
  }

  // A JSDoc block before `export const f = ...` attaches to the statement, not the declaration.
  const parent = node.parent;

  if (parent !== undefined && ts.isVariableDeclaration(node) && ts.isVariableDeclarationList(parent)) {
    const statement = parent.parent;

    if (statement !== undefined) {
      const inherited = (statement as NodeWithJsDoc).jsDoc;

      if (inherited !== undefined && inherited.length > 0) {
        return inherited[0];
      }
    }
  }

  return undefined;
}

function documentationOf(node: ts.Node): DocumentationProvenance | undefined {
  const jsDoc = jsDocOf(node);

  if (jsDoc === undefined) {
    return undefined;
  }

  const text = sanitizeDoc(ts.getTextOfJSDocComment(jsDoc.comment) ?? '');

  if (text === '') {
    return undefined;
  }

  const tags = jsDoc.tags === undefined ? [] : jsDoc.tags.map((tag) => tag.tagName.text);

  return tags.length === 0
    ? { source: 'host-documentation', text }
    : { source: 'host-documentation', text, tags };
}

function parameterDocumentation(jsDoc: ts.JSDoc | undefined, identifier: string): DocumentationProvenance | undefined {
  if (jsDoc === undefined || jsDoc.tags === undefined) {
    return undefined;
  }

  for (const tag of jsDoc.tags) {
    if (ts.isJSDocParameterTag(tag) && tag.name.getText() === identifier) {
      const text = sanitizeDoc(ts.getTextOfJSDocComment(tag.comment) ?? '');

      return text === '' ? undefined : { source: 'host-documentation', text };
    }
  }

  return undefined;
}

function isMarkedInternal(node: ts.Node): boolean {
  const jsDoc = jsDocOf(node);

  if (jsDoc === undefined || jsDoc.tags === undefined) {
    return false;
  }

  return jsDoc.tags.some((tag) => {
    const name = tag.tagName.text;

    return name === 'internal' || name === 'private';
  });
}

function isCallableExpression(node: ts.Expression | undefined): node is ts.FunctionExpression | ts.ArrowFunction {
  return node !== undefined && (ts.isFunctionExpression(node) || ts.isArrowFunction(node));
}

function defaultKind(initializer: ts.Expression): DefaultValue {
  const text = initializer.getText();
  const literal = isCallableExpression(initializer)
    ? false
    : ts.isStringLiteral(initializer)
      || ts.isNoSubstitutionTemplateLiteral(initializer)
      || ts.isNumericLiteral(initializer)
      || ts.isArrayLiteralExpression(initializer)
      || ts.isObjectLiteralExpression(initializer)
      || initializer.kind === ts.SyntaxKind.TrueKeyword
      || initializer.kind === ts.SyntaxKind.FalseKeyword
      || initializer.kind === ts.SyntaxKind.NullKeyword;

  return { text, kind: literal ? 'literal' : 'expression' };
}

function presenceOf(parameter: ts.ParameterDeclaration): BindingParameter['presence'] {
  if (parameter.dotDotDotToken !== undefined) {
    return 'variadic';
  }

  if (parameter.initializer !== undefined) {
    return 'defaulted';
  }

  return parameter.questionToken === undefined ? 'required' : 'optional';
}

function buildBindings(node: CallableNode, context: SchemaContext): BindingParameter[] {
  const jsDoc = jsDocOf(node);

  return node.parameters.map((parameter) => {
    const identifier = parameter.name.getText();
    const presence = presenceOf(parameter);
    const described = describeType(parameter.type, context);
    const schema = described.schema ?? (presence === 'defaulted' ? schemaForLiteralExpression(parameter.initializer) : undefined);
    const documentation = parameterDocumentation(jsDoc, identifier);

    const binding: BindingParameter = {
      identifier,
      presence,
      type: described.representation,
      ...(schema === undefined ? {} : { schema }),
      ...(parameter.initializer === undefined ? {} : { defaultValue: defaultKind(parameter.initializer) }),
      ...(documentation === undefined ? {} : { documentation }),
    };

    return binding;
  });
}

function inputSchemaFor(bindings: readonly BindingParameter[]): JsonSchema {
  const properties: Record<string, JsonSchema> = {};
  const required: string[] = [];

  for (const binding of bindings) {
    properties[binding.identifier] = binding.schema ?? opaqueSchema();

    if (binding.presence === 'required') {
      required.push(binding.identifier);
    }
  }

  return required.length === 0
    ? { type: 'object', properties }
    : { type: 'object', properties, required };
}

function locationOf(sourceFile: ts.SourceFile, path: string, node: ts.Node): OperationSignature['location'] {
  const { line, character } = sourceFile.getLineAndCharacterOfPosition(node.getStart(sourceFile));

  return { path, line: line + 1, column: character + 1 };
}

function signatureFor(state: ScanState, name: string, node: CallableNode): OperationSignature {
  const bindings = buildBindings(node, state.context);
  const documentation = documentationOf(node);

  return {
    name,
    bindings,
    returnType: describeType(node.type, state.context).representation,
    location: locationOf(state.sourceFile, state.path, node),
    inputSchema: inputSchemaFor(bindings),
    ...(documentation === undefined ? {} : { documentation }),
  };
}

function skip(state: ScanState, name: string, reason: SkippedOperation['reason'], detail?: string): void {
  state.skipped.push(detail === undefined ? { name, reason } : { name, reason, detail });
}

function report(state: ScanState, code: WrapDiagnostic['code'], message: string): void {
  state.diagnostics.push({ code, message, paths: [state.path] });
}

function recordOperation(state: ScanState, name: string, node: CallableNode): void {
  if (name.startsWith('_') || isMarkedInternal(node)) {
    skip(state, name, 'WRAP_INTERNAL_SYMBOL');

    return;
  }

  if (state.operations.has(name)) {
    skip(state, name, 'WRAP_DUPLICATE_OPERATION');
    report(state, 'WRAP_DUPLICATE_OPERATION', `"${name}" is exported more than once`);

    return;
  }

  state.operations.set(name, signatureFor(state, name, node));
}

/** The visible name of a declared export: `default` for a default export. */
function exportName(node: ts.FunctionDeclaration): string {
  const isDefault = hasModifier(node, ts.SyntaxKind.DefaultKeyword);

  return isDefault ? 'default' : node.name?.text ?? 'default';
}

/** Indexes function declarations, arrow/function-valued variables and class methods for re-export lookup. */
function collectLocalCallables(sourceFile: ts.SourceFile): Map<string, CallableNode> {
  const callables = new Map<string, CallableNode>();

  for (const statement of sourceFile.statements) {
    if (ts.isFunctionDeclaration(statement) && statement.name !== undefined) {
      callables.set(statement.name.text, statement);
    } else if (ts.isVariableStatement(statement)) {
      for (const declaration of statement.declarationList.declarations) {
        if (ts.isIdentifier(declaration.name) && isCallableExpression(declaration.initializer)) {
          callables.set(declaration.name.text, declaration.initializer);
        }
      }
    } else if (ts.isClassDeclaration(statement)) {
      const className = statement.name?.text;

      if (className === undefined) {
        continue;
      }

      for (const member of statement.members) {
        if (ts.isMethodDeclaration(member) && member.name !== undefined && propertyName(member.name) !== undefined) {
          callables.set(`${className}.${propertyName(member.name) as string}`, member);
        }
      }
    }
  }

  return callables;
}

function isPublicInstanceMethod(member: ts.ClassElement): member is ts.MethodDeclaration {
  if (!ts.isMethodDeclaration(member)) {
    return false;
  }

  if (hasModifier(member, ts.SyntaxKind.StaticKeyword) || hasModifier(member, ts.SyntaxKind.PrivateKeyword) || hasModifier(member, ts.SyntaxKind.ProtectedKeyword)) {
    return false;
  }

  return member.name !== undefined && !ts.isPrivateIdentifier(member.name);
}

function scanClass(state: ScanState, declaration: ts.ClassDeclaration): void {
  const className = declaration.name?.text ?? (hasModifier(declaration, ts.SyntaxKind.DefaultKeyword) ? 'default' : undefined);

  if (className === undefined) {
    report(state, 'WRAP_UNNAMEABLE_OPERATION', 'an exported class has no name');
    return;
  }

  let callable = 0;

  for (const member of declaration.members) {
    if (!isPublicInstanceMethod(member)) {
      continue;
    }

    const methodName = propertyName(member.name);

    if (methodName === undefined) {
      report(state, 'WRAP_UNSUPPORTED_DYNAMIC_EXPORT', `a method of class "${className}" has a computed name`);
      continue;
    }

    callable += 1;
    recordOperation(state, `${className}.${methodName}`, member);
  }

  if (callable === 0) {
    skip(state, className, 'WRAP_EMPTY_CLASS');
  }
}

function scanFunctionDeclaration(state: ScanState, declaration: ts.FunctionDeclaration): void {
  const name = exportName(declaration);

  if (name.startsWith('_') || isMarkedInternal(declaration)) {
    skip(state, name, 'WRAP_INTERNAL_SYMBOL');
    return;
  }

  recordOperation(state, name, declaration);
}

function scanVariableStatement(state: ScanState, statement: ts.VariableStatement): void {
  for (const declaration of statement.declarationList.declarations) {
    if (!ts.isIdentifier(declaration.name)) {
      report(state, 'WRAP_UNSUPPORTED_DYNAMIC_EXPORT', 'a destructured exported binding cannot be named statically');
      continue;
    }

    const name = declaration.name.text;

    if (name.startsWith('_') || isMarkedInternal(declaration)) {
      skip(state, name, 'WRAP_INTERNAL_SYMBOL');
      continue;
    }

    if (isCallableExpression(declaration.initializer)) {
      recordOperation(state, name, declaration.initializer);
    } else {
      skip(state, name, 'WRAP_NON_CALLABLE_SYMBOL', 'exported value is not callable');
    }
  }
}

function scanNamedExports(state: ScanState, declaration: ts.ExportDeclaration): void {
  const clause = declaration.exportClause;

  if (declaration.moduleSpecifier !== undefined) {
    const names = clause !== undefined && ts.isNamedExports(clause)
      ? clause.elements.map((specifier) => specifier.name.text)
      : ['*'];

    for (const name of names) {
      skip(state, name, 'WRAP_CROSS_UNIT_EXPORT');
    }

    return;
  }

  if (clause === undefined || !ts.isNamedExports(clause)) {
    return;
  }

  for (const specifier of clause.elements) {
    const exported = specifier.name.text;
    const local = specifier.propertyName?.text ?? exported;

    if (exported.startsWith('_') || isMarkedInternal(specifier)) {
      skip(state, exported, 'WRAP_INTERNAL_SYMBOL');
      continue;
    }

    const target = state.localCallables.get(local);

    if (target === undefined) {
      skip(state, exported, 'WRAP_NON_CALLABLE_SYMBOL', 'exported binding is not a local callable');
      continue;
    }

    recordOperation(state, exported, target);
  }
}

function scanExportAssignment(state: ScanState, expression: ts.Expression, commonjs: boolean): void {
  if (isCallableExpression(expression)) {
    recordOperation(state, 'default', expression);
    return;
  }

  if (ts.isIdentifier(expression)) {
    const target = state.localCallables.get(expression.text);

    if (target !== undefined) {
      recordOperation(state, 'default', target);
      return;
    }
  }

  if (commonjs) {
    report(state, 'WRAP_UNSUPPORTED_DYNAMIC_EXPORT', 'module.exports is assigned a value the scanner cannot enumerate');
  } else {
    skip(state, 'default', 'WRAP_NON_CALLABLE_SYMBOL', 'default export is not callable');
  }
}

function isExportsRoot(node: ts.Expression): boolean {
  return ts.isIdentifier(node) && node.text === 'exports';
}

function isModuleExports(node: ts.Expression): boolean {
  return ts.isPropertyAccessExpression(node)
    && ts.isIdentifier(node.expression)
    && node.expression.text === 'module'
    && node.name.text === 'exports';
}

function propertyOfExportTarget(node: ts.Expression): string | undefined {
  if (ts.isPropertyAccessExpression(node)) {
    const ownerIsExports = isExportsRoot(node.expression) || isModuleExports(node.expression);

    return ownerIsExports ? node.name.text : undefined;
  }

  return undefined;
}

function scanObjectLiteral(state: ScanState, objectLiteral: ts.ObjectLiteralExpression): void {
  for (const member of objectLiteral.properties) {
    if (ts.isSpreadAssignment(member)) {
      report(state, 'WRAP_UNSUPPORTED_DYNAMIC_EXPORT', 'a spread in module.exports cannot be enumerated statically');
      continue;
    }

    if (ts.isMethodDeclaration(member)) {
      const name = member.name === undefined ? undefined : propertyName(member.name);

      if (name === undefined) {
        report(state, 'WRAP_UNSUPPORTED_DYNAMIC_EXPORT', 'a method with a computed name in module.exports cannot be named');
        continue;
      }

      recordOperation(state, name, member);
      continue;
    }

    if (ts.isPropertyAssignment(member)) {
      const name = propertyName(member.name);

      if (name === undefined) {
        report(state, 'WRAP_UNSUPPORTED_DYNAMIC_EXPORT', 'a computed key in module.exports cannot be named');
        continue;
      }

      if (isCallableExpression(member.initializer)) {
        recordOperation(state, name, member.initializer);
      } else {
        skip(state, name, 'WRAP_NON_CALLABLE_SYMBOL', 'exported value is not callable');
      }

      continue;
    }

    if (ts.isShorthandPropertyAssignment(member)) {
      const target = state.localCallables.get(member.name.text);

      if (target === undefined) {
        skip(state, member.name.text, 'WRAP_NON_CALLABLE_SYMBOL', 'exported binding is not a local callable');
      } else {
        recordOperation(state, member.name.text, target);
      }
    }
  }
}

function scanCommonJsAssignment(state: ScanState, statement: ts.ExpressionStatement): void {
  if (!ts.isBinaryExpression(statement.expression) || statement.expression.operatorToken.kind !== ts.SyntaxKind.EqualsToken) {
    if (ts.isCallExpression(statement.expression) && ts.isPropertyAccessExpression(statement.expression.expression) && statement.expression.expression.name.text === 'assign') {
      report(state, 'WRAP_UNSUPPORTED_DYNAMIC_EXPORT', 'Object.assign into exports cannot be enumerated statically');
    }

    return;
  }

  const target = statement.expression.left;
  const value = statement.expression.right;

  if (ts.isElementAccessExpression(target)) {
    report(state, 'WRAP_UNSUPPORTED_DYNAMIC_EXPORT', 'a computed export key cannot be named statically');
    return;
  }

  if (isModuleExports(target)) {
    if (ts.isObjectLiteralExpression(value)) {
      scanObjectLiteral(state, value);
    } else {
      scanExportAssignment(state, value, true);
    }

    return;
  }

  const property = propertyOfExportTarget(target);

  if (property === undefined) {
    return;
  }

  if (isCallableExpression(value)) {
    recordOperation(state, property, value);
    return;
  }

  if (ts.isIdentifier(value)) {
    const local = state.localCallables.get(value.text);

    if (local !== undefined) {
      recordOperation(state, property, local);
      return;
    }
  }

  skip(state, property, 'WRAP_NON_CALLABLE_SYMBOL', 'exported value is not callable');
}

/**
 * Groups overload declarations that share a name. The implementation wins; a
 * group with no implementation is representable only when every declaration
 * agrees on arity. Returns every name the groups handled so the main pass does
 * not record them again.
 */
function resolveOverloadGroups(state: ScanState): Set<string> {
  const declarations = state.sourceFile.statements.filter(
    (statement): statement is ts.FunctionDeclaration => ts.isFunctionDeclaration(statement) && statement.name !== undefined,
  );
  const byName = new Map<string, ts.FunctionDeclaration[]>();

  for (const declaration of declarations) {
    const name = exportName(declaration);
    const group = byName.get(name);

    if (group === undefined) {
      byName.set(name, [declaration]);
    } else {
      group.push(declaration);
    }
  }

  const handled = new Set<string>();

  for (const [name, group] of byName) {
    if (group.length < 2) {
      continue;
    }

    handled.add(name);

    if (name.startsWith('_') || isMarkedInternal(group[0])) {
      skip(state, name, 'WRAP_INTERNAL_SYMBOL');
      continue;
    }

    const implementation = group.find((node) => node.body !== undefined);
    const chosen = implementation ?? group[0];

    if (implementation === undefined && new Set(group.map((node) => node.parameters.length)).size > 1) {
      skip(state, name, 'WRAP_OVERLOAD_UNREPRESENTABLE', 'overloads disagree on arity and have no implementation');
      report(state, 'WRAP_OVERLOAD_UNREPRESENTABLE', `"${name}" has overloads with different arities and no implementation`);
      continue;
    }

    state.operations.set(name, signatureFor(state, name, chosen));
  }

  return handled;
}

/** Parses one unit into its normalized interface representation. */
export function scanUnit(source: UnitSource): NormalizedInterfaceRepresentation {
  const mirrored = mirrorPath(source.path);
  const normalizedPath = mirrored.sourcePath;
  const sourceFile = ts.createSourceFile(normalizedPath, source.text, ts.ScriptTarget.Latest, true, SCRIPT_KIND[extensionOf(normalizedPath)] ?? ts.ScriptKind.TS);
  const parseDiagnostics = (sourceFile as SourceFileWithDiagnostics).parseDiagnostics ?? [];

  if (parseDiagnostics.length > 0) {
    const first = parseDiagnostics[0];
    const message = ts.flattenDiagnosticMessageText(first.messageText, ' ');

    return {
      unitId: normalizedPath,
      path: normalizedPath,
      formatFamily: source.formatFamily,
      operations: [],
      skipped: [],
      parseStatus: 'unparseable',
      diagnostics: [{ code: 'WRAP_INVALID_SYNTAX', message, paths: [normalizedPath] }],
      generation: generation(),
    };
  }

  const state: ScanState = {
    sourceFile,
    path: normalizedPath,
    formatFamily: source.formatFamily,
    context: buildLocalContext(sourceFile),
    operations: new Map(),
    skipped: [],
    diagnostics: [],
    localCallables: collectLocalCallables(sourceFile),
  };

  const overloaded = resolveOverloadGroups(state);

  for (const statement of sourceFile.statements) {
    if (ts.isFunctionDeclaration(statement) && statement.name !== undefined) {
      if (!hasModifier(statement, ts.SyntaxKind.ExportKeyword) && !hasModifier(statement, ts.SyntaxKind.DefaultKeyword)) {
        continue;
      }

      // Overload groups were resolved up front; the implementation and signatures are not scanned again.
      if (overloaded.has(exportName(statement))) {
        continue;
      }

      scanFunctionDeclaration(state, statement);
    } else if (ts.isVariableStatement(statement) && hasModifier(statement, ts.SyntaxKind.ExportKeyword)) {
      scanVariableStatement(state, statement);
    } else if (ts.isClassDeclaration(statement) && (hasModifier(statement, ts.SyntaxKind.ExportKeyword) || hasModifier(statement, ts.SyntaxKind.DefaultKeyword))) {
      scanClass(state, statement);
    } else if (ts.isExportDeclaration(statement)) {
      if (statement.exportClause !== undefined && ts.isNamespaceExport(statement.exportClause)) {
        skip(state, statement.exportClause.name.text, 'WRAP_CROSS_UNIT_EXPORT');
        continue;
      }

      if (statement.exportClause === undefined) {
        skip(state, '*', 'WRAP_CROSS_UNIT_EXPORT');
        continue;
      }

      scanNamedExports(state, statement);
    } else if (ts.isExportAssignment(statement)) {
      scanExportAssignment(state, statement.expression, false);
    } else if (ts.isExpressionStatement(statement)) {
      scanCommonJsAssignment(state, statement);
    }
  }

  return {
    unitId: normalizedPath,
    path: normalizedPath,
    formatFamily: source.formatFamily,
    operations: [...state.operations.values()].sort((left, right) => (left.name < right.name ? -1 : left.name > right.name ? 1 : 0)),
    skipped: [...state.skipped].sort((left, right) => (left.name < right.name ? -1 : left.name > right.name ? 1 : 0)),
    parseStatus: 'parsed',
    diagnostics: state.diagnostics,
    generation: generation(),
  };
}

function buildLocalContext(sourceFile: ts.SourceFile): SchemaContext {
  const declarations = new Map<string, LocalDeclaration>();

  for (const statement of sourceFile.statements) {
    if (ts.isInterfaceDeclaration(statement)) {
      declarations.set(statement.name.text, { kind: 'interface', members: statement.members });
    } else if (ts.isTypeAliasDeclaration(statement)) {
      declarations.set(statement.name.text, { kind: 'alias', type: statement.type });
    }
  }

  const cache = new Map<string, JsonSchema>();
  const resolving = new Set<string>();

  const context: SchemaContext = {
    resolveLocal: (name: string): JsonSchema | undefined => {
      const cached = cache.get(name);

      if (cached !== undefined) {
        return cached;
      }

      if (resolving.has(name)) {
        return undefined;
      }

      const declaration = declarations.get(name);

      if (declaration === undefined) {
        return undefined;
      }

      resolving.add(name);

      const schema = declaration.kind === 'interface'
        ? schemaForMembers(declaration.members, context)
        : schemaForNode(declaration.type, context);

      resolving.delete(name);

      if (schema !== undefined) {
        cache.set(name, schema);
      }

      return schema;
    },
  };

  return context;
}
