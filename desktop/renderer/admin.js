const CATEGORY_LABEL = { food: '美食', fun: '好玩' };
const TYPE_LABEL = { add: '新增', update: '修改', delete: '删除' };

const messageEl = document.getElementById('message');
const inboxList = document.getElementById('inbox-list');
const ownList = document.getElementById('own-list');
const uploadBar = document.getElementById('upload-bar');
const uploadBtn = document.getElementById('btn-upload');
const uploadResult = document.getElementById('upload-result');
const uploadResultText = document.getElementById('upload-result-text');
const uploadLog = document.getElementById('upload-log');

let state = null;

function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

function categoryLabel(value) {
  return CATEGORY_LABEL[value] ?? String(value ?? '');
}

function showMessage(text, type = 'success') {
  messageEl.hidden = false;
  messageEl.className = `message message-${type}`;
  messageEl.textContent = text;
}

function clearMessage() {
  messageEl.hidden = true;
}

function renderMarkerDetails(marker) {
  const wrap = el('div', 'marker-details');
  const position = Number.isFinite(Number(marker.lng)) && Number.isFinite(Number(marker.lat))
    ? `${Number(marker.lng).toFixed(5)}, ${Number(marker.lat).toFixed(5)}`
    : `${marker.x ?? '?'}, ${marker.y ?? '?'}`;
  const rows = [
    ['分类', categoryLabel(marker.category)],
    ['区域', marker.area || '（未分区）'],
    ['添加人', marker.author || '（未填写）'],
    ['备注', marker.note || '（无）'],
    ['位置', position],
  ];
  for (const [label, value] of rows) {
    const kv = el('div', 'kv');
    kv.append(el('span', 'kv-label', label), el('span', 'kv-value', value));
    wrap.appendChild(kv);
  }
  return wrap;
}

function renderChangeItem(item, checked) {
  const li = el('li', 'change-item');

  const label = el('label', 'change-main');
  const checkbox = document.createElement('input');
  checkbox.type = 'checkbox';
  checkbox.checked = checked;
  checkbox.dataset.key = item.key;
  label.append(checkbox, el('span', `badge badge-${item.type}`, TYPE_LABEL[item.type]), el('span', 'change-title', item.marker.name));
  li.appendChild(label);

  const body = el('div', 'change-body');
  if (item.type === 'update') {
    for (const field of item.fields) {
      const row = el('div', 'field-diff');
      row.append(
        el('span', 'field-label', `${field.label}：`),
        el('span', 'field-before', field.before),
        el('span', 'field-arrow', '→'),
        el('span', 'field-after', field.after)
      );
      body.appendChild(row);
    }
  } else if (item.type === 'delete') {
    body.appendChild(el('div', 'muted', '将从已发布数据中删除：'));
    body.appendChild(renderMarkerDetails(item.marker));
  } else {
    body.appendChild(renderMarkerDetails(item.marker));
  }
  li.appendChild(body);
  return li;
}

function renderHeader() {
  document.getElementById('repo-root').textContent = state.repoRoot || '未找到（请选择项目目录）';
  document.getElementById('repo-branch').textContent = state.repoBranch || '—';
  document.getElementById('local-count').textContent = `${state.localCount} 个`;
  document.getElementById('shared-count').textContent = state.repoRoot
    ? `${state.sharedCount} 个${state.sharedExists ? '' : '（尚未创建）'}`
    : '—';
}

function renderInbox() {
  inboxList.textContent = '';
  document.getElementById('inbox-path').textContent = `收件箱：${state.inboxDir}`;

  const processedHint = document.getElementById('processed-hint');
  if (state.processedSubmissions > 0) {
    processedHint.hidden = false;
    processedHint.textContent = `另有 ${state.processedSubmissions} 个提交与本地数据一致（已处理），无需审核。`;
  } else {
    processedHint.hidden = true;
  }

  if (!state.submissions.length) {
    inboxList.appendChild(
      el(
        'p',
        'empty',
        '收件箱里没有待审核的提交。把别人发回来的 markers.json 放进收件箱文件夹，或点击右上角「导入提交文件…」。'
      )
    );
    return;
  }

  for (const sub of state.submissions) {
    const card = el('div', 'card');
    const head = el('div', 'card-head');
    head.appendChild(el('h3', 'card-title', sub.file));

    if (sub.error) {
      card.appendChild(head);
      card.appendChild(el('p', 'muted', `无法读取：${sub.error}`));
      inboxList.appendChild(card);
      continue;
    }

    head.appendChild(el('span', 'card-count', `${sub.items.length} 项待审`));
    const notes = [];
    if (sub.missingLocal > 0) notes.push(`提交中缺少 ${sub.missingLocal} 个本地标记（可能是旧副本，不视为删除）`);
    if (sub.invalidCount > 0) notes.push(`已忽略 ${sub.invalidCount} 条无效记录`);
    if (notes.length) head.appendChild(el('span', 'card-note', notes.join('；')));
    card.appendChild(head);

    const list = el('ul', 'change-list');
    for (const item of sub.items) list.appendChild(renderChangeItem(item, true));
    card.appendChild(list);

    const actions = el('div', 'card-actions');
    const approveBtn = el('button', 'btn btn-primary', '批准选中项');
    approveBtn.type = 'button';
    approveBtn.addEventListener('click', async () => {
      const checkedKeys = new Set(
        [...card.querySelectorAll('input[data-key]:checked')].map((input) => input.dataset.key)
      );
      const items = sub.items
        .filter((item) => checkedKeys.has(item.key))
        .map((item) => ({ type: item.type, marker: item.marker }));
      if (!items.length) {
        showMessage('请先勾选要批准的改动', 'error');
        return;
      }
      clearMessage();
      approveBtn.disabled = true;
      approveBtn.textContent = '批准中…';
      try {
        const res = await window.adminAPI.approve(items);
        if (!res.ok) {
          showMessage(res.error || '批准失败', 'error');
          approveBtn.disabled = false;
          approveBtn.textContent = '批准选中项';
          return;
        }
        const skippedText = res.skipped ? `（跳过 ${res.skipped} 项重复或无效改动）` : '';
        showMessage(`已批准 ${res.applied} 项${skippedText}，已合并到本地数据。`, 'success');
      } catch (err) {
        showMessage(`批准失败：${err.message}`, 'error');
        approveBtn.disabled = false;
        approveBtn.textContent = '批准选中项';
        return;
      }
      await refresh();
    });
    actions.appendChild(approveBtn);
    card.appendChild(actions);

    inboxList.appendChild(card);
  }
}

