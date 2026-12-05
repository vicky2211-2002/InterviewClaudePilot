const fs = require('fs');

function fixEncoding(c) {
  c = c.replace(/Ã¢â‚¬â€œ/g, '\u2014');    // em dash
  c = c.replace(/Ã¢â‚¬â€/g, '\u2192');     // right arrow
  c = c.replace(/Ã¢â‚¬â€¢/g, '\u2022');     // bullet
  c = c.replace(/Ã¢â€šÃ‚Â¬/g, '');         // Â¬
  c = c.replace(/Ã¢â€šÃ‚Â±/g, '\u00b1');     // Â±
  c = c.replace(/Ã¢â€šÃ‚Â¬/g, '');          // Â¬
  c = c.replace(/Ã¢â‚¬â€œ/g, '\u2190');    // left arrow
  c = c.replace(/Ã¢â‚¬â€¢/g, '\u2192');    // right arrow
  c = c.replace(/Ã¢â‚¬â€¦/g, '\u2026');    // ellipsis
  c = c.replace(/Ã¢â€œ/g, '\u201c');        // left double quote
  c = c.replace(/Ã¢â€/g, '\u201d');         // right double quote
  c = c.replace(/Ã¢â€œ/g, '\u2018');        // left single quote
  c = c.replace(/Ã¢â€/g, '\u2019');         // right single quote
  c = c.replace(/Ã¢â€œ/g, '\u2022');        // bullet
  c = c.replace(/Ã¢â€š/g, '\u2018');        // '
  c = c.replace(/Ã€/g, '\u00e0');           // à
  c = c.replace(/Ã‚Â§/g, '\u00a7');         // §
  c = c.replace(/Ã¢â€™/g, '\u2019');        // '
  c = c.replace(/Ã¢â€˜/g, '\u2018');        // '
  c = c.replace(/Ã¢â€œ/g, '\u201c');        // "
  c = c.replace(/Ã¢â€/g, '\u201d');         // "
  c = c.replace(/Ã¢â€š/g, '\u201a');        // '
  c = c.replace(/Ã¢â€˜/g, '\u2018');        // '
  c = c.replace(/Ã¢â€œ/g, '\u201c');        // "
  c = c.replace(/Ã¢â€/g, '\u201d');         // "
  c = c.replace(/Ã¢â€š/g, '\u201a');        // '
  c = c.replace(/Ã¢â€/g, '\u2019');         // '
  c = c.replace(/Ã¢â€œ/g, '\u2022');        // bullet
  c = c.replace(/Ã¢â€/g, '\u2019');         // '
  c = c.replace(/Ã¢â€œ/g, '\u2190');        // ←
  c = c.replace(/Ã¢â€/g, '\u2192');         // →
  c = c.replace(/Ã¢â€œ/g, '\u2191');        // ↑
  c = c.replace(/Ã¢â€/g, '\u2193');         // ↓
  c = c.replace(/Ã‚Â·/g, '\u00b7');         // ·
  c = c.replace(/Ã‚Â¬/g, '');               // ¬
  c = c.replace(/Ã‚Â±/g, '\u00b1');         // ±
  c = c.replace(/Ã‚Â¬/g, '');               // ¬
  c = c.replace(/Ã‚Â·/g, '\u00b7');         // ·
  c = c.replace(/Ã‚Â±/g, '\u00b1');         // ±
  c = c.replace(/Ã‚Â¬/g, '');               // ¬
  c = c.replace(/Ã‚Â·/g, '\u00b7');         // ·
  c = c.replace(/Ã‚Â±/g, '\u00b1');         // ±
  c = c.replace(/Ã‚Â¬/g, '');               // ¬
  return c;
}

['ENGINEERING_GUIDE.md', 'USER_GUIDE.md'].forEach(f => {
  let c = fs.readFileSync(f, 'utf8');
  const original = c;
  c = fixEncoding(c);
  if (c !== original) {
    fs.writeFileSync(f, c, 'utf8');
    console.log(f + ' fixed');
  } else {
    console.log(f + ' no changes needed');
  }
});