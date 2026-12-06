// The analysis half of `bun run autoimports:check` (scripts/check-auto-imports.ts).
//
// Nitro and vitest inject auto-imports; plain bun and Playwright do not. A file that calls
// an auto-imported helper bare works in the Worker and in every unit test, then throws
// `ReferenceError` the first time a bun entry point loads it: #890 moved `utcDay` into core
// and the merge queue's fixture fill failed in layers/compute/server/power/ingest.ts.
//
// Scoped with the TypeScript parser, not a regex: a local, parameter or destructured name
// that shadows an auto-import (`count`, `filing`, `chunk`) is bound, an object key or
// property access is not a reference, and a name in a type position erases at runtime
// (`Provenance` is both a schema and a type). The parser cannot load in workerd, so the gate
// runs SELF_TEST before every scan instead of a vitest suite.

import ts from 'typescript'

export interface BareUse {
  name: string
  line: number
  column: number
}

export function parse(file: string, text: string): ts.SourceFile {
  return ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true)
}

/** Module specifiers this file loads at runtime: type-only imports and re-exports erase. */
export function runtimeSpecifiers(source: ts.SourceFile): string[] {
  const out: string[] = []
  const visit = (node: ts.Node) => {
    if (ts.isImportDeclaration(node) && ts.isStringLiteral(node.moduleSpecifier)) {
      const clause = node.importClause
      const typeOnly =
        clause &&
        (clause.isTypeOnly ||
          (!clause.name &&
            clause.namedBindings &&
            ts.isNamedImports(clause.namedBindings) &&
            clause.namedBindings.elements.length > 0 &&
            clause.namedBindings.elements.every((e) => e.isTypeOnly)))
      if (!typeOnly) out.push(node.moduleSpecifier.text)
    } else if (
      ts.isExportDeclaration(node) &&
      node.moduleSpecifier &&
      ts.isStringLiteral(node.moduleSpecifier) &&
      !node.isTypeOnly
    ) {
      out.push(node.moduleSpecifier.text)
    } else if (
      ts.isCallExpression(node) &&
      node.expression.kind === ts.SyntaxKind.ImportKeyword &&
      node.arguments[0] &&
      ts.isStringLiteralLike(node.arguments[0])
    ) {
      out.push(node.arguments[0].text)
    }
    ts.forEachChild(node, visit)
  }
  visit(source)
  return out
}

function bindingNames(name: ts.BindingName, into: Set<string>) {
  if (ts.isIdentifier(name)) into.add(name.text)
  else
    for (const element of name.elements) {
      if (!ts.isOmittedExpression(element)) bindingNames(element.name, into)
    }
}

function statementNames(statements: readonly ts.Statement[], into: Set<string>) {
  for (const s of statements) {
    if (ts.isVariableStatement(s)) {
      for (const d of s.declarationList.declarations) bindingNames(d.name, into)
    } else if (
      (ts.isFunctionDeclaration(s) ||
        ts.isClassDeclaration(s) ||
        ts.isEnumDeclaration(s) ||
        ts.isModuleDeclaration(s) ||
        ts.isImportEqualsDeclaration(s)) &&
      s.name &&
      ts.isIdentifier(s.name)
    ) {
      into.add(s.name.text)
    } else if (ts.isImportDeclaration(s) && s.importClause) {
      const { name, namedBindings } = s.importClause
      if (name) into.add(name.text)
      if (namedBindings && ts.isNamespaceImport(namedBindings)) into.add(namedBindings.name.text)
      if (namedBindings && ts.isNamedImports(namedBindings)) {
        for (const e of namedBindings.elements) into.add(e.name.text)
      }
    }
  }
}

const scopes = new WeakMap<ts.Node, Set<string> | null>()

/** The names a scope-forming node declares directly, or null when it forms no scope. */
function declaredIn(node: ts.Node): Set<string> | null {
  if (scopes.has(node)) return scopes.get(node)!
  let names: Set<string> | null = new Set()
  if (ts.isSourceFile(node) || ts.isBlock(node) || ts.isModuleBlock(node)) {
    statementNames(node.statements, names)
  } else if (ts.isCaseBlock(node)) {
    for (const clause of node.clauses) statementNames(clause.statements, names)
  } else if (ts.isFunctionLike(node)) {
    for (const p of node.parameters) bindingNames(p.name, names)
    if ((ts.isFunctionExpression(node) || ts.isFunctionDeclaration(node)) && node.name) {
      names.add(node.name.text)
    }
  } else if (ts.isForStatement(node) || ts.isForInStatement(node) || ts.isForOfStatement(node)) {
    const init = node.initializer
    if (init && ts.isVariableDeclarationList(init)) {
      for (const d of init.declarations) bindingNames(d.name, names)
    }
  } else if (ts.isCatchClause(node)) {
    if (node.variableDeclaration) bindingNames(node.variableDeclaration.name, names)
  } else if (ts.isClassLike(node)) {
    if (node.name) names.add(node.name.text)
  } else {
    names = null
  }
  scopes.set(node, names)
  return names
}

