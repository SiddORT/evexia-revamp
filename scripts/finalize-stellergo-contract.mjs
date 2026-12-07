// Scoped generation postprocessor only; never imports application/runtime code.
// Orval omits UUID propertyNames and exact record cardinality from JSON Schema.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { hoistLiteralConstants } from './hoist-generated-zod-constants.mjs';

const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const file = path.join(root, 'lib/api-zod/src/stellergo-generated/templates.ts');
const source = fs.readFileSync(file, 'utf8');
let declaration = '';
const result = hoistLiteralConstants(source)
  .replaceAll('zod.record(zod.string(), zod.string()', 'zod.record(zod.string().uuid(), zod.string()')
  // Library entries support 1..100 authored languages (and retained orphan
  // photos can have none). Only template snapshot/legacy item text is exactly 3.
  .split('\n').map((line) => {
    const exported = line.match(/^export const (\w+) =/);
    if (exported) declaration = exported[1];
    const texts = line.match(/^(\s*"texts": zod\.record\(.*\))(,?)$/);
    if (!texts || line.includes('.refine(')) return line;
    const refine = (rule) => texts[1] + rule + texts[2];
    if (/Allergen|LibraryImport/.test(declaration)) {
      return declaration === 'SaveStellergoAllergenBody'
        ? refine('.refine((texts) => Object.keys(texts).length >= 1 && Object.keys(texts).length <= 100, "Author one to 100 language names.")')
        : line;
    }
    return refine('.refine((texts) => Object.keys(texts).length === 3, "Exactly three translations are required.")');
  }).join('\n');
if (result !== source) fs.writeFileSync(file, result);
