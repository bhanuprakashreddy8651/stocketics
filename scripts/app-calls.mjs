// Reads the app's source to list every database call it makes. Used by the tests.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';

export const root = fileURLToPath(new URL('../', import.meta.url));
export const parse = (file, text) => ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true, file.endsWith('x') ? ts.ScriptKind.TSX : ts.ScriptKind.TS);
const walk = (node, visit) => { visit(node); ts.forEachChild(node, child => walk(child, visit)); };

/** Every source file the running app can load, starting from src/main.tsx. */
export function appFiles() {
  const files = new Map(); const queue = [path.join(root, 'src/main.tsx')];
  while (queue.length) {
    const file = queue.pop(); if (files.has(file)) continue;
    const source = parse(file, fs.readFileSync(file, 'utf8')); files.set(file, source);
    walk(source, node => {
      const from = (ts.isImportDeclaration(node) || ts.isExportDeclaration(node)) ? node.moduleSpecifier
        : ts.isCallExpression(node) && node.expression.kind === ts.SyntaxKind.ImportKeyword ? node.arguments[0] : null;
      if (!from || !ts.isStringLiteral(from) || !from.text.startsWith('.')) return;
      const base = path.resolve(path.dirname(file), from.text);
      const found = [base, `${base}.ts`, `${base}.tsx`].find(f => /\.tsx?$/.test(f) && fs.existsSync(f));
      if (found) queue.push(found);
    });
  }
  return [...files.values()];
}

/** Finds the database calls in the given files. Names built at run time are listed in `dynamic`. */
export function databaseCalls(sources) {
  const constants = new Map(); const calls = []; const dynamic = [];
  for (const source of sources) walk(source, n => { if (ts.isVariableDeclaration(n) && ts.isIdentifier(n.name) && n.initializer && ts.isStringLiteral(n.initializer)) constants.set(n.name.text, n.initializer.text); });
  const texts = node => {
    if (!node) return null;
    if (ts.isStringLiteralLike(node)) return [node.text];
    if (ts.isIdentifier(node) && constants.has(node.text)) return [constants.get(node.text)];
    if (ts.isConditionalExpression(node)) { const a = texts(node.whenTrue), b = texts(node.whenFalse); return a && b ? [...a, ...b] : null; }
    return null;
  };
  const columns = text => text.split(',').map(c => c.trim()).filter(Boolean);
  // Columns named later in the same chain, such as .select('a,b').order('c').
  const chain = node => {
    const used = [];
    for (let at = node; ts.isPropertyAccessExpression(at.parent) && ts.isCallExpression(at.parent.parent); at = at.parent.parent) {
      const method = at.parent.name.text, first = texts(at.parent.parent.arguments[0]);
      if (['select', 'order', 'eq', 'neq', 'gte', 'lte', 'in', 'is'].includes(method) && first) used.push(...first.flatMap(columns));
    }
    return used;
  };
  for (const source of sources) walk(source, node => {
    if (!ts.isCallExpression(node)) return;
    const at = `${path.relative(root, source.fileName)}:${source.getLineAndCharacterOfPosition(node.getStart()).line + 1}`;
    const target = node.expression; const args = node.arguments;
    const plain = ts.isIdentifier(target) ? target.text : ''; const method = ts.isPropertyAccessExpression(target) ? target.name.text : '';
    if (plain === 'call' || method === 'rpc') {
      const names = texts(args[0]); if (!names) { dynamic.push(at); return; }
      let keys = [];
      if (args[1]) {
        if (!ts.isObjectLiteralExpression(args[1]) || args[1].properties.some(p => !p.name || ts.isComputedPropertyName(p.name))) { dynamic.push(at); return; }
        keys = args[1].properties.map(p => p.name.text);
      }
      for (const name of names) calls.push({ at, kind: 'function', name, keys, columns: chain(node) });
    } else if (plain === 'list' && texts(args[0])) {
      calls.push({ at, kind: 'function', name: texts(args[0])[0], keys: [], columns: args[1] ? texts(args[1]) : ['updated_at'] });
    } else if (plain === 'table' && texts(args[0])) {
      calls.push({ at, kind: 'table', name: texts(args[0])[0], columns: [...texts(args[1]), ...(args[2] ? columns(texts(args[2])[0]) : ['*'])] });
    } else if (method === 'from' && !/\.storage$/.test(target.expression.getText()) && !/^Array$/.test(target.expression.getText())) {
      const names = texts(args[0]); if (!names) { dynamic.push(at); return; }
      for (const name of names) calls.push({ at, kind: 'table', name, columns: chain(node) });
    }
  });
  return { calls, dynamic };
}
