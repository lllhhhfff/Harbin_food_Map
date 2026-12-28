const fs = require('node:fs');

let store = [];
try {
  store = JSON.parse(fs.readFileSync(process.env.HARBIN_SMOKE_SEED, 'utf8'));
} catch {
  store = [];
}

window.HarbinBridge = {
  listMarkers: () => JSON.stringify(store),
  saveMarkers: (json) => {
    store = JSON.parse(json);
    window.__smokeSaved = true;
    return true;
  },
  exportSubmission: (json, name) => {
    window.__smokeExport = { json, name };
    return 'TEST_EXPORTED';
  },
};
