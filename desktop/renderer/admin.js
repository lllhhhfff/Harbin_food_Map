const CATEGORY_LABEL = { food: '美食', fun: '好玩' };
const TYPE_LABEL = { add: '新增', update: '修改', delete: '删除' };

const messageEl = document.getElementById('message');
const submissionList = document.getElementById('submission-list');
const resultCard = document.getElementById('result-card');
const resultText = document.getElementById('result-text');
const resultLog = document.getElementById('result-log');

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

function formatTime(iso) {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso || '';
  const pad = (n) => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

function showMessage(text, type = 'success') {
  messageEl.hidden = false;
  messageEl.className = `message message-${type}`;
  messageEl.textContent = text;
}

function clearMessage() {
  messageEl.hidden = true;
}

function showResult(text, log, isError = false) {
  resultCard.hidden = false;
  resultText.textContent = text;
  resultText.style.color = isError ? '#c92a2a' : '#343a40';
  resultLog.hidden = !log;
  resultLog.textContent = log || '';
}

function renderMarkerDetails(marker) {
  const wrap = el('div', 'marker-details');
  const position = Number.isFinite(Number(marker.lng)) && Number.isFinite(Number(marker.lat))
    ? `${Number(marker.lng).toFixed(5)}, ${Number(marker.lat).toFixed(5)}`
    : `${marker.x ?? '?'}, ${marker.y ?? '?'}`;
  const rows = [
    ['分类', categoryLabel(marker.category)],
    ['城市', marker.city || '哈尔滨市'],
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

function renderChangeItem(item) {
  const li = el('li', 'change-item');
  const label = el('label', 'change-main');
  const checkbox = document.createElement('input');
  checkbox.type = 'checkbox';
  checkbox.checked = true;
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
    body.appendChild(el('div', 'muted', '同意后将从已发布数据中删除该标记：'));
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

async function resolveSubmission(sub, action, keys, buttons) {
  clearMessage();
  const originalTexts = buttons.map((b) => b.textContent);
  for (const b of buttons) b.disabled = true;
  const clicked = action === 'approve' ? buttons[0] : buttons[1];
  if (clicked) clicked.textContent = '处理中…';
  try {
    const res = await window.adminAPI.resolveSubmission({ file: sub.file, location: sub.location, action, keys });
    if (!res.ok) {
      showMessage(res.error || '处理失败', 'error');
      showResult(res.error || '处理失败', res.log || '', true);
    } else {
      const remainText = res.remaining > 0 ? `该提交还剩 ${res.remaining} 项待处理` : '该提交已全部处理';
      const warnText = res.warning ? `（提示：${res.warning}）` : '';
      if (action === 'approve') {
        const skippedText = res.skipped ? `，跳过 ${res.skipped} 项重复/无效` : '';
        const publishedText = res.published ? '，已提交并推送到 Gitee/GitHub' : '（数据无变化）';
        const text = `已同意 ${res.applied} 项${skippedText}，${remainText}${publishedText}。${warnText}`;
        showMessage(text, 'success');
        showResult(text, res.log || '');
      } else {
        const text = `已忽略 ${res.ignored} 项，${remainText}${res.published ? '，已提交并推送到 Gitee/GitHub' : '。'}${warnText}`;
        showMessage(text, 'success');
        showResult(text, res.log || '');
      }
    }
  } catch (err) {
    showMessage(`处理失败：${err.message}`, 'error');
    showResult(`处理失败：${err.message}`, '', true);
  }
  await refresh();
}

function renderSubmissions() {
  submissionList.textContent = '';
  const repoWarning = document.getElementById('repo-warning');
  const pathEl = document.getElementById('submissions-path');
  if (!state.repoRoot) {
    repoWarning.hidden = false;
    repoWarning.textContent = '未找到 GitHub 项目目录（需包含 .git 和 desktop 文件夹）。请点击右上角「选择项目目录…」指定项目根目录（例如 F:\\HarbinMap），才能刷新/发布到 GitHub。';
    pathEl.textContent = '';
  } else {
    repoWarning.hidden = true;
    pathEl.textContent = `GitHub 提交目录：${state.submissionsDir}　|　收件箱：${state.inboxDir}`;
  }

  if (!state.submissions.length) {
    submissionList.appendChild(
      el('p', 'empty', '暂无待审建议。用户可以打开手机 App 提交建议后，点击右上角「刷新 GitHub 提交」；也可以把微信收到的提交文件放入收件箱或点「导入提交文件…」。')
    );
    return;
  }

  for (const sub of state.submissions) {
    const card = el('div', 'card');
    const head = el('div', 'card-head');
    head.appendChild(el('h3', 'card-title', sub.file));
    head.appendChild(el('span', 'card-count', sub.location === 'github' ? '来自 GitHub' : '收件箱导入'));

    if (sub.error) {
      card.appendChild(head);
      card.appendChild(el('p', 'muted', `无法读取：${sub.error}`));
      submissionList.appendChild(card);
      continue;
    }

    if (sub.meta) {
      const parts = [];
      if (sub.meta.author) parts.push(`提交人：${sub.meta.author}`);
      if (sub.meta.createdAt) parts.push(`时间：${formatTime(sub.meta.createdAt)}`);
      parts.push(`待审 ${sub.items.length} 项`);
      head.appendChild(el('span', 'card-note', parts.join(' · ')));
    } else {
      head.appendChild(el('span', 'card-note', `旧格式提交 · 待审 ${sub.items.length} 项`));
    }
    const notes = [];
    if (sub.missingLocal > 0) notes.push(`提交中缺少 ${sub.missingLocal} 个本地标记（可能是旧副本，不视为删除）`);
    if (sub.invalidCount > 0) notes.push(`已忽略 ${sub.invalidCount} 条无效/已处理项`);
    if (notes.length) head.appendChild(el('span', 'card-note', notes.join('；')));
    card.appendChild(head);

    const list = el('ul', 'change-list');
    for (const item of sub.items) list.appendChild(renderChangeItem(item));
    card.appendChild(list);

    const actions = el('div', 'card-actions');
    const approveBtn = el('button', 'btn btn-primary', '同意选中项');
    approveBtn.type = 'button';
    const ignoreBtn = el('button', 'btn btn-light', '忽略选中项');
    ignoreBtn.type = 'button';
    const collectKeys = () =>
      new Set([...card.querySelectorAll('input[data-key]:checked')].map((input) => input.dataset.key));

    approveBtn.addEventListener('click', () => {
      const keys = [...collectKeys()];
      if (!keys.length) {
        showMessage('请先勾选要同意的改动', 'error');
        return;
      }
      resolveSubmission(sub, 'approve', keys, [approveBtn, ignoreBtn]);
    });
    ignoreBtn.addEventListener('click', () => {
      const keys = [...collectKeys()];
      if (!keys.length) {
        showMessage('请先勾选要忽略的改动', 'error');
        return;
      }
      resolveSubmission(sub, 'ignore', keys, [approveBtn, ignoreBtn]);
    });
    actions.append(approveBtn, ignoreBtn);
    card.appendChild(actions);
    submissionList.appendChild(card);
  }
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
    renderSubmissions();
  } catch (err) {
    showMessage(`读取状态失败：${err.message}`, 'error');
  }
}

document.getElementById('btn-refresh').addEventListener('click', () => {
  clearMessage();
  refresh();
});

document.getElementById('btn-refresh-github').addEventListener('click', async () => {
  clearMessage();
  const btn = document.getElementById('btn-refresh-github');
  btn.disabled = true;
  btn.textContent = '正在刷新…';
  try {
    const res = await window.adminAPI.refreshRepo();
    if (!res.ok) {
      showMessage(res.error || '刷新失败', 'error');
      showResult(res.error || '刷新失败', res.log || '', true);
    } else {
      const summary = res.log && res.log !== '已是最新' ? res.log : '已是最新';
      showMessage('已从 Gitee 刷新提交列表。', 'success');
      showResult('已从 Gitee 刷新提交列表', summary, false);
    }
  } catch (err) {
    showMessage(`刷新失败：${err.message}`, 'error');
  }
  btn.disabled = false;
  btn.textContent = '刷新 Gitee 提交';
  await refresh();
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

refresh();
