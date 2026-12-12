# Q2 Font Trimmer

A zero-install, 100% client-side TrueType (`.ttf` / `.ttc`) font subsetter and Q2 Pod scale normalizer built for **Shanling Q2 / Q2 Pod**.

- **100% Local in Browser:** No files are ever uploaded to any server (zero copyright risk).
- **Zero Dependencies:** Pure HTML/CSS/JavaScript TrueType subsetter — loads instantly and trims a 14 MB CJK font down to **~1.9 MB** in **< 50 ms**.
- **Built for Shanling Q2:**
  - 5 presets: **Compact TC/SC + JP (~2 MB)**, **Compact + KR**, **Full CJK (~5–6 MB)**, **Full CJK + KR**, and **Latin Only (< 0.3 MB)**.
  - Optional **Music Folder Filename Scanner** (`webkitdirectory`) to automatically keep every character used in your song/folder names.
  - **Auto Q2 Native Scale (`1.168× UPM`)** so desktop fonts don't shrink by 20–30% on Q2 Pod.
  - Strips TrueType hinting and unused OpenType tables (`GSUB`, `GPOS`, `vhea`, `vmtx`, etc.).
  - Built-in **375×320 Q2 Screen 1:1 Preview** (Dark / Light) and Q2 Pod SFNT table & checksum validator.

## Deploy on GitHub Pages
1. Push this repository to GitHub (e.g. `https://github.com/<your-username>/q2-font-trimmer`).
2. Open **Settings → Pages**.
3. Under **Build and deployment**, select **Deploy from a branch**, choose `main` and `/ (root)`, and click **Save**.
4. Open `https://<your-username>.github.io/q2-font-trimmer/`.
