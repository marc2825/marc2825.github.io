/* =========================================================
   core.js — Shared state, helpers, and render functions
   Loaded before script.js (main page) and page.js (sub-pages).
   ========================================================= */

/* =========================================================
   State
   ========================================================= */
let currentLang     = "ja";
let currentTheme    = document.documentElement.getAttribute("data-theme") || "light";
let activePubFilter = "fullpaper";
let firstAuthorOnly = true;
let currentPapersLimit;
let analyticsInitialized = false;
let currentView = "";
let viewInitialized = false;
const supportsCompactNotes = "showPopover" in HTMLElement.prototype;

/* =========================================================
   URL-based views — selected per document, never persisted
   ========================================================= */
function mergeViewOverrides(target, overrides) {
  Object.entries(overrides).forEach(([key, value]) => {
    if (value && typeof value === "object" && !Array.isArray(value) &&
        target[key] && typeof target[key] === "object" && !Array.isArray(target[key])) {
      mergeViewOverrides(target[key], value);
    } else {
      target[key] = structuredClone(value);
    }
  });
}

function initView() {
  if (viewInitialized) return;
  viewInitialized = true;
  const requested = new URLSearchParams(window.location.search).get("view");
  const profiles = DATA.views || {};
  if (requested && Object.hasOwn(profiles, requested)) {
    currentView = requested;
    const { overrides } = profiles[requested];
    const viewOverrides = typeof overrides === "function" ? overrides(DATA) : overrides;
    mergeViewOverrides(DATA, viewOverrides || {});
  }
  if (supportsCompactNotes) {
    window.addEventListener("scroll", scheduleCompactNotePosition, { passive: true });
    window.addEventListener("resize", scheduleCompactNotePosition);
  }
  document.documentElement.dataset.view = currentView || "default";
}

function withCurrentView(href) {
  if (!currentView || !href || href.startsWith("#")) return href;
  const url = new URL(href, window.location.href);
  const root = new URL(window.location.pathname.includes("/pages/") ? "../" : "./", window.location.href);
  const pagePaths = ["", "index.html", "pages/research.html", "pages/publications.html",
    "pages/projects.html", "pages/articles.html", "pages/news.html"];
  if (url.origin !== root.origin || !pagePaths.some(path => new URL(path, root).pathname === url.pathname) ||
      url.searchParams.has("view")) return href;
  url.searchParams.set("view", currentView);
  return url.pathname + url.search + url.hash;
}

function applyViewSettings(pageSection) {
  const view = DATA.views?.[currentView];
  const hidden = new Set(view?.hiddenSections || []);
  document.querySelectorAll("section[id]").forEach(section => {
    section.hidden = hidden.has(section.id);
  });
  document.querySelectorAll('.nav-links a[href^="#"]').forEach(link => {
    (link.closest("li") || link).hidden = hidden.has(link.hash.slice(1));
  });
  const subpage = document.querySelector(".subpage-section");
  if (subpage && pageSection) subpage.hidden = hidden.has(pageSection);
  const newsFab = document.getElementById("newsFab");
  if (newsFab) newsFab.hidden = hidden.has("news");
  const detailsHint = document.getElementById("compactDetailsHint");
  if (detailsHint) detailsHint.hidden = !supportsCompactNotes;
  applyCompactNotes();
  const demo = detailsHint?.querySelector(".compact-note");
  if (demo && !demo.dataset.demo) {
    demo.dataset.demo = "true";
    // The hero invitation stops pulsing once the visitor has opened the demo.
    demo.addEventListener("toggle", event => {
      if (event.newState === "open") detailsHint.dataset.tried = "true";
    });
  }
  document.querySelectorAll("a[href]").forEach(link => {
    const href = link.getAttribute("href");
    const next = withCurrentView(href);
    if (next !== href) link.setAttribute("href", next);
  });
}

/* =========================================================
   Hover notes
   ========================================================= */
const compactNoteSources = [
  ["#compactDetailsExample", "#compactDetailsHint", ".hero-details-hint-text", "hero.detailsDemo"],
  ["#aboutIntro", "#about", ".section-title"],
  [".about-fact-value", ".about-fact", ".about-fact-label"],
  [".about-fact-item-desc", ".about-fact-item", ".about-fact-item-title"],
  [".timeline-desc", ".timeline-content", ".timeline-title"],
  [".experience-desc", ".experience-body", ".experience-title"],
  [".skill-group-note", ".skill-group", ".skill-group-title"],
  [".skill-detail", ".skill-item", ".skill-label"],
  ["#researchLead", ".container", ".section-title"],
  [".research-desc", ".research-card", ".research-title"],
  [".project-desc", ".project-card", ".project-title"],
  ["#contactText", "#contact", ".section-title"],
];
let nextCompactNoteId = 0;

function positionCompactNote(panel, button) {
  const anchor = button.parentElement.getBoundingClientRect();
  const viewport = document.documentElement;
  const anchorVisible = anchor.bottom > 0 && anchor.top < viewport.clientHeight;
  // The keyboard can open a note while the focused button is still scrolling into view.
  if (!anchorVisible && panel.dataset.anchorSeen) {
    panel.hidePopover();
    return;
  }
  if (anchorVisible) panel.dataset.anchorSeen = "true";
  const gutter = 12;
  const gap = parseFloat(getComputedStyle(panel).getPropertyValue("--note-gap")) || 4;
  const anchorTop = Math.max(gutter, Math.min(anchor.top, viewport.clientHeight - gutter));
  const anchorBottom = Math.max(gutter, Math.min(anchor.bottom, viewport.clientHeight - gutter));
  const below = viewport.clientHeight - anchorBottom - gap - gutter;
  const above = anchorTop - gap - gutter;
  const openBelow = below >= 160 || below >= above;
  const width = Math.min(400, viewport.clientWidth - gutter * 2);
  const origin = button.getBoundingClientRect();
  const buttonX = origin.left + origin.width / 2;
  const tailInset = 18;
  // Shift long labels' notes right so the bubble's tail can still reach the button.
  const preferredLeft = Math.max(anchor.left, buttonX + tailInset - width);
  const left = Math.max(gutter, Math.min(preferredLeft, viewport.clientWidth - width - gutter));
  panel.style.width = `${width}px`;
  panel.style.left = `${left}px`;
  const tailX = Math.max(tailInset, Math.min(buttonX - left, width - tailInset));
  panel.style.setProperty("--note-anchor-x", `${Math.round(tailX)}px`);
  panel.dataset.side = openBelow ? "below" : "above";
  panel.style.maxHeight = `${Math.max(0, openBelow ? below : above)}px`;
  panel.style.top = openBelow ? `${anchorBottom + gap}px` : "auto";
  panel.style.bottom = openBelow ? "auto" : `${viewport.clientHeight - anchorTop + gap}px`;
}

