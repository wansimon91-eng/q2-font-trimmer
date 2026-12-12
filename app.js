import { buildCharset } from './charsets.js';
import { inspectFont, subsetTTF } from './ttf-subsetter.js';

const $ = (id) => document.getElementById(id);

let loadedBuffer = null;
let loadedName = '';
let loadedInfo = null;
let lastOutputBytes = null;
let previewFontCounter = 0;

function fmtBytes(n) {
  if (n >= 1024 * 1024) return (n / (1024 * 1024)).toFixed(2) + ' MB';
  return (n / 1024).toFixed(1) + ' KB';
}

function showError(msg) {
  const box = $('errorBox');
  if (!msg) {
    box.classList.add('hidden');
    box.textContent = '';
  } else {
    box.textContent = msg;
    box.classList.remove('hidden');
  }
}

function renderFaceMeta() {
  if (!loadedInfo) return;
  const idx = parseInt($('faceSelect').value || '0', 10);
  const f = loadedInfo.faces[idx] || loadedInfo.faces[0];
  const ratioNote = f.spanRatio > 1.24 ? '偏小，建議開啟 Auto 校正' : '接近 Q2 原生比例';
  $('fontMeta').innerHTML = [
    `<span>字體：<strong>${f.name}</strong></span>`,
    `<span>字形數：${f.numGlyphs.toLocaleString()}</span>`,
    `<span>Unicode：${f.numCodepoints.toLocaleString()}</span>`,
    `<span>UPM：${f.upm}（比例 ${f.spanRatio.toFixed(2)}× · ${ratioNote}）</span>`,
    `<span>繁體：${f.hasTrad ? '✅' : '⚠️ 缺字'} · 簡體：${f.hasSimp ? '✅' : '⚠️ 缺字'}</span>`,
  ].join('');
}

async function applyPreviewFont(bytes) {
  const family = `Q2TrimPreview_${++previewFontCounter}`;
  const face = new FontFace(family, bytes);
  await face.load();
  document.fonts.add(face);
  $('q2Screen').style.fontFamily = `"${family}", sans-serif`;
}

async function handleFile(file) {
  showError('');
  $('resultCard').classList.add('hidden');
  $('downloadBtn').classList.add('hidden');
  lastOutputBytes = null;
  try {
    const buf = await file.arrayBuffer();
    const info = inspectFont(buf);
    loadedBuffer = buf;
    loadedName = file.name;
    loadedInfo = info;

    $('fontFileName').textContent = file.name;
    $('fontFileSize').textContent = fmtBytes(info.sizeBytes);
    $('fontInfo').classList.remove('hidden');

    const sel = $('faceSelect');
    sel.innerHTML = '';
    info.faces.forEach((f) => {
      const opt = document.createElement('option');
      opt.value = String(f.index);
      opt.textContent = `${f.name} (${f.numGlyphs.toLocaleString()} glyphs)`;
      sel.appendChild(opt);
    });
    $('facePickerWrap').classList.toggle('hidden', !info.isCollection);
    renderFaceMeta();
    $('trimBtn').disabled = false;

    if (!info.isCollection) {
      await applyPreviewFont(buf.slice(0));
    }
  } catch (err) {
    loadedBuffer = null;
    loadedInfo = null;
    $('fontInfo').classList.add('hidden');
    $('trimBtn').disabled = true;
    showError(err.message || String(err));
  }
}

// Drag & drop + click
const dropZone = $('dropZone');
const fileInput = $('fileInput');
dropZone.addEventListener('click', () => fileInput.click());
dropZone.addEventListener('keydown', (e) => {
  if (e.key === 'Enter' || e.key === ' ') fileInput.click();
});
fileInput.addEventListener('change', (e) => {
  if (e.target.files?.[0]) handleFile(e.target.files[0]);
});
dropZone.addEventListener('dragover', (e) => {
  e.preventDefault();
  dropZone.classList.add('drag');
});
dropZone.addEventListener('dragleave', () => dropZone.classList.remove('drag'));
dropZone.addEventListener('drop', (e) => {
  e.preventDefault();
  dropZone.classList.remove('drag');
  if (e.dataTransfer.files?.[0]) handleFile(e.dataTransfer.files[0]);
});

$('faceSelect').addEventListener('change', renderFaceMeta);

// Preset radio visual highlight
$('presetGroup').addEventListener('change', () => {
  document.querySelectorAll('.preset').forEach((el) => {
    el.classList.toggle('active', el.querySelector('input').checked);
  });
});

