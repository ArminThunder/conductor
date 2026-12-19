import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import { generateOpenApi } from '../src/openapi';

const targetPath = resolve(dirname(fileURLToPath(import.meta.url)), '../openapi.json');
const rendered = `${JSON.stringify(generateOpenApi(), null, 2)}\n`;

if (process.argv.includes('--check')) {
  let current = '';
  try {
    current = readFileSync(targetPath, 'utf8').replace(/\r\n/g, '\n');
  } catch {
    console.error('packages/contracts/openapi.json is missing. Run openapi:generate.');
    process.exit(1);
  }
  if (current !== rendered) {
    console.error('packages/contracts/openapi.json is out of date. Run openapi:generate.');
    process.exit(1);
  }
} else {
  writeFileSync(targetPath, rendered, 'utf8');
}
