// Narrow offline contract generation. Never imports the app or executes checks.
// Retain every unrelated handwritten/generated constraint and declaration.
import fs from 'node:fs';
import ts from 'typescript';

const spec = JSON.parse(fs.readFileSync('lib/api-spec/openapi.yaml', 'utf8'));
const records = new Set(['ImmRecord', 'KitsRecord', 'SptRecord', 'LupinRecord']);
const schemas = spec.components.schemas;
const enumNames = new Set([...records].map(name => `${name}Status`));
enumNames.add('KitsRecordLedgerPaymentStatus');
enumNames.add('SettlementRecordPaymentStatus');
const upper = value => value[0].toUpperCase() + value.slice(1);
const lower = value => value[0].toLowerCase() + value.slice(1);
const queryNames = new Set();
for (const family of ['immunotherapy', 'kits', 'spt', 'lupin']) {
  for (const suffix of ['', '/export']) {
    const operation = spec.paths[`/v1/admin/${family}-orders${suffix}`].get;
    enumNames.add(`${upper(operation.operationId)}Status`);
    queryNames.add(`${upper(operation.operationId)}QueryParams`);
  }
}
function hasReference(value, targets, seen = new Set()) {
  if (!value || typeof value !== 'object') return false;
  const name = value.$ref?.split('#/components/schemas/')[1];
  if (name) {
    if (targets.has(name)) return true;
    if (seen.has(name)) return false;
    seen.add(name);
    if (hasReference(schemas[name], targets, seen)) return true;
  }
  return Object.values(value).some(child => hasReference(child, targets, seen));
}
const responseNames = new Set();
const targets = new Set([...records, 'SettlementRecord', 'FinishedCandidate']);
for (const path of Object.values(spec.paths)) for (const operation of Object.values(path)) {
  if (operation?.operationId && hasReference(operation.responses, targets)) {
    responseNames.add(`${upper(operation.operationId)}Response`);
  }
}
function parse(source) {
  return ts.createSourceFile('generated.ts', source, ts.ScriptTarget.Latest, true);
}
function edit(path, transform) {
  if (!fs.existsSync(path)) return;
  const source = fs.readFileSync(path, 'utf8');
  const tree = parse(source), changes = [];
  transform(tree, source, changes);
  let output = source;
  for (const { start, end, value } of changes.sort((a, b) => b.start - a.start)) {
    output = output.slice(0, start) + value + output.slice(end);
  }
  if (output !== source) fs.writeFileSync(path, output);
}
function typeUpdates(tree, source, changes) {
  for (const statement of tree.statements) {
    if (ts.isInterfaceDeclaration(statement)) {
      if (records.has(statement.name.text) && !statement.members.some(m => m.name?.getText(tree) === 'cancellation')) {
        changes.push({ start: statement.members.pos, end: statement.members.pos,
          value: '\n  cancellation?: { [key: string]: unknown } | null;' });
      }
      if (statement.name.text === 'FinishedCandidate') {
        const field = statement.members.find(m => m.name?.getText(tree) === 'returnedAt');
        if (field && !field.type.getText(tree).includes('null')) changes.push({
          start: field.type.getStart(tree), end: field.type.end, value: 'string | null' });
      }
    }
    if (!ts.isVariableStatement(statement)) continue;
    for (const declaration of statement.declarationList.declarations) {
      if (!enumNames.has(declaration.name.getText(tree))) continue;
      const object = declaration.initializer.expression;
      if (!ts.isObjectLiteralExpression(object) || object.properties.some(p => p.name?.getText(tree) === 'Cancelled')) continue;
      const last = object.properties.at(-1);
      changes.push({ start: last.end, end: last.end, value: ',\n  Cancelled: "Cancelled"' });
    }
  }
}
edit('lib/api-client-react/src/generated/api.schemas.ts', typeUpdates);
for (const name of [...records, ...enumNames, 'FinishedCandidate']) {
  edit(`lib/api-zod/src/generated/types/${lower(name)}.ts`, typeUpdates);
}
edit('lib/api-zod/src/generated/api.ts', (tree, source, changes) => {
  for (const statement of tree.statements) {
    if (!ts.isVariableStatement(statement)) continue;
    const name = statement.declarationList.declarations[0]?.name?.getText(tree);
    if (!responseNames.has(name) && !queryNames.has(name)) continue;
    const visit = node => {
      if (ts.isPropertyAssignment(node) && node.name
          && ['status', 'ledgerPaymentStatus', 'paymentStatus'].includes(node.name.text)) {
        const walk = child => {
          if (ts.isCallExpression(child) && child.expression.getText(tree) === 'zod.enum'
              && ts.isArrayLiteralExpression(child.arguments[0])) {
            const array = child.arguments[0], values = array.elements.map(e => e.text);
            const lifecycle = node.name.text === 'status' && values.includes('Shipped') && values.includes('Rejected');
            const financial = node.name.text !== 'status' && values.includes('Unavailable') && values.includes('Part paid');
            if ((lifecycle || financial) && !values.includes('Cancelled')) {
              const last = array.elements.at(-1);
              changes.push({ start: last.end, end: last.end, value: ', "Cancelled"' });
            }
          }
          ts.forEachChild(child, walk);
        };
        walk(node.initializer);
      }
      if (responseNames.has(name) && ts.isObjectLiteralExpression(node)) {
        const fields = new Set(node.properties.map(p => p.name && (ts.isStringLiteral(p.name) ? p.name.text : p.name.getText(tree))));
        if (['id', 'number', 'version', 'status'].every(f => fields.has(f))
            && !fields.has('transactions') && !fields.has('cancellation')) {
          const last = node.properties.at(-1);
          changes.push({ start: last.end, end: last.end,
            value: ',\n  "cancellation": zod.record(zod.string(), zod.unknown()).nullable().optional()' });
        }
        if (['unitId', 'returnedAt', 'expiryDate', 'notice'].every(f => fields.has(f))) {
          const field = node.properties.find(p => ts.isPropertyAssignment(p) && p.name.text === 'returnedAt');
          if (field && field.initializer.getText(tree) === 'zod.string()') changes.push({
            start: field.initializer.end, end: field.initializer.end, value: '.nullable()' });
        }
      }
      ts.forEachChild(node, visit);
    };
    visit(statement);
  }
});
