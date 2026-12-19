const fs = require('node:fs');
const path = require('node:path');

// Fail immediately when another writer owns the lock.
function withProjectWriteLock(projectRoot, action) {
  const lock = path.join(projectRoot, '.movement-flow-write.lock');
  let fd;
  try { fd = fs.openSync(lock, 'wx'); }
  catch (error) {
    if (error.code !== 'EEXIST') throw error;
    throw Object.assign(new Error('This project is being saved by another window. Retry after that save finishes. If a process crashed, preserve the project before removing its stale .movement-flow-write.lock.'), { code: 'PROJECT_BUSY' });
  }
  try { fs.writeFileSync(fd, String(process.pid)); return action(); }
  finally { fs.closeSync(fd); fs.unlinkSync(lock); }
}
module.exports = { withProjectWriteLock };
