import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

import { normalizeSupabaseUrl } from '../lib/bookingLogic.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const rootDir = path.resolve(__dirname, '..');
const outDir = path.join(rootDir, 'dist');

// 1. Verify syntax of all source files
const filesToCheck = ['server.js', 'app.js', 'config.js', 'lib/bookingLogic.js'];
for (const rel of filesToCheck) {
  execFileSync(process.execPath, ['--check', path.join(rootDir, rel)], {
    stdio: 'inherit'
  });
}

// 2. Read fallback values from config.js
function readStaticConfig() {
  try {
    const raw = fs.readFileSync(path.join(rootDir, 'config.js'), 'utf-8');
    const urlMatch = raw.match(/supabaseUrl\s*:\s*['"]([^'"]*)['"]/);
    const keyMatch = raw.match(/supabaseAnonKey\s*:\s*['"]([^'"]*)['"]/);
    return {
      supabaseUrl: normalizeSupabaseUrl(urlMatch ? urlMatch[1] : ''),
      supabaseAnonKey: (keyMatch ? keyMatch[1] : '').trim()
    };
  } catch {
    return { supabaseUrl: '', supabaseAnonKey: '' };
  }
}

// 3. Build clean dist/ output directory with public frontend assets only
fs.rmSync(outDir, { recursive: true, force: true });
fs.mkdirSync(path.join(outDir, 'lib'), { recursive: true });

for (const rel of ['index.html', 'styles.css', 'app.js', 'lib/bookingLogic.js']) {
  fs.copyFileSync(path.join(rootDir, rel), path.join(outDir, rel));
}

// 4. Write dist/config.js (uses env vars when provided on Vercel/CI, else config.js)
const staticCfg = readStaticConfig();
const supabaseUrl = normalizeSupabaseUrl(process.env.SUPABASE_URL || staticCfg.supabaseUrl || '');
const supabaseAnonKey = (process.env.SUPABASE_ANON_KEY || staticCfg.supabaseAnonKey || '').trim();
const googleMapsApiKey = (
  process.env.VITE_GOOGLE_MAPS_API_KEY ||
  process.env.GOOGLE_MAPS_API_KEY ||
  ''
).trim();

fs.writeFileSync(
  path.join(outDir, 'config.js'),
  `window.TABLETIME_CONFIG = ${JSON.stringify({
    supabaseUrl,
    supabaseAnonKey,
    googleMapsApiKey
  })};\n`,
  'utf-8'
);

console.log('Built static site into dist/');