function renderOwn() {
  ownList.textContent = '';
  const repoWarning = document.getElementById('repo-warning');
  const sharedPathEl = document.getElementById('shared-path');

  if (!state.repoRoot) {
    repoWarning.hidden = false;
    repoWarning.textContent =
      '未找到 GitHub 项目目录（需包含 .git 和 desktop 文件夹）。请点击右上角「选择项目目录…」指定项目根目录（例如 F:\\HarbinMap），才能上传到 GitHub。';
    sharedPathEl.textContent = '';
    uploadBar.hidden = true;
    return;
  }

  repoWarning.hidden = true;
  sharedPathEl.textContent = state.sharedPath
    ? `已发布文件：${state.sharedPath}${state.sharedExists ? '' : '（尚未创建，首次上传时自动生成）'}`
    : '';

  if (!state.ownChanges.length) {
    ownList.appendChild(el('p', 'empty', '本地数据与仓库中已发布的数据一致，没有待上传的改动。'));
    uploadBar.hidden = true;
    return;
  }

  const list = el('ul', 'change-list');
  for (const change of state.ownChanges) list.appendChild(renderChangeItem(change, true));
  ownList.appendChild(list);
  uploadBar.hidden = false;
  document.getElementById('own-check-all').checked = true;
}

async function refresh() {
  try {
    const res = await window.adminAPI.getState();
    if (!res.ok) {
      showMessage(res.error || '读取状态失败', 'error');
      return;
    }
    state = res;
    renderHeader();
    renderInbox();
    renderOwn();
  } catch (err) {
    showMessage(`读取状态失败：${err.message}`, 'error');
  }
}

async function handleUpload() {
  const keys = [...ownList.querySelectorAll('input[data-key]:checked')].map((input) => input.dataset.key);
  if (!keys.length) {
    showMessage('请先勾选要上传的改动', 'error');
    return;
  }

  clearMessage();
  uploadBtn.disabled = true;
  uploadBtn.textContent = '正在上传到 GitHub…';
  let res;
  try {
    res = await window.adminAPI.upload(keys);
  } catch (err) {
    res = { ok: false, error: `上传失败：${err.message}` };
  }
  uploadBtn.disabled = false;
  uploadBtn.textContent = '批准并上传到 GitHub';

  uploadResult.hidden = false;
  if (res.ok) {
    if (res.pushed) {
      const summary = `新增 ${res.added}，修改 ${res.updated}，删除 ${res.deleted}`;
      showMessage(`上传成功：已批准并推送到 GitHub（${summary}）。`, 'success');
      uploadResultText.textContent = `已推送到 GitHub：${summary}`;
    } else {
      showMessage('没有需要提交的变化。', 'success');
      uploadResultText.textContent = '没有需要提交的变化。';
    }
  } else {
    showMessage(res.error || '上传失败', 'error');
    uploadResultText.textContent = res.error || '上传失败';
  }
  uploadLog.hidden = !res.log;
  uploadLog.textContent = res.log || '';
  uploadResult.scrollIntoView({ behavior: 'smooth', block: 'nearest' });

  await refresh();
}

document.getElementById('btn-refresh').addEventListener('click', () => {
  clearMessage();
  refresh();
});

document.getElementById('btn-import').addEventListener('click', async () => {
  clearMessage();
  const res = await window.adminAPI.importFile();
  if (!res.ok) showMessage(res.error || '导入失败', 'error');
  else if (!res.canceled) showMessage(`已导入提交文件：${res.imported}`, 'success');
  await refresh();
});

document.getElementById('btn-open-inbox').addEventListener('click', async () => {
  const res = await window.adminAPI.openInbox();
  if (!res.ok) showMessage(res.error || '打开文件夹失败', 'error');
});

document.getElementById('btn-choose-repo').addEventListener('click', async () => {
  clearMessage();
  const res = await window.adminAPI.chooseRepo();
  if (!res.ok) showMessage(res.error || '选择失败', 'error');
  else if (!res.canceled) showMessage('已更新项目目录。', 'success');
  await refresh();
});

document.getElementById('own-check-all').addEventListener('change', (event) => {
  for (const input of ownList.querySelectorAll('input[data-key]')) {
    input.checked = event.target.checked;
  }
});

uploadBtn.addEventListener('click', handleUpload);

refresh();
