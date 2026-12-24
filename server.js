import express from 'express';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { normalizeSupabaseUrl } from './lib/bookingLogic.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const app = express();
const port = Number(process.env.PORT) || 3000;
const host = '0.0.0.0';

const publicFiles = new Set([
  '/index.html',
  '/styles.css',
  '/app.js',
  '/lib/bookingLogic.js'
]);

function readStaticConfig() {
  try {
    const raw = fs.readFileSync(path.join(__dirname, 'config.js'), 'utf-8');
    const urlMatch = raw.match(/supabaseUrl\s*:\s*['"]([^'"]*)['"]/);
    const keyMatch = raw.match(/supabaseAnonKey\s*:\s*['"]([^'"]*)['"]/);
    return {
      supabaseUrl: normalizeSupabaseUrl(urlMatch ? urlMatch[1] : ''),
      supabaseAnonKey: keyMatch ? keyMatch[1] : ''
    };
  } catch {
    return { supabaseUrl: '', supabaseAnonKey: '' };
  }
}

app.get('/config.js', (_req, res) => {
  const staticCfg = readStaticConfig();
  const supabaseUrl = normalizeSupabaseUrl(process.env.SUPABASE_URL || staticCfg.supabaseUrl || '');
  const supabaseAnonKey = (process.env.SUPABASE_ANON_KEY || staticCfg.supabaseAnonKey || '').trim();
  const googleMapsApiKey = (
    process.env.VITE_GOOGLE_MAPS_API_KEY ||
    process.env.GOOGLE_MAPS_API_KEY ||
    ''
  ).trim();

  res.type('application/javascript');
  res.setHeader('Cache-Control', 'no-store');
  res.send(
    `window.TABLETIME_CONFIG = ${JSON.stringify({
      supabaseUrl,
      supabaseAnonKey,
      googleMapsApiKey
    })};\n`
  );
});

app.use((req, res, next) => {
  if (req.method === 'GET' && publicFiles.has(req.path)) {
    res.sendFile(path.join(__dirname, req.path.slice(1)));
    return;
  }
  next();
});

app.get('/', (_req, res) => {
  res.sendFile(path.join(__dirname, 'index.html'));
});

app.use((req, res) => {
  if (req.method === 'GET' && !path.extname(req.path)) {
    res.sendFile(path.join(__dirname, 'index.html'));
    return;
  }
  res.status(404).end();
});

app.listen(port, host, () => {
  console.log(`TableTime running at http://${host}:${port}`);
});