// Music folder filename scanner (extracts unique characters without reading audio data)
$('scanFolderBtn').addEventListener('click', () => $('folderInput').click());
$('folderInput').addEventListener('change', (e) => {
  const files = [...(e.target.files || [])];
  if (!files.length) return;
  const uniq = new Set($('extraChars').value);
  for (const f of files) {
    const rel = f.webkitRelativePath || f.name;
    for (const ch of rel) {
      if (ch.codePointAt(0) > 0x7E) uniq.add(ch);
    }
  }
  $('extraChars').value = [...uniq].join('');
  $('scanNote').textContent = `已掃描 ${files.length} 個檔案名稱，共收集 ${uniq.size} 個額外非 ASCII 字元`;
});

// Dark/Light Q2 screen toggle
document.querySelectorAll('.chip').forEach((btn) => {
  btn.addEventListener('click', () => {
    document.querySelectorAll('.chip').forEach((b) => b.classList.remove('active'));
    btn.classList.add('active');
    const sc = $('q2Screen');
    sc.classList.toggle('dark', btn.dataset.theme === 'dark');
    sc.classList.toggle('light', btn.dataset.theme === 'light');
  });
});

// Trim action
$('trimBtn').addEventListener('click', async () => {
  if (!loadedBuffer) return;
  showError('');
  $('trimBtn').disabled = true;
  $('trimBtn').textContent = '裁剪中...';
  await new Promise((r) => setTimeout(r, 20));
  try {
    const preset = document.querySelector('input[name="preset"]:checked').value;
    const extra = $('extraChars').value + $('customPreviewText').value;
    const codepoints = buildCharset(preset, extra);
    const faceIndex = parseInt($('faceSelect').value || '0', 10);
    const stripHinting = $('stripHinting').checked;
    const scalePct = parseInt($('scaleSelect').value, 10);

    const t0 = performance.now();
    const res = subsetTTF(loadedBuffer, { faceIndex, codepoints, stripHinting, scalePct });
    const dt = Math.round(performance.now() - t0);
    lastOutputBytes = res.bytes;

    const { stats } = res;
    const pctSaved = Math.max(0, Math.round((1 - stats.newSize / stats.origSize) * 100));
    $('resOrigSize').textContent = fmtBytes(stats.origSize);
    $('resNewSize').textContent = fmtBytes(stats.newSize);
    $('resSaved').textContent = `-${pctSaved}%`;

    const badges = [];
    badges.push(stats.q2Valid
      ? `<span class="ok-badge">✅ Q2 Pod SFNT 驗證通過</span>`
      : `<span class="warn-badge">⚠️ ${stats.q2Error}</span>`);
    badges.push(stats.newSize <= 6 * 1024 * 1024
      ? `<span class="ok-badge">✅ 支援 Theme Fonts (≤ 6 MiB)</span>`
      : `<span class="warn-badge">超過 6 MiB（僅套用 default.ttf）</span>`);
    badges.push(stats.newSize <= 16 * 1024 * 1024
      ? `<span class="ok-badge">✅ 符合 Toolbox 16 MiB 上限</span>`
      : `<span class="warn-badge">⚠️ 超過 16 MiB 上限</span>`);
    $('resBadges').innerHTML = badges.join('');

    $('resDetails').textContent =
      `字形：${stats.origGlyphs.toLocaleString()} → ${stats.newGlyphs.toLocaleString()} · ` +
      `收錄字元：${stats.mappedChars.toLocaleString()} · ` +
      `度量：asc ${stats.newAsc} / desc ${stats.newDesc} (UPM ${stats.upm}) · 耗時 ${dt} ms`;

    $('resultCard').classList.remove('hidden');
    $('downloadBtn').classList.remove('hidden');

    await applyPreviewFont(res.bytes.slice(0));
  } catch (err) {
    showError(err.message || String(err));
  } finally {
    $('trimBtn').disabled = false;
    $('trimBtn').textContent = '開始裁剪 / Trim for Q2';
  }
});

$('downloadBtn').addEventListener('click', () => {
  if (!lastOutputBytes) return;
  const base = loadedName.replace(/\.(ttf|ttc|otf)$/i, '');
  const preset = document.querySelector('input[name="preset"]:checked').value;
  const outName = `${base}-Q2-${preset}.ttf`;
  const blob = new Blob([lastOutputBytes], { type: 'font/ttf' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = outName;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 5000);
});
