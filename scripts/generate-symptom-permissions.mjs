// Narrow offline catalogue synchronization; no checks or application startup.
import fs from 'node:fs';
import ts from 'typescript';

const contract = JSON.parse(fs.readFileSync('lib/api-spec/openapi.yaml', 'utf8'));
const values = contract.components.schemas.RolePermissions.properties.permissions.items.enum;
const read = (file) => ({ file, source: fs.readFileSync(file, 'utf8') });
const apply = ({file, source}, edits) => {
  for (const e of edits.sort((a, b) => b.start - a.start)) source = source.slice(0, e.start) + e.text + source.slice(e.end);
  fs.writeFileSync(file, source);
};
const client = read('lib/api-client-react/src/generated/api.schemas.ts');
const tree = ts.createSourceFile(client.file, client.source, ts.ScriptTarget.Latest, true);
const names = ['RolePermissionsPermissionsItem', 'RoleResponsePermissionsItem'];
const edits = [];
for (const node of tree.statements) {
  if (ts.isVariableStatement(node) && names.includes(node.declarationList.declarations[0].name.getText(tree))) {
    const init = node.declarationList.declarations[0].initializer;
    const object = ts.isAsExpression(init) ? init.expression : init;
    const known = object.properties.map(p => p.initializer?.text);
    const missing = values.filter(v => !known.includes(v));
    if (missing.some(v => !v.startsWith('symptom.'))) throw new Error('Unexpected unrelated catalogue drift');
    if (missing.length) edits.push({start: object.end - 1, end: object.end - 1,
      text: missing.map(v => `  ${v.replaceAll('.', '')}: ${JSON.stringify(v)},`).join('\n') + '\n'});
  }
  if (ts.isInterfaceDeclaration(node) && ['RolePermissions', 'RoleResponse'].includes(node.name.text)) {
    const before = client.source.slice(node.getFullStart(), node.end);
    edits.push({start: node.getFullStart(), end: node.end,
      text: before.replace(/@maxItems \d+/g, `@maxItems ${values.length}`)});
  }
}
apply(client, edits);
const zod = read('lib/api-zod/src/generated/api.ts');
const ztree = ts.createSourceFile(zod.file, zod.source, ts.ScriptTarget.Latest, true);
const zedits = [];
function visit(node) {
  if (ts.isCallExpression(node) && node.expression.getText(ztree) === 'zod.enum') {
    const array = node.arguments[0];
    if (array && ts.isArrayLiteralExpression(array) && array.elements.some(v => ts.isStringLiteral(v) && v.text === 'zone.add')) {
      const known = array.elements.map(v => v.text);
      const missing = values.filter(v => !known.includes(v));
      if (missing.some(v => !v.startsWith('symptom.'))) throw new Error('Unexpected unrelated catalogue drift');
      const first = array.elements[0];
      const line = zod.source.slice(zod.source.lastIndexOf('\n', first.getStart(ztree)) + 1, first.getStart(ztree));
      const indent = /^\s+$/.test(line) ? line : '        ';
      const closing = indent.slice(0, -2);
      zedits.push({start: array.getStart(ztree), end: array.end,
        text: '[\n' + [...known, ...missing].map(v => `${indent}${JSON.stringify(v)},`).join('\n') + '\n' + closing + ']'});
    }
  }
  if (ts.isVariableDeclaration(node) && /PermissionsMax$/.test(node.name.getText(ztree))
      && node.initializer && ts.isNumericLiteral(node.initializer)) {
    zedits.push({start: node.initializer.getStart(ztree), end: node.initializer.end, text: String(values.length)});
  }
  ts.forEachChild(node, visit);
}
visit(ztree);
apply(zod, zedits);
