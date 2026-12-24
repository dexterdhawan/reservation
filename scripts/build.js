import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const rootDir = path.resolve(__dirname, '..');
const outDir = path.join(rootDir, 'dist');

// 1. Verify syntax of all source files
const filesToCheck = ['server.js', 'app.js', 'config.js', 'lib/bookingLogic.js', 'lib/menuData.js', 'lib/firebase.js'];
for (const rel of filesToCheck) {
  execFileSync(process.execPath, ['--check', path.join(rootDir, rel)], {
    stdio: 'inherit'
  });
}

// 2. Build clean dist/ output directory with public frontend assets only
fs.rmSync(outDir, { recursive: true, force: true });
fs.mkdirSync(path.join(outDir, 'lib'), { recursive: true });

for (const rel of [
  'index.html',
  'styles.css',
  'app.js',
  'lib/bookingLogic.js',
  'lib/menuData.js',
  'lib/firebase.js',
  'firebase-applet-config.json'
]) {
  fs.copyFileSync(path.join(rootDir, rel), path.join(outDir, rel));
}

// 3. Write dist/config.js with optional Google Maps API key from env
const googleMapsApiKey = (
  process.env.VITE_GOOGLE_MAPS_API_KEY ||
  process.env.GOOGLE_MAPS_API_KEY ||
  ''
).trim();

fs.writeFileSync(
  path.join(outDir, 'config.js'),
  `window.TABLETIME_CONFIG = ${JSON.stringify({ googleMapsApiKey })};\n`,
  'utf-8'
);

console.log('Built static Firebase site into dist/');
