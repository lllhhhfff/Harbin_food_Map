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
try {
  Object.defineProperty(window, '__GITHUB_CONFIG__', {
    get: () => ({ owner: 'testowner', repo: 'testrepo', branch: 'main', token: 'test-token' }),
    set: () => {},
    configurable: true,
  });
} catch (e) {
  // ignore
}
try {
  Object.defineProperty(window, '__GITEE_CONFIG__', {
    get: () => ({ owner: 'testowner', repo: 'testrepo', branch: 'main', token: 'test-gitee-token' }),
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

const github = {
  files: new Map(),
  calls: [],
  failNext: false,
  shaCounter: 0,
  decode: (base64) => Buffer.from(base64, 'base64').toString('utf8'),
};
window.__smokeGithub = github;

const gitee = {
  files: new Map(),
  calls: [],
  failNext: false,
  shaCounter: 0,
};
window.__smokeGitee = gitee;

const realFetch = window.fetch.bind(window);
window.fetch = async (input, init = {}) => {
  const url = typeof input === 'string' ? input : input && input.url ? input.url : String(input);
  const jsonResp = (status, obj) => new Response(JSON.stringify(obj), { status, headers: { 'Content-Type': 'application/json' } });
  if (url.startsWith('https://gitee.com/api/v5/')) {
    const method = (init.method || 'GET').toUpperCase();
    const match = url.match(/\/contents\/(.+?)(\?|$)/);
    const path = match ? decodeURIComponent(match[1]) : '';
    if (method === 'GET') {
      const file = gitee.files.get(path);
      if (!file) return jsonResp(404, { message: 'Not Found' });
      return jsonResp(200, { sha: file.sha, content: file.content });
    }
    if (method === 'POST' || method === 'PUT') {
      if (gitee.failNext) {
        gitee.failNext = false;
        return jsonResp(500, { message: '模拟 Gitee 故障' });
      }
      let body = {};
      try {
        body = JSON.parse(init.body || '{}');
      } catch {
        body = {};
      }
      const file = {
        sha: 'gsha-' + (++gitee.shaCounter),
        content: body.content || '',
        message: body.message || '',
        branch: body.branch || '',
        hadSha: !!body.sha,
      };
      gitee.files.set(path, file);
      gitee.calls.push({ method, path, hadSha: !!body.sha, message: file.message });
      return jsonResp(method === 'POST' ? 201 : 200, { content: { sha: file.sha, path } });
    }
    return jsonResp(405, { message: 'Method Not Allowed' });
  }
  if (!url.startsWith('https://api.github.com/')) {
    return realFetch(input, init);
  }
  const method = (init.method || 'GET').toUpperCase();
  const match = url.match(/\/contents\/(.+?)(\?|$)/);
  const path = match ? decodeURIComponent(match[1]) : '';
  if (method === 'GET') {
    const file = github.files.get(path);
    if (!file) return jsonResp(404, { message: 'Not Found' });
    return jsonResp(200, { sha: file.sha, content: file.content });
  }
  if (method === 'PUT') {
    if (github.failNext) {
      github.failNext = false;
      return jsonResp(500, { message: '模拟 GitHub 故障' });
    }
    let body = {};
    try {
      body = JSON.parse(init.body || '{}');
    } catch {
      body = {};
    }
    const file = {
      sha: 'sha-' + (++github.shaCounter),
      content: body.content || '',
      message: body.message || '',
      branch: body.branch || '',
      hadSha: !!body.sha,
    };
    github.files.set(path, file);
    github.calls.push({ method, path, hadSha: !!body.sha, message: file.message });
    return jsonResp(201, { content: { sha: file.sha, path } });
  }
  return jsonResp(405, { message: 'Method Not Allowed' });
};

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
