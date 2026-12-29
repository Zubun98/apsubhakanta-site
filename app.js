/* ==========================================================================
   A P Subhakanta — Standalone Editorial Journal & Podcast Application
   Zero-dependency vanilla JS reading window.SITE_DATA (works on file:// & HTTP)
   ========================================================================== */

(function () {
  "use strict";

  const DATA = window.SITE_DATA;
  if (!DATA) {
    document.getElementById("main-content").innerHTML =
      '<div class="container" style="padding:80px 16px;text-align:center;"><h1>Unable to load site archive</h1><p>Please ensure <code>data/site-data.js</code> is present in the same folder.</p></div>';
    return;
  }

  const { meta, about, contact, social, podcast, posts } = DATA;
  const POST_BY_SLUG = new Map(posts.map((p) => [p.slug, p]));
  const YEARS = Array.from(new Set(posts.map((p) => p.year).filter(Boolean))).sort().reverse();

  // Application State
  const state = {
    theme: localStorage.getItem("ap_theme") || "paper",
    fontSize: parseFloat(localStorage.getItem("ap_font_size")) || 1.15,
    currentEpisodeIdx: -1,
    isPlaying: false,
    speedIdx: 0,
    speeds: [1, 1.25, 1.5, 2],
    archive: {
      category: "all",
      language: "all",
      year: "all",
      sort: "newest",
      query: "",
    },
    searchSelectedIdx: 0,
    searchResults: [],
  };

  // DOM References
  const mainEl = document.getElementById("main-content");
  const progressBar = document.getElementById("reading-progress");
  const mobileDrawer = document.getElementById("mobile-drawer");
  const searchModal = document.getElementById("search-modal");
  const searchInput = document.getElementById("global-search-input");
  const searchResultsEl = document.getElementById("global-search-results");
  const toastEl = document.getElementById("toast");

  // Audio Player References
  const audioEl = document.getElementById("podcast-audio");
  const miniPlayer = document.getElementById("mini-player");
  const miniArt = document.getElementById("mini-player-art");
  const miniTitle = document.getElementById("mini-player-title");
  const miniPlayBtn = document.getElementById("mini-play-btn");
  const miniPlayIcon = document.getElementById("mini-play-icon");
  const miniSeek = document.getElementById("mini-seek");
  const miniCur = document.getElementById("mini-current-time");
  const miniDur = document.getElementById("mini-duration");
  const miniSpeedBtn = document.getElementById("mini-speed-btn");

  // Helpers
  function esc(str) {
    return String(str || "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }

  function formatDate(iso, short = false) {
    if (!iso) return "";
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return iso.slice(0, 10);
    return d.toLocaleDateString("en-IN", {
      day: "numeric",
      month: short ? "short" : "long",
      year: "numeric",
    });
  }

  function formatTime(secs) {
    if (!Number.isFinite(secs) || secs < 0) return "0:00";
    const total = Math.floor(secs);
    const h = Math.floor(total / 3600);
    const m = Math.floor((total % 3600) / 60);
    const s = total % 60;
    if (h > 0) return `${h}:${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
    return `${m}:${String(s).padStart(2, "0")}`;
  }

  let toastTimer = null;
  function showToast(msg) {
    toastEl.textContent = msg;
    toastEl.classList.add("show");
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => toastEl.classList.remove("show"), 2600);
  }

  function getInitials(name) {
    return String(name || "R")
      .replace(/^@/, "")
      .split(/\s+/)
      .slice(0, 2)
      .map((w) => w[0] || "")
      .join("")
      .toUpperCase() || "R";
  }

  // Theme & Font Size
  function applyTheme(theme) {
    state.theme = ["paper", "sepia", "ink"].includes(theme) ? theme : "paper";
    document.documentElement.setAttribute("data-theme", state.theme);
    localStorage.setItem("ap_theme", state.theme);
    document.querySelectorAll("[data-set-theme]").forEach((btn) => {
      btn.classList.toggle("active", btn.dataset.setTheme === state.theme);
    });
  }

  function applyFontSize(size) {
    state.fontSize = Math.min(1.48, Math.max(0.95, Number(size.toFixed(2))));
    document.documentElement.style.setProperty("--reader-font-size", `${state.fontSize}rem`);
    localStorage.setItem("ap_font_size", String(state.fontSize));
  }

  // Populate Static Chrome
  function initChrome() {
    document.getElementById("footer-copyright").textContent = meta.copyright;
    document.getElementById("footer-stats").textContent =
      `${posts.length} Articles · ${podcast.episodes.length} Podcast Episodes · ${meta.totalComments} Comments`;

    document.getElementById("footer-socials").innerHTML = social
      .map(
        (s) =>
          `<a href="${esc(s.url)}" target="_blank" rel="noopener noreferrer" class="social-chip">${esc(s.name)} ↗</a>`
      )
      .join("");

    // Dateline
    const now = new Date();
    const dateStr = now.toLocaleDateString("en-IN", {
      weekday: "long",
      day: "numeric",
      month: "long",
      year: "numeric",
    });
    document.getElementById("utility-dateline").textContent = `${dateStr} · Odisha · ଓଡ଼ିଆ & English Archive`;
  }

  // Card Template
  function renderPostCard(post) {
    const primaryCat = post.categories[0] || "Columns";
    const isOdia = post.language === "odia";
    return `
      <a href="#/post/${esc(post.slug)}" class="post-card">
        <div class="card-img-wrap">
          <img src="${esc(post.thumbnail || post.coverImage)}" alt="${esc(post.title)}" loading="lazy" decoding="async" />
        </div>
        <div class="card-body">
          <div class="meta-line">
            <span class="eyebrow">${esc(primaryCat)}</span>
            <span class="lang-tag ${isOdia ? "odia" : ""}">${isOdia ? "ଓଡ଼ିଆ" : "English"}</span>
          </div>
          <h3 class="card-title ${isOdia ? "odia" : ""}">${esc(post.title)}</h3>
          <p class="card-excerpt">${esc(post.excerpt)}</p>
          <div class="card-footer">
            <span>${esc(formatDate(post.published, true))} · ${post.readingTime} min</span>
            <span class="read-cta">Read →</span>
          </div>
        </div>
      </a>
    `;
  }

  // Play Icon SVG
  const PLAY_SVG = '<svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor"><polygon points="6,4 20,12 6,20"/></svg>';
  const PAUSE_SVG = '<svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor"><rect x="6" y="4" width="4" height="16"/><rect x="14" y="4" width="4" height="16"/></svg>';

  // ========================================================================
  // Views
  // ========================================================================
  function renderHome() {
    document.title = "A P Subhakanta — Essays, Personalities of Odisha & Alochana Podcast";
    const hero = posts[0];
    const popularPosts = posts.filter((p) => p.popular).slice(0, 3);
    const sidebarPosts = popularPosts.length >= 3 ? popularPosts : posts.slice(1, 4);

    const latestColumns = posts
      .filter((p) => p.categories.includes("Columns") && p.slug !== hero.slug)
      .slice(0, 6);
    const personalities = posts
      .filter((p) => p.categories.includes("Personalities of Odisha"))
      .slice(0, 6);
    const filmReviews = posts
      .filter((p) => p.categories.includes("Film Review"))
      .slice(0, 6);
    const topEpisodes = podcast.episodes.slice(0, 3);

    mainEl.innerHTML = `
      <div class="view-enter">
        <!-- Hero Lead & Most Popular -->
        <section class="hero-section">
          <div class="container hero-grid">
            <a href="#/post/${esc(hero.slug)}" class="hero-feature">
              <div class="hero-img-wrap">
                <img src="${esc(hero.coverImage)}" alt="${esc(hero.title)}" />
              </div>
              <div class="meta-line">
                <span class="eyebrow">Featured · ${esc(hero.categories[0])}</span>
                <span class="lang-tag ${hero.language === "odia" ? "odia" : ""}">${hero.language === "odia" ? "ଓଡ଼ିଆ" : "English"}</span>
                <span class="meta-dot">•</span>
                <span>${esc(formatDate(hero.published))}</span>
                <span class="meta-dot">•</span>
                <span>${hero.readingTime} min read</span>
              </div>
              <h1 class="hero-title ${hero.language === "odia" ? "odia" : ""}">${esc(hero.title)}</h1>
              <p class="hero-excerpt">${esc(hero.excerpt)}</p>
              <div>
                <span class="btn btn-primary btn-sm">Read Full Essay →</span>
              </div>
            </a>

            <aside class="hero-sidebar" aria-label="Most popular essays">
              <h2 class="sidebar-heading">Most Popular</h2>
              ${sidebarPosts
                .map(
                  (p) => `
                <a href="#/post/${esc(p.slug)}" class="popular-item">
                  <div class="popular-item-body">
                    <span class="eyebrow">${esc(p.categories[0])}</span>
                    <h3 class="popular-item-title">${esc(p.title)}</h3>
                    <span class="meta-line">${esc(formatDate(p.published, true))} · ${p.readingTime} min</span>
                  </div>
                  <div class="popular-item-thumb">
                    <img src="${esc(p.thumbnail)}" alt="${esc(p.title)}" loading="lazy" />
                  </div>
                </a>
              `
                )
                .join("")}

              <div class="stats-strip">
                <div class="stat-cell">
                  <span class="stat-num">${posts.length}</span>
                  <span class="stat-label">Published Essays</span>
                </div>
                <div class="stat-cell">
                  <span class="stat-num">${podcast.episodes.length}</span>
                  <span class="stat-label">Podcast Episodes</span>
                </div>
                <div class="stat-cell">
                  <span class="stat-num">${meta.categoryCounts["Personalities of Odisha"] || 22}</span>
                  <span class="stat-label">Odisha Profiles</span>
                </div>
              </div>
            </aside>
          </div>
        </section>

        <!-- Author Introduction Strip -->
        <section class="author-strip">
          <div class="container author-strip-inner">
            <img src="${esc(about.portrait)}" alt="${esc(about.name)}" class="author-avatar" />
            <div class="author-strip-body">
              <h2 class="author-strip-name">${esc(about.name)}</h2>
              <p class="author-strip-text">${esc(about.bio)}</p>
            </div>
            <div class="author-strip-actions">
              <a href="#/about" class="btn btn-outline btn-sm">About</a>
              <a href="#/contact" class="btn btn-outline btn-sm">Contact</a>
            </div>
          </div>
        </section>

        <!-- Latest Columns -->
        <section class="section-block">
          <div class="container">
            <div class="section-head">
              <h2 class="section-title">Recent Columns &amp; Commentary</h2>
              <a href="#/columns" class="section-link">All ${meta.categoryCounts["Columns"] || ""} Columns →</a>
            </div>
            <div class="posts-grid">
              ${latestColumns.map(renderPostCard).join("")}
            </div>
          </div>
        </section>

        <!-- Personalities of Odisha -->
        <section class="section-block tinted">
          <div class="container">
            <div class="section-head">
              <h2 class="section-title">Personalities of Odisha</h2>
              <a href="#/personalities" class="section-link">Explore All ${meta.categoryCounts["Personalities of Odisha"] || 22} Profiles →</a>
            </div>
            <div class="posts-grid personalities-grid">
              ${personalities.map(renderPostCard).join("")}
            </div>
          </div>
        </section>

        <!-- Alochana with A P Podcast Spotlight -->
        <section class="section-block">
          <div class="container">
            <div class="section-head">
              <h2 class="section-title">Alochana with A P — Podcast</h2>
              <a href="#/podcast" class="section-link">All ${podcast.episodes.length} Episodes →</a>
            </div>
            <div class="podcast-spotlight">
              <img src="${esc(podcast.coverImage)}" alt="${esc(podcast.title)}" class="podcast-cover" loading="lazy" />
              <div class="podcast-spotlight-body">
                <span class="eyebrow">Odia Audio Series · ${podcast.episodes.length} Episodes</span>
                <h3 class="podcast-spotlight-title">${esc(podcast.title)}</h3>
                <p class="podcast-spotlight-desc">${esc(podcast.description.slice(0, 220))}${podcast.description.length > 220 ? "…" : ""}</p>
                <div class="ep-preview-list">
                  ${topEpisodes
                    .map(
                      (ep, i) => `
                    <div class="ep-preview-row">
                      <button type="button" class="ep-play-circle ${state.currentEpisodeIdx === i && state.isPlaying ? "playing" : ""}" data-play-ep="${i}" aria-label="Play ${esc(ep.title)}">
                        ${state.currentEpisodeIdx === i && state.isPlaying ? PAUSE_SVG : PLAY_SVG}
                      </button>
                      <div class="ep-preview-text">
                        <div class="ep-preview-title">${esc(ep.title)}</div>
                        <div class="ep-preview-meta">${esc(formatDate(ep.published, true))} · ${esc(ep.duration)}</div>
                      </div>
                    </div>
                  `
                    )
                    .join("")}
                </div>
                <div style="margin-top:4px;">
                  <a href="#/podcast" class="btn btn-primary btn-sm">Browse All Episodes →</a>
                </div>
              </div>
            </div>
          </div>
        </section>

        <!-- Film Reviews -->
        <section class="section-block tinted">
          <div class="container">
            <div class="section-head">
              <h2 class="section-title">Film Reviews</h2>
              <a href="#/film-reviews" class="section-link">View All ${meta.categoryCounts["Film Review"] || 5} Reviews →</a>
            </div>
            <div class="posts-grid">
              ${filmReviews.map(renderPostCard).join("")}
            </div>
          </div>
        </section>
      </div>
    `;
    bindEpisodeButtons();
  }

  // Category / Archive View
  function getFilteredPosts() {
    const q = state.archive.query.trim().toLowerCase();
    let list = posts.filter((p) => {
      if (state.archive.category !== "all" && !p.categories.includes(state.archive.category)) {
        return false;
      }
      if (state.archive.language !== "all" && p.language !== state.archive.language) {
        return false;
      }
      if (state.archive.year !== "all" && p.year !== state.archive.year) {
        return false;
      }
      if (q) {
        const hay = `${p.title} ${p.excerpt} ${p.categories.join(" ")} ${p.contentHtml}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });

    if (state.archive.sort === "oldest") {
      list = list.slice().sort((a, b) => a.published.localeCompare(b.published));
    } else if (state.archive.sort === "longest") {
      list = list.slice().sort((a, b) => b.wordCount - a.wordCount);
    } else {
      list = list.slice().sort((a, b) => b.published.localeCompare(a.published));
    }
    return list;
  }

  function renderArchive(presetCategory = null, pageMeta = null) {
    if (presetCategory !== null) {
      state.archive.category = presetCategory;
    }

    const titles = {
      all: {
        title: "Complete Archive",
        desc: `Every essay, profile, and review published on A P Subhakanta (2020–2026) — ${posts.length} articles in Odia and English.`,
      },
      Columns: {
        title: "Columns & Commentary",
        desc: "Essays and sharp commentary on Odisha's politics, Indian education policy, economy, language, technology, and society.",
      },
      "Personalities of Odisha": {
        title: "Personalities of Odisha",
        desc: "Biographical profiles honoring Odisha's freedom fighters, poets, scientists, educators, entrepreneurs, and cultural icons.",
      },
      "Film Review": {
        title: "Film Reviews",
        desc: "Critical perspectives on Odia, Hindi, and OTT cinema — exploring storytelling, history, and cultural representation.",
      },
    };

    const heading = pageMeta || titles[state.archive.category] || titles.all;
    document.title = `${heading.title} — A P Subhakanta`;

    mainEl.innerHTML = `
      <div class="view-enter">
        <section class="page-hero">
          <div class="container">
            <span class="eyebrow">A P Subhakanta Archive</span>
            <h1 class="page-hero-title">${esc(heading.title)}</h1>
            <p class="page-hero-desc">${esc(heading.desc)}</p>
          </div>
        </section>

        <section class="section-block compact">
          <div class="container">
            <div class="filter-toolbar">
              <div class="filter-group" role="group" aria-label="Filter by category">
                <button type="button" class="filter-pill ${state.archive.category === "all" ? "active" : ""}" data-cat="all">All (${posts.length})</button>
                <button type="button" class="filter-pill ${state.archive.category === "Columns" ? "active" : ""}" data-cat="Columns">Columns (${meta.categoryCounts["Columns"] || 0})</button>
                <button type="button" class="filter-pill ${state.archive.category === "Personalities of Odisha" ? "active" : ""}" data-cat="Personalities of Odisha">Personalities (${meta.categoryCounts["Personalities of Odisha"] || 0})</button>
                <button type="button" class="filter-pill ${state.archive.category === "Film Review" ? "active" : ""}" data-cat="Film Review">Film Reviews (${meta.categoryCounts["Film Review"] || 0})</button>
              </div>

              <div class="filter-controls-right">
                <input type="search" id="archive-search-input" class="filter-input" placeholder="Filter by keyword…" value="${esc(state.archive.query)}" aria-label="Filter articles by keyword" />
                <select id="archive-lang-select" class="filter-select" aria-label="Filter by language">
                  <option value="all" ${state.archive.language === "all" ? "selected" : ""}>All Languages</option>
                  <option value="odia" ${state.archive.language === "odia" ? "selected" : ""}>ଓଡ଼ିଆ (${meta.languageCounts.odia})</option>
                  <option value="english" ${state.archive.language === "english" ? "selected" : ""}>English (${meta.languageCounts.english})</option>
                </select>
                <select id="archive-year-select" class="filter-select" aria-label="Filter by year">
                  <option value="all" ${state.archive.year === "all" ? "selected" : ""}>All Years</option>
                  ${YEARS.map((y) => `<option value="${y}" ${state.archive.year === y ? "selected" : ""}>${y}</option>`).join("")}
                </select>
                <select id="archive-sort-select" class="filter-select" aria-label="Sort articles">
                  <option value="newest" ${state.archive.sort === "newest" ? "selected" : ""}>Newest First</option>
                  <option value="oldest" ${state.archive.sort === "oldest" ? "selected" : ""}>Oldest First</option>
                  <option value="longest" ${state.archive.sort === "longest" ? "selected" : ""}>Longest Read</option>
                </select>
              </div>
            </div>

            <p class="results-summary" id="archive-summary"></p>
            <div class="posts-grid" id="archive-grid"></div>
          </div>
        </section>
      </div>
    `;

    const updateGrid = () => {
      const filtered = getFilteredPosts();
      document.getElementById("archive-summary").textContent =
        `Showing ${filtered.length} of ${posts.length} articles`;
      const grid = document.getElementById("archive-grid");
      if (!filtered.length) {
        grid.outerHTML = `
          <div id="archive-grid" class="empty-state">
            <h3>No articles match these filters</h3>
            <p>Try clearing your keyword or selecting a different year or language.</p>
            <button type="button" class="btn btn-outline btn-sm" id="reset-filters-btn">Reset All Filters</button>
          </div>
        `;
        const resetBtn = document.getElementById("reset-filters-btn");
        if (resetBtn) {
          resetBtn.addEventListener("click", () => {
            state.archive = { category: "all", language: "all", year: "all", sort: "newest", query: "" };
            renderArchive();
          });
        }
        return;
      }
      if (!grid.classList.contains("posts-grid")) {
        grid.className = "posts-grid";
      }
      grid.innerHTML = filtered.map(renderPostCard).join("");
    };

    updateGrid();

    mainEl.querySelectorAll("[data-cat]").forEach((btn) => {
      btn.addEventListener("click", () => {
        state.archive.category = btn.dataset.cat;
        mainEl.querySelectorAll("[data-cat]").forEach((b) => b.classList.toggle("active", b === btn));
        updateGrid();
      });
    });

    document.getElementById("archive-search-input").addEventListener("input", (e) => {
      state.archive.query = e.target.value;
      updateGrid();
    });
    document.getElementById("archive-lang-select").addEventListener("change", (e) => {
      state.archive.language = e.target.value;
      updateGrid();
    });
    document.getElementById("archive-year-select").addEventListener("change", (e) => {
      state.archive.year = e.target.value;
      updateGrid();
    });
    document.getElementById("archive-sort-select").addEventListener("change", (e) => {
      state.archive.sort = e.target.value;
      updateGrid();
    });
  }

  // Long-Form Article Reader
  function renderArticle(slug) {
    const post = POST_BY_SLUG.get(slug);
    if (!post) {
      renderNotFound();
      return;
    }

    document.title = `${post.title} — A P Subhakanta`;
    const isOdia = post.language === "odia";
    const idx = posts.findIndex((p) => p.slug === post.slug);
    const prevPost = idx > 0 ? posts[idx - 1] : null; // newer
    const nextPost = idx < posts.length - 1 ? posts[idx + 1] : null; // older

    const primaryCat = post.categories[0] || "Columns";
    const catRoute =
      primaryCat === "Personalities of Odisha"
        ? "#/personalities"
        : primaryCat === "Film Review"
        ? "#/film-reviews"
        : "#/columns";

    const related = posts
      .filter((p) => p.slug !== post.slug && p.categories.some((c) => post.categories.includes(c)))
      .slice(0, 3);

    const shareUrl = window.location.href;
    const shareText = `${post.title} — A P Subhakanta`;

    mainEl.innerHTML = `
      <article class="article-page view-enter" id="article-root">
        <div class="container">
          <nav class="breadcrumb" aria-label="Breadcrumb" style="max-width:var(--reader-max);margin:0 auto 22px;">
            <a href="#/">Home</a>
            <span>/</span>
            <a href="${catRoute}">${esc(primaryCat)}</a>
            <span>/</span>
            <span aria-current="page">${esc(post.year)}</span>
          </nav>

          <header class="article-header">
            <div class="meta-line">
              ${post.categories.map((c) => `<span class="eyebrow">${esc(c)}</span>`).join('<span class="meta-dot">·</span>')}
              <span class="lang-tag ${isOdia ? "odia" : ""}">${isOdia ? "ଓଡ଼ିଆ" : "English"}</span>
            </div>
            <h1 class="article-title ${isOdia ? "odia" : ""}">${esc(post.title)}</h1>
            <div class="article-meta-bar">
              <div class="article-byline">
                <img src="${esc(about.portrait)}" alt="${esc(post.author)}" class="byline-avatar" />
                <div>
                  <div class="byline-name">${esc(post.author)}</div>
                  <div class="byline-sub">${esc(formatDate(post.published))} · ${post.readingTime} min read · ${post.wordCount} words</div>
                </div>
              </div>
              <div class="reader-tools" aria-label="Reading controls">
                <button type="button" class="tool-btn" id="font-dec-btn" title="Decrease font size" aria-label="Decrease font size">A−</button>
                <button type="button" class="tool-btn" id="font-inc-btn" title="Increase font size" aria-label="Increase font size">A+</button>
                <button type="button" class="tool-btn" id="copy-link-btn" title="Copy article link">Copy Link</button>
              </div>
            </div>
          </header>

          ${
            post.coverImage
              ? `<div class="article-hero-wrap"><img src="${esc(post.coverImage)}" alt="${esc(post.title)}" /></div>`
              : ""
          }

          <div class="article-content ${isOdia ? "odia" : ""}">
            ${post.contentHtml}
          </div>

          <div class="article-footer-box">
            <div class="share-actions">
              <a href="https://wa.me/?text=${encodeURIComponent(shareText + " " + shareUrl)}" target="_blank" rel="noopener noreferrer" class="btn btn-outline btn-sm">Share on WhatsApp</a>
              <a href="https://twitter.com/intent/tweet?text=${encodeURIComponent(shareText)}&url=${encodeURIComponent(shareUrl)}" target="_blank" rel="noopener noreferrer" class="btn btn-outline btn-sm">Post on X</a>
              <a href="https://www.facebook.com/sharer/sharer.php?u=${encodeURIComponent(shareUrl)}" target="_blank" rel="noopener noreferrer" class="btn btn-outline btn-sm">Facebook</a>
            </div>
            ${
              post.originalUrl
                ? `<a href="${esc(post.originalUrl)}" target="_blank" rel="noopener noreferrer" class="section-link" style="font-size:0.8rem;">View on Blogger ↗</a>`
                : ""
            }
          </div>

          ${
            post.comments && post.comments.length
              ? `
            <section class="comments-section" aria-label="Reader comments">
              <h2 class="comments-title">Reader Comments (${post.comments.length})</h2>
              ${post.comments
                .map(
                  (c) => `
                <div class="comment-card">
                  <div class="comment-head">
                    <span class="comment-avatar">${esc(getInitials(c.author))}</span>
                    <div>
                      <div class="comment-author">${esc(c.author)}</div>
                      <div class="comment-date">${esc(formatDate(c.date))}</div>
                    </div>
                  </div>
                  <p class="comment-text">${esc(c.text)}</p>
                </div>
              `
                )
                .join("")}
            </section>
          `
              : ""
          }

          <nav class="post-pager" aria-label="Adjacent articles">
            ${
              nextPost
                ? `<a href="#/post/${esc(nextPost.slug)}" class="pager-card">
                    <span class="pager-dir">← Older Essay</span>
                    <span class="pager-title">${esc(nextPost.title)}</span>
                  </a>`
                : `<div></div>`
            }
            ${
              prevPost
                ? `<a href="#/post/${esc(prevPost.slug)}" class="pager-card next">
                    <span class="pager-dir">Newer Essay →</span>
                    <span class="pager-title">${esc(prevPost.title)}</span>
                  </a>`
                : `<div></div>`
            }
          </nav>

          ${
            related.length
              ? `
            <section class="section-block" style="padding-bottom:12px;">
              <div class="section-head section-head-subtle">
                <h2 class="section-title">More from ${esc(primaryCat)}</h2>
                <a href="${catRoute}" class="section-link">Browse all →</a>
              </div>
              <div class="posts-grid">
                ${related.map(renderPostCard).join("")}
              </div>
            </section>
          `
              : ""
          }
        </div>
      </article>
    `;

    document.getElementById("font-dec-btn").addEventListener("click", () => {
      applyFontSize(state.fontSize - 0.08);
      showToast(`Text size: ${Math.round(state.fontSize * 100 / 1.15)}%`);
    });
    document.getElementById("font-inc-btn").addEventListener("click", () => {
      applyFontSize(state.fontSize + 0.08);
      showToast(`Text size: ${Math.round(state.fontSize * 100 / 1.15)}%`);
    });
    document.getElementById("copy-link-btn").addEventListener("click", () => {
      if (navigator.clipboard) {
        navigator.clipboard.writeText(window.location.href).then(
          () => showToast("Link copied to clipboard"),
          () => showToast("Press Ctrl+C to copy the URL")
        );
      } else {
        showToast("Press Ctrl+C to copy the URL");
      }
    });
  }

  // Podcast Hub View
  function renderPodcast() {
    document.title = "Alochana with A P — Odia Podcast Archive";
    mainEl.innerHTML = `
      <div class="view-enter">
        <section class="page-hero">
          <div class="container podcast-hub-header">
            <img src="${esc(podcast.coverImage)}" alt="${esc(podcast.title)}" class="podcast-hub-cover" />
            <div>
              <span class="eyebrow">Odia Podcast · ${podcast.episodes.length} Episodes</span>
              <h1 class="page-hero-title">${esc(podcast.title)}</h1>
              <p class="page-hero-desc">${esc(podcast.description)}</p>
              <div style="margin-top:20px;display:flex;flex-wrap:wrap;gap:10px;">
                <button type="button" class="btn btn-primary btn-sm" data-play-ep="0">
                  ▶ Play Latest Episode
                </button>
                <a href="${esc(podcast.rssUrl)}" target="_blank" rel="noopener noreferrer" class="btn btn-outline btn-sm">RSS Feed ↗</a>
              </div>
            </div>
          </div>
        </section>

        <section class="section-block compact">
          <div class="container">
            <div class="episode-list">
              ${podcast.episodes
                .map((ep, i) => {
                  const isActive = state.currentEpisodeIdx === i;
                  return `
                  <article class="episode-card ${isActive ? "active" : ""}" data-ep-card="${i}">
                    <button type="button" class="ep-number-btn" data-play-ep="${i}" aria-label="Play episode ${ep.number}: ${esc(ep.title)}">
                      ${isActive && state.isPlaying ? PAUSE_SVG : PLAY_SVG}
                    </button>
                    <div>
                      <div class="meta-line">
                        <span class="eyebrow">Episode ${ep.number}</span>
                        <span class="meta-dot">•</span>
                        <span>${esc(formatDate(ep.published))}</span>
                      </div>
                      <h2 class="episode-title">${esc(ep.title)}</h2>
                      <p class="episode-desc">${esc(ep.description)}</p>
                    </div>
                    <span class="episode-dur">${esc(ep.duration)}</span>
                  </article>
                `;
                })
                .join("")}
            </div>
          </div>
        </section>
      </div>
    `;
    bindEpisodeButtons();
  }

  // About View
  function renderAbout() {
    document.title = "About — A P Subhakanta";
    mainEl.innerHTML = `
      <div class="view-enter">
        <section class="page-hero">
          <div class="container">
            <span class="eyebrow">About the Author</span>
            <h1 class="page-hero-title">${esc(about.name)}</h1>
            <p class="page-hero-desc">${esc(about.tagline)}</p>
          </div>
        </section>

        <section class="section-block compact">
          <div class="container about-grid">
            <div class="about-photo-card">
              <img src="${esc(about.portrait)}" alt="${esc(about.name)}" />
              <div class="about-photo-caption">
                <h2>${esc(about.shortName)}</h2>
                <p>Proud Odia · Passionate about the history &amp; heritage of Odisha</p>
                <div class="social-row" style="margin-top:14px;">
                  ${social
                    .map(
                      (s) =>
                        `<a href="${esc(s.url)}" target="_blank" rel="noopener noreferrer" class="social-chip">${esc(s.name)} ↗</a>`
                    )
                    .join("")}
                </div>
              </div>
            </div>

            <div>
              <h2 class="section-title" style="margin-bottom:14px;">Biography</h2>
              <p style="font-family:var(--font-body-en);font-size:1.12rem;line-height:1.85;color:var(--ink-soft);margin:0 0 18px;">
                ${esc(about.bio)}
              </p>
              <p style="font-family:var(--font-body-en);font-size:1.05rem;line-height:1.8;color:var(--muted);margin:0;">
                Through this journal, he publishes essays in both Odia and English covering contemporary politics, Indian education policy, digital economy, film criticism, and the forgotten heroes and heritage of Odisha — alongside <strong>Alochana with A P</strong>, an Odia podcast series exploring current affairs and public discourse.
              </p>

              <div class="highlights-grid">
                ${about.highlights
                  .map(
                    (h) => `
                  <div class="highlight-card">
                    <span class="highlight-role">${esc(h.role)}</span>
                    <h3 class="highlight-org">
                      ${
                        h.url
                          ? `<a href="${esc(h.url)}" target="_blank" rel="noopener noreferrer" style="text-decoration:underline;text-underline-offset:3px;">${esc(h.org)} ↗</a>`
                          : esc(h.org)
                      }
                    </h3>
                    <p class="highlight-note">${esc(h.note)}</p>
                  </div>
                `
                  )
                  .join("")}
              </div>
            </div>
          </div>
        </section>
      </div>
    `;
  }

  // Contact View
  function renderContact() {
    document.title = "Contact — A P Subhakanta";
    mainEl.innerHTML = `
      <div class="view-enter">
        <section class="page-hero">
          <div class="container">
            <span class="eyebrow">Get in Touch</span>
            <h1 class="page-hero-title">Contact</h1>
            <p class="page-hero-desc">For editorial inquiries, podcast collaborations, speaking invitations, or reader feedback.</p>
          </div>
        </section>

        <section class="section-block compact">
          <div class="container contact-grid">
            <div class="contact-info-card">
              <h2 class="section-title" style="margin-bottom:10px;">Direct Details</h2>
              <div class="contact-row">
                <div class="contact-label">Name</div>
                <div class="contact-value">${esc(contact.name)}</div>
              </div>
              <div class="contact-row">
                <div class="contact-label">Address</div>
                <div class="contact-value">${esc(contact.address)}</div>
              </div>
              <div class="contact-row">
                <div class="contact-label">Phone</div>
                <div class="contact-value"><a href="tel:+91${esc(contact.phone)}">+91 ${esc(contact.phone)}</a></div>
              </div>
              <div class="contact-row">
                <div class="contact-label">Email</div>
                <div class="contact-value"><a href="mailto:${esc(contact.email)}" style="color:var(--accent);">${esc(contact.email)}</a></div>
              </div>
              <div class="contact-row">
                <div class="contact-label">Social Profiles</div>
                <div class="social-row" style="margin-top:8px;">
                  ${social
                    .map(
                      (s) =>
                        `<a href="${esc(s.url)}" target="_blank" rel="noopener noreferrer" class="social-chip">${esc(s.name)} ↗</a>`
                    )
                    .join("")}
                </div>
              </div>
            </div>

            <div class="contact-form-card">
              <h2 class="section-title" style="margin-bottom:18px;">Send a Message</h2>
              <form id="contact-form">
                <div class="form-field">
                  <label for="c-name">Your Name</label>
                  <input type="text" id="c-name" required placeholder="Full name" />
                </div>
                <div class="form-field">
                  <label for="c-email">Email Address</label>
                  <input type="email" id="c-email" required placeholder="you@example.com" />
                </div>
                <div class="form-field">
                  <label for="c-msg">Message</label>
                  <textarea id="c-msg" required placeholder="Write your message here…"></textarea>
                </div>
                <div style="display:flex;flex-wrap:wrap;gap:10px;align-items:center;">
                  <button type="submit" class="btn btn-primary">Compose Email →</button>
                  <button type="button" class="btn btn-outline btn-sm" id="copy-email-btn">Copy Email Address</button>
                </div>
                <p style="margin:12px 0 0;font-size:0.78rem;color:var(--muted);">
                  Since this is a standalone static website, submitting opens your default email app pre-filled to <strong>${esc(contact.email)}</strong>.
                </p>
              </form>
            </div>
          </div>
        </section>
      </div>
    `;

    document.getElementById("copy-email-btn").addEventListener("click", () => {
      if (navigator.clipboard) {
        navigator.clipboard.writeText(contact.email).then(() => showToast("Email copied to clipboard"));
      }
    });

    document.getElementById("contact-form").addEventListener("submit", (e) => {
      e.preventDefault();
      const name = document.getElementById("c-name").value.trim();
      const email = document.getElementById("c-email").value.trim();
      const msg = document.getElementById("c-msg").value.trim();
      const subject = encodeURIComponent(`Message from ${name} via apsubhakanta.in`);
      const body = encodeURIComponent(`Name: ${name}\nEmail: ${email}\n\n${msg}`);
      window.location.href = `mailto:${contact.email}?subject=${subject}&body=${body}`;
      showToast("Opening email client…");
    });
  }

  function renderNotFound() {
    document.title = "Page Not Found — A P Subhakanta";
    mainEl.innerHTML = `
      <section class="section-block view-enter">
        <div class="container empty-state">
          <h3>Page not found</h3>
          <p>The essay or section you are looking for could not be located in the archive.</p>
          <a href="#/" class="btn btn-primary btn-sm">Return Home</a>
        </div>
      </section>
    `;
  }

  // ========================================================================
  // Podcast Audio Controller
  // ========================================================================
  function playEpisode(idx) {
    const ep = podcast.episodes[idx];
    if (!ep) return;

    if (state.currentEpisodeIdx === idx) {
      if (audioEl.paused) {
        audioEl.play().catch(() => showToast("Click play again to start audio"));
      } else {
        audioEl.pause();
      }
      return;
    }

    state.currentEpisodeIdx = idx;
    miniPlayer.hidden = false;
    document.body.classList.add("has-player");
    miniArt.src = ep.image || podcast.coverImage;
    miniTitle.textContent = ep.title;
    miniDur.textContent = ep.duration || "0:00";
    audioEl.src = ep.audioUrl;
    audioEl.playbackRate = state.speeds[state.speedIdx];
    audioEl.play().catch(() => showToast("Audio stream ready — click play if blocked"));
    syncPlayerIcons();
  }

  function syncPlayerIcons() {
    miniPlayIcon.innerHTML = state.isPlaying
      ? '<rect x="6" y="4" width="4" height="16"/><rect x="14" y="4" width="4" height="16"/>'
      : '<polygon points="6,4 20,12 6,20"/>';

    document.querySelectorAll("[data-play-ep]").forEach((btn) => {
      const idx = Number(btn.dataset.playEp);
      if (btn.classList.contains("btn")) return;
      const active = idx === state.currentEpisodeIdx && state.isPlaying;
      btn.classList.toggle("playing", active);
      btn.innerHTML = active ? PAUSE_SVG : PLAY_SVG;
    });
    document.querySelectorAll("[data-ep-card]").forEach((card) => {
      card.classList.toggle("active", Number(card.dataset.epCard) === state.currentEpisodeIdx);
    });
  }

  function bindEpisodeButtons() {
    mainEl.querySelectorAll("[data-play-ep]").forEach((btn) => {
      btn.addEventListener("click", () => playEpisode(Number(btn.dataset.playEp)));
    });
  }

  audioEl.addEventListener("play", () => {
    state.isPlaying = true;
    syncPlayerIcons();
  });
  audioEl.addEventListener("pause", () => {
    state.isPlaying = false;
    syncPlayerIcons();
  });
  audioEl.addEventListener("timeupdate", () => {
    if (!Number.isFinite(audioEl.duration) || audioEl.duration <= 0) return;
    miniSeek.value = String((audioEl.currentTime / audioEl.duration) * 100);
    miniCur.textContent = formatTime(audioEl.currentTime);
    miniDur.textContent = formatTime(audioEl.duration);
  });
  audioEl.addEventListener("ended", () => {
    if (state.currentEpisodeIdx < podcast.episodes.length - 1) {
      playEpisode(state.currentEpisodeIdx + 1);
    } else {
      state.isPlaying = false;
      syncPlayerIcons();
    }
  });

  miniPlayBtn.addEventListener("click", () => {
    if (state.currentEpisodeIdx < 0) playEpisode(0);
    else if (audioEl.paused) audioEl.play();
    else audioEl.pause();
  });
  document.getElementById("mini-back-btn").addEventListener("click", () => {
    audioEl.currentTime = Math.max(0, audioEl.currentTime - 15);
  });
  document.getElementById("mini-fwd-btn").addEventListener("click", () => {
    audioEl.currentTime = Math.min(audioEl.duration || Infinity, audioEl.currentTime + 15);
  });
  miniSeek.addEventListener("input", () => {
    if (Number.isFinite(audioEl.duration) && audioEl.duration > 0) {
      audioEl.currentTime = (Number(miniSeek.value) / 100) * audioEl.duration;
    }
  });
  miniSpeedBtn.addEventListener("click", () => {
    state.speedIdx = (state.speedIdx + 1) % state.speeds.length;
    const rate = state.speeds[state.speedIdx];
    audioEl.playbackRate = rate;
    miniSpeedBtn.textContent = `${rate}×`;
  });
  document.getElementById("mini-close-btn").addEventListener("click", () => {
    audioEl.pause();
    miniPlayer.hidden = true;
    document.body.classList.remove("has-player");
    state.currentEpisodeIdx = -1;
    state.isPlaying = false;
    syncPlayerIcons();
  });

  // ========================================================================
  // Global Search Modal (⌘K / Ctrl+K)
  // ========================================================================
  function openSearch() {
    searchModal.classList.add("open");
    searchModal.setAttribute("aria-hidden", "false");
    searchInput.focus();
    updateSearchResults();
  }

  function closeSearch() {
    searchModal.classList.remove("open");
    searchModal.setAttribute("aria-hidden", "true");
  }

  function updateSearchResults() {
    const q = searchInput.value.trim().toLowerCase();
    const postHits = (q
      ? posts.filter((p) =>
          `${p.title} ${p.excerpt} ${p.categories.join(" ")} ${p.year}`.toLowerCase().includes(q)
        )
      : posts
    )
      .slice(0, 12)
      .map((p) => ({
        type: "post",
        title: p.title,
        meta: `${p.categories[0]} · ${p.language === "odia" ? "ଓଡ଼ିଆ" : "English"} · ${formatDate(p.published, true)}`,
        href: `#/post/${p.slug}`,
      }));

    const epHits = q
      ? podcast.episodes
          .map((ep, idx) => ({ ep, idx }))
          .filter(({ ep }) => `${ep.title} ${ep.description}`.toLowerCase().includes(q))
          .slice(0, 4)
          .map(({ ep, idx }) => ({
            type: "episode",
            title: ep.title,
            meta: `Podcast Ep ${ep.number} · ${ep.duration}`,
            epIdx: idx,
          }))
      : [];

    state.searchResults = [...postHits, ...epHits];
    state.searchSelectedIdx = 0;

    if (!state.searchResults.length) {
      searchResultsEl.innerHTML = `<div style="padding:28px;text-align:center;color:var(--muted);font-size:0.9rem;">No essays or episodes match “${esc(searchInput.value)}”.</div>`;
      return;
    }

    searchResultsEl.innerHTML = state.searchResults
      .map(
        (r, i) => `
      <div class="search-result-item ${i === 0 ? "selected" : ""}" data-sr-idx="${i}">
        <span class="search-result-title">${r.type === "episode" ? "🎧 " : ""}${esc(r.title)}</span>
        <span class="search-result-meta">${esc(r.meta)}</span>
      </div>
    `
      )
      .join("");

    searchResultsEl.querySelectorAll("[data-sr-idx]").forEach((el) => {
      el.addEventListener("click", () => selectSearchResult(Number(el.dataset.srIdx)));
    });
  }

  function selectSearchResult(idx) {
    const item = state.searchResults[idx];
    if (!item) return;
    closeSearch();
    if (item.type === "episode") {
      window.location.hash = "#/podcast";
      playEpisode(item.epIdx);
    } else {
      window.location.hash = item.href;
    }
  }

  searchInput.addEventListener("input", updateSearchResults);
  searchInput.addEventListener("keydown", (e) => {
    const items = searchResultsEl.querySelectorAll("[data-sr-idx]");
    if (!items.length) return;
    if (e.key === "ArrowDown") {
      e.preventDefault();
      state.searchSelectedIdx = (state.searchSelectedIdx + 1) % items.length;
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      state.searchSelectedIdx = (state.searchSelectedIdx - 1 + items.length) % items.length;
    } else if (e.key === "Enter") {
      e.preventDefault();
      selectSearchResult(state.searchSelectedIdx);
      return;
    } else {
      return;
    }
    items.forEach((el, i) => el.classList.toggle("selected", i === state.searchSelectedIdx));
    items[state.searchSelectedIdx].scrollIntoView({ block: "nearest" });
  });

  document.getElementById("search-trigger").addEventListener("click", openSearch);
  document.getElementById("search-close-btn").addEventListener("click", closeSearch);
  document.getElementById("search-backdrop").addEventListener("click", closeSearch);

  document.addEventListener("keydown", (e) => {
    if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
      e.preventDefault();
      if (searchModal.classList.contains("open")) closeSearch();
      else openSearch();
    } else if (e.key === "Escape") {
      closeSearch();
      closeDrawer();
    }
  });

  // Mobile Drawer
  function openDrawer() {
    mobileDrawer.classList.add("open");
    mobileDrawer.setAttribute("aria-hidden", "false");
    document.getElementById("mobile-menu-btn").setAttribute("aria-expanded", "true");
  }
  function closeDrawer() {
    mobileDrawer.classList.remove("open");
    mobileDrawer.setAttribute("aria-hidden", "true");
    document.getElementById("mobile-menu-btn").setAttribute("aria-expanded", "false");
  }
  document.getElementById("mobile-menu-btn").addEventListener("click", openDrawer);
  document.getElementById("drawer-close-btn").addEventListener("click", closeDrawer);
  document.getElementById("drawer-backdrop").addEventListener("click", closeDrawer);

  // Theme buttons
  document.querySelectorAll("[data-set-theme]").forEach((btn) => {
    btn.addEventListener("click", () => applyTheme(btn.dataset.setTheme));
  });

  // Reading Progress Scroll Listener
  window.addEventListener(
    "scroll",
    () => {
      const articleRoot = document.getElementById("article-root");
      if (!articleRoot) {
        progressBar.style.width = "0%";
        return;
      }
      const total = Math.max(1, articleRoot.scrollHeight - window.innerHeight * 0.7);
      const pct = Math.min(100, Math.max(0, (window.scrollY / total) * 100));
      progressBar.style.width = `${pct}%`;
    },
    { passive: true }
  );

  // ========================================================================
  // Hash Router
  // ========================================================================
  function updateActiveNav(routeKey) {
    document.querySelectorAll("[data-route]").forEach((el) => {
      el.classList.toggle("active", el.dataset.route === routeKey);
    });
  }

  function router() {
    closeDrawer();
    const rawHash = (window.location.hash || "#/").replace(/^#\/?/, "");
    const parts = rawHash.split("/").filter(Boolean);
    const route = parts[0] || "home";

    window.scrollTo({ top: 0, behavior: "instant" });
    progressBar.style.width = "0%";

    if (route === "home" || !parts.length) {
      updateActiveNav("home");
      renderHome();
    } else if (route === "columns") {
      updateActiveNav("columns");
      state.archive.query = "";
      state.archive.language = "all";
      state.archive.year = "all";
      renderArchive("Columns");
    } else if (route === "personalities") {
      updateActiveNav("personalities");
      state.archive.query = "";
      state.archive.language = "all";
      state.archive.year = "all";
      renderArchive("Personalities of Odisha");
    } else if (route === "film-reviews") {
      updateActiveNav("film-reviews");
      state.archive.query = "";
      state.archive.language = "all";
      state.archive.year = "all";
      renderArchive("Film Review");
    } else if (route === "archive") {
      updateActiveNav("archive");
      renderArchive("all");
    } else if (route === "podcast") {
      updateActiveNav("podcast");
      renderPodcast();
    } else if (route === "about") {
      updateActiveNav("about");
      renderAbout();
    } else if (route === "contact") {
      updateActiveNav("contact");
      renderContact();
    } else if (route === "post" && parts[1]) {
      const slug = decodeURIComponent(parts.slice(1).join("/"));
      const post = POST_BY_SLUG.get(slug);
      updateActiveNav(
        post
          ? post.categories.includes("Personalities of Odisha")
            ? "personalities"
            : post.categories.includes("Film Review")
            ? "film-reviews"
            : "columns"
          : ""
      );
      renderArticle(slug);
    } else {
      updateActiveNav("");
      renderNotFound();
    }
  }

  window.addEventListener("hashchange", router);

  // Boot
  applyTheme(state.theme);
  applyFontSize(state.fontSize);
  initChrome();
  router();
})();
