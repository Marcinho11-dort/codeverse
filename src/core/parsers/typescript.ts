import ts from 'typescript';
import type { ImportRef, LanguageParser, ParseResult, SymbolInfo } from '../types';

function scriptKind(path: string): ts.ScriptKind {
  if (path.endsWith('.tsx')) return ts.ScriptKind.TSX;
  if (path.endsWith('.jsx')) return ts.ScriptKind.JSX;
  if (/\.(js|mjs|cjs)$/.test(path)) return ts.ScriptKind.JS;
  return ts.ScriptKind.TS;
}

function hasMod(node: ts.Node, kind: ts.SyntaxKind): boolean {
  const mods = ts.canHaveModifiers(node) ? ts.getModifiers(node) : undefined;
  return !!mods?.some((m) => m.kind === kind);
}

function countLoc(source: string): number {
  let n = 0;
  for (const line of source.split('\n')) if (line.trim().length) n++;
  return n;
}

/**
 * TypeScript / JavaScript parser backed by the real TypeScript compiler AST
 * (syntax only, no type checking), so JSX, decorators and modern syntax are handled.
 */
export function parseTypeScript(path: string, source: string): ParseResult {
  const sf = ts.createSourceFile(path, source, ts.ScriptTarget.Latest, true, scriptKind(path));
  const imports: ImportRef[] = [];
  const exports = new Set<string>();
  const symbols: SymbolInfo[] = [];
  const lineOf = (n: ts.Node) => sf.getLineAndCharacterOfPosition(n.getStart(sf)).line + 1;

  const addSymbol = (name: string, kind: SymbolInfo['kind'], node: ts.Node, exported: boolean, parent?: string) => {
    symbols.push({ name, kind, line: lineOf(node), exported, parent });
    if (exported) exports.add(name);
  };

  for (const stmt of sf.statements) {
    const exported = hasMod(stmt, ts.SyntaxKind.ExportKeyword);
    const isDefault = hasMod(stmt, ts.SyntaxKind.DefaultKeyword);

    if (ts.isImportDeclaration(stmt) && ts.isStringLiteral(stmt.moduleSpecifier)) {
      const names: string[] = [];
      const clause = stmt.importClause;
      if (clause?.name) names.push('default');
      if (clause?.namedBindings) {
        if (ts.isNamespaceImport(clause.namedBindings)) names.push('*');
        else for (const el of clause.namedBindings.elements) names.push((el.propertyName ?? el.name).text);
      }
      const typeOnly =
        !!clause?.isTypeOnly ||
        (!!clause && !clause.name && !!clause.namedBindings && ts.isNamedImports(clause.namedBindings) &&
          clause.namedBindings.elements.length > 0 && clause.namedBindings.elements.every((e) => e.isTypeOnly));
      imports.push({ source: stmt.moduleSpecifier.text, names, kind: 'static', typeOnly, line: lineOf(stmt) });
      continue;
    }

    if (ts.isImportEqualsDeclaration(stmt) && ts.isExternalModuleReference(stmt.moduleReference)) {
      const expr = stmt.moduleReference.expression;
      if (ts.isStringLiteral(expr)) imports.push({ source: expr.text, names: ['*'], kind: 'require', typeOnly: stmt.isTypeOnly, line: lineOf(stmt) });
      continue;
    }

    if (ts.isExportDeclaration(stmt)) {
      const names: string[] = [];
      if (stmt.exportClause && ts.isNamedExports(stmt.exportClause)) {
        for (const el of stmt.exportClause.elements) {
          exports.add(el.name.text);
          names.push((el.propertyName ?? el.name).text);
        }
      } else if (stmt.exportClause && ts.isNamespaceExport(stmt.exportClause)) {
        exports.add(stmt.exportClause.name.text);
        names.push('*');
      } else {
        names.push('*');
      }
      if (stmt.moduleSpecifier && ts.isStringLiteral(stmt.moduleSpecifier)) {
        imports.push({ source: stmt.moduleSpecifier.text, names, kind: 'reexport', typeOnly: stmt.isTypeOnly, line: lineOf(stmt) });
        if (!stmt.exportClause) exports.add(`* from ${stmt.moduleSpecifier.text}`);
      }
      continue;
    }

    if (ts.isExportAssignment(stmt)) {
      exports.add('default');
      continue;
    }

    if (ts.isFunctionDeclaration(stmt)) {
      const name = stmt.name?.text ?? 'default';
      addSymbol(name, 'function', stmt, exported);
      if (isDefault) exports.add('default');
      continue;
    }

    if (ts.isClassDeclaration(stmt)) {
      const name = stmt.name?.text ?? 'default';
      addSymbol(name, 'class', stmt, exported);
      if (isDefault) exports.add('default');
      for (const m of stmt.members) {
        if ((ts.isMethodDeclaration(m) || ts.isGetAccessor(m) || ts.isSetAccessor(m)) && m.name && (ts.isIdentifier(m.name) || ts.isPrivateIdentifier(m.name))) {
          symbols.push({ name: m.name.text, kind: 'method', line: lineOf(m), exported: false, parent: name });
        }
      }
      continue;
    }

    if (ts.isInterfaceDeclaration(stmt)) { addSymbol(stmt.name.text, 'interface', stmt, exported); continue; }
    if (ts.isTypeAliasDeclaration(stmt)) { addSymbol(stmt.name.text, 'type', stmt, exported); continue; }
    if (ts.isEnumDeclaration(stmt)) { addSymbol(stmt.name.text, 'enum', stmt, exported); continue; }

    if (ts.isVariableStatement(stmt)) {
      for (const decl of stmt.declarationList.declarations) {
        if (!ts.isIdentifier(decl.name)) continue;
        const init = decl.initializer;
        const isFn = !!init && (ts.isArrowFunction(init) || ts.isFunctionExpression(init) ||
          (ts.isCallExpression(init) && init.arguments.some((a) => ts.isArrowFunction(a) || ts.isFunctionExpression(a))));
        const isClass = !!init && ts.isClassExpression(init);
        addSymbol(decl.name.text, isClass ? 'class' : isFn ? 'function' : 'variable', decl, exported);
      }
      continue;
    }

    // CommonJS: module.exports = ... / exports.foo = ...
    if (ts.isExpressionStatement(stmt) && ts.isBinaryExpression(stmt.expression) &&
        stmt.expression.operatorToken.kind === ts.SyntaxKind.EqualsToken) {
      const left = stmt.expression.left.getText(sf);
      const m = /^(?:module\.)?exports\.(\w+)$/.exec(left);
      if (left === 'module.exports') exports.add('default');
      else if (m) exports.add(m[1]);
    }
  }

  // Deep walk: require() and dynamic import() anywhere in the file.
  const visit = (node: ts.Node) => {
    if (ts.isCallExpression(node) && node.arguments.length >= 1 && ts.isStringLiteralLike(node.arguments[0])) {
      const arg = (node.arguments[0] as ts.StringLiteralLike).text;
      if (node.expression.kind === ts.SyntaxKind.ImportKeyword) {
        imports.push({ source: arg, names: ['*'], kind: 'dynamic', typeOnly: false, line: lineOf(node) });
      } else if (ts.isIdentifier(node.expression) && node.expression.text === 'require') {
        imports.push({ source: arg, names: ['*'], kind: 'require', typeOnly: false, line: lineOf(node) });
      }
    }
    ts.forEachChild(node, visit);
  };
  visit(sf);

  const diags = ((sf as unknown as { parseDiagnostics?: ts.Diagnostic[] }).parseDiagnostics ?? []);
  const errors = diags.slice(0, 5).map((d) => {
    const line = d.start !== undefined ? sf.getLineAndCharacterOfPosition(d.start).line + 1 : 0;
    return `L${line}: ${ts.flattenDiagnosticMessageText(d.messageText, ' ')}`;
  });

  return { imports, exports: [...exports], symbols, loc: countLoc(source), errors };
}

export const typescriptParser: LanguageParser = {
  id: 'typescript-ast',
  langs: ['typescript', 'javascript'],
  extensions: ['ts', 'tsx', 'mts', 'cts', 'js', 'jsx', 'mjs', 'cjs'],
  parse: parseTypeScript,
};
