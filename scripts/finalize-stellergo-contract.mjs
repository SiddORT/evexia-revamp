// Scoped generation postprocessor only; never imports application/runtime code.
// Orval omits UUID propertyNames and exact record cardinality from JSON Schema.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { hoistLiteralConstants } from './hoist-generated-zod-constants.mjs';

const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const file = path.join(root, 'lib/api-zod/src/stellergo-generated/templates.ts');
const source = fs.readFileSync(file, 'utf8');
const result = hoistLiteralConstants(source)
  .replaceAll('zod.record(zod.string(), zod.string()', 'zod.record(zod.string().uuid(), zod.string()')
  .replace(/("texts": zod\.record\([^\n]+\))(?=\n)/g,
    '$1.refine((texts) => Object.keys(texts).length === 3, "Exactly three translations are required.")');
if (result !== source) fs.writeFileSync(file, result);
