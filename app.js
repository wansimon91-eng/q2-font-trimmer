import { buildCharset } from './charsets.js';
import { LANGS, STRINGS, t } from './i18n.js';
import { inspectFont, subsetTTF } from './ttf-subsetter.js';

const $ = (id) => document.getElementById(id);

let currentLang = localStorage.getItem('q2ft_lang') || 'en';
if (!STRINGS[currentLang]) currentLang = 'en';

let loadedBuffer = null;
let loadedName = '';
let loadedInfo = null;
let lastOutputBytes = null;
let lastStats = null;
let lastDurationMs = 0;
let lastScanStats = null;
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

function applyLanguage(lang) {
  currentLang = STRINGS[lang] ? lang : 'en';
  localStorage.setItem('q2ft_lang', currentLang);
  document.documentElement.lang = currentLang;
  document.title = t(currentLang, 'pageTitle');

  document.querySelectorAll('[data-i18n]').forEach((el) => {
    el.textContent = t(currentLang, el.dataset.i18n);
  });
  document.querySelectorAll('[data-i18n-html]').forEach((el) => {
    el.innerHTML = t(currentLang, el.dataset.i18nHtml);
  });
  document.querySelectorAll('[data-i18n-placeholder]').forEach((el) => {
    el.placeholder = t(currentLang, el.dataset.i18nPlaceholder);
  });

  // Update preview default text only if user hasn't edited it to something custom
  const prevInput = $('customPreviewText');
  const allDefaults = Object.values(STRINGS).map((s) => s.previewInputDefault);
  if (allDefaults.includes(prevInput.value)) {
    prevInput.value = t(currentLang, 'previewInputDefault');
  }

  document.querySelectorAll('.lang-btn').forEach((btn) => {
    btn.classList.toggle('active', btn.dataset.lang === currentLang);
  });

  renderFaceMeta();
  renderResultSummary();
  renderPreviewCoverage();
  if (lastScanStats) {
    $('scanNote').textContent = t(currentLang, 'scanDone', lastScanStats);
  }
}

function initLangBar() {
  const bar = $('langBar');
  bar.innerHTML = '';
  for (const item of LANGS) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'lang-btn';
    btn.dataset.lang = item.code;
    btn.textContent = item.label;
    btn.addEventListener('click', () => applyLanguage(item.code));
    bar.appendChild(btn);
  }
}

function computeEffectiveSpan(upm, origAsc, origDesc, scalePct) {
  if (scalePct > 0) {
    return Math.max(16, Math.min(32000, Math.round(upm * (299 / 256) * (100 / scalePct))));
  }
  const span = origAsc - origDesc;
  return span > 0 ? span : Math.round(upm * (299 / 256));
}

// Match Q2 Pod's stb_truetype scaling (pixelHeight / (ascent - descent)) in CSS
// where CSS font-size scales by (fontSize / UPM): cssPx = q2Px * UPM / effSpan.
function updatePreviewScale() {
  let factor = 256 / 299; // Q2 stock default ratio
  if (loadedInfo) {
    const idx = parseInt($('faceSelect').value || '0', 10);
    const f = loadedInfo.faces[idx] || loadedInfo.faces[0];
    const scalePct = parseInt($('scaleSelect').value || '100', 10);
    const effSpan = computeEffectiveSpan(f.upm, f.ascent, f.descent, scalePct);
    factor = f.upm / effSpan;
  }
  const sc = $('q2Screen');
  sc.style.setProperty('--q2-title-px', `${(20 * factor).toFixed(2)}px`);
  sc.style.setProperty('--q2-sub-px', `${(15 * factor).toFixed(2)}px`);
  sc.style.setProperty('--q2-input-px', `${(17 * factor).toFixed(2)}px`);
}

function getPreviewLines() {
  return [
    { id: 'prevLine1', text: 'Aa 繁體 简体 日本語 한국어' },
    { id: 'prevLine2', text: t(currentLang, 'previewLine2') },
    { id: 'prevLine3', text: t(currentLang, 'previewLine3') },
  ];
}

function getSelectedPreset() {
  return document.querySelector('input[name="preset"]:checked')?.value || 'compact';
}

function getActiveFaceCodepoints() {
  if (!loadedInfo) return null;
  const idx = parseInt($('faceSelect').value || '0', 10);
  const f = loadedInfo.faces[idx] || loadedInfo.faces[0];
  return f?.codepoints || null;
}

function renderMaskedLine(el, text, allowedSet, fontCodepoints) {
  el.textContent = '';
  const frag = document.createDocumentFragment();
  for (const ch of text) {
    const cp = ch.codePointAt(0);
    if (cp <= 0x20) {
      frag.appendChild(document.createTextNode(ch));
      continue;
    }
    const inPreset = allowedSet.has(cp);
    const inFont = !fontCodepoints || fontCodepoints.has(cp);
    if (inPreset && inFont) {
      frag.appendChild(document.createTextNode(ch));
    } else {
      const span = document.createElement('span');
      span.className = 'missing-glyph';
      span.textContent = '□';
      span.title = t(currentLang, inPreset ? 'missingFontTip' : 'missingPresetTip', { ch });
      frag.appendChild(span);
    }
  }
  el.appendChild(frag);
}

function renderPreviewCoverage() {
  const preset = getSelectedPreset();
  const extra = $('extraChars').value;
  const allowedSet = buildCharset(preset, extra);
  const fontCodepoints = getActiveFaceCodepoints();

  for (const line of getPreviewLines()) {
    const el = $(line.id);
    if (el) renderMaskedLine(el, line.text, allowedSet, fontCodepoints);
  }

  // Check custom preview input for missing characters
  const customText = $('customPreviewText').value || '';
  const missingUnique = [];
  const seen = new Set();
  for (const ch of customText) {
    const cp = ch.codePointAt(0);
    if (cp <= 0x20 || seen.has(ch)) continue;
    const inPreset = allowedSet.has(cp);
    const inFont = !fontCodepoints || fontCodepoints.has(cp);
    if (!inPreset || !inFont) {
      seen.add(ch);
      missingUnique.push(ch);
    }
  }
  const renderEl = $('customPreviewRender');
  if (renderEl) {
    if (missingUnique.length > 0) {
      const shown = missingUnique.slice(0, 12).join(' ') + (missingUnique.length > 12 ? '…' : '');
      renderEl.textContent = t(currentLang, 'customMissingNote', {
        count: missingUnique.length,
        chars: shown,
      });
      renderEl.classList.remove('hidden');
    } else {
      renderEl.textContent = '';
      renderEl.classList.add('hidden');
    }
  }

  // Coverage summary pills under the Q2 bezel
  const covEl = $('previewCoverage');
  if (covEl) {
    const hasCJK = preset !== 'latin';
    const hasJP = preset !== 'latin';
    const hasKR = preset === 'compact-kr' || preset === 'full-cjk-kr';
    const items = [
      { key: 'covLatin', on: true },
      { key: 'covCJK', on: hasCJK },
      { key: 'covJP', on: hasJP },
      { key: 'covKR', on: hasKR },
    ];
    covEl.innerHTML = items
      .map((it) => `<span class="cov-pill ${it.on ? 'on' : 'off'}">${it.on ? '✓' : '✕'} ${t(currentLang, it.key)}</span>`)
      .join('');
  }
}

function renderFaceMeta() {
  if (!loadedInfo) return;
  const idx = parseInt($('faceSelect').value || '0', 10);
  const f = loadedInfo.faces[idx] || loadedInfo.faces[0];
  const ratioNote = f.spanRatio > 1.24 ? t(currentLang, 'metaSmallNote') : t(currentLang, 'metaNativeNote');
  $('fontMeta').innerHTML = [
    `<span>${t(currentLang, 'metaFont')} <strong>${f.name}</strong></span>`,
    `<span>${t(currentLang, 'metaGlyphs')} ${f.numGlyphs.toLocaleString()}</span>`,
    `<span>${t(currentLang, 'metaUnicode')} ${f.numCodepoints.toLocaleString()}</span>`,
    `<span>UPM ${f.upm} (${f.spanRatio.toFixed(2)}× · ${ratioNote})</span>`,
    `<span>${t(currentLang, 'metaTrad')} ${f.hasTrad ? '✅' : t(currentLang, 'metaMissing')} · ${t(currentLang, 'metaSimp')} ${f.hasSimp ? '✅' : t(currentLang, 'metaMissing')}</span>`,
  ].join('');
  updatePreviewScale();
  renderPreviewCoverage();
}

