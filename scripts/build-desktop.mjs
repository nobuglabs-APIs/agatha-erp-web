import { execFileSync } from 'node:child_process';
import { readFile, unlink } from 'node:fs/promises';
import { build } from 'vite';

const vertical = process.argv[2];
const supportedVerticals = new Set([
  'commerce',
  'restaurant',
  'barbershop',
  'pharmacy',
  'hospitality',
]);

if (!supportedVerticals.has(vertical)) {
  throw new Error(`Vertical desktop desconhecida: ${vertical || '(vazia)'}`);
}

execFileSync(
  process.execPath,
  ['./node_modules/typescript/bin/tsc', '-b'],
  { stdio: 'inherit' },
);

await build({
  mode: 'desktop',
  define: {
    __AGATHA_PRODUCT_VERTICAL__: JSON.stringify(vertical),
  },
  build: {
    manifest: true,
  },
});

const manifestPath = new URL('../dist/.vite/manifest.json', import.meta.url);
const manifest = JSON.parse(await readFile(manifestPath, 'utf8'));
const includedVerticals = [...supportedVerticals].filter((code) =>
  Object.keys(manifest).some((path) => path.includes(`/verticals/${code}/`)),
);

if (includedVerticals.length !== 1 || includedVerticals[0] !== vertical) {
  throw new Error(
    `Build ${vertical} incluiu verticais inesperadas: ${includedVerticals.join(', ') || '(nenhuma)'}`,
  );
}

await unlink(manifestPath);
