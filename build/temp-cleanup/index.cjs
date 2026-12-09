const { rm, rmSync } = require('node:fs');

// Squirrel's temp dependency calls rimraf's legacy callback and sync APIs.
// Its paths are literal temporary files and directories.
function removalOptions({ maxBusyTries = 3 }) {
  return { recursive: true, force: true, maxRetries: maxBusyTries };
}

function remove(path, options, callback) {
  rm(path, removalOptions(options), callback);
}

remove.sync = (path, options) => rmSync(path, removalOptions(options));

module.exports = remove;
