import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const srcDir = path.resolve(__dirname, '../src');
const distCssDir = path.resolve(__dirname, '../dist/assets');

let cssContent = '';
try {
  const files = fs.readdirSync(distCssDir);
  for (const file of files) {
    if (file.endsWith('.css')) {
      cssContent += fs.readFileSync(path.join(distCssDir, file), 'utf8') + '\n';
    }
  }
} catch (err) {
  console.error('\x1b[31m[lint:css] Failed to read dist/assets/*.css. Did you forget to run `npm run build`?\x1b[0m');
  process.exit(1);
}

const emittedClasses = new Set();
// Match CSS classes. A class starts with '.' followed by valid characters or escaped characters.
// In CSS, escapes are like \[ \] \: \. \% \/
const classRegex = /\.([a-zA-Z0-9_-]|\\[^a-zA-Z0-9_-])+/g;
let match;
while ((match = classRegex.exec(cssContent)) !== null) {
  const fullMatch = match[0].substring(1); // remove leading dot
  const unescaped = fullMatch.replace(/\\/g, '');
  emittedClasses.add(unescaped);
}

const usedClasses = new Set();

function scanDir(dir) {
  const files = fs.readdirSync(dir);
  for (const file of files) {
    const fullPath = path.join(dir, file);
    if (fs.statSync(fullPath).isDirectory()) {
      // Vendored source is exempt, as in lint-arch: upstream ships semantic
      // class hooks (bklit puts `chart-grid` on an <g>) that are not
      // utilities and will never appear in the compiled CSS.
      if (fullPath.includes(path.join('components', 'imported'))) continue;
      scanDir(fullPath);
    } else if (fullPath.endsWith('.tsx') || fullPath.endsWith('.ts')) {
      const content = fs.readFileSync(fullPath, 'utf8');
      
      const stringsRegex = /className={?(?:cn\()?['"`](.*?)['"`]/g;
      let match;
      while ((match = stringsRegex.exec(content)) !== null) {
        const classes = match[1].split(/\s+/).filter(Boolean);
        for (const cls of classes) {
          if (!cls.includes('${') && !cls.startsWith('styles.')) {
             // Only check valid looking tailwind classes
             if (/^[a-zA-Z0-9_[\]\.%/:#-]+$/.test(cls)) {
                if (/^[a-zA-Z0-9[&]/.test(cls) && !cls.includes('===') && !cls.includes('.id')) {
                    usedClasses.add({ name: cls, file: fullPath.replace(srcDir, '') });
                }
             }
          }
        }
      }
    }
  }
}

scanDir(srcDir);

let errors = 0;
for (const { name, file } of usedClasses) {
  if (['group', 'peer', 'toaster'].includes(name)) continue;
  
  // ignore complex arbitrary variants from shadcn like [&_tr]
  if (name.startsWith('[&') || name.startsWith('**:')) continue;

  if (!emittedClasses.has(name)) {
    console.error(`\x1b[31m[lint:css] Class '${name}' used in ${file} but not found in compiled CSS\x1b[0m`);
    errors++;
  }
}

if (errors > 0) {
  console.error(`\x1b[31m[lint:css] Failed with ${errors} undefined classes.\x1b[0m`);
  process.exit(1);
} else {
  console.log('\x1b[32m[lint:css] All classes are valid.\x1b[0m');
}
