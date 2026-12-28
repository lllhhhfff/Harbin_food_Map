const fs = require('node:fs');

try {
  Object.defineProperty(window, '__AMAP_CONFIG__', {
    get: () => null,
    set: () => {},
    configurable: true,
  });
} catch (e) {
  // ignore
}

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
  requestLatestMarkers: () => {
    setTimeout(() => {
      let content;
      try {
        content = fs.readFileSync(process.env.HARBIN_SMOKE_REMOTE_FILE, 'utf8');
      } catch {
        content = '!ERROR 无法读取测试远程数据';
      }
      if (typeof window.__onRemoteMarkers !== 'function') return;
      if (content.startsWith('!ERROR')) {
        window.__onRemoteMarkers(null, content.slice(6).trim());
      } else {
        window.__onRemoteMarkers(content, null);
      }
    }, 30);
  },
};
