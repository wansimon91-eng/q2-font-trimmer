# Q2 Font Trimmer

**Live Web App:** https://wansimon91-eng.github.io/q2-font-trimmer/

A zero-install, 100% browser-based TrueType (`.ttf` / `.ttc`) font subsetter and vertical-metric normalizer designed for **Shanling Q2 / Q2 Pod** (and compatible with **Q2 Toolbox**).

Desktop CJK fonts (such as PingFang, Noto Sans CJK, LXGW WenKai, DynaFont, etc.) are typically 10–25 MB and often render ~20% smaller on Q2 Pod due to taller `hhea` line metrics. **Q2 Font Trimmer** shrinks them down to **~2–5 MB** in milliseconds so they fit comfortably within Q2's **128 MB RAM**, **6 MiB Theme Fonts limit**, and **`/mnt/data`** storage — while keeping every character you need.

---

## Features

- **100% Local in Your Browser:** Pure JavaScript TrueType subsetter with zero external CDN or server dependencies. Your font files never leave your device.
- **5 UI Languages:** English (default), 繁體中文, 简体中文, 日本語, and 한국어.
- **Fast & Lightweight:** Trims a 14.01 MB PingFang CJK font (47,826 glyphs) down to **1.88 MB** (7,642 glyphs, **-87%**) in **~30 ms**.
- **5 Built-in Character Presets:**
  - **Compact TC / SC + Japanese (~2 MB, Recommended):** Big5 Level 1 + GB2312 Level 1 (6,722 Hanzi) + Hiragana, Katakana, Bopomofo, ASCII & UI symbols — fits under Q2 Toolbox's **6 MiB Theme Fonts** limit.
  - **Compact TC / SC + JP + Korean (~2.8 MB):** Adds 2,350 common KS X 1001 Hangul syllables.
  - **Full CJK + Japanese (~5–6 MB):** Complete CJK Unified Ideographs (20,992 Hanzi) + Kana & punctuation.
  - **Full CJK + Korean (~6–7 MB):** Complete 20,992 Hanzi + Japanese + Hangul.
  - **Latin Only (< 0.3 MB):** ASCII, Latin-1 / Ext-A & UI symbols (great for pairing with a separate CJK Font).
- **Music Folder Filename Scanner:** Optionally scan your local `Music/` folder filenames in the browser to automatically include every rare character used in your song/folder titles.
- **Q2 Native Scale Calibration:** Automatically normalizes `hhea` and `OS/2` vertical metrics to Q2 Pod's native `299 / 256` (`1.168× UPM`) ratio (or 90% / 115% / 130% / Original), fixing the common "desktop fonts look too small on Q2" issue.
- **Hinting & Unused Table Stripping:** Removes TrueType hinting instructions and unused OpenType tables (`GSUB`, `GPOS`, `GDEF`, `vhea`, `vmtx`, etc.) that `stb_truetype` does not use, saving an extra 20–35%.
- **`.ttc` Collection Support:** Extracts individual font faces from TrueType Collection (`.ttc`) files.
- **Screen Preview & Q2 SFNT Verification:** Includes a live 375×320 Dark/Light screen preview and verifies required TrueType tables + whole-file SFNT checksum (`0xB1B0AFBA`) before download.

---

## How to Use with Q2 Toolbox

1. Open https://wansimon91-eng.github.io/q2-font-trimmer/.
2. Drag and drop a `.ttf` or `.ttc` font file.
3. Choose a preset (e.g. **Compact TC / SC + Japanese**) and scale (**Auto 100%** recommended).
4. Click **Trim for Q2**, preview the result, and download `*-Q2-*.ttf`.
5. Copy the downloaded `.ttf` to `.toolbox/fonts/` on your Q2 SD card.
6. On your Q2, open **Toolbox → Fonts → System Font**, select your trimmed font, and apply.
   - If the output is **≤ 6 MB**, you can also enable **Theme Fonts** so Modern bold titles and Classic theme labels use your font too.

---

## Notes & Limitations

- Only **TrueType outlines (`glyf`)** (`.ttf` / `.ttc`) are supported, matching Q2 Pod's `stb_truetype` renderer. OpenType/CFF (`.otf`) fonts are rejected with a clear warning.
- This repository contains **no font files**; users supply their own licensed or open-source fonts locally.
