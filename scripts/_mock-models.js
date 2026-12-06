#!/usr/bin/env node
/**
 * Temporarily point the app at the mock provider so the empty-answer paths can
 * be exercised deterministically. Always restores the previous settings.
 *
 *   node scripts/_mock-models.js add     # backup + inject mock models
 *   node scripts/_mock-models.js set <model>   # select custom:mock/<model>
 *   node scripts/_mock-models.js restore # put the backup back
 */
const fs = require('fs');
const path = require('path');
const os = require('os');

const settingsFile = path.join(
  process.env.APPDATA || path.join(os.homedir(), 'AppData', 'Roaming'),
  'interviewclaudepilte',
  'interview-claudepilte-settings.json',
);
const backupFile = `${settingsFile}.mockbak`;

const MOCK = ['ok', 'reasoning-only', 'empty-then-text', 'empty-always'].map((name) => ({
  id: `mock/${name}`,
  name: `mock/${name}`,
  provider: 'custom',
  model: name,
  baseUrl: 'http://127.0.0.1:4999/v1',
  apiKey: 'mock-key',
  enabled: true,
  maxTokens: 512,
  supportsVision: true,
}));

const action = process.argv[2];

if (action === 'restore') {
  if (!fs.existsSync(backupFile)) {
    console.error('no backup found');
    process.exit(1);
  }
  fs.copyFileSync(backupFile, settingsFile);
  fs.unlinkSync(backupFile);
  console.log('restored original settings');
  process.exit(0);
}

const settings = JSON.parse(fs.readFileSync(settingsFile, 'utf8'));

if (action === 'add') {
  fs.copyFileSync(settingsFile, backupFile);
  settings.customModels = [...(settings.customModels || []).filter((m) => !m.id.startsWith('mock/')), ...MOCK];
  settings.selectedModel = 'custom:mock/reasoning-only';
  settings.visionModel = 'custom:mock/reasoning-only';
  fs.writeFileSync(settingsFile, JSON.stringify(settings, null, 2));
  console.log('injected mock models; selectedModel =', settings.selectedModel);
} else if (action === 'set') {
  const name = process.argv[3];
  settings.selectedModel = `custom:mock/${name}`;
  settings.visionModel = `custom:mock/${name}`;
  fs.writeFileSync(settingsFile, JSON.stringify(settings, null, 2));
  console.log('selectedModel =', settings.selectedModel);
} else {
  console.error('usage: node scripts/_mock-models.js add|set <model>|restore');
  process.exit(2);
}