function attachCompactNote(description, label, actionLabel) {
  const existing = description.closest(".compact-note");
  let button = existing && document.querySelector(`[popovertarget="${existing.id}"]`);
  if (!button) {
    const trigger = document.createElement("div");
    trigger.className = "compact-note-label";
    label.before(trigger);

    const panel = document.createElement("div");
    panel.id = `compact-note-${++nextCompactNoteId}`;
    panel.className = "compact-note";
    panel.setAttribute("popover", "auto");
    description.before(panel);
    description.classList.remove("reveal", "visible");
    panel.append(description);

    button = document.createElement("button");
    button.type = "button";
    button.className = "compact-note-button";
    button.setAttribute("popovertarget", panel.id);
    trigger.append(label, button);

    let hoverOpened = false;
    let closeTimer;
    panel.addEventListener("beforetoggle", event => {
      if (event.newState === "open") positionCompactNote(panel, button);
      else {
        delete panel.dataset.anchorSeen;
        hoverOpened = false;
        clearTimeout(closeTimer);
      }
    });
    trigger.addEventListener("pointerenter", event => {
      if (event.pointerType !== "mouse" || button.hidden) return;
      clearTimeout(closeTimer);
      if (panel.matches(":popover-open")) return;
      hoverOpened = true;
      panel.showPopover({ source: button });
    });
    const closeOnLeave = event => {
      if (event.pointerType !== "mouse" || !hoverOpened) return;
      clearTimeout(closeTimer);
      closeTimer = setTimeout(() => {
        if (hoverOpened && panel.matches(":popover-open") && !panel.matches(":hover") && !trigger.matches(":hover")) {
          panel.hidePopover();
        }
      }, 180);
    };
    trigger.addEventListener("pointerleave", closeOnLeave);
    panel.addEventListener("pointerenter", () => clearTimeout(closeTimer));
    panel.addEventListener("pointerleave", closeOnLeave);
    panel.addEventListener("focusin", () => { hoverOpened = false; });
    button.addEventListener("click", event => {
      if (!hoverOpened) return;
      // A click holds a hovered note open. A second click or Escape closes it.
      event.preventDefault();
      hoverOpened = false;
    });
  }
  const title = label.dataset.i18n ? t(label.dataset.i18n) : (label.dataset.noteTitle || label.textContent.trim());
  button.setAttribute("aria-label", actionLabel ? t(actionLabel) : d(`Description for ${title}`, `${title}の説明`));
  button.hidden = !description.textContent.trim();
}

function applyCompactNotes(root = document) {
  if (!supportsCompactNotes) return;
  for (const [selector, scope, labelSelector, actionLabel] of compactNoteSources) {
    root.querySelectorAll(selector).forEach(description => {
      if (!description.textContent.trim() && !description.closest(".compact-note")) return;
      const label = description.closest(scope)?.querySelector(labelSelector);
      if (label) attachCompactNote(description, label, actionLabel);
    });
  }
}

let compactNoteFrame;
function scheduleCompactNotePosition() {
  if (compactNoteFrame != null || !document.querySelector(".compact-note:popover-open")) return;
  compactNoteFrame = requestAnimationFrame(() => {
    compactNoteFrame = undefined;
    const panel = document.querySelector(".compact-note:popover-open");
    const button = panel && document.querySelector(`[popovertarget="${panel.id}"]`);
    if (button) positionCompactNote(panel, button);
  });
}

/* =========================================================
   WIP Banner
   ========================================================= */
function renderWipBanner() {
  const el = document.getElementById("wipBanner");
  document.documentElement.classList.toggle("has-wip-banner", !!DATA.wip);
  if (!el) return;
  el.hidden = !DATA.wip;
}

/* =========================================================
   Analytics
   ========================================================= */
function initAnalytics() {
  if (analyticsInitialized) return;
  analyticsInitialized = true;

  const goatcounter = DATA.analytics?.goatcounter;
  const endpoint = goatcounter?.endpoint?.trim();
  if (!endpoint) return;
  if (document.querySelector('script[data-analytics-provider="goatcounter"]')) return;

  if (goatcounter.allowLocal) {
    window.goatcounter = {
      ...(window.goatcounter || {}),
      allow_local: true,
    };
  }

  const script = document.createElement("script");
  script.async = true;
  script.src = "https://gc.zgo.at/count.js";
  script.dataset.goatcounter = endpoint;
  script.dataset.analyticsProvider = "goatcounter";
  document.head.appendChild(script);
}

/* =========================================================
   Theme
   ========================================================= */
function initTheme() {
  document.documentElement.setAttribute("data-theme", currentTheme);
  updateThemeIcon();
}

function toggleTheme() {
  currentTheme = currentTheme === "dark" ? "light" : "dark";
  document.documentElement.setAttribute("data-theme", currentTheme);
  try {
    localStorage.setItem("theme", currentTheme);
  } catch (_) {
    /* Theme switching still works when browser storage is unavailable. */
  }
  updateThemeIcon();
}

function updateThemeIcon() {
  const btn = document.getElementById("themeToggle");
  if (!btn) return;
  const isDark = currentTheme === "dark";
  const moon = btn.querySelector(".icon-moon");
  const sun = btn.querySelector(".icon-sun");
  if (moon) moon.style.display = isDark ? "block" : "none";
  if (sun) sun.style.display = isDark ? "none" : "block";
  btn.setAttribute("aria-label", t(isDark ? "theme.light" : "theme.dark"));
}

