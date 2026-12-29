# A P Subhakanta — Standalone Website

Complete standalone static archive of **[apsubhakanta.in](https://www.apsubhakanta.in/)**, preserving every post, category, comment, static page, and podcast episode with zero backend required.

## What Is Included
- **63 Articles & Essays** (38 Odia, 25 English) from 2020–2026:
  - **Columns** (37 essays on politics, education policy, economy, language, technology & society)
  - **Personalities of Odisha** (22 biographical profiles)
  - **Film Reviews** (5 reviews)
- **19 Reader Comments** preserved on their original articles
- **Alochana with A P Podcast** — all **15 episodes** with built-in audio player & persistent mini-player bar
- **About & Contact Pages** with published bio, ventures, social links, and contact details

## Features
- Works offline directly via `index.html` (`file://`) or on any static host (`data/site-data.js` bundles everything with zero CORS errors)
- Three reading themes: **Paper** (light), **Sepia** (warm), and **Ink** (dark), persisted in `localStorage`
- Adjustable reader font size (`A−` / `A+`) and live reading progress bar
- Bilingual typography tuned for Odia (`Noto Serif Oriya` / `Noto Sans Oriya`) and English (`Newsreader` / `Inter`)
- Global instant search (`⌘K` / `Ctrl+K`) across all 63 articles and 15 podcast episodes
- Category, language (`ଓଡ଼ିଆ` / `English`), year, and keyword filtering across the full archive

## Preview Locally
Open `index.html` in any browser, or serve locally:
```bash
python3 -m http.server 8080
```
Then visit `http://localhost:8080`.

## Sync New Blogger Posts Anytime
Re-run the sync script to pull the latest posts, pages, comments, and Hubhopper podcast episodes:
```bash
python3 build_site_data.py
```

## Hosting Options
Because this is pure HTML, CSS, and JavaScript, you can host it free anywhere:
- **GitHub Pages** — push this folder to a repository and enable Pages in Settings
- **Netlify / Cloudflare Pages** — drag and drop this folder for instant HTTPS hosting with a custom domain (`www.apsubhakanta.in`)
- **Firebase Hosting / Google Cloud** — deploy via the Google Cloud integration
