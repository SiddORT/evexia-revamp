// Scoped offline code generation. Does not execute application code or checks.
// Run after direct Orval staging with finished-generation.config.ts.
import fs from 'node:fs';
import path from 'node:path';
import ts from 'typescript';
import { execFileSync } from 'node:child_process';
import { hoistLiteralConstants, preservePricingUuidKeys } from './hoist-generated-zod-constants.mjs';
const root = process.cwd();
const boxLabels = process.argv.includes('--box-labels');
const stage = path.join(root, boxLabels ? 'generated-artifacts/box-label-codegen' : 'generated-artifacts/finished-codegen');
const operations = boxLabels
  ? /Immunotherapy(?:Box|Bottle)Label|RequestedImmunotherapy(?:Box|Bottle)Labels|UploadImmunotherapyPrescription/i
  : /FinishedInventory|FinishedDisposal|ReturnedImmunotherapy|NearExpiry/i;
const types = boxLabels
  ? /^(BoxLabel|Immunotherapy(?:Box|Bottle)Label|RetryImmunotherapy(?:Box|Bottle)Label|PrepareRequestedImmunotherapy(?:Box|Bottle)Label|OpenImmunotherapy(?:Box|Bottle)Label|UploadImmunotherapyPrescription)/
  : /^(Finished|ImmFinished|ImmBatchReviewFinished|ImmRecordFinished|ListFinished|GetFinished|ReviewFinished|CommitFinished|MatchReturned|ReviewNearExpiry|FlushNearExpiry|ListInventoryExpiry|RefreshInventoryExpiry)/;
const modified = new Set(boxLabels ? [] : ['ImmInput', 'ImmWrite', 'ImmRecord', 'ImmBatchReview', 'InventoryExpiryRow', 'InventoryExpiryRowSourceKind', 'InventoryExpiryRowCostTargetKind']);
function nodes(source) {
  const file = ts.createSourceFile('generated.ts', source, ts.ScriptTarget.Latest, true);
  return file.statements.map((node) => {
    const name = ts.isVariableStatement(node) ? node.declarationList.declarations[0]?.name?.getText(file) : node.name?.getText(file);
    const kind = ts.isVariableStatement(node) ? 'value' : ts.isTypeAliasDeclaration(node) || ts.isInterfaceDeclaration(node) ? 'type' : 'function';
    return { node, name, key: `${kind}:${name}`, start: node.getFullStart(), end: node.end, text: node.getText(file) };
  });
}
function merge(from, to, select, imports = false) {
  const fresh = fs.readFileSync(from, 'utf8');
  const prior = process.argv.includes('--baseline-head')
    ? execFileSync('git', ['show', `HEAD:${path.relative(root, to)}`], { encoding: 'utf8', maxBuffer: 16 * 1024 * 1024 })
    : fs.readFileSync(to, 'utf8');
  const existing = nodes(prior), incoming = nodes(fresh).filter((n) => n.name && select(n));
  const known = new Map(existing.map((n) => [n.key, n]));
  const edits = [], additions = [], scopedConstants = [];
  const scopedZod = boxLabels && to === path.join(root, 'lib/api-zod/src/generated/api.ts');
  for (const item of incoming) {
    const old = known.get(item.key);
    const init = ts.isVariableStatement(item.node) ? item.node.declarationList.declarations[0]?.initializer : undefined;
    const literal = init && (ts.isNumericLiteral(init) || ts.isStringLiteral(init)
      || ts.isNoSubstitutionTemplateLiteral(init) || init.kind === ts.SyntaxKind.TrueKeyword
      || init.kind === ts.SyntaxKind.FalseKeyword
      || (ts.isNewExpression(init) && init.expression.getText() === 'RegExp')
      || (ts.isPrefixUnaryExpression(init) && ts.isNumericLiteral(init.operand)));
    if (scopedZod && literal) {
      scopedConstants.push(item.text);
      if (old) edits.push({ start: old.start, end: old.end, text: '' });
      continue;
    }
    if (old) edits.push({ start: old.start, end: old.end, text: `\n\n${item.text}` });
    else additions.push(item.text);
  }
  let output = prior;
  for (const edit of edits.sort((a, b) => b.start - a.start)) output = output.slice(0, edit.start) + edit.text + output.slice(edit.end);
  if (imports) {
    const identifiers = new Set();
    const walk = (n) => { if (ts.isIdentifier(n)) identifiers.add(n.text); ts.forEachChild(n, walk); };
    for (const item of incoming) walk(item.node);
    const imported = new Set();
    for (const item of existing) if (ts.isImportDeclaration(item.node)) {
      for (const el of item.node.importClause?.namedBindings?.elements || []) imported.add(el.name.text);
    }
    const needed = [];
    for (const item of nodes(fresh)) if (ts.isImportDeclaration(item.node) && item.node.moduleSpecifier.text === './api.schemas') {
      for (const el of item.node.importClause?.namedBindings?.elements || []) {
        if (identifiers.has(el.name.text) && !imported.has(el.name.text)) needed.push(el.name.text);
      }
    }
    if (needed.length) output = `import type { ${needed.join(', ')} } from "./api.schemas";\n${output}`;
  }
  if (scopedConstants.length) {
    const lastImport = nodes(output).filter((n) => ts.isImportDeclaration(n.node)).at(-1)?.end ?? 0;
    output = output.slice(0, lastImport) + '\n\n' + scopedConstants.join('\n') + output.slice(lastImport);
  }
  const merged = output + (additions.length ? `\n\n${additions.join('\n\n')}\n` : '');
  // Appended defaults must precede schemas that already exist in the target.
  fs.writeFileSync(to, to === path.join(root, 'lib/api-zod/src/generated/api.ts')
    ? scopedZod ? merged : preservePricingUuidKeys(hoistLiteralConstants(merged)) : merged);
}
merge(`${stage}/react/api.ts`, `${root}/lib/api-client-react/src/generated/api.ts`, (n) => operations.test(n.name), true);
const schemaSelect = (n) => modified.has(n.name) || types.test(n.name);
merge(`${stage}/react/api.schemas.ts`, `${root}/lib/api-client-react/src/generated/api.schemas.ts`, schemaSelect);
merge(`${stage}/zod/api.ts`, `${root}/lib/api-zod/src/generated/api.ts`, (n) =>
  operations.test(n.name) || (!boxLabels && (/finishedSelections|finishedUses|finishedVersion/i.test(n.name + n.text)
  || /^(ListInventoryExpiry|RefreshInventoryExpiry|ReviewExpiryDisposal|DisposeExpiredInventory|ReconcileExpiryRequest|listInventoryExpiry|refreshInventoryExpiry|reviewExpiryDisposal|disposeExpiredInventory|reconcileExpiryRequest)/.test(n.name))));
for (const file of fs.readdirSync(`${stage}/zod/types`)) {
  if (!file.endsWith('.ts') || file === 'index.ts') continue;
  const source = fs.readFileSync(`${stage}/zod/types/${file}`, 'utf8');
  if (nodes(source).some((n) => n.name && schemaSelect(n))) fs.writeFileSync(`${root}/lib/api-zod/src/generated/types/${file}`, source);
}
console.log(boxLabels ? 'Merged only retained-label and prescription-context contracts.' : 'Merged only finished inventory contracts and directly affected generated declarations.');
