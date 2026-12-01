// Offline additive generation: preserve reviewed unrelated contracts/refinements.
// Run after Orval and constant hoisting. No checks, services or database access.
import fs from 'node:fs';
import { execFileSync } from 'node:child_process';
import ts from 'typescript';

const baseline = process.argv[2];
if (!baseline) throw new Error('Supply the pre-generation revision.');
const roots = ['lib/api-client-react/src/generated/', 'lib/api-zod/src/generated/'];
const git = (...args) => execFileSync('git', args, { encoding: 'utf8', maxBuffer: 30 * 1024 * 1024 });
const paths = git('ls-tree', '-r', '--name-only', baseline, '--', ...roots).trim().split('\n').filter(Boolean);
const financialName = (name = '') => /^ImmFinancial/.test(name) || /financialBreakdown/i.test(name);
const nameOf = (node) => node.name?.text || node.declarationList?.declarations[0]?.name?.text;
const keyOf = (node) => `${node.kind}:${nameOf(node)}`;
const parse = (source) => ts.createSourceFile('generated.ts', source, ts.ScriptTarget.Latest, true);
function financialProperties(node) {
  const result = [];
  function visit(child) {
    if (ts.isInterfaceDeclaration(child)) {
      const field = child.members.find((member) => member.name?.text === 'financialBreakdown');
      if (field) result.push({ field, insertion: child.members[0].getStart() });
      return;
    }
    if (ts.isObjectLiteralExpression(child)) {
      const names = child.properties.map((p) => p.name?.text);
      const field = child.properties.find((p) => p.name?.text === 'financialBreakdown');
      if (names.includes('patientId') && names.includes('doctorId') && names.includes('groups')
          && (names.includes('totalMinor') || names.includes('idempotencyKey'))) {
        result.push({ field, insertion: child.properties[0].getStart() });
      }
    }
    ts.forEachChild(child, visit);
  }
  visit(node);
  return result;
}

for (const path of paths) {
  const oldSource = git('show', `${baseline}:${path}`);
  if (!fs.existsSync(path)) { fs.writeFileSync(path, oldSource); continue; }
  const newSource = fs.readFileSync(path, 'utf8');
  const oldTree = parse(oldSource), newTree = parse(newSource);
  const newer = new Map(newTree.statements.map((s) => [keyOf(s), s]));
  const oldKeys = new Set(oldTree.statements.map(keyOf));
  const edits = [], additions = [];
  for (const old of oldTree.statements) {
    const next = newer.get(keyOf(old));
    if (!next) continue;
    const newProperties = financialProperties(next).filter((p) => p.field);
    if (!newProperties.length) continue;
    let oldProperties;
    if (ts.isInterfaceDeclaration(old)) {
      oldProperties = [{ insertion: old.members[0].getFullStart(), field: null }];
    } else {
      oldProperties = financialProperties(old);
    }
    if (oldProperties.length !== newProperties.length) {
      throw new Error(`Cannot safely align financial fields in ${path}: ${nameOf(old)}`);
    }
    oldProperties.forEach((p, index) => {
      const field = newProperties[index].field;
      edits.push({ start: p.insertion, end: p.insertion,
        text: ts.isInterfaceDeclaration(old)
          ? '\n  ' + newSource.slice(field.getStart(), field.end)
          : newSource.slice(field.getStart(), field.end) + ',\n  ' });
    });
  }
  for (const statement of newTree.statements) {
    if (financialName(nameOf(statement)) && !oldKeys.has(keyOf(statement))) {
      additions.push(newSource.slice(statement.getStart(), statement.end));
    }
  }
  const oldImports = new Set(oldTree.statements.flatMap((s) =>
    ts.isImportDeclaration(s) && ts.isNamedImports(s.importClause?.namedBindings ?? {})
      ? s.importClause.namedBindings.elements.map((e) => e.name.text) : []));
  for (const s of newTree.statements) {
    if (!ts.isImportDeclaration(s) || !s.importClause?.namedBindings
        || !ts.isNamedImports(s.importClause.namedBindings)) continue;
    const names = s.importClause.namedBindings.elements.filter((e) =>
      !oldImports.has(e.name.text) && /^ImmFinancial/.test(e.name.text));
    if (names.length) additions.unshift(`import ${s.importClause.isTypeOnly ? 'type ' : ''}{ ${names.map((e) => e.getText()).join(', ')} } from ${s.moduleSpecifier.getText()};`);
  }
  if (additions.length) {
    const first = oldTree.statements.find((s) => !ts.isImportDeclaration(s));
    edits.push({ start: first.getStart(), end: first.getStart(), text: additions.join('\n\n') + '\n\n' });
  }
  let result = oldSource;
  for (const edit of edits.sort((a, b) => b.start - a.start)) {
    result = result.slice(0, edit.start) + edit.text + result.slice(edit.end);
  }
  fs.writeFileSync(path, result);
}
for (const path of git('ls-files', '--others', '--exclude-standard', '--', ...roots).trim().split('\n').filter(Boolean)) {
  if (!parse(fs.readFileSync(path, 'utf8')).statements.some((s) => financialName(nameOf(s)))) fs.unlinkSync(path);
}
