const fs = require('fs');

function deepFixEncoding(c) {
  // Fix the most common mojibake patterns (UTF-8 bytes misinterpreted as Latin-1)
  c = c.replace(/Ã¢â‚¬â€œ/g, '—');    // em dash
  c = c.replace(/Ã¢â‚¬â€/g, '→');     // right arrow
  c = c.replace(/Ã¢â‚¬â€¢/g, '•');    // bullet
  c = c.replace(/Ã¢â€šÃ‚Â¬/g, '');    // Â¬
  c = c.replace(/Ã¢â€šÃ‚Â±/g, '±');   // Â±
  c = c.replace(/Ã¢â€šÃ‚Â¬/g, '');    // Â¬ (duplicate)
  c = c.replace(/Ã¢â‚¬â€œ/g, '←');    // left arrow
  c = c.replace(/Ã¢â€šÃ‚Â¬/g, '');    // Â¬ (duplicate)
  c = c.replace(/Ã¢â‚¬â€¦/g, '…');    // ellipsis
  c = c.replace(/Ã¢â€œ/g, '"');       // left double quote
  c = c.replace(/Ã¢â€/g, '"');        // right double quote
  c = c.replace(/Ã¢â€œ/g, ''');       // left single quote
  c = c.replace(/Ã¢â€/g, ''');        // right single quote
  c = c.replace(/Ã¢â€œ/g, '•');       // bullet
  c = c.replace(/Ã¢â€š/g, ''');       // '
  c = c.replace(/Ã€/g, 'à');          // à
  c = c.replace(/Ã‚Â§/g, '§');        // §
  c = c.replace(/Ã¢â€™/g, ''');       // '
  c = c.replace(/Ã¢â€˜/g, ''');       // '
  c = c.replace(/Ã¢â€œ/g, '"');       // "
  c = c.replace(/Ã¢â€/g, '"');        // "
  c = c.replace(/Ã¢â€š/g, ''');       // '
  c = c.replace(/Ã¢â€˜/g, ''');       // '
  c = c.replace(/Ã¢â€œ/g, '"');       // "
  c = c.replace(/Ã¢â€/g, '"');        // "
  c = c.replace(/Ã¢â€š/g, '‚');       // '
  c = c.replace(/Ã¢â€/g, ''');        // '
  c = c.replace(/Ã¢â€œ/g, '•');       // bullet
  c = c.replace(/Ã¢â€/g, ''');        // '
  c = c.replace(/Ã¢â€œ/g, '←');       // ←
  c = c.replace(/Ã¢â€/g, '→');        // →
  c = c.replace(/Ã¢â€œ/g, '↑');       // ↑
  c = c.replace(/Ã¢â€/g, '↓');        // ↓
  c = c.replace(/Ã‚Â·/g, '·');        // ·
  c = c.replace(/Ã‚Â¬/g, '');         // ¬
  c = c.replace(/Ã‚Â±/g, '±');        // ±
  c = c.replace(/Ã‚Â¬/g, '');         // ¬
  c = c.replace(/Ã‚Â·/g, '·');        // ·
  c = c.replace(/Ã‚Â±/g, '±');        // ±
  c = c.replace(/Ã‚Â¬/g, '');         // ¬
  c = c.replace(/Ã‚Â·/g, '·');        // ·
  c = c.replace(/Ã‚Â±/g, '±');        // ±
  c = c.replace(/Ã‚Â¬/g, '');         // ¬
  return c;
}

['ENGINEERING_GUIDE.md', 'USER_GUIDE.md'].forEach(f => {
  let c = fs.readFileSync(f, 'utf8');
  const original = c;
  c = deepFixEncoding(c);
  if (c !== original) {
    fs.writeFileSync(f, c, 'utf8');
    console.log(f + ' fixed');
  } else {
    console.log(f + ' no changes needed');
  }
});