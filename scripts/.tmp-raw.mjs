import fs from 'node:fs';

// Lists string literals that are NOT already wrapped in bt()/t() on the same line,
// filtering out obvious code/CSS values.
const CSSY = /(?:^|\s)(?:[a-z-]+:)?(?:flex|grid|hidden|block|absolute|relative|w-|h-|p[xytblr]?-|m[xytblr]?-|text-|bg-|border|rounded|gap-|min-|max-|justify|items-|overflow|transition|opacity|shadow|z-|top-|left-|right-|bottom-|space-|tracking|uppercase|font-|leading|inline|cursor|select-|pointer|whitespace|truncate|backdrop|ring-|outline|scale-|translate|duration|ease-|animate|group|peer|hover:|focus:|disabled:|sm:|md:|lg:|xl:)/;

for (const f of process.argv.slice(2)) {
  console.log('===== ' + f);
  fs.readFileSync(f, 'utf8')
    .split(/\r?\n/)
    .forEach((line, i) => {
      const lits = line.match(/'[^'\n]{4,240}'|"[^"\n]{4,240}"|`[^`\n]{4,240}`/g) || [];
      const out = [];
      for (const l of lits) {
        const b = l.slice(1, -1);
        if (!/[A-Za-zÀ-ÿ]{3}/.test(b)) continue;
        if (CSSY.test(b)) continue;
        if (/^[\w.\-/@:#[\]$(){} ]+$/.test(b) && !/ [a-z]{3,} /i.test(b)) continue;
        if (line.includes('bt(' + l) || line.includes('t(' + l)) continue;
        out.push(b);
      }
      const jsx = line.match(/>[^<>{}\n]{4,240}</g) || [];
      for (const j of jsx) {
        const b = j.slice(1, -1).trim();
        if (!b || !/[A-Za-zÀ-ÿ]{3}/.test(b)) continue;
        out.push('[JSX] ' + b);
      }
      if (out.length) console.log(i + 1 + ': ' + out.join('  |  '));
    });
}
