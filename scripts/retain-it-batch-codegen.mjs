// Offline generation only: retain unrelated reviewed declarations byte-for-byte.
import fs from 'node:fs';
import { execFileSync } from 'node:child_process';
import ts from 'typescript';

const baseline = process.argv[2];
if (!baseline) throw new Error('Supply the pre-generation source revision.');
const roots = ['lib/api-client-react/src/generated/', 'lib/api-zod/src/generated/'];
const git = (...args) => execFileSync('git', args, { encoding: 'utf8', maxBuffer: 30 * 1024 * 1024 });
const paths = git('ls-tree', '-r', '--name-only', baseline, '--', ...roots).trim().split('\n').filter(Boolean);
const relevant = (name) => /^(?:ImmBatch|[a-zA-Z]*ReviewImmunotherapyBatches|reviewImmunotherapyBatches|[a-zA-Z]*ApproveImmunotherapyOrder|approveImmunotherapyOrder)/.test(name || '');
function parse(source) {
  const tree = ts.createSourceFile('generated.ts', source, ts.ScriptTarget.Latest, true);
  return tree.statements.map((statement) => {
    const name = statement.name?.text || statement.declarationList?.declarations[0]?.name?.text;
    return { statement, name, key: `${statement.kind}:${name}`, start: statement.getStart(tree),
      end: statement.end, text: source.slice(statement.getStart(tree), statement.end) };
  });
}
for (const path of paths) {
  const previous = git('show', `${baseline}:${path}`);
  if (!fs.existsSync(path)) { fs.writeFileSync(path, previous); continue; }
  const oldStatements = parse(previous), newStatements = parse(fs.readFileSync(path, 'utf8'));
  const changed = newStatements.filter(({ name }) => relevant(name));
  const updates = new Map(changed.map(s => [s.key, s]));
  const edits = oldStatements.filter(s => updates.has(s.key)).map(s => ({ ...s, text: updates.get(s.key).text }));
  const oldKeys = new Set(oldStatements.map(s => s.key));
  const additions = changed.filter(s => !oldKeys.has(s.key)).map(s => s.text);
  const imports = new Set(oldStatements.flatMap(({ statement }) =>
    ts.isImportDeclaration(statement) && statement.importClause?.namedBindings
      && ts.isNamedImports(statement.importClause.namedBindings)
      ? statement.importClause.namedBindings.elements.map(e => e.name.text) : []));
  for (const { statement } of newStatements) {
    if (!ts.isImportDeclaration(statement) || !statement.importClause?.namedBindings
      || !ts.isNamedImports(statement.importClause.namedBindings)) continue;
    const names = statement.importClause.namedBindings.elements.filter(e => !imports.has(e.name.text))
      .filter(e => new RegExp(`\\b${e.name.text}\\b`).test([...additions, ...edits.map(x => x.text)].join('\n')));
    if (names.length) additions.unshift(`import ${statement.importClause.isTypeOnly ? 'type ' : ''}{ ${names.map(e => e.getText()).join(', ')} } from ${statement.moduleSpecifier.getText()};`);
  }
  if (additions.length) {
    const first = oldStatements.find(s => !ts.isImportDeclaration(s.statement));
    edits.push({ start: first.start, end: first.start, text: additions.join('\n\n') + '\n\n' });
  }
  let output = previous;
  for (const { start, end, text } of edits.sort((a, b) => b.start - a.start || b.end - a.end))
    output = output.slice(0, start) + text + output.slice(end);
  fs.writeFileSync(path, output);
}
// Orval creates extra schema files for older unrelated contracts. Keep only
// this scope's new types; historical tracked files were retained above.
for (const path of git('ls-files', '--others', '--exclude-standard', '--', ...roots).trim().split('\n').filter(Boolean)) {
  const declarations = parse(fs.readFileSync(path, 'utf8')).filter(s => s.name);
  if (!declarations.some(s => relevant(s.name))) fs.unlinkSync(path);
}
