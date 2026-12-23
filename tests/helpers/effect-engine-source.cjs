const fs = require('node:fs');
const path = require('node:path');

function transformModuleSource(source) {
  return source
    .replace(/^\s*import\s+\{[^}]+\}\s+from\s+["']\.\/(?:effect-media|wipe-mask|slide-motion|movement-sound)\.js["'];?\s*$/gm, '')
    .replace(/\bexport\s+(?=(?:const|function)\b)/g, '');
}

function loadEffectEngineSource(enginePath) {
  const helperPath = path.join(path.dirname(enginePath), 'effect-media.js');
  const helpers = [helperPath];
  const source = fs.readFileSync(enginePath, 'utf8');
  for (const helper of ['wipe-mask.js', 'movement-sound.js', 'slide-motion.js']) {
    if (source.includes('./' + helper)) helpers.push(path.join(path.dirname(enginePath), helper));
  }
  return [...helpers, enginePath]
    .map(filename => transformModuleSource(fs.readFileSync(filename, 'utf8')))
    .join('\n\n');
}

module.exports = { loadEffectEngineSource };
