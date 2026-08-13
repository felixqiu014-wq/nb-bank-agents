import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const root = resolve(process.cwd());
const sourceRoot = resolve(root, 'src');
const schemaRoot = resolve(sourceRoot, 'schemas');
const files = [];

function collectFiles(directory) {
  for (const entry of readdirSync(directory, { withFileTypes: true })) {
    const path = resolve(directory, entry.name);
    if (entry.isDirectory()) collectFiles(path);
    else if (/\.(ts|js|vue)$/.test(entry.name)) files.push(path);
  }
}

collectFiles(sourceRoot);

const errors = [];
for (const file of files) {
  const text = readFileSync(file, 'utf8');
  for (const match of text.matchAll(/(?:inputSchemaId|outputSchemaId):\s*['"]([^'"]+)['"]/g)) {
    const reference = resolve(schemaRoot, match[1]);
    if (!existsSync(reference)) errors.push(`${file.replace(`${root}/`, '')}: ${match[1]}`);
  }
}

if (errors.length) {
  console.error('Schema 引用不存在：');
  errors.forEach(error => console.error(`- ${error}`));
  process.exit(1);
}

console.log(`Schema 引用检查通过（${files.length} 个源码文件）。`);
