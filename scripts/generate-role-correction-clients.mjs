/**
 * Scoped offline generation reconciliation.
 *
 * Run after Orval against the role-corrections scoped OpenAPI export. Preserve
 * existing unrelated generated source, including older hand-refined contracts.
 * This reads Git source, never imports the app, and runs no validation/service.
 */
import fs from 'node:fs';
import { execFileSync } from 'node:child_process';
import ts from 'typescript';

const root = 'lib';
const baseline = (file) => {
  try { return execFileSync('git', ['show', `HEAD:${file}`], { encoding: 'utf8', maxBuffer: 40 * 1024 * 1024, stdio: ['ignore', 'pipe', 'ignore'] }); }
  catch (error) {
    if (error.status === 128) return null;
    throw error;
  }
};
function name(node) {
  if (node.name) return node.name.text;
  if (ts.isVariableStatement(node)) return node.declarationList.declarations[0]?.name?.text;
  return '';
}
function parse(text) { return ts.createSourceFile('generated.ts', text, ts.ScriptTarget.Latest, true); }
function statements(text, predicate) {
  return parse(text).statements.filter((node) => predicate(name(node)))
    .map((node) => text.slice(node.getFullStart(), node.end)).join('\n');
}
function replacements(original, fresh, predicate) {
  const next = new Map(parse(fresh).statements.filter(node => predicate(name(node)))
    .map(node => [`${node.kind}:${name(node)}`, fresh.slice(node.getFullStart(), node.end)]));
  const changes = parse(original).statements.filter(node => predicate(name(node)))
    .flatMap(node => next.has(`${node.kind}:${name(node)}`)
      ? [{ start: node.getFullStart(), end: node.end, text: next.get(`${node.kind}:${name(node)}`) }] : []);
  return apply(original, changes);
}
function apply(text, edits) {
  for (const edit of edits.sort((a, b) => b.start - a.start)) {
    text = text.slice(0, edit.start) + edit.text + text.slice(edit.end);
  }
  return text;
}
const isStatus = value => /^(Spt(?:Input|Write|Record)|(?:List|Export)SptOrders)Status$/.test(value);
const isRoleEnum = value => /^Role(?:Permissions|Response)PermissionsItem$/.test(value);
const isParking = value => /saveKitsBusinessParking/i.test(value);
const isScopedOperation = value => isParking(value) || /authorizeReferenceDocumentPreview|getGSTReference/i.test(value);
function mergeOperations(old, fresh) {
  // A query hook has multiple overloads plus its implementation. Replace each
  // complete declaration group once, not every overload with the last one.
  const groups = new Map();
  for (const node of parse(fresh).statements.filter(node => isScopedOperation(name(node)))) {
    const key = `${node.kind}:${name(node)}`;
    groups.set(key, (groups.get(key) || '') + fresh.slice(node.getFullStart(), node.end) + '\n');
  }
  const seen = new Set(), edits = [];
  for (const node of parse(old).statements.filter(node => isScopedOperation(name(node)))) {
    const key = `${node.kind}:${name(node)}`;
    if (!groups.has(key)) continue;
    edits.push({ start: node.getFullStart(), end: node.end, text: seen.has(key) ? '' : groups.get(key) });
    seen.add(key);
  }
  return apply(old, edits) + '\n' + [...groups].filter(([key]) => !seen.has(key)).map(([, text]) => text).join('\n');
}
const schemasFile = `${root}/api-client-react/src/generated/api.schemas.ts`;
const freshSchemas = fs.readFileSync(schemasFile, 'utf8');
const roleNode = parse(freshSchemas).statements.find(node =>
  ts.isVariableStatement(node) && name(node) === 'RolePermissionsPermissionsItem');
const roleValues = roleNode.declarationList.declarations[0].initializer.expression.properties
  .map(property => property.initializer.text);
function recordFlags(text) {
  return text.replace(/(  adminEditable\?: boolean;\n)?(  mrEditable\?: boolean;)/g,
    (all, existing, field) => existing ? all : `  adminEditable?: boolean;\n${field}`);
}
let schemas = replacements(baseline(schemasFile), freshSchemas,
  value => isStatus(value) || isRoleEnum(value) || value === 'KitsParkingUpdate');
