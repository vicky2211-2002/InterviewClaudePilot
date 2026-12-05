const fs = require('fs');
['USER_GUIDE.md', 'ENGINEERING_GUIDE.md'].forEach(f => {
  let c = fs.readFileSync(f, 'utf8');
  c = c.replace(/\u00e2\u2020\u2018/g, '\u2191');   // â†' → ↑
  c = c.replace(/\u00e2\u2020\u201c/g, '\u2193');   // â†" → ↓
  c = c.replace(/\u00e2\u2020\u2018/g, '\u2190');   // â†' → ←
  c = c.replace(/\u00e2\u2020\u2019/g, '\u2192');   // â†' → →
  c = c.replace(/\u00e2\u201a\u2014/g, '\u2014');   // â€" → —
  c = c.replace(/\u00e2\u2020\u2019/g, '\u2192');   // â†' → →
  c = c.replace(/\u00e2\u2020\u2018/g, '\u2190');   // â†' → ←
  c = c.replace(/\u00e2\u201a\u2014/g, '\u2014');   // â€" → —
  c = c.replace(/\u00e2\u201a\u2018/g, '\u2018');   // â€˜ → '
  c = c.replace(/\u00e2\u201a\u201c/g, '\u201c');   // â€œ → "
  c = c.replace(/\u00e2\u201e\u201e/g, '\u201d');   // â€ → "
  c = c.replace(/\u00e2\u2030\u201e/g, '\u201a');   // â€ž → ‚
  c = c.replace(/\u00e2\u201e\u201e/g, '\u201d');   // â€ → "
  c = c.replace(/\u00c2\u00b1/g, '\u00b1');         // Â± → ±
  c = c.replace(/\u00c2\u00ac/g, '');                // Â¬ → (remove)
  c = c.replace(/\u00e2\u201e\u201e/g, '\u201d');   // â€ → "
  c = c.replace(/\u00e2\u201a\u201e/g, '\u2019');   // â€™ → '
  c = c.replace(/\u00e2\u201a\u2018/g, '\u2018');   // â€˜ → '
  c = c.replace(/\u00e2\u201e\u2018/g, '\u2018');   // â€œ → '
  c = c.replace(/\u00e2\u201a\u201e/g, '\u2019');   // â€™ → '
  c = c.replace(/\u00e2\u201a\u2018/g, '\u2018');   // â€˜ → '
  c = c.replace(/\u00e2\u2020\u2019/g, '\u2192');   // â†' → →
  c = c.replace(/\u00e2\u2020\u2018/g, '\u2190');   // â†' → ←
  c = c.replace(/\u00e2\u201a\u201e/g, '\u2019');   // â€™ → '
  fs.writeFileSync(f, c, 'utf8');
  console.log(f + ' fixed');
});