function renderResultSummary() {
  if (!lastStats) return;
  const stats = lastStats;
  const pctSaved = Math.max(0, Math.round((1 - stats.newSize / stats.origSize) * 100));
  $('resOrigSize').textContent = fmtBytes(stats.origSize);
  $('resNewSize').textContent = fmtBytes(stats.newSize);
  $('resSaved').textContent = `-${pctSaved}%`;

  const badges = [];
  badges.push(stats.q2Valid
    ? `<span class="ok-badge">${t(currentLang, 'badgeQ2Ok')}</span>`
    : `<span class="warn-badge">⚠️ ${stats.q2Error}</span>`);
  badges.push(stats.newSize <= 6 * 1024 * 1024
    ? `<span class="ok-badge">${t(currentLang, 'badgeThemeOk')}</span>`
    : `<span class="warn-badge">${t(currentLang, 'badgeThemeWarn')}</span>`);
  badges.push(stats.newSize <= 16 * 1024 * 1024
    ? `<span class="ok-badge">${t(currentLang, 'badgeLimitOk')}</span>`
    : `<span class="warn-badge">${t(currentLang, 'badgeLimitWarn')}</span>`);
  $('resBadges').innerHTML = badges.join('');

  $('resDetails').textContent = t(currentLang, 'detailLine', {
    og: stats.origGlyphs.toLocaleString(),
    ng: stats.newGlyphs.toLocaleString(),
    mc: stats.mappedChars.toLocaleString(),
    asc: stats.newAsc,
    desc: stats.newDesc,
    upm: stats.upm,
    ms: lastDurationMs,
  });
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
  lastStats = null;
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
    renderPreviewCoverage();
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
$('scaleSelect').addEventListener('change', updatePreviewScale);

$('presetGroup').addEventListener('change', () => {
  document.querySelectorAll('.preset').forEach((el) => {
    el.classList.toggle('active', el.querySelector('input').checked);
  });
  renderPreviewCoverage();
});

$('extraChars').addEventListener('input', renderPreviewCoverage);
$('customPreviewText').addEventListener('input', renderPreviewCoverage);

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
  lastScanStats = { files: files.length, chars: uniq.size };
  $('scanNote').textContent = t(currentLang, 'scanDone', lastScanStats);
  renderPreviewCoverage();
});

document.querySelectorAll('.chip').forEach((btn) => {
  btn.addEventListener('click', () => {
    document.querySelectorAll('.chip').forEach((b) => b.classList.remove('active'));
    btn.classList.add('active');
    const sc = $('q2Screen');
    sc.classList.toggle('dark', btn.dataset.theme === 'dark');
    sc.classList.toggle('light', btn.dataset.theme === 'light');
  });
});

$('trimBtn').addEventListener('click', async () => {
  if (!loadedBuffer) return;
  showError('');
  $('trimBtn').disabled = true;
  $('trimBtn').textContent = t(currentLang, 'trimming');
  await new Promise((r) => setTimeout(r, 20));
  try {
    const preset = getSelectedPreset();
    const extra = $('extraChars').value;
    const codepoints = buildCharset(preset, extra);
    const faceIndex = parseInt($('faceSelect').value || '0', 10);
    const stripHinting = $('stripHinting').checked;
    const scalePct = parseInt($('scaleSelect').value, 10);

    const t0 = performance.now();
    const res = subsetTTF(loadedBuffer, { faceIndex, codepoints, stripHinting, scalePct });
    lastDurationMs = Math.round(performance.now() - t0);
    lastOutputBytes = res.bytes;
    lastStats = res.stats;

    renderResultSummary();
    $('resultCard').classList.remove('hidden');
    $('downloadBtn').classList.remove('hidden');

    await applyPreviewFont(res.bytes.slice(0));
  } catch (err) {
    showError(err.message || String(err));
  } finally {
    $('trimBtn').disabled = false;
    $('trimBtn').textContent = t(currentLang, 'trimBtn');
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

initLangBar();
applyLanguage(currentLang);
updatePreviewScale();
renderPreviewCoverage();