function updateMenuToggle() {
  const btn = document.getElementById("navToggle");
  if (!btn) return;
  btn.setAttribute("aria-label", t(btn.getAttribute("aria-expanded") === "true" ? "nav.menu.close" : "nav.menu.open"));
}

/* =========================================================
   i18n helpers
   ========================================================= */
function t(key) {
  return I18N[currentLang]?.[key] ?? I18N.en[key] ?? key;
}

function d(enVal, jpVal) {
  return currentLang === "ja" ? jpVal : enVal;
}

function resolveUrl(href) {
  if (!href) return "";
  if (/^(?:[a-z][a-z0-9+.-]*:|\/\/|#|\/)/i.test(href)) return withCurrentView(href);
  const prefix = window.location.pathname.includes("/pages/") ? "../" : "";
  return withCurrentView(prefix + href.replace(/^\.\//, ""));
}

function getConfiguredProfileLink(type) {
  if (!Array.isArray(DATA.links?.items)) return "";
  const item = DATA.links.items.find(entry =>
    entry.type === type &&
    !entry.disabled &&
    entry.href &&
    entry.href !== "#"
  );
  return item?.href || "";
}

function getLinkIcon(type) {
  switch (type) {
    case "github":
      return `<svg viewBox="0 0 24 24" fill="currentColor"><path d="M12 2C6.477 2 2 6.484 2 12.021c0 4.428 2.865 8.184 6.839 9.504.5.092.682-.217.682-.482 0-.237-.009-.868-.014-1.703-2.782.605-3.369-1.343-3.369-1.343-.454-1.158-1.11-1.466-1.11-1.466-.908-.62.069-.608.069-.608 1.003.07 1.531 1.032 1.531 1.032.892 1.53 2.341 1.088 2.91.832.092-.647.35-1.088.636-1.338-2.22-.253-4.555-1.113-4.555-4.951 0-1.093.39-1.988 1.029-2.688-.103-.253-.446-1.272.098-2.65 0 0 .84-.27 2.75 1.026A9.564 9.564 0 0 1 12 6.844a9.59 9.59 0 0 1 2.504.337c1.909-1.296 2.747-1.027 2.747-1.027.546 1.379.202 2.398.1 2.651.64.7 1.028 1.595 1.028 2.688 0 3.848-2.339 4.695-4.566 4.943.359.309.678.92.678 1.855 0 1.338-.012 2.419-.012 2.747 0 .268.18.58.688.482A10.02 10.02 0 0 0 22 12.021C22 6.484 17.522 2 12 2z"/></svg>`;
    case "atcoder":
      return `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6"><path d="M4 6h16M7 12h10M9 18h6"/><path d="M8.5 6 6 18M15.5 6 18 18"/></svg>`;
    case "scholar":
      return `<svg viewBox="0 0 24 24" fill="currentColor"><path d="M12 3 1 9l4 2.18V17h2v-4.82L12 14l9-5-9-6zM5 13.18V17c0 2.21 3.13 4 7 4s7-1.79 7-4v-3.82L12 16l-7-2.82z"/></svg>`;
    case "sketchfab":
      return `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linejoin="round"><path d="M12 3 5 7v10l7 4 7-4V7l-7-4Z"/><path d="m5 7 7 4 7-4M12 11v10"/></svg>`;
    case "file":
      return `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5"><path d="M12 10v6m0 0-3-3m3 3 3-3M3 15v4a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-4M3 15l2-8h14l2 8"/></svg>`;
    default:
      return `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5"><path d="M13.5 6H5.25A2.25 2.25 0 0 0 3 8.25v10.5A2.25 2.25 0 0 0 5.25 21h10.5A2.25 2.25 0 0 0 18 18.75V10.5m-10.5 6L21 3m0 0h-5.25M21 3v5.25"/></svg>`;
  }
}

function getProfileLinks(flagKey) {
  return (DATA.links.items || []).filter(item =>
    (item.disabled || (item.href && item.href !== "#")) && item[flagKey] !== false
  );
}

function applyI18n() {
  document.documentElement.lang = currentLang;
  document.title = t(document.querySelector("title")?.dataset.i18n || "meta.title");

  document.querySelectorAll("[data-i18n]").forEach(el => {
    const val = t(el.dataset.i18n);
    if (val) el.textContent = val;
  });

  document.querySelectorAll("[data-i18n-content]").forEach(el => {
    const val = t(el.dataset.i18nContent);
    if (val) el.setAttribute("content", val);
  });

  document.querySelectorAll("[data-i18n-aria-label]").forEach(el => {
    el.setAttribute("aria-label", t(el.dataset.i18nAriaLabel));
  });

  document.querySelectorAll(".lang-btn").forEach(btn => {
    const active = btn.dataset.lang === currentLang;
    btn.classList.toggle("active", active);
    btn.setAttribute("aria-pressed", String(active));
  });
  const locale = document.querySelector('meta[property="og:locale"]');
  if (locale) locale.content = currentLang === "ja" ? "ja_JP" : "en_US";
  updateThemeIcon();
  updateMenuToggle();
}

/* =========================================================
   Coming Soon helper
   ========================================================= */
function comingSoonHtml() {
  return `<p class="coming-soon">${d("Coming Soon...", "準備中")}</p>`;
}

/* =========================================================
   Render helpers  (null-guarded; accept optional limit)
   ========================================================= */
function renderSafely(render, ...args) {
  try {
    render(...args);
  } catch (error) {
    console.error(`Failed to render ${render.name}:`, error);
  }
}

function renderHero() {
  const label         = document.getElementById("heroLabel");
  const name          = document.getElementById("heroName");
  const affiliation   = document.getElementById("heroAffiliation");
  const bio           = document.getElementById("heroBio");
  const scholarLink   = document.getElementById("heroScholarLink");
  const githubLink    = document.getElementById("heroGithubLink");
  const atcoderLink   = document.getElementById("heroAtcoderLink");
  const sketchfabLink = document.getElementById("heroSketchfabLink");
  const scholarHref   = getConfiguredProfileLink("scholar");
  const githubHref    = getConfiguredProfileLink("github");
  const atcoderHref   = getConfiguredProfileLink("atcoder");
  const sketchfabHref = getConfiguredProfileLink("sketchfab");
  if (label)       label.textContent       = d(DATA.heroLabel, DATA.heroLabelJP);
  if (name)        name.textContent        = d(DATA.name, DATA.nameJP);
  if (affiliation) affiliation.textContent = d(DATA.affiliation, DATA.affiliationJP);
  if (bio)         bio.innerHTML           = d(DATA.bio, DATA.bioJP);
  if (scholarLink) {
    scholarLink.hidden = !scholarHref;
    if (scholarHref) scholarLink.href = resolveUrl(scholarHref);
  }
  if (githubLink) {
    githubLink.hidden = !githubHref;
    if (githubHref) githubLink.href = resolveUrl(githubHref);
  }
  if (atcoderLink) {
    atcoderLink.hidden = !atcoderHref;
    if (atcoderHref) atcoderLink.href = resolveUrl(atcoderHref);
  }
  if (sketchfabLink) {
    sketchfabLink.hidden = !sketchfabHref;
    if (sketchfabHref) sketchfabLink.href = resolveUrl(sketchfabHref);
  }
}

/* Peak rating shown in the skills section, also used by the highlights panel. */
function getPeakRating(dynamicKey) {
  const skill = DATA.skills.flatMap(group => group.items).find(item => item.dynamicKey === dynamicKey);
  if (!skill) return "";
  if (Number.isFinite(skill.rating)) return String(skill.rating);
  return (String(skill.name || "").match(/(\d+)\s*$/) || [])[1] || "";
}

/* Rating color names for AtCoder and titles for Codeforces, from the peak ratings. */
function atcoderColorName(dynamicKey) {
  const colors = { gray: ["Gray", "灰色"], brown: ["Brown", "茶色"], green: ["Green", "緑色"], cyan: ["Cyan", "水色"],
    blue: ["Blue", "青色"], yellow: ["Yellow", "黄色"], orange: ["Orange", "橙色"], red: ["Red", "赤色"] };
  const name = colors[competitiveToneFromRating(dynamicKey, Number(getPeakRating(dynamicKey)))];
  return name ? d(name[0], name[1]) : "";
}

function codeforcesTitle() {
  const rating = Number(getPeakRating("codeforces"));
  if (!Number.isFinite(rating) || !rating) return "";
  const titles = [[3000, "Legendary Grandmaster"], [2600, "International Grandmaster"], [2400, "Grandmaster"],
    [2300, "International Master"], [2100, "Master"], [1900, "Candidate Master"], [1600, "Expert"],
    [1400, "Specialist"], [1200, "Pupil"], [-Infinity, "Newbie"]];
  return titles.find(([min]) => rating >= min)[1];
}

function highlightValue(key) {
  if (key === "codeforces_rank") return codeforcesTitle();
  if (key === "atcoder_colors") {
    const algorithm = atcoderColorName("atcoder_algorithm");
    const heuristic = atcoderColorName("atcoder_heuristic");
    return algorithm === heuristic
      ? d(`${algorithm} (Algo & Heu)`, `${algorithm}（Algo & Heu）`)
      : d(`${algorithm} (Algo), ${heuristic} (Heu)`, `${algorithm}（Algo）、${heuristic}（Heu）`);
  }
  return getPeakRating(key);
}

function renderHighlights() {
  const panel = document.getElementById("heroHighlights");
  const list = document.getElementById("heroHighlightsList");
  if (!panel || !list) return;
  const items = Array.isArray(DATA.highlights) ? DATA.highlights : [];
  panel.hidden = !items.length;
  list.innerHTML = items.map(item => {
    const text = d(item.text, item.textJP ?? item.text).replace(/\{(\w+)\}/g, (_, key) => highlightValue(key));
    const tag = item.href ? "a" : "div";
    return `
      <li>
        <${tag}${item.href ? ` href="${resolveUrl(item.href)}"` : ""} class="highlight" data-tone="${item.tone || ""}">
          <span class="highlight-swatch" aria-hidden="true"></span>
          <span class="highlight-body">
            <span class="highlight-label">${d(item.label, item.labelJP ?? item.label)}</span>
            <span class="highlight-text">${text}</span>
          </span>
        </${tag}>
      </li>
    `;
  }).join("");
}

/* `wide` cards span the full row and split their list into two columns; `full` cards
   just span the row. A regular card left alone in its row also spans it, so no half sits empty. */
function getAboutFactClasses(items) {
  const classes = items.map(item => item.wide ? " is-wide" : item.full ? " is-full" : "");
  let loneIndex = -1;
  items.forEach((item, index) => {
    if (item.wide || item.full) {
      if (loneIndex >= 0) classes[loneIndex] = " is-full";
      loneIndex = -1;
    } else {
      loneIndex = loneIndex >= 0 ? -1 : index;
    }
  });
  if (loneIndex >= 0) classes[loneIndex] = " is-full";
  return classes;
}

function renderAbout() {
  const intro       = document.getElementById("aboutIntro");
  const affiliation = document.getElementById("aboutAffiliation");
  const facts       = document.getElementById("aboutFacts");
  const links       = document.getElementById("aboutLinks");
  if (intro)       intro.textContent       = d(DATA.about.intro, DATA.about.introJP);
  if (affiliation) affiliation.textContent = d(DATA.about.affiliation, DATA.about.affiliationJP);
  if (facts) {
    const items = Array.isArray(DATA.about.profile) ? DATA.about.profile : [];
    const cardClasses = getAboutFactClasses(items);
    facts.innerHTML = items.map((item, index) => `
      <div class="about-fact${cardClasses[index]}">
        <p class="about-fact-label">${d(item.label, item.labelJP ?? item.label)}</p>
        ${Array.isArray(item.values) && item.values.length ? `
          <ul class="about-fact-list">
            ${item.values.map(entry => `
              <li class="about-fact-item">
                <span class="about-fact-item-title">${d(entry.title, entry.titleJP ?? entry.title)}</span>
                ${(entry.desc || entry.descJP) ? `<span class="about-fact-item-desc">${d(entry.desc ?? "", entry.descJP ?? entry.desc ?? "")}</span>` : ""}
              </li>
            `).join("")}
          </ul>
        ` : `<p class="about-fact-value">${d(item.value, item.valueJP ?? item.value)}</p>`}
      </div>
    `).join("");
    facts.hidden = !items.length;
  }
  if (links) {
    const profileLinks = getProfileLinks("showInAbout");
    links.innerHTML = profileLinks.map(item => `
      <${item.disabled ? "span" : "a"}${item.disabled ? "" : ` href="${resolveUrl(item.href)}"`} class="icon-link${item.disabled ? " is-disabled" : ""}"${item.disabled ? ` aria-disabled="true"` : ""}>
        ${getLinkIcon(item.type)}
        ${d(item.label, item.labelJP ?? item.label)}
      </${item.disabled ? "span" : "a"}>
    `).join("");
  }
}

function renderResearch(limit) {
  const lead = document.getElementById("researchLead");
  const grid = document.getElementById("researchGrid");
  if (lead) lead.textContent = d(DATA.researchLead, DATA.researchLeadJP);
  if (!grid) return;
  if (limit === -1) { grid.innerHTML = comingSoonHtml(); return; }
  const items = limit != null ? DATA.research.slice(0, limit) : DATA.research;
  if (!items.length) { grid.innerHTML = comingSoonHtml(); return; }
  grid.innerHTML = items.map(r => {
    const title = d(r.title, r.titleJP);
    const badge = d(r.badge || "", r.badgeJP || r.badge || "");
    return `
    <article class="research-card reveal"${r.anchorId ? ` id="${r.anchorId}"` : ""}>
      ${r.image ? `${r.imageHref ? `<a href="${resolveUrl(r.imageHref)}" class="research-media">` : `<div class="research-media">`}
        <img src="${resolveUrl(r.image)}" alt="${d(r.imageAlt || r.title, r.imageAltJP || r.imageAlt || r.titleJP)}" loading="lazy" />
      ${r.imageHref ? `</a>` : `</div>`}` : ""}
      <div class="research-body">
        <div class="research-heading">
          <h3 class="research-title">${title}</h3>
          ${badge ? `<span class="research-badge">${badge}</span>` : ""}
          ${(r.period || r.periodJP) ? `<span class="research-period">${d(r.period || "", r.periodJP || r.period || "")}</span>` : ""}
        </div>
        ${(r.desc || r.descJP) ? `<p class="research-desc">${d(r.desc, r.descJP)}</p>` : ""}
        ${Array.isArray(r.tags) && r.tags.length ? `<p class="research-tags">${r.tags.join(d(", ", "、"))}</p>` : ""}
        ${Array.isArray(r.links) && r.links.length ? `<div class="research-links">${r.links.map((link, index) => `<a href="${resolveUrl(link.href)}" class="btn ${index === 0 ? "btn-primary" : "btn-ghost"} btn-small">${d(link.label, link.labelJP ?? link.label)}</a>`).join("")}</div>` : ""}
      </div>
    </article>
  `;
  }).join("");
}

function getFilteredPapers() {
  // Sort by year without changing DATA; retain editorial order within a year.
  return DATA.papers.filter(paper => {
    const typeMatch = activePubFilter === "all" || paper.type === activePubFilter;
    const authorMatch = !firstAuthorOnly || paper.firstAuthor === true;
    return typeMatch && authorMatch;
  }).sort((a, b) => (Number(b.year) || 0) - (Number(a.year) || 0));
}

function syncPublicationFilterControls() {
  document.querySelectorAll(".pub-filter").forEach(btn => {
    const active = btn.dataset.filter === activePubFilter;
    btn.classList.toggle("active", active);
    btn.setAttribute("aria-pressed", String(active));
  });
  const authorFilter = firstAuthorOnly ? "first" : "all";
  document.querySelectorAll(".pub-author-filter").forEach(btn => {
    const active = btn.dataset.authorFilter === authorFilter;
    btn.classList.toggle("active", active);
    btn.setAttribute("aria-pressed", String(active));
  });
}

function initPublicationFilters() {
  document.querySelectorAll(".pub-filter").forEach(btn => {
    btn.addEventListener("click", () => {
      if (btn.dataset.filter === activePubFilter) return;
      activePubFilter = btn.dataset.filter;
      applyPubFilter();
    });
  });
  document.querySelectorAll(".pub-author-filter").forEach(btn => {
    btn.addEventListener("click", () => {
      const onlyFirst = btn.dataset.authorFilter === "first";
      if (onlyFirst === firstAuthorOnly) return;
      firstAuthorOnly = onlyFirst;
      applyPubFilter();
    });
  });
}

/* Underlines the site owner's name (DATA.selfAuthorNames) in an author list. */
function markSelfAuthor(authors) {
  return (DATA.selfAuthorNames || []).reduce(
    (html, name) => html.split(name).join(`<span class="pub-author-self">${name}</span>`),
    authors || ""
  );
}

function renderPapers(limit = currentPapersLimit) {
  const el = document.getElementById("pubList");
  if (!el) return;
  currentPapersLimit = limit;
  const pubFilters = document.getElementById("pubFilters");
  if (pubFilters) pubFilters.hidden = limit === -1;
  if (limit === -1) {
    el.innerHTML = `<li style="list-style:none">${comingSoonHtml()}</li>`;
    return;
  }
  const filteredPapers = getFilteredPapers();
  const papers = limit != null ? filteredPapers.slice(0, limit) : filteredPapers;
  syncPublicationFilterControls();
  if (!papers.length) {
    el.innerHTML = `<li style="list-style:none">${comingSoonHtml()}</li>`;
    return;
  }
  el.innerHTML = papers.map((p, i) => {
    const num      = filteredPapers.length - i;
    const badgeMap = { fullpaper: "FULL", poster: "POSTER", demo: "DEMO" };
    const classMap = { fullpaper: "badge-fullpaper", poster: "badge-poster", demo: "badge-demo" };
    const conferenceBadge = p.topConference ? '<span class="pub-badge badge-top-conference">TOP CONFERENCE</span>' : "";
    const reviewBadge = p.peerReviewed ? `<span class="pub-badge badge-peer-reviewed">${d("Peer-reviewed", "査読有")}</span>` : "";
    const linksHtml = (p.links || []).map(l => `<a href="${resolveUrl(l.href)}" class="pub-link">${d(l.label, l.labelJP ?? l.label)}</a>`).join("");
    const venueHtml = p.venueHref
      ? `<a href="${resolveUrl(p.venueHref)}" class="pub-venue-link">${d(p.venue, p.venueJP)}</a>`
      : d(p.venue, p.venueJP);
    return `
      <li class="pub-item reveal" data-type="${p.type}" data-first-author="${p.firstAuthor}">
        <span class="pub-num">${num}</span>
        <div class="pub-body">
          <p class="pub-title">${d(p.title, p.titleJP)}<span class="pub-badges"><span class="pub-badge ${classMap[p.type]}">${badgeMap[p.type]}</span>${reviewBadge}${conferenceBadge}</span></p>
          <p class="pub-authors">${markSelfAuthor(p.authors)}</p>
          <p class="pub-venue">${venueHtml}</p>
          <div class="pub-links">${linksHtml}</div>
        </div>
      </li>
    `;
  }).join("");
}

function renderReviewing() {
  const section = document.getElementById("pubReviewing");
  const list = document.getElementById("pubReviewingList");
  if (!section || !list) return;

  const items = DATA.reviewing || [];
  section.hidden = items.length === 0;
  list.innerHTML = items.map(item => `
    <li>${d(item.venue, item.venueJP ?? item.venue)}${item.year ? ` ${item.year}` : ""}</li>
  `).join("");
}

function getProjectMediaItems(project) {
  if (Array.isArray(project.gallery) && project.gallery.length) {
    return project.gallery;
  }

  if (project.image) {
    return [{
      label: "Preview",
      labelJP: "プレビュー",
      src: project.image,
      alt: project.imageAlt || project.title,
      altJP: project.imageAltJP || project.imageAlt || project.titleJP || project.title,
    }];
  }

  return [];
}

function initProjectGalleries(root) {
  root.querySelectorAll("[data-project-gallery-card]").forEach(card => {
    const image = card.querySelector("[data-project-gallery-image]");
    const buttons = Array.from(card.querySelectorAll("[data-project-gallery-button]"));

    if (!image || buttons.length <= 1) return;

    buttons.forEach(button => {
      button.addEventListener("click", () => {
        image.src = button.dataset.src || image.src;
        image.alt = d(button.dataset.altEn || "", button.dataset.altJp || button.dataset.altEn || "");
        buttons.forEach(item => {
          item.classList.toggle("active", item === button);
          item.setAttribute("aria-pressed", String(item === button));
        });
      });
    });
  });
}

function renderProjects(limit) {
  const el = document.getElementById("projectsGrid");
  if (!el) return;
  if (limit === -1) { el.innerHTML = comingSoonHtml(); return; }
  // The homepage preview leaves out projects marked showOnHome: false; sub-pages list them all.
  const items = limit != null
    ? DATA.projects.filter(p => p.showOnHome !== false).slice(0, limit)
    : DATA.projects;
  if (!items.length) { el.innerHTML = comingSoonHtml(); return; }
  el.innerHTML = items.map(p => {
    const mediaItems = getProjectMediaItems(p);
    const primaryMedia = mediaItems[0];
    const detailHref = p.detailHref || p.href || "";

    return `
    <article class="project-card reveal" data-project-gallery-card>
      ${primaryMedia ? `<div class="project-media">
        <img
          src="${resolveUrl(primaryMedia.src)}"
          alt="${d(primaryMedia.alt || p.title, primaryMedia.altJP || primaryMedia.alt || p.titleJP)}"
          loading="lazy"
          data-project-gallery-image
        />
      </div>` : ""}
      ${mediaItems.length > 1 ? `<div class="project-gallery-controls">
        ${mediaItems.map((media, index) => `
          <button
            type="button"
            class="project-gallery-btn${index === 0 ? " active" : ""}"
            aria-pressed="${index === 0}"
            data-project-gallery-button
            data-src="${resolveUrl(media.src)}"
            data-alt-en="${media.alt || p.title}"
            data-alt-jp="${media.altJP || media.alt || p.titleJP || p.title}"
          >${d(media.label || `View ${index + 1}`, media.labelJP || media.label || `表示 ${index + 1}`)}</button>
        `).join("")}
      </div>` : ""}
      <div class="project-header">
        <div class="project-title-wrap">
          ${(p.period || p.periodJP) ? `<p class="project-period">${d(p.period || "", p.periodJP || p.period || "")}</p>` : ""}
          <h3 class="project-title">${d(p.title, p.titleJP)}</h3>
        </div>
        ${detailHref ? `<a href="${resolveUrl(detailHref)}" class="project-ext" title="${d("View details", "詳細を見る")}" aria-label="${d("View details", "詳細を見る")}">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" aria-hidden="true"><path d="M13.5 6H5.25A2.25 2.25 0 0 0 3 8.25v10.5A2.25 2.25 0 0 0 5.25 21h10.5A2.25 2.25 0 0 0 18 18.75V10.5m-10.5 6L21 3m0 0h-5.25M21 3v5.25"/></svg>
        </a>` : ""}
      </div>
      <div class="project-body">
        ${(p.desc || p.descJP) ? `<p class="project-desc">${d(p.desc, p.descJP)}</p>` : ""}
        ${Array.isArray(p.stack) && p.stack.length ? `<div class="project-stack">${p.stack.map(s => `<span class="stack-tag">${s}</span>`).join("")}</div>` : ""}
        ${(p.detailHref || (Array.isArray(p.links) && p.links.length)) ? `<div class="project-actions">
          ${p.detailHref ? `<a href="${resolveUrl(p.detailHref)}" class="project-detail-link">${d(p.detailLabel || "Details", p.detailLabelJP || p.detailLabel || "詳細")}</a>` : ""}
          ${Array.isArray(p.links) && p.links.length ? `<div class="project-links">${p.links.map(link => `<a href="${resolveUrl(link.href)}" class="pub-link">${d(link.label, link.labelJP ?? link.label)}</a>`).join("")}</div>` : ""}
        </div>` : ""}
      </div>
    </article>
  `;
  }).join("");
  initProjectGalleries(el);
}

function renderArticles(limit) {
  const el = document.getElementById("articlesList");
  if (!el) return;
  if (limit === -1) { el.innerHTML = `<li>${comingSoonHtml()}</li>`; return; }
  const articles = DATA.articles || [];
  const items = limit != null ? articles.slice(0, limit) : articles;
  if (!items.length) { el.innerHTML = `<li>${comingSoonHtml()}</li>`; return; }
  el.innerHTML = items.map(a => `
    <li class="article-item reveal">
      <span class="article-date">${d(a.date, a.dateJP)}</span>
      <a href="${resolveUrl(a.href)}" class="article-title">${d(a.title, a.titleJP)}</a>
      <span class="article-source">${a.source}</span>
    </li>
  `).join("");
}

function skillItemHtml(item) {
  const name = d(item.name, item.nameJP ?? item.name);
  // Keep the label's text intact ("… 最高レート 2215") and style the rating as a badge.
  const rating = item.dynamicKey ? name.match(/^(.*?)(\d+)\s*$/) : null;
  const labelHtml = rating ? `${rating[1]}<span class="skill-rating">${rating[2]}</span>` : name;
  return `
    <li class="skill-item"${item.anchorId ? ` id="${item.anchorId}"` : ""}${item.dynamicKey ? ` data-dynamic-skill="${item.dynamicKey}"` : ""}${item.tone ? ` data-skill-tone="${item.tone}"` : ""}>
      <span class="skill-label">${item.href ? `<a href="${resolveUrl(item.href)}" class="skill-link">${labelHtml}</a>` : labelHtml}</span>
      ${(item.detail || item.detailJP) ? `<span class="skill-detail">${d(item.detail ?? "", item.detailJP ?? item.detail ?? "")}</span>` : ""}
    </li>
  `;
}

function renderSkills() {
  const el = document.getElementById("skillsGrid");
  if (!el) return;
  el.innerHTML = DATA.skills.map(group => {
    const isMinor = item => item.minor === true || (Number.isFinite(group.minorBelow) && item.level < group.minorBelow);
    const main = group.items.filter(item => !isMinor(item));
    const minor = group.items.filter(isMinor);
    return `
    <div class="skill-group reveal"${group.anchorId ? ` id="${group.anchorId}"` : ""}>
      <h3 class="skill-group-title">${d(group.category, group.categoryJP)}</h3>
      ${(group.note || group.noteJP) ? `<p class="skill-group-note">${d(group.note ?? "", group.noteJP ?? group.note ?? "")}</p>` : ""}
      <ul class="skill-items">${main.map(skillItemHtml).join("")}</ul>
      ${minor.length ? `<div class="skill-minor">
        <p class="skill-minor-label">${t("skills.minor")}</p>
        <ul class="skill-items skill-items-minor">${minor.map(skillItemHtml).join("")}</ul>
      </div>` : ""}
    </div>
  `;
  }).join("");
}

function renderTimeline() {
  const el = document.getElementById("timeline");
  if (!el) return;
  el.innerHTML = DATA.timeline.map(item => `
    <div class="timeline-item reveal">
      <div class="timeline-dot"></div>
      <div class="timeline-content">
        <p class="timeline-period">${d(item.period, item.periodJP)}</p>
        <p class="timeline-title" data-note-title="${d(item.title, item.titleJP)}">${d(item.title, item.titleJP)}${(item.badge || item.badgeJP) ? `<span class="timeline-badge">${d(item.badge || "", item.badgeJP || item.badge || "")}</span>` : ""}</p>
        <p class="timeline-sub">${d(item.sub, item.subJP)}</p>
        <p class="timeline-desc">${d(item.desc, item.descJP)}</p>
        ${item.link ? `<a href="${resolveUrl(item.link)}" class="timeline-link">${d(item.linkLabel || item.link, item.linkLabelJP || item.linkLabel || item.link)}</a>` : ""}
        ${item.showExperience ? experienceHtml() : ""}
      </div>
    </div>
  `).join("");
}

function experienceHtml() {
  if (!Array.isArray(DATA.experience)) return "";
  return DATA.experience.map(item => {
    const description = d(item.desc, item.descJP);
    return `
      <div class="experience-body">
        <p class="experience-title">${d(item.title, item.titleJP)}</p>
        ${description ? `<p class="experience-desc">${description}</p>` : ""}
      </div>
    `;
  }).join("");
}

/* renderNews — used for the modal list (#newsList) AND the news.html full page */
function renderNews() {
  const el = document.getElementById("newsList");
  if (!el) return;
  if (!DATA.news.length) {
    el.innerHTML = `<li>${comingSoonHtml()}</li>`;
    return;
  }
  el.innerHTML = DATA.news.map(n => `
    <li class="news-item reveal">
      <span class="news-date">${d(n.date, n.dateJP ?? n.date)}</span>
      <span class="news-text">${d(n.text, n.textJP)}</span>
    </li>
  `).join("");
}

/* renderNewsSection — limited preview for the in-page News section (#newsSectionList) */
function renderNewsSection(limit) {
  const el = document.getElementById("newsSectionList");
  if (!el) return;
  if (limit === -1) { el.innerHTML = `<li>${comingSoonHtml()}</li>`; return; }
  const items = limit != null ? DATA.news.slice(0, limit) : DATA.news;
  if (!items.length) { el.innerHTML = `<li>${comingSoonHtml()}</li>`; return; }
  el.innerHTML = items.map(n => `
    <li class="news-item reveal">
      <span class="news-date">${d(n.date, n.dateJP ?? n.date)}</span>
      <span class="news-text">${d(n.text, n.textJP)}</span>
    </li>
  `).join("");
}

function renderContact() {
  const textEl   = document.getElementById("contactText");
  const emailEl  = document.getElementById("contactEmail");
  const socialEl = document.getElementById("contactSocial");
  if (textEl)  textEl.textContent = d(DATA.contactText, DATA.contactTextJP);
  if (emailEl) {
    const contactInfo = emailEl.parentElement;
    const emails = (DATA.links.emails || []).map(email => typeof email === "string" ? { address: email } : email);

    if (contactInfo && emails.length) {
      contactInfo.innerHTML = emails.map((email, index) => {
        const label = d(email.label || "", email.labelJP || email.label || "");
        // On narrow screens, wrap after "@" rather than inside the domain.
        const at = email.address.lastIndexOf("@") + 1;
        return `
        <a href="mailto:${email.address}" class="contact-email"${index === 0 ? ` id="contactEmail"` : ""}>
          <span class="contact-email-icon" aria-hidden="true"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="5" width="18" height="14" rx="2"/><path d="m3.5 6.5 8.5 6.5 8.5-6.5"/></svg></span>
          <span class="contact-email-body">
            ${label ? `<span class="contact-email-label">${label}</span>` : ""}
            <span class="contact-email-address">${email.address.slice(0, at)}<wbr><span class="contact-email-domain">${email.address.slice(at)}</span></span>
          </span>
        </a>`;
      }).join("");
    }
  }
  if (socialEl) {
    const socialLinks = getProfileLinks("showInContact");
    socialEl.innerHTML = socialLinks.map(item => `
      <${item.disabled ? "span" : "a"}${item.disabled ? "" : ` href="${resolveUrl(item.href)}"`} class="social-pill${item.disabled ? " is-disabled" : ""}"${item.disabled ? ` aria-disabled="true"` : ""}>${d(item.label, item.labelJP ?? item.label)}</${item.disabled ? "span" : "a"}>
    `).join("");
  }
}

function renderFooter() {
  const nameEl = document.getElementById("footerName");
  const copyEl = document.querySelector("#footer .footer-copy");
  if (nameEl) nameEl.textContent = DATA.name;
  if (copyEl) copyEl.innerHTML = `&copy; ${new Date().getFullYear()} marc2825`;
}

function competitiveLevelFromRating(dynamicKey, rating) {
  if (!Number.isFinite(rating)) return 0;
  const scale = dynamicKey === "codeforces" ? 26 : 24;
  return Math.max(0, Math.min(100, Math.round(rating / scale)));
}

function competitiveToneFromRating(dynamicKey, rating) {
  if (!Number.isFinite(rating)) return "";

  if (dynamicKey === "codeforces") {
    if (rating < 1200) return "gray";
    if (rating < 1400) return "green";
    if (rating < 1600) return "cyan";
    if (rating < 1900) return "blue";
    if (rating < 2100) return "violet";
    if (rating < 2400) return "orange";
    return "red";
  }

  if (rating < 400) return "gray";
  if (rating < 800) return "brown";
  if (rating < 1200) return "green";
  if (rating < 1600) return "cyan";
  if (rating < 2000) return "blue";
  if (rating < 2400) return "yellow";
  if (rating < 2800) return "orange";
  return "red";
}

function updateCompetitiveSkill(dynamicKey, config) {
  const skill = DATA.skills
    .flatMap(group => group.items)
    .find(item => item.dynamicKey === dynamicKey);

  if (!skill || !config) return false;

  const currentRating   = Number.isFinite(config.currentRating) ? config.currentRating : null;
  const peakRating      = Number.isFinite(config.peakRating) ? config.peakRating : currentRating;
  const referenceRating = peakRating ?? currentRating;

  if (!Number.isFinite(referenceRating)) return false;

  skill.level    = competitiveLevelFromRating(dynamicKey, referenceRating);
  skill.rating   = referenceRating;
  skill.name     = `${config.labelEn} Peak Rating ${referenceRating}`;
  skill.nameJP   = `${config.labelJP} 最高レート ${referenceRating}`;
  skill.detail   = "";
  skill.detailJP = "";
  skill.tone     = competitiveToneFromRating(dynamicKey, referenceRating);

  return true;
}

function hydrateCompetitiveProfiles(payload) {
  const platforms = payload?.platforms;
  if (!platforms) return;

  const updates = [
    updateCompetitiveSkill("atcoder_algorithm", {
      currentRating: platforms.atcoderAlgorithm?.currentRating,
      peakRating: platforms.atcoderAlgorithm?.highestRating,
      labelEn: "AtCoder Algorithm",
      labelJP: "AtCoder（アルゴ）",
    }),
    updateCompetitiveSkill("atcoder_heuristic", {
      currentRating: platforms.atcoderHeuristic?.currentRating,
      peakRating: platforms.atcoderHeuristic?.highestRating,
      labelEn: "AtCoder Heuristic",
      labelJP: "AtCoder（ヒューリスティック）",
    }),
    updateCompetitiveSkill("codeforces", {
      currentRating: platforms.codeforces?.currentRating,
      peakRating: platforms.codeforces?.highestRating,
      labelEn: "Codeforces",
      labelJP: "Codeforces",
    }),
  ];

  const updated = updates.some(Boolean);

  const skillsGrid = document.getElementById("skillsGrid");
  if (updated && skillsGrid) {
    renderSkills();
    applyCompactNotes(skillsGrid);
    reobserve();
  }
  if (updated) renderSafely(renderHighlights);
}

async function loadDynamicData() {
  if (!document.getElementById("skillsGrid")) return;
  try {
    const res = await fetch(resolveUrl("database/atcoder.json"), { cache: "no-store" });
    if (!res.ok) return;
    const payload = await res.json();
    hydrateCompetitiveProfiles(payload);
  } catch (_) {
    /* Ignore dynamic data failures and keep the static fallback. */
  }
}

/* =========================================================
   Publication filters
   ========================================================= */
function applyPubFilter() {
  renderSafely(renderPapers);
  renderSafely(reobserve);
}

/* =========================================================
   Intersection Observer — marks sections as they come into view
   ========================================================= */
let io;

function reobserve() {
  if (io) io.disconnect();

  const elements = document.querySelectorAll(".reveal");
  if (window.matchMedia("(prefers-reduced-motion: reduce)").matches || !("IntersectionObserver" in window)) {
    elements.forEach(el => el.classList.add("visible"));
    return;
  }

  io = new IntersectionObserver((entries) => {
    entries.forEach(entry => {
      if (!entry.isIntersecting) return;
      entry.target.classList.add("visible");
      io.unobserve(entry.target);
    });
  }, { threshold: 0.1, rootMargin: "0px 0px -40px 0px" });

  elements.forEach(el => io.observe(el));
}
