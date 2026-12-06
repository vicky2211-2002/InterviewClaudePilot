const fs = require('fs');
const path = require('path');

const file = process.argv[2];
const s = JSON.parse(fs.readFileSync(file, 'utf8'));
const mask = (v) => (typeof v === 'string' && v.length > 8 ? `${v.slice(0, 6)}…${v.slice(-4)} (${v.length} chars)` : v);
console.log('selectedModel:', s.selectedModel);
console.log('visionModel  :', s.visionModel);
console.log('screenVisionEnabled:', s.screenVisionEnabled);
console.log('customModels:');
for (const m of s.customModels || []) {
  console.log(JSON.stringify({
    id: m.id,
    name: m.name,
    model: m.model,
    baseUrl: m.baseUrl,
    apiKey: mask(m.apiKey),
    supportsVision: m.supportsVision,
    enabled: m.enabled,
  }, null, 2));
}
console.log('transcriptionApiBaseUrl:', s.transcriptionApiBaseUrl);
console.log('transcriptionApiModel:', s.transcriptionApiModel);
