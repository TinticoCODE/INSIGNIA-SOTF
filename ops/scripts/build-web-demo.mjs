import { mkdir, writeFile } from 'node:fs/promises';
import { build } from 'esbuild';

const result = await build({
  entryPoints: ['apps/web/src/main.tsx'],
  outdir: 'apps/web/dist',
  write: false,
  bundle: true,
  minify: true,
  format: 'iife',
  jsx: 'automatic',
  define: {
    'import.meta.env.DEV': 'true',
    'import.meta.env.MODE': '"demo"',
    'import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY': 'undefined',
    'process.env.NODE_ENV': '"production"',
  },
});
const script = result.outputFiles.find((file) => file.path.endsWith('.js')).text.replace(/<\/script/gi, '<\\/script');
const css = result.outputFiles.find((file) => file.path.endsWith('.css')).text;
const html = `<!doctype html>
<html lang="es-CO">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Insignia ERP · Demostración</title>
<style>${css}</style>
</head>
<body><div id="root"></div><script>${script}</script></body>
</html>`;
await mkdir('apps/web/dist', { recursive: true });
await writeFile('apps/web/dist/insignia-demo.html', html);
console.log('Demo: apps/web/dist/insignia-demo.html');
