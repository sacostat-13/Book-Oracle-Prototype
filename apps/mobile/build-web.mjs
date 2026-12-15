// Builds the web app at the repo root and copies it into www/ for packaging.
// The app carries the interface inside it (it does not load the site): only the
// Netlify functions, Supabase and the share-card art go over the internet.
//
// The root .env/.env.local must hold VITE_SUPABASE_URL and
// VITE_SUPABASE_PUBLISHABLE_KEY, exactly as for a Netlify build. In GitHub
// Actions they come from repository variables (see README.md).
import { execSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, '../..');
const www = path.join(here, 'www');
const run = (cmd, cwd) => execSync(cmd, { cwd, stdio: 'inherit', env: process.env });

for (const key of ['VITE_SUPABASE_URL', 'VITE_SUPABASE_PUBLISHABLE_KEY']) {
  const inEnvFile = ['.env', '.env.local', '.env.production']
    .some((f) => fs.existsSync(path.join(root, f)) && fs.readFileSync(path.join(root, f), 'utf8').includes(`${key}=`));
  if (!process.env[key] && !inEnvFile) {
    console.error(`Missing ${key}: the app would start with no database. Set it in the environment or the root .env.local.`);
    process.exit(1);
  }
}

if (!fs.existsSync(path.join(root, 'node_modules'))) run('npm ci --no-audit --no-fund', root);
run('npx vite build --outDir apps/mobile/www --emptyOutDir', root);

// Not needed inside the app:
//  - cards/: share-card art, 87 MB. ShareCard.jsx loads it from the site
//    (siteAssetUrl), and the share PNG itself is rendered server-side.
//  - the service worker and PWA manifest: the app updates through the stores.
//  - developer pages that only exist for testing on the site.
for (const name of ['cards', 'sw.js', 'workbox-*.js', 'registerSW.js', 'manifest.json', 'manifest.webmanifest',
  'scan-bench.html', 'loading-test.html', '_redirects', 'robots.txt']) {
  if (name.includes('*')) {
    const [pre, post] = name.split('*');
    for (const f of fs.readdirSync(www)) if (f.startsWith(pre) && f.endsWith(post)) fs.rmSync(path.join(www, f));
  } else {
    fs.rmSync(path.join(www, name), { recursive: true, force: true });
  }
}

const mb = (dir) => {
  let total = 0;
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    total += e.isDirectory() ? mb(p) : fs.statSync(p).size;
  }
  return total;
};
console.log(`Interface ready in apps/mobile/www (${(mb(www) / 1e6).toFixed(1)} MB)`);
