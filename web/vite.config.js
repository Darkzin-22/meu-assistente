import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

const here = path.dirname(fileURLToPath(import.meta.url));
const server = path.resolve(here, '../server');
const stubs = path.resolve(here, 'src/local/stubs');

// Versão local (roda inteira no iPhone, sem servidor): VITE_LOCAL=1 npm run build
// Versão que abre dentro do Claude (IA pelo plano do usuário, sem chave): VITE_ARTIFACT=1 npm run build
const ARTIFACT = process.env.VITE_ARTIFACT === '1';
const LOCAL = ARTIFACT || process.env.VITE_LOCAL === '1';

// Troca módulos que só funcionam no Node por equivalentes do navegador.
function localStubs() {
  const map = {
    [path.join(server, 'config.js')]: path.join(stubs, 'config.js'),
    [path.join(server, 'nlp/llm.js')]: ARTIFACT ? path.join(here, 'src/claude/llm.js') : path.join(stubs, 'llm.js'),
    ...(ARTIFACT ? { [path.join(server, 'weather.js')]: path.join(here, 'src/claude/weather.js') } : {}),
  };
  return {
    name: 'local-stubs',
    enforce: 'pre',
    resolveId(source, importer) {
      if (source === 'node:crypto') return path.join(stubs, 'node-crypto.js');
      if (importer?.startsWith(server) && source.startsWith('.')) {
        const abs = path.resolve(path.dirname(importer), source);
        if (map[abs]) return map[abs];
      }
      return null;
    },
  };
}

// SQLite (WebAssembly): arquivo separado no site; embutido no código na versão do Claude, que não pode buscá-lo.
function sqlWasm() {
  const id = '\0virtual:sql-wasm';
  return {
    name: 'sql-wasm',
    resolveId: (s) => (s === 'virtual:sql-wasm' ? id : null),
    load(s) {
      if (s !== id) return null;
      if (!ARTIFACT) return `export { default as url } from 'sql.js/dist/sql-wasm.wasm?url';\nexport const binary = null;`;
      const b64 = fs.readFileSync(path.resolve(here, '../node_modules/sql.js/dist/sql-wasm.wasm')).toString('base64');
      return `export const url = null;\nexport const binary = Uint8Array.from(atob('${b64}'), (c) => c.charCodeAt(0));`;
    },
  };
}

// Cabeçalho próprio da versão do Claude (sem manifesto, ícones e service worker, que não funcionam lá).
function artifactHead() {
  return {
    name: 'artifact-head',
    transformIndexHtml: {
      order: 'pre',
      handler: () => `<!DOCTYPE html>
<html lang="pt-BR" data-theme="dark">
<head>
<meta charset="UTF-8" />
<title>Jarvis assistente pessoal</title>
<meta name="claude:search" content="Assistente pessoal em português que conversa por texto e voz e cuida das finanças e da agenda. Registra despesas, receitas, assinaturas e compromissos, mostra saldo, orçamentos e gráficos, e responde perguntas gerais com o Claude. Os dados são privados de cada pessoa e acompanham celular e computador." />
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover" />
<meta name="color-scheme" content="dark light" />
</head>
<body>
<div id="root"></div>
<script type="module" src="/src/main.jsx"></script>
</body>
</html>`,
    },
  };
}

export default defineConfig({
  root: here,
  base: './',
  publicDir: ARTIFACT ? false : 'public',
  plugins: [react(), sqlWasm(), ...(LOCAL ? [localStubs()] : []), ...(ARTIFACT ? [artifactHead()] : [])],
  define: { 'import.meta.env.VITE_LOCAL': JSON.stringify(LOCAL ? '1' : ''), 'import.meta.env.VITE_ARTIFACT': JSON.stringify(ARTIFACT ? '1' : '') },
  build: { outDir: ARTIFACT ? 'dist-claude' : 'dist', emptyOutDir: true, target: 'safari15', chunkSizeWarningLimit: 1200 },
  server: { port: 5173, proxy: { '/api': 'http://localhost:3000' } },
});
