/**
 * Reconcile only changed import result/review declarations from offline Orval
 * output. Retain every unrelated curated client and validator byte-for-byte.
 * This is source generation, never application startup or validation.
 *
 * pnpm --dir lib/api-spec exec orval --config master-import.orval.config.ts
 * node scripts/generate-master-import-results.mjs
 */
import fs from 'node:fs';
import path from 'node:path';
import ts from 'typescript';
import { execFileSync } from 'node:child_process';

const freshRoot = 'generated-artifacts/master-import-codegen';
const resultNames = new Set(['Zone', 'Location', 'Courier', 'ProductCategory', 'Headquarter',
  'Designation', 'Language', 'MR', 'Doctor', 'Patient', 'Vendor', 'Allergen', 'Product',
  'SalesTarget', 'OpeningBalance'].map(name => `${name}ImportResult`));
resultNames.add('PricingTransferResult');
resultNames.add('ProductImportReview');
const shared = new Set(['ImportSkippedCount', 'ImportSkippedRows', 'SkippedImportRow']);
const parse = text => ts.createSourceFile('generated.ts', text, ts.ScriptTarget.Latest, true);
const name = node => node.name?.text ||
  (ts.isVariableStatement(node) ? node.declarationList.declarations[0]?.name?.text : '');
function declarations(text) {
  return parse(text).statements.map(node => ({
    key: `${node.kind}:${name(node)}`, name: name(node), node,
    start: node.getFullStart(), end: node.end, text: text.slice(node.getFullStart(), node.end),
  }));
}
function merge(target, source, selected, includeDependencies = false) {
  // Generated targets were clean before this change. Reconcile against their
  // committed baseline so repeated generation never accumulates stale output.
  const old = execFileSync('git', ['show', `HEAD:${target}`],
    { encoding: 'utf8', maxBuffer: 40 * 1024 * 1024 });
  const fresh = fs.readFileSync(source, 'utf8');
  const incoming = declarations(fresh), byName = new Map(incoming.filter(n => n.name).map(n => [n.name, n]));
  const chosen = new Map(incoming.filter(selected).map(n => [n.key, n]));
  if (includeDependencies) {
    const visit = node => {
      if (ts.isIdentifier(node)) {
        const dependency = byName.get(node.text);
        if (dependency && !chosen.has(dependency.key)) {
          chosen.set(dependency.key, dependency);
          ts.forEachChild(dependency.node, visit);
        }
      }
      ts.forEachChild(node, visit);
    };
    for (const declaration of [...chosen.values()]) ts.forEachChild(declaration.node, visit);
  }
  const edits = [];
  for (const node of declarations(old)) {
    const replacement = chosen.get(node.key);
    if (replacement) {
      edits.push({ ...node, text: replacement.text });
      chosen.delete(node.key);
    }
  }
  let output = old;
  for (const edit of edits.sort((a, b) => b.start - a.start)) {
    output = output.slice(0, edit.start) + edit.text + output.slice(edit.end);
  }
  // New constants precede responses, avoiding initialization-order changes.
  const constants = [...chosen.values()].filter(n => ts.isVariableStatement(n.node) &&
    !ts.isCallExpression(n.node.declarationList.declarations[0].initializer));
  const types = [...chosen.values()].filter(n => !constants.includes(n));
  output = constants.map(n => n.text).join('\n') + '\n' + output + '\n' + types.map(n => n.text).join('\n');
  fs.writeFileSync(target, output);
}
for (const target of ['lib/api-client-react/src/generated/api.schemas.ts',
  'lib/api-client-react/src/pricing-transfer-generated/transfer.schemas.ts']) {
  const pricingOnly = target.includes('pricing-transfer');
  merge(target, path.join(freshRoot, 'api.schemas.ts'),
    n => shared.has(n.name) || (pricingOnly ? n.name === 'PricingTransferResult' :
      n.name !== 'PricingTransferResult' && resultNames.has(n.name)));
}
for (const target of ['lib/api-zod/src/generated/api.ts', 'lib/api-zod/src/pricing-transfer-generated/transfer.ts']) {
  const pricingOnly = target.includes('pricing-transfer');
  merge(target, path.join(freshRoot, 'zod/api.ts'),
    n => /Response$/.test(n.name) && /skippedRows|eligibleProducts/.test(n.text) &&
      (pricingOnly ? /PricingRulesImport/.test(n.name) : !/PricingRulesImport/.test(n.name)), true);
}
const types = path.join(freshRoot, 'zod/types');
for (const file of fs.readdirSync(types)) {
  const content = fs.readFileSync(path.join(types, file), 'utf8');
  if (declarations(content).some(n => n.name !== 'PricingTransferResult' &&
      (resultNames.has(n.name) || shared.has(n.name)))) {
    fs.writeFileSync(path.join('lib/api-zod/src/generated/types', file), content);
  }
}
