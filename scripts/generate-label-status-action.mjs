// Offline, narrowly scoped contract generation. No app import, checks or startup.
import fs from 'node:fs';

const spec = JSON.parse(fs.readFileSync('lib/api-spec/openapi.yaml', 'utf8'));
const action = spec.components.schemas.BoxLabelStatus.properties.preparationAction;
const values = action.anyOf.find((value) => value.enum).enum;
const enumeration = `[${values.map((value) => JSON.stringify(value)).join(', ')}]`;
const type = [...values.map((value) => JSON.stringify(value)), 'null'].join(' | ');

for (const path of [
  'lib/api-client-react/src/generated/api.schemas.ts',
  'lib/api-zod/src/generated/types/boxLabelStatus.ts',
]) {
  const source = fs.readFileSync(path, 'utf8');
  const updated = source.replace(/export interface BoxLabelStatus \{([\s\S]*?)\n\}/, (whole, fields) => {
    const retained = fields.replace(/\n  preparationAction\??: [^\n]+;/g, '');
    return `export interface BoxLabelStatus {${retained}\n  preparationAction?: ${type};\n}`;
  });
  if (updated === source && !source.includes(`preparationAction?: ${type};`)) {
    throw new Error(`Missing BoxLabelStatus interface in ${path}`);
  }
  fs.writeFileSync(path, updated);
}

const path = 'lib/api-zod/src/generated/api.ts';
let source = fs.readFileSync(path, 'utf8');
for (const name of [
  'ImmunotherapyBoxLabelStatus',
  'PrepareRequestedImmunotherapyBoxLabels',
  'RetryImmunotherapyBoxLabels',
  'ImmunotherapyBottleLabelStatus',
  'PrepareRequestedImmunotherapyBottleLabels',
  'RetryImmunotherapyBottleLabels',
]) {
  const declaration = `export const ${name}Response = zod.object({`;
  if (!source.includes(declaration)) throw new Error(`Missing ${name}Response`);
  source = source.replace(new RegExp(`${declaration.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}([\\s\\S]*?)\\n\\}\\);`),
    (whole, fields) => {
      const retained = fields.replace(/\n  preparationAction: [^\n]+,/g, '');
      return `${declaration}${retained}\n  preparationAction: zod.enum(${enumeration}).nullable().optional(),\n});`;
    });
}
fs.writeFileSync(path, source);
