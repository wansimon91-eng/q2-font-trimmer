// Pure-JS TrueType (.ttf / .ttc) Subsetter + Q2 Pod Scale Normalizer + Validator
// Runs 100% locally in the browser with zero external dependencies.

const u16 = (dv, o) => dv.getUint16(o, false);
const i16 = (dv, o) => dv.getInt16(o, false);
const u32 = (dv, o) => dv.getUint32(o, false);

function readTag(bytes, o) {
  return String.fromCharCode(bytes[o], bytes[o + 1], bytes[o + 2], bytes[o + 3]);
}

function sfntChecksum(bytes, off = 0, len = bytes.length) {
  let sum = 0;
  const end = off + len;
  let i = off;
  for (; i + 4 <= end; i += 4) {
    sum = (sum + (((bytes[i] << 24) | (bytes[i + 1] << 16) | (bytes[i + 2] << 8) | bytes[i + 3]) >>> 0)) >>> 0;
  }
  if (i < end) {
    const b0 = bytes[i] || 0;
    const b1 = i + 1 < end ? bytes[i + 1] : 0;
    const b2 = i + 2 < end ? bytes[i + 2] : 0;
    sum = (sum + (((b0 << 24) | (b1 << 16) | (b2 << 8)) >>> 0)) >>> 0;
  }
  return sum >>> 0;
}

function parseTableDir(bytes, sfntOffset) {
  const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (sfntOffset + 12 > bytes.length) throw new Error('Truncated font header');
  const ver = u32(dv, sfntOffset);
  if (ver === 0x4F54544F) {
    throw new Error('OTF/CFF font detected. Q2 Pod (stb_truetype) only supports TrueType (.ttf / .ttc).');
  }
  if (ver !== 0x00010000 && ver !== 0x74727565) {
    throw new Error('Unsupported font format. Expected a TrueType (.ttf or .ttc) file.');
  }
  const numTables = u16(dv, sfntOffset + 4);
  if (numTables < 1 || numTables > 256 || sfntOffset + 12 + 16 * numTables > bytes.length) {
    throw new Error('Invalid SFNT table directory');
  }
  const tables = new Map();
  for (let i = 0; i < numTables; i++) {
    const p = sfntOffset + 12 + 16 * i;
    const tag = readTag(bytes, p);
    const off = u32(dv, p + 8);
    const len = u32(dv, p + 12);
    if (off + len > bytes.length) throw new Error(`Invalid table bounds: ${tag}`);
    tables.set(tag, { off, len });
  }
  return { ver, tables };
}

function readFontName(bytes, tables) {
  const t = tables.get('name');
  if (!t || t.len < 6) return '';
  const dv = new DataView(bytes.buffer, bytes.byteOffset + t.off, t.len);
  const count = u16(dv, 2);
  const strOff = u16(dv, 4);
  let best = '';
  for (let i = 0; i < count; i++) {
    const rec = 6 + i * 12;
    if (rec + 12 > t.len) break;
    const plat = u16(dv, rec);
    const enc = u16(dv, rec + 2);
    const nameID = u16(dv, rec + 6);
    const len = u16(dv, rec + 8);
    const off = strOff + u16(dv, rec + 10);
    if (nameID !== 4 && nameID !== 1) continue;
    if (off + len > t.len) continue;
    if (plat === 3 && (enc === 1 || enc === 10)) {
      let s = '';
      for (let j = 0; j + 1 < len; j += 2) {
        s += String.fromCharCode(u16(dv, off + j));
      }
      if (nameID === 4) return s.trim();
      if (!best) best = s.trim();
    } else if (plat === 1 && enc === 0 && !best) {
      let s = '';
      for (let j = 0; j < len; j++) s += String.fromCharCode(bytes[t.off + off + j]);
      best = s.trim();
    }
  }
  return best;
}

