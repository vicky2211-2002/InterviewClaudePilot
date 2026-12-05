const fs = require('fs');
let content = fs.readFileSync('USER_GUIDE.md', 'utf8');

// Fix arrow characters
content = content.replace(/\u00e2\u2020\u2018/g, '\u2191');   // â†' → ↑
content = content.replace(/\u00e2\u2020\u201c/g, '\u2193');   // â†" → ↓
content = content.replace(/\u00e2\u2020\u2018/g, '\u2190');   // â†' → ←
content = content.replace(/\u00e2\u2020\u2019/g, '\u2192');   // â†' → →

// Fix em dashes
content = content.replace(/\u00e2\u201a\u2014/g, '\u2014');   // â€" → —

// Fix right arrows in "Settings → API" etc
content = content.replace(/\u00e2\u2020\u2019/g, '\u2192');   // â†' → →

// Fix left arrows
content = content.replace(/\u00e2\u2020\u2018/g, '\u2190');   // â†' → ←

// Fix other common corruptions
content = content.replace(/\u00e2\u201a\u2014/g, '\u2014');   // â€" → —
content = content.replace(/\u00e2\u201a\u2018/g, "\u2018");         // â€˜ → '
content = content.replace(/\u00e2\u201a\u201c/g, "\u201c");         // â€œ → "
content = content.replace(/\u00e2\u201e\u201e/g, "\u201d");         // â€ → "
content = content.replace(/\u00e2\u2030\u201e/g, "\u201a");   // â€ž → ‚
content = content.replace(/\u00e2\u201e\u201e/g, "\u201d");         // â€ → "
content = content.replace(/\u00c2\u00b1/g, "\u00b1");         // Â± → ±
content = content.replace(/\u00c2\u00ac/g, '');                // Â¬ → (remove)
content = content.replace(/\u00e2\u201e\u201e/g, "\u201d");         // â€ → "
content = content.replace(/\u00e2\u201a\u201e/g, "\u2019");         // â€™ → '
content = content.replace(/\u00e2\u201a\u2018/g, "\u2018");         // â€˜ → '

fs.writeFileSync('USER_GUIDE.md', content, 'utf8');
console.log('USER_GUIDE.md fixed');