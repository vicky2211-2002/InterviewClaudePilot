const fs = require('fs');
const badPatterns = [
  /Ã¢â‚¬â€œ/g, /Ã¢â‚¬â€/g, /Ã¢â‚¬â€¢/g, /Ã¢â€šÃ‚Â¬/g, /Ã¢â€šÃ‚Â±/g, /Ã¢â€šÃ‚Â¬/g,
  /Ã¢â‚¬â€œ/g, /Ã¢â‚¬â€¢/g, /Ã¢â€šÃ‚Â¬/g, /Ã¢â‚¬â€¦/g, /Ã¢â€œ/g, /Ã¢â€/g,
  /Ã¢â€œ/g, /Ã¢â€/g, /Ã¢â€œ/g, /Ã¢â€š/g, /Ã€/g, /Ã‚Â§/g, /Ã¢â€™/g, /Ã¢â€˜/g,
  /Ã¢â€œ/g, /Ã¢â€/g, /Ã¢â€š/g, /Ã¢â€˜/g, /Ã¢â€œ/g, /Ã¢â€/g, /Ã¢â€š/g, /Ã¢â€/g,
  /Ã¢â€œ/g, /Ã¢â€/g, /Ã‚Â·/g, /Ã‚Â¬/g, /Ã‚Â±/g, /Ã‚Â¬/g, /Ã‚Â·/g
];

['README.md','CLAUDE.md','ENGINEERING_GUIDE.md','INSTALL_UPDATE.md','INSTRUCTIONS.md','PROVIDERS.md','AGENT_SKILLS_SETUP.md','MULTI_AGENT_PROJECT_PLAN.md','USER_GUIDE.md'].forEach(f => {
  const c = fs.readFileSync(f, 'utf8');
  let found = false;
  badPatterns.forEach(p => { if (p.test(c)) found = true; });
  console.log(f, found ? 'HAS MOJIBAKE' : 'CLEAN');
});