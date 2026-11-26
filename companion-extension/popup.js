const input = document.getElementById('origin-input');
const button = document.getElementById('grant-btn');
const statusEl = document.getElementById('status');

button.addEventListener('click', async () => {
  const raw = (input.value || '').trim();
  if (!raw) {
    statusEl.textContent = '请输入有效的 https:// 或 http:// 服务器地址';
    statusEl.style.color = '#f48771';
    return;
  }
  let parsed;
  try {
    parsed = new URL(raw);
  } catch {
    statusEl.textContent = 'URL 格式无效';
    statusEl.style.color = '#f48771';
    return;
  }
  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
    statusEl.textContent = '仅支持 https:// 或 http:// 协议';
    statusEl.style.color = '#f48771';
    return;
  }
  const pattern = `${parsed.origin}/*`;
  const granted = await chrome.permissions.request({ origins: [pattern] });
  if (granted) {
    statusEl.textContent = `已授权 ${parsed.origin}，现在可直接在 ANH Lite 同步`;
    statusEl.style.color = '#4ec9b0';
  } else {
    statusEl.textContent = '授权已取消';
    statusEl.style.color = '#cca700';
  }
});