function parseCmap(bytes, cmapTab) {
  const dv = new DataView(bytes.buffer, bytes.byteOffset + cmapTab.off, cmapTab.len);
  const numSub = u16(dv, 2);
  let bestOff = -1;
  let bestFmt = 0;
  let bestPrio = -1;
  for (let i = 0; i < numSub; i++) {
    const rec = 4 + i * 8;
    if (rec + 8 > cmapTab.len) break;
    const plat = u16(dv, rec);
    const enc = u16(dv, rec + 2);
    const subOff = u32(dv, rec + 4);
    if (subOff + 2 > cmapTab.len) continue;
    const fmt = u16(dv, subOff);
    if (fmt !== 4 && fmt !== 12) continue;
    let prio = 0;
    if (plat === 3 && enc === 10 && fmt === 12) prio = 4;
    else if (plat === 0 && enc === 4 && fmt === 12) prio = 3;
    else if (plat === 3 && enc === 1 && fmt === 4) prio = 2;
    else if (plat === 0 && enc === 3 && fmt === 4) prio = 1;
    if (prio > bestPrio) {
      bestPrio = prio;
      bestOff = subOff;
      bestFmt = fmt;
    }
  }
  if (bestOff < 0) throw new Error('No Unicode cmap (Format 4 or 12) found');

  const map = new Map(); // codepoint -> gid
  if (bestFmt === 12) {
    const nGroups = u32(dv, bestOff + 12);
    for (let i = 0; i < nGroups; i++) {
      const g = bestOff + 16 + i * 12;
      const start = u32(dv, g);
      const end = u32(dv, g + 4);
      const startGID = u32(dv, g + 8);
      for (let cp = start; cp <= end; cp++) {
        const gid = startGID + (cp - start);
        if (gid > 0) map.set(cp, gid);
      }
    }
  } else {
    const segCount = u16(dv, bestOff + 6) >> 1;
    const endOff = bestOff + 14;
    const startOff = endOff + segCount * 2 + 2;
    const deltaOff = startOff + segCount * 2;
    const rangeOff = deltaOff + segCount * 2;
    for (let i = 0; i < segCount; i++) {
      const end = u16(dv, endOff + i * 2);
      const start = u16(dv, startOff + i * 2);
      if (start === 0xFFFF && end === 0xFFFF) break;
      const delta = i16(dv, deltaOff + i * 2);
      const ro = u16(dv, rangeOff + i * 2);
      for (let cp = start; cp <= end; cp++) {
        let gid = 0;
        if (ro === 0) {
          gid = (cp + delta) & 0xFFFF;
        } else {
          const idxPos = rangeOff + i * 2 + ro + (cp - start) * 2;
          if (idxPos + 2 <= cmapTab.len) {
            gid = u16(dv, idxPos);
            if (gid !== 0) gid = (gid + delta) & 0xFFFF;
          }
        }
        if (gid > 0) map.set(cp, gid);
      }
    }
  }
  return map;
}

export function inspectFont(arrayBuffer) {
  const bytes = new Uint8Array(arrayBuffer);
  const dv = new DataView(arrayBuffer);
  if (bytes.length < 12) throw new Error('File too small');
  const tag = readTag(bytes, 0);
  const faceOffsets = [];
  if (tag === 'ttcf') {
    const count = u32(dv, 8);
    if (count < 1 || count > 64 || 12 + count * 4 > bytes.length) {
      throw new Error('Invalid TTC collection header');
    }
    for (let i = 0; i < count; i++) faceOffsets.push(u32(dv, 12 + i * 4));
  } else {
    faceOffsets.push(0);
  }

  const faces = faceOffsets.map((off, idx) => {
    const { tables } = parseTableDir(bytes, off);
    const head = tables.get('head');
    const hhea = tables.get('hhea');
    const maxp = tables.get('maxp');
    const cmap = tables.get('cmap');
    if (!head || !hhea || !maxp || !cmap || !tables.get('glyf')) {
      throw new Error('Missing required TrueType tables');
    }
    const upm = u16(dv, head.off + 18);
    const ascent = i16(dv, hhea.off + 4);
    const descent = i16(dv, hhea.off + 6);
    const numGlyphs = u16(dv, maxp.off + 4);
    const name = readFontName(bytes, tables) || `Face #${idx + 1}`;
    const cm = parseCmap(bytes, cmap);
    const hasCJK = cm.has(0x4E2D) || cm.has(0x6587);
    const hasTrad = cm.has(0x9AD4) && cm.has(0x6A02);
    const hasSimp = cm.has(0x4F53) && cm.has(0x4E50);
    return {
      index: idx,
      offset: off,
      name,
      upm,
      ascent,
      descent,
      spanRatio: (ascent - descent) / upm,
      numGlyphs,
      numCodepoints: cm.size,
      codepoints: new Set(cm.keys()),
      hasCJK,
      hasTrad,
      hasSimp,
    };
  });

  return {
    isCollection: tag === 'ttcf',
    sizeBytes: bytes.length,
    faces,
  };
}

function getGlyphRange(bytes, dv, locaTab, locaFormat, gid) {
  if (locaFormat === 0) {
    const o0 = u16(dv, locaTab.off + gid * 2) * 2;
    const o1 = u16(dv, locaTab.off + (gid + 1) * 2) * 2;
    return [o0, o1];
  }
  const o0 = u32(dv, locaTab.off + gid * 4);
  const o1 = u32(dv, locaTab.off + (gid + 1) * 4);
  return [o0, o1];
}

function collectCompositeDeps(bytes, dv, glyfTab, locaTab, locaFormat, numGlyphs, keptSet) {
  const queue = [...keptSet];
  while (queue.length > 0) {
    const gid = queue.pop();
    if (gid >= numGlyphs) continue;
    const [o0, o1] = getGlyphRange(bytes, dv, locaTab, locaFormat, gid);
    if (o1 <= o0 || o0 + 10 > glyfTab.len) continue;
    const gStart = glyfTab.off + o0;
    const nContours = i16(dv, gStart);
    if (nContours >= 0) continue;
    let pos = gStart + 10;
    const gEnd = glyfTab.off + o1;
    while (pos + 4 <= gEnd) {
      const flags = u16(dv, pos);
      const compGID = u16(dv, pos + 2);
      pos += 4;
      if (compGID < numGlyphs && !keptSet.has(compGID)) {
        keptSet.add(compGID);
        queue.push(compGID);
      }
      pos += (flags & 0x0001) ? 4 : 2;
      if (flags & 0x0008) pos += 2;
      else if (flags & 0x0040) pos += 4;
      else if (flags & 0x0080) pos += 8;
      if (!(flags & 0x0020)) break;
    }
  }
}

function transformGlyph(glyphBytes, oldToNew, stripHinting) {
  if (glyphBytes.length < 10) return glyphBytes;
  const dv = new DataView(glyphBytes.buffer, glyphBytes.byteOffset, glyphBytes.byteLength);
  const nContours = i16(dv, 0);

  if (nContours >= 0) {
    if (!stripHinting || nContours === 0) return glyphBytes;
    const instrLenOff = 10 + nContours * 2;
    if (instrLenOff + 2 > glyphBytes.length) return glyphBytes;
    const instrLen = u16(dv, instrLenOff);
    if (instrLen === 0 || instrLenOff + 2 + instrLen > glyphBytes.length) return glyphBytes;
    const out = new Uint8Array(glyphBytes.length - instrLen);
    out.set(glyphBytes.subarray(0, instrLenOff), 0);
    out[instrLenOff] = 0;
    out[instrLenOff + 1] = 0;
    out.set(glyphBytes.subarray(instrLenOff + 2 + instrLen), instrLenOff + 2);
    return out;
  }

  // Composite glyph: remap component GIDs and optionally strip instructions
  const out = new Uint8Array(glyphBytes);
  const odv = new DataView(out.buffer, out.byteOffset, out.byteLength);
  let pos = 10;
  let endPos = out.length;
  while (pos + 4 <= out.length) {
    let flags = u16(odv, pos);
    const oldGID = u16(odv, pos + 2);
    const newGID = oldToNew.get(oldGID) ?? 0;
    if (stripHinting) flags &= ~0x0100; // clear WE_HAVE_INSTRUCTIONS
    odv.setUint16(pos, flags, false);
    odv.setUint16(pos + 2, newGID, false);
    pos += 4;
    pos += (flags & 0x0001) ? 4 : 2;
    if (flags & 0x0008) pos += 2;
    else if (flags & 0x0040) pos += 4;
    else if (flags & 0x0080) pos += 8;
    if (!(flags & 0x0020)) {
      if (stripHinting) endPos = pos;
      break;
    }
  }
  return endPos < out.length ? out.subarray(0, endPos) : out;
}

