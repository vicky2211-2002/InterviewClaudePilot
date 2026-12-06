const asar = require('@electron/asar');
const b = asar.extractFile('release/win-unpacked/resources/app.asar', 'dist\\main\\main.js');
const s = b.toString();
console.log('DWM_UNCLOAK:', s.includes('DWM_UNCLOAK'));
console.log("push('DWM_CLOAK'):", s.includes("push('DWM_CLOAK')"));
console.log('overlay hidden log:', s.includes('overlay hidden'));
console.log('setDWMExclusion(window, false):', s.includes('setDWMExclusion(window, false)'));