schemas = recordFlags(schemas);
if (!schemas.includes('  parkingEditable?: boolean;')) {
  schemas = schemas.replace(/(export interface KitsRecord \{)/, '$1\n  parkingEditable?: boolean;');
}
if (!parse(schemas).statements.some(node => name(node) === 'KitsParkingUpdate')) {
  schemas += '\n' + statements(freshSchemas, value => value === 'KitsParkingUpdate') + '\n';
}
if (!parse(schemas).statements.some(node => name(node) === 'GSTReference')) {
  schemas += '\n' + statements(freshSchemas, value => value === 'GSTReference') + '\n';
}
const roleEdits = parse(schemas).statements.filter(node =>
  ['RolePermissions', 'RoleResponse'].includes(name(node))).map(node => ({
    start: node.getFullStart(), end: node.end,
    text: schemas.slice(node.getFullStart(), node.end).replace(/@maxItems \d+/, `@maxItems ${roleValues.length}`),
  }));
schemas = apply(schemas, roleEdits);
fs.writeFileSync(schemasFile, schemas);

const clientFile = `${root}/api-client-react/src/generated/api.ts`;
const freshClient = fs.readFileSync(clientFile, 'utf8');
const oldClient = baseline(clientFile);
let client = parse(oldClient).statements.some(node => isParking(name(node)))
  ? oldClient : oldClient + '\nimport type { KitsParkingUpdate } from "./api.schemas";\n';
if (!/\bGSTReference\b/.test(client)) client += '\nimport type { GSTReference } from "./api.schemas";\n';
fs.writeFileSync(clientFile, mergeOperations(client, freshClient));

const zodFile = `${root}/api-zod/src/generated/api.ts`;
const freshZod = fs.readFileSync(zodFile, 'utf8');
let zod = baseline(zodFile);
const zodTree = parse(zod);
const edits = [];
function visit(node, declaration = '') {
  if (ts.isVariableStatement(node)) declaration = name(node);
  if (ts.isObjectLiteralExpression(node)) {
    const keys = node.properties.map(property => property.name?.text);
    if (keys.includes('mrEditable') && !keys.includes('adminEditable')) {
      const first = node.properties[0].getStart();
      const indent = zod.slice(zod.lastIndexOf('\n', first) + 1, first).match(/^\s*/)[0];
      edits.push({ start: node.getStart() + 1, end: node.getStart() + 1,
        text: `\n${indent}adminEditable: zod.boolean().optional().default(false),`
          + (keys.includes('kit') ? `\n${indent}parkingEditable: zod.boolean().optional().default(false),` : '') });
    }
  }
  if (ts.isArrayLiteralExpression(node) && ts.isCallExpression(node.parent)
      && node.parent.expression?.name?.text === 'enum') {
    const values = node.elements.map(item => item.text);
    if (values.includes('zone.view')) {
      const start = node.getStart();
      const indent = zod.slice(zod.lastIndexOf('\n', start) + 1, start).match(/^\s*/)[0];
      edits.push({ start, end: node.end,
        text: '[\n' + roleValues.map(value => `${indent}  ${JSON.stringify(value)},`).join('\n') + `\n${indent}]` });
    } else if (/spt/i.test(declaration) && values.includes('Draft') && values.includes('Saved')) {
      const statuses = [...values];
      for (const value of ['In process', 'Shipped', 'Delivered']) if (!statuses.includes(value)) statuses.push(value);
      edits.push({ start: node.getStart(), end: node.end, text: JSON.stringify(statuses) });
    }
  }
  if (ts.isVariableDeclaration(node) && /PermissionsMax$/.test(node.name?.text || '')) {
    edits.push({ start: node.initializer.getStart(), end: node.initializer.end, text: String(roleValues.length) });
  }
  ts.forEachChild(node, child => visit(child, declaration));
}
visit(zodTree);
zod = apply(zod, edits);
zod = mergeOperations(zod, freshZod);
fs.writeFileSync(zodFile, zod);

const dir = `${root}/api-zod/src/generated/types`;
const gstTypeFile = fs.readdirSync(dir).find(file => /^gstReference\.ts$/i.test(file));
for (const file of fs.readdirSync(dir)) {
  const path = `${dir}/${file}`;
  const old = baseline(path);
  if (file === 'kitsParkingUpdate.ts' || file === gstTypeFile) continue;
  if (old === null) { fs.unlinkSync(path); continue; }
  const symbol = file.replace(/\.ts$/, '');
  if (isRoleEnum(symbol[0].toUpperCase() + symbol.slice(1)) || isStatus(symbol[0].toUpperCase() + symbol.slice(1))) continue;
  let output = old;
  if (file === 'index.ts' && gstTypeFile && !output.includes(`./${gstTypeFile.replace(/\.ts$/, '')}`)) {
    output += `\nexport * from "./${gstTypeFile.replace(/\.ts$/, '')}";\n`;
  }
  if (['rolePermissions.ts', 'roleResponse.ts'].includes(file)) {
    output = output.replace(/@maxItems \d+/, `@maxItems ${roleValues.length}`);
  }
  if (['kitsRecord.ts', 'immRecord.ts', 'lupinRecord.ts', 'sptRecord.ts'].includes(file)) {
    output = recordFlags(output);
    if (file === 'kitsRecord.ts' && !output.includes('parkingEditable?: boolean')) {
      output = output.replace('export interface KitsRecord {', 'export interface KitsRecord {\n  parkingEditable?: boolean;');
    }
  }
  fs.writeFileSync(path, output);
}