const DECLARATION_NAME = [
  ts.isVariableDeclaration,
  ts.isParameter,
  ts.isFunctionDeclaration,
  ts.isFunctionExpression,
  ts.isClassDeclaration,
  ts.isClassExpression,
  ts.isInterfaceDeclaration,
  ts.isTypeAliasDeclaration,
  ts.isEnumDeclaration,
  ts.isEnumMember,
  ts.isModuleDeclaration,
  ts.isTypeParameterDeclaration,
  ts.isImportClause,
  ts.isNamespaceImport,
  ts.isImportEqualsDeclaration,
  ts.isNamespaceExport,
  ts.isPropertyAssignment,
  ts.isPropertyDeclaration,
  ts.isPropertySignature,
  ts.isMethodDeclaration,
  ts.isMethodSignature,
  ts.isGetAccessorDeclaration,
  ts.isSetAccessorDeclaration,
  ts.isJsxAttribute,
] as const

/** True when this identifier reads a value at runtime, as opposed to naming, declaring or typing. */
function isValueRead(id: ts.Identifier): boolean {
  const p = id.parent
  if (ts.isPropertyAccessExpression(p) && p.name === id) return false
  if (ts.isQualifiedName(p) || ts.isMetaProperty(p) || ts.isImportSpecifier(p)) return false
  if (ts.isBindingElement(p) && (p.name === id || p.propertyName === id)) return false
  if (ts.isLabeledStatement(p) || ts.isBreakOrContinueStatement(p)) return false
  if (ts.isExportSpecifier(p)) {
    if (p.isTypeOnly || p.parent.parent.isTypeOnly || p.parent.parent.moduleSpecifier) return false
    if ((p.propertyName ?? p.name) !== id) return false
  }
  if (DECLARATION_NAME.some((is) => is(p)) && (p as ts.NamedDeclaration).name === id) return false

  for (let n: ts.Node = p; !ts.isSourceFile(n); n = n.parent) {
    // `class A extends B` reads B; `implements` and interface heritage erase.
    if (ts.isExpressionWithTypeArguments(n)) {
      const clause = n.parent
      return (
        ts.isHeritageClause(clause) &&
        clause.token === ts.SyntaxKind.ExtendsKeyword &&
        ts.isClassLike(clause.parent)
      )
    }
    if (ts.isTypeNode(n) || ts.isInterfaceDeclaration(n) || ts.isTypeAliasDeclaration(n)) {
      return false
    }
    if (
      ts.canHaveModifiers(n) &&
      ts.getModifiers(n)?.some((m) => m.kind === ts.SyntaxKind.DeclareKeyword)
    ) {
      return false
    }
  }
  return true
}

/** Reads of `names` that nothing in scope binds: each would be a ReferenceError outside Nuxt. */
export function bareUses(source: ts.SourceFile, names: ReadonlySet<string>): BareUse[] {
  const out: BareUse[] = []
  const visit = (node: ts.Node) => {
    if (ts.isIdentifier(node) && names.has(node.text) && isValueRead(node)) {
      let bound = false
      for (let n: ts.Node | undefined = node.parent; n && !bound; n = n.parent) {
        bound = declaredIn(n)?.has(node.text) ?? false
      }
      if (!bound) {
        const { line, character } = source.getLineAndCharacterOfPosition(node.getStart(source))
        out.push({ name: node.text, line: line + 1, column: character + 1 })
      }
    }
    ts.forEachChild(node, visit)
  }
  visit(source)
  return out
}

/** Each case: source, then the names bareUses must report (in order). */
const SELF_TEST: readonly [string, string[]][] = [
  ['export const day = utcDay(new Date())', ['utcDay']],
  ['import { utcDay } from "./dates"\nutcDay(1)', []],
  ['const xs = [1].map((count) => count + 1)', []],
  ['function f(filing: string) { return filing }', []],
  ['const { chunk } = lib\nchunk([], 2)', []],
  ['const o = { count: 1, chunk: 2 }\no.count', []],
  ['const o = { count }', ['count']],
  ['let p: Provenance\ntype T = typeof utcDay', []],
  ['const p = Provenance.parse(x)', ['Provenance']],
  ['class A extends Base implements Provenance {}', ['Base']],
  ['interface I extends Base {}\ndeclare const count: number', []],
  ['for (const chunk of xs) chunk\ntry {} catch (count) { count }', []],
  ['function g() { const count = 1 }\ncount()', ['count']],
  ['export { utcDay }\nexport { chunk } from "./x"', ['utcDay']],
  ['class C { count = 0; m() { return this.count + count } }', ['count']],
]
const SELF_TEST_NAMES = new Set(['utcDay', 'count', 'filing', 'chunk', 'Provenance', 'Base'])

export function runSelfTest(): string[] {
  const failures: string[] = []
  for (const [code, want] of SELF_TEST) {
    const got = bareUses(parse('self-test.ts', code), SELF_TEST_NAMES).map((u) => u.name)
    if (got.join() !== want.join()) {
      failures.push(`${JSON.stringify(code)}: want [${want.join(', ')}], got [${got.join(', ')}]`)
    }
  }
  return failures
}