function buildCmapFormat4(bmpPairs) {
  // bmpPairs: sorted array of [cp, gid] with cp <= 0xFFFF
  // Group contiguous codepoints into segments using idRangeOffset when delta isn't constant
  const segs = [];
  let i = 0;
  while (i < bmpPairs.length) {
    const start = bmpPairs[i][0];
    let end = start;
    let deltaConst = true;
    const baseDelta = (bmpPairs[i][1] - start) & 0xFFFF;
    let j = i + 1;
    while (j < bmpPairs.length && bmpPairs[j][0] === end + 1) {
      end = bmpPairs[j][0];
      if (((bmpPairs[j][1] - end) & 0xFFFF) !== baseDelta) deltaConst = false;
      j++;
    }
    if (deltaConst) {
      segs.push({ start, end, delta: baseDelta, gids: null });
    } else {
      const gids = [];
      for (let k = i; k < j; k++) gids.push(bmpPairs[k][1]);
      segs.push({ start, end, delta: 0, gids });
    }
    i = j;
  }
  segs.push({ start: 0xFFFF, end: 0xFFFF, delta: 1, gids: null });

  const segCount = segs.length;
  let glyphArrayLen = 0;
  for (const s of segs) if (s.gids) glyphArrayLen += s.gids.length;

  const length = 16 + segCount * 8 + glyphArrayLen * 2;
  const buf = new Uint8Array(length);
  const dv = new DataView(buf.buffer);

  let entrySelector = 0;
  let searchRange = 2;
  while (searchRange * 2 <= segCount * 2) {
    searchRange *= 2;
    entrySelector++;
  }
  const rangeShift = segCount * 2 - searchRange;

  dv.setUint16(0, 4, false);
  dv.setUint16(2, length, false);
  dv.setUint16(4, 0, false);
  dv.setUint16(6, segCount * 2, false);
  dv.setUint16(8, searchRange, false);
  dv.setUint16(10, entrySelector, false);
  dv.setUint16(12, rangeShift, false);

  const endOff = 14;
  const startOff = endOff + segCount * 2 + 2;
  const deltaOff = startOff + segCount * 2;
  const rangeOff = deltaOff + segCount * 2;
  let glyphOff = rangeOff + segCount * 2;

  for (let sIdx = 0; sIdx < segCount; sIdx++) {
    const s = segs[sIdx];
    dv.setUint16(endOff + sIdx * 2, s.end, false);
    dv.setUint16(startOff + sIdx * 2, s.start, false);
    dv.setUint16(deltaOff + sIdx * 2, s.delta, false);
    if (s.gids) {
      const ro = glyphOff - (rangeOff + sIdx * 2);
      dv.setUint16(rangeOff + sIdx * 2, ro, false);
      for (const g of s.gids) {
        dv.setUint16(glyphOff, g, false);
        glyphOff += 2;
      }
    } else {
      dv.setUint16(rangeOff + sIdx * 2, 0, false);
    }
  }
  return buf;
}

function buildCmapFormat12(allPairs) {
  const groups = [];
  let i = 0;
  while (i < allPairs.length) {
    const start = allPairs[i][0];
    const startGID = allPairs[i][1];
    let end = start;
    let j = i + 1;
    while (j < allPairs.length && allPairs[j][0] === end + 1 && allPairs[j][1] === startGID + (allPairs[j][0] - start)) {
      end = allPairs[j][0];
      j++;
    }
    groups.push([start, end, startGID]);
    i = j;
  }
  const length = 16 + groups.length * 12;
  const buf = new Uint8Array(length);
  const dv = new DataView(buf.buffer);
  dv.setUint16(0, 12, false);
  dv.setUint16(2, 0, false);
  dv.setUint32(4, length, false);
  dv.setUint32(8, 0, false);
  dv.setUint32(12, groups.length, false);
  for (let k = 0; k < groups.length; k++) {
    const o = 16 + k * 12;
    dv.setUint32(o, groups[k][0], false);
    dv.setUint32(o + 4, groups[k][1], false);
    dv.setUint32(o + 8, groups[k][2], false);
  }
  return buf;
}

