/**
 * Generation-only postprocessor: retain the reviewed, unrelated client surface.
 * Run after Orval, using a clean tracked baseline. This deliberately cannot
 * replace the normal full-generation workflow for unrelated contract changes.
 * No services, validators, tests or database operations are invoked.
 */
import fs from 'node:fs';
import { execFileSync } from 'node:child_process';
import ts from 'typescript';

const client = 'lib/api-client-react/src/generated';
const validators = 'lib/api-zod/src/generated';
const tracked = execFileSync('git', ['ls-files', '-z', client, validators], { encoding: 'utf8' }).split('\0').filter(Boolean);
const readBaseline = (path) => execFileSync('git', ['show', `HEAD:${path}`], { encoding: 'utf8', maxBuffer: 16 * 1024 * 1024 });
const patientName = (name) => /patient/i.test(name);

function statements(source) {
  return ts.createSourceFile('generated.ts', source, ts.ScriptTarget.Latest, true).statements.map((node) => {
    const name = node.name?.text || node.declarationList?.declarations[0]?.name?.text;
    // A generated enum intentionally has both a type and a const of the same
    // name. They are separate declarations, not competing replacements.
    return { node, name, key: `${node.kind}:${name}`, text: source.slice(node.getFullStart(), node.end) };
  });
}

function retainDeclarations(path, select, imports = []) {
  const before = readBaseline(path);
  const after = fs.readFileSync(path, 'utf8');
  const oldStatements = statements(before);
  const imported = new Set(oldStatements.flatMap(({ node }) =>
    ts.isImportDeclaration(node) && node.importClause?.namedBindings
      && ts.isNamedImports(node.importClause.namedBindings)
      ? node.importClause.namedBindings.elements.map((item) => item.name.text) : []));
  imports = imports.filter((name) => !imported.has(name));
  const freshStatements = statements(after);
  const fresh = new Map(freshStatements.filter((s) => s.name && select(s.name)).map((s) => [s.key, s]));
  const result = oldStatements.map((s) => {
    if (!s.name || !fresh.has(s.key)) return s.text;
    const replacement = fresh.get(s.key);
    fresh.delete(s.key);
    return replacement.text;
  }).join('');
  // Imports use separate declarations so the reviewed import block is untouched.
  fs.writeFileSync(path, `${imports.length ? `import type { ${imports.join(', ')} } from "./api.schemas";\n` : ''}${result}\n${[...fresh.values()].map((s) => s.text).join('\n')}\n`);
}

retainDeclarations(`${client}/api.schemas.ts`, patientName);
retainDeclarations(`${client}/api.ts`, (name) =>
  /PatientDoctorMappings|PatientAssignmentHistory|PatientDoctorAssignment/.test(name),
  ['GetPatientAssignmentHistoryParams', 'ListPatientDoctorMappingsParams', 'PatientAssignmentHistory', 'PatientAssignmentInput']);
retainDeclarations(`${validators}/api.ts`, patientName);

for (const path of tracked) {
  if (!path.startsWith(`${validators}/types/`)) continue;
  if (!/\/(?:patient|listPatientDoctorMappings|getPatientAssignmentHistory)/i.test(path)) {
    fs.writeFileSync(path, readBaseline(path));
  }
}
// Remove only unrelated, newly generated type files from this generation pass.
const known = new Set(tracked);
for (const name of fs.readdirSync(`${validators}/types`)) {
  const path = `${validators}/types/${name}`;
  if (!known.has(path) && !/^(?:patient|listPatientDoctorMappings|getPatientAssignmentHistory)/i.test(name)) {
    fs.unlinkSync(path);
  }
}