function buildCmapTable(newPairs) {
  const bmpPairs = newPairs.filter(([cp]) => cp <= 0xFFFF);
  const hasNonBMP = newPairs.length > bmpPairs.length;
  const fmt4 = buildCmapFormat4(bmpPairs);
  const subtables = [
    { plat: 0, enc: 3, data: fmt4 },
    { plat: 3, enc: 1, data: fmt4 },
  ];
  let fmt12 = null;
  if (hasNonBMP) {
    fmt12 = buildCmapFormat12(newPairs);
    subtables.push({ plat: 3, enc: 10, data: fmt12 });
  }
  const hdrLen = 4 + subtables.length * 8;
  const fmt4Off = hdrLen;
  const fmt12Off = fmt4Off + fmt4.length;
  const totalLen = fmt12 ? fmt12Off + fmt12.length : fmt4Off + fmt4.length;
  const buf = new Uint8Array(totalLen);
  const dv = new DataView(buf.buffer);
  dv.setUint16(0, 0, false);
  dv.setUint16(2, subtables.length, false);
  subtables.forEach((st, idx) => {
    const o = 4 + idx * 8;
    dv.setUint16(o, st.plat, false);
    dv.setUint16(o + 2, st.enc, false);
    dv.setUint32(o + 4, st.data === fmt4 ? fmt4Off : fmt12Off, false);
  });
  buf.set(fmt4, fmt4Off);
  if (fmt12) buf.set(fmt12, fmt12Off);
  return buf;
}

export function validateQ2Font(bytes) {
  if (bytes.length < 12) return { ok: false, error: 'File too small' };
  const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const ver = u32(dv, 0);
  if (ver !== 0x00010000 && ver !== 0x74727565) return { ok: false, error: 'Not TrueType SFNT' };
  const n = u16(dv, 4);
  if (n < 1 || n > 64 || 12 + 16 * n > bytes.length) return { ok: false, error: 'Invalid table directory' };
  const req = { cmap: 4, head: 54, hhea: 36, hmtx: 4, maxp: 6, loca: 2, glyf: 1 };
  const found = {};
  for (let i = 0; i < n; i++) {
    const p = 12 + 16 * i;
    const tag = readTag(bytes, p);
    const off = u32(dv, p + 8);
    const len = u32(dv, p + 12);
    if (off + len > bytes.length) return { ok: false, error: `Table ${tag} out of bounds` };
    found[tag] = len;
  }
  for (const [k, minLen] of Object.entries(req)) {
    if (!found[k] || found[k] < minLen) return { ok: false, error: `Missing table ${k}` };
  }
  const checksum = sfntChecksum(bytes, 0, bytes.length);
  if (checksum !== 0xB1B0AFBA) return { ok: false, error: `SFNT checksum mismatch (0x${checksum.toString(16)})` };
  return { ok: true };
}

export function subsetTTF(arrayBuffer, {
  faceIndex = 0,
  codepoints,
  stripHinting = true,
  scalePct = 100, // 0 = keep original metrics, 100 = Q2 native 1.168x, 115 = Large, etc.
} = {}) {
  const bytes = new Uint8Array(arrayBuffer);
  const dv = new DataView(arrayBuffer);
  let sfntOffset = 0;
  if (readTag(bytes, 0) === 'ttcf') {
    sfntOffset = u32(dv, 12 + faceIndex * 4);
  }
  const { ver, tables } = parseTableDir(bytes, sfntOffset);
  const headTab = tables.get('head');
  const hheaTab = tables.get('hhea');
  const maxpTab = tables.get('maxp');
  const cmapTab = tables.get('cmap');
  const locaTab = tables.get('loca');
  const glyfTab = tables.get('glyf');
  const hmtxTab = tables.get('hmtx');
  const os2Tab = tables.get('OS/2');
  const nameTab = tables.get('name');

  const upm = u16(dv, headTab.off + 18);
  const locaFormat = i16(dv, headTab.off + 50);
  const origAsc = i16(dv, hheaTab.off + 4);
  const origDesc = i16(dv, hheaTab.off + 6);
  const origNumHMetrics = u16(dv, hheaTab.off + 34);
  const origNumGlyphs = u16(dv, maxpTab.off + 4);

  const origCmap = parseCmap(bytes, cmapTab);
  const keptSet = new Set([0]); // Always keep .notdef
  const keptCodepoints = [];
  for (const cp of codepoints) {
    const gid = origCmap.get(cp);
    if (gid !== undefined && gid < origNumGlyphs) {
      keptSet.add(gid);
      keptCodepoints.push([cp, gid]);
    }
  }
  collectCompositeDeps(bytes, dv, glyfTab, locaTab, locaFormat, origNumGlyphs, keptSet);

  const keptOldGIDs = [...keptSet].sort((a, b) => a - b);
  const oldToNew = new Map();
  keptOldGIDs.forEach((oldGID, newGID) => oldToNew.set(oldGID, newGID));

  // Rebuild glyf & loca
  const glyphChunks = [];
  const offsets = new Uint32Array(keptOldGIDs.length + 1);
  let glyfPos = 0;
  for (let i = 0; i < keptOldGIDs.length; i++) {
    offsets[i] = glyfPos;
    const oldGID = keptOldGIDs[i];
    const [o0, o1] = getGlyphRange(bytes, dv, locaTab, locaFormat, oldGID);
    if (o1 > o0 && o1 <= glyfTab.len) {
      const raw = bytes.subarray(glyfTab.off + o0, glyfTab.off + o1);
      const patched = transformGlyph(raw, oldToNew, stripHinting);
      const paddedLen = (patched.length + 3) & ~3;
      if (paddedLen === patched.length) {
        glyphChunks.push(patched);
      } else {
        const padded = new Uint8Array(paddedLen);
        padded.set(patched);
        glyphChunks.push(padded);
      }
      glyfPos += paddedLen;
    }
  }
  offsets[keptOldGIDs.length] = glyfPos;
  const newGlyf = new Uint8Array(Math.max(4, glyfPos));
  let wp = 0;
  for (const c of glyphChunks) {
    newGlyf.set(c, wp);
    wp += c.length;
  }

  const useLongLoca = glyfPos >= 0x1FFFE;
  const newLoca = new Uint8Array((keptOldGIDs.length + 1) * (useLongLoca ? 4 : 2));
  const locaDV = new DataView(newLoca.buffer);
  for (let i = 0; i < offsets.length; i++) {
    if (useLongLoca) locaDV.setUint32(i * 4, offsets[i], false);
    else locaDV.setUint16(i * 2, offsets[i] >> 1, false);
  }

  // Rebuild hmtx
  const newHmtx = new Uint8Array(keptOldGIDs.length * 4);
  const hmtxDV = new DataView(newHmtx.buffer);
  const lastAdvOff = hmtxTab.off + Math.max(0, origNumHMetrics - 1) * 4;
  const fallbackAdv = lastAdvOff + 2 <= bytes.length ? u16(dv, lastAdvOff) : Math.round(upm / 2);
  for (let i = 0; i < keptOldGIDs.length; i++) {
    const oldGID = keptOldGIDs[i];
    let adv = fallbackAdv;
    let lsb = 0;
    if (oldGID < origNumHMetrics) {
      const o = hmtxTab.off + oldGID * 4;
      if (o + 4 <= bytes.length) {
        adv = u16(dv, o);
        lsb = i16(dv, o + 2);
      }
    } else {
      const o = hmtxTab.off + origNumHMetrics * 4 + (oldGID - origNumHMetrics) * 2;
      if (o + 2 <= bytes.length) lsb = i16(dv, o);
    }
    hmtxDV.setUint16(i * 4, adv, false);
    hmtxDV.setInt16(i * 4 + 2, lsb, false);
  }

  // Rebuild cmap
  keptCodepoints.sort((a, b) => a[0] - b[0]);
  const newPairs = keptCodepoints.map(([cp, oldGID]) => [cp, oldToNew.get(oldGID)]);
  const newCmap = buildCmapTable(newPairs);

  // Rebuild head
  const newHead = new Uint8Array(bytes.subarray(headTab.off, headTab.off + headTab.len));
  const headDV = new DataView(newHead.buffer);
  headDV.setUint32(8, 0, false); // checkSumAdjustment = 0 before checksum
  headDV.setInt16(50, useLongLoca ? 1 : 0, false);

  // Compute Q2 scaled vertical metrics
  let newAsc = origAsc;
  let newDesc = origDesc;
  if (scalePct > 0) {
    const targetSpan = Math.max(16, Math.min(32000, Math.round(upm * (299 / 256) * (100 / scalePct))));
    let ascRatio = 230 / 299;
    if (origAsc > 0 && origDesc < 0) {
      ascRatio = Math.max(0.70, Math.min(0.85, origAsc / (origAsc - origDesc)));
    }
    newAsc = Math.round(targetSpan * ascRatio);
    newDesc = -(targetSpan - newAsc);
  }

  // Rebuild hhea
  const newHhea = new Uint8Array(bytes.subarray(hheaTab.off, hheaTab.off + hheaTab.len));
  const hheaDV = new DataView(newHhea.buffer);
  hheaDV.setInt16(4, newAsc, false);
  hheaDV.setInt16(6, newDesc, false);
  hheaDV.setUint16(34, keptOldGIDs.length, false);

  // Rebuild maxp
  const newMaxp = new Uint8Array(bytes.subarray(maxpTab.off, maxpTab.off + maxpTab.len));
  new DataView(newMaxp.buffer).setUint16(4, keptOldGIDs.length, false);

  // Rebuild OS/2 if present
  let newOS2 = null;
  if (os2Tab && os2Tab.len >= 78) {
    newOS2 = new Uint8Array(bytes.subarray(os2Tab.off, os2Tab.off + os2Tab.len));
    const os2DV = new DataView(newOS2.buffer);
    os2DV.setUint16(74, Math.max(0, newAsc), false);
    os2DV.setUint16(76, Math.max(0, -newDesc), false);
    if (scalePct > 0) {
      os2DV.setInt16(68, newAsc, false); // sTypoAscender
      os2DV.setInt16(70, newDesc, false); // sTypoDescender
    }
  }

  // Minimal post v3.0 (32 bytes, strips glyph name strings)
  const newPost = new Uint8Array(32);
  new DataView(newPost.buffer).setUint32(0, 0x00030000, false);

  const outTables = [
    ['cmap', newCmap],
    ['glyf', newGlyf],
    ['head', newHead],
    ['hhea', newHhea],
    ['hmtx', newHmtx],
    ['loca', newLoca],
    ['maxp', newMaxp],
    ['post', newPost],
  ];
  if (newOS2) outTables.push(['OS/2', newOS2]);
  if (nameTab) outTables.push(['name', new Uint8Array(bytes.subarray(nameTab.off, nameTab.off + nameTab.len))]);
  outTables.sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0));

  const nT = outTables.length;
  let entrySelector = 0;
  let searchRange = 16;
  while (searchRange * 2 <= nT * 16) {
    searchRange *= 2;
    entrySelector++;
  }
  const rangeShift = nT * 16 - searchRange;

  let totalSize = 12 + nT * 16;
  const tableOffsets = [];
  for (const [, data] of outTables) {
    tableOffsets.push(totalSize);
    totalSize += (data.length + 3) & ~3;
  }

  const out = new Uint8Array(totalSize);
  const outDV = new DataView(out.buffer);
  outDV.setUint32(0, ver, false);
  outDV.setUint16(4, nT, false);
  outDV.setUint16(6, searchRange, false);
  outDV.setUint16(8, entrySelector, false);
  outDV.setUint16(10, rangeShift, false);

  let headOutOff = 0;
  for (let i = 0; i < nT; i++) {
    const [tag, data] = outTables[i];
    const off = tableOffsets[i];
    if (tag === 'head') headOutOff = off;
    out.set(data, off);
    const rec = 12 + i * 16;
    for (let j = 0; j < 4; j++) out[rec + j] = tag.charCodeAt(j);
    outDV.setUint32(rec + 4, sfntChecksum(data), false);
    outDV.setUint32(rec + 8, off, false);
    outDV.setUint32(rec + 12, data.length, false);
  }

  const totalSum = sfntChecksum(out, 0, out.length);
  outDV.setUint32(headOutOff + 8, (0xB1B0AFBA - totalSum) >>> 0, false);

  const check = validateQ2Font(out);
  return {
    bytes: out,
    stats: {
      origSize: bytes.length,
      newSize: out.length,
      origGlyphs: origNumGlyphs,
      newGlyphs: keptOldGIDs.length,
      mappedChars: newPairs.length,
      upm,
      origAsc,
      origDesc,
      newAsc,
      newDesc,
      q2Valid: check.ok,
      q2Error: check.error || '',
    },
  };
}
