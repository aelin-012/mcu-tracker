// ============================================================
// Watch Ledger — app.js
// Data comes from MY_LIST (my-data.js). No backend: state lives in
// localStorage, optionally mirrored to a private GitHub Gist so it
// follows you between devices.
// ============================================================

const STORAGE_KEY = "watchLedger.watched.v1";
const SYNC_KEY = "watchLedger.sync.v1"; // { token, gistId }
const GIST_FILENAME = "watch-ledger-state.json";

const CHECK_ICON = `<svg viewBox="0 0 16 16" fill="none"><path d="M3 8.5l3 3 7-7" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>`;
const DASH_ICON = `<svg viewBox="0 0 16 16" fill="none"><path d="M4 8h8" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>`;
const CHEVRON_ICON = `<svg viewBox="0 0 16 16" fill="none"><path d="M6 4l4 4-4 4" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg>`;

// ---------- data ----------
// Turns the short, hand-editable MY_LIST into the shape the app uses.
const MCU_DATA = MY_LIST.map((item) => {
  let episodes = null;
  if (Array.isArray(item.episodes)) {
    episodes = item.episodes.map(([title, date], i) => ({ id: `e${i + 1}`, num: i + 1, title: title === "-" ? `Episode ${i + 1}` : title, date }));
  } else if (item.episodes) {
    episodes = Array.from({ length: item.episodes }, (_, i) => ({ id: `e${i + 1}`, num: i + 1, title: `Episode ${i + 1}`, date: null }));
  }
  return {
    id: item.id,
    show: item.title,
    season: item.season || null,
    type: item.type || "Other",
    phase: item.phase || "Other",
    sortDate: item.date || (episodes && episodes[0] && episodes[0].date) || null,
    poster: item.poster || null,
    episodes,
  };
}).sort((a, b) => (a.sortDate || "9999").localeCompare(b.sortDate || "9999"));

// ---------- state ----------
let watched = loadWatched();          // Set of ids
let expanded = new Set();             // card ids currently expanded
let filters = { search: "", types: new Set(), phases: new Set(), hideWatched: false };
let syncTimer = null;
let syncDirty = false;

const MONTHS = ["Jan","Feb","Mar","Apr","May","Jun","Jul","Aug","Sep","Oct","Nov","Dec"];

function episodeKey(card, ep) { return `${card.id}::${ep.id}`; }

function formatDate(iso) {
  if (!iso) return "TBA";
  const [y, m, d] = iso.split("-").map(Number);
  return `${MONTHS[m - 1]} ${d}, ${y}`;
}

function formatShortDate(iso) {
  if (!iso) return "";
  const [y, m, d] = iso.split("-").map(Number);
  return `${MONTHS[m - 1]} ${d}`;
}

function escapeHtml(s) {
  return s.replace(/[&<>"']/g, (c) => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"
  }[c]));
}

// ---------- local persistence ----------
function loadWatched() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    return raw ? new Set(JSON.parse(raw)) : new Set();
  } catch { return new Set(); }
}

function saveWatchedLocal() {
  localStorage.setItem(STORAGE_KEY, JSON.stringify([...watched]));
}

function loadSyncConfig() {
  try {
    const raw = localStorage.getItem(SYNC_KEY);
    return raw ? JSON.parse(raw) : null;
  } catch { return null; }
}

function saveSyncConfig(cfg) {
  localStorage.setItem(SYNC_KEY, JSON.stringify(cfg));
}

// ---------- card helpers ----------
function cardWatchState(card) {
  if (!card.episodes) {
    return watched.has(card.id) ? "full" : "none";
  }
  const total = card.episodes.length;
  const done = card.episodes.filter((ep) => watched.has(episodeKey(card, ep))).length;
  if (done === 0) return "none";
  if (done === total) return "full";
  return "partial";
}

function cardCounts(card) {
  if (!card.episodes) return { done: watched.has(card.id) ? 1 : 0, total: 1 };
  const total = card.episodes.length;
  const done = card.episodes.filter((ep) => watched.has(episodeKey(card, ep))).length;
  return { done, total };
}

function toggleCard(card) {
  const state = cardWatchState(card);
  if (!card.episodes) {
    watched.has(card.id) ? watched.delete(card.id) : watched.add(card.id);
  } else {
    const markAll = state !== "full"; // if none or partial -> mark all; if full -> clear all
    card.episodes.forEach((ep) => {
      const key = episodeKey(card, ep);
      markAll ? watched.add(key) : watched.delete(key);
    });
  }
  onWatchedChange();
}

function toggleEpisode(card, ep) {
  const key = episodeKey(card, ep);
  watched.has(key) ? watched.delete(key) : watched.add(key);
  onWatchedChange();
}

function onWatchedChange() {
  saveWatchedLocal();
  renderProgress();
  renderTimeline();
  scheduleSync();
}

// ---------- filtering ----------
function matchesFilters(card) {
  if (filters.types.size && !filters.types.has(card.type)) return false;
  if (filters.phases.size && !filters.phases.has(card.phase)) return false;
  if (filters.hideWatched && cardWatchState(card) === "full") return false;
  if (filters.search) {
    const q = filters.search.toLowerCase();
    const hitTitle = card.show.toLowerCase().includes(q);
    const hitEpisode = card.episodes && card.episodes.some((ep) => (ep.title || "").toLowerCase().includes(q));
    if (!hitTitle && !hitEpisode) return false;
  }
  return true;
}

// ---------- rendering ----------
function renderChips() {
  const types = [...new Set(MCU_DATA.map((c) => c.type))];
  const phases = [...new Set(MCU_DATA.map((c) => c.phase))]
    .sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));

  const typeWrap = document.getElementById("typeChips");
  typeWrap.innerHTML = "";
  types.forEach((t) => {
    const chip = document.createElement("button");
    chip.className = "chip" + (filters.types.has(t) ? " is-active" : "");
    chip.textContent = t;
    chip.onclick = () => {
      filters.types.has(t) ? filters.types.delete(t) : filters.types.add(t);
      renderChips();
      renderTimeline();
    };
    typeWrap.appendChild(chip);
  });

  const phaseWrap = document.getElementById("phaseChips");
  phaseWrap.innerHTML = "";
  phases.forEach((p) => {
    const chip = document.createElement("button");
    chip.className = "chip" + (filters.phases.has(p) ? " is-active" : "");
    chip.textContent = p;
    chip.onclick = () => {
      filters.phases.has(p) ? filters.phases.delete(p) : filters.phases.add(p);
      renderChips();
      renderTimeline();
    };
    phaseWrap.appendChild(chip);
  });
}

function renderProgress() {
  let done = 0, total = 0;
  MCU_DATA.forEach((card) => {
    const c = cardCounts(card);
    done += c.done;
    total += c.total;
  });
  const pct = total ? Math.round((done / total) * 100) : 0;
  document.getElementById("ringOverall").style.setProperty("--pct", pct);
  document.getElementById("ringLabel").textContent = pct + "%";
  document.getElementById("progressCount").textContent = `${done} / ${total}`;
}

function renderTimeline() {
  const root = document.getElementById("timeline");
  const visible = MCU_DATA.filter(matchesFilters);

  if (!visible.length) {
    root.innerHTML = `<div class="empty-state">Nothing matches these filters. Try clearing a few.</div>`;
    return;
  }

  const years = new Map();
  visible.forEach((card) => {
    const year = card.sortDate ? card.sortDate.slice(0, 4) : "TBA";
    if (!years.has(year)) years.set(year, []);
    years.get(year).push(card);
  });

  root.innerHTML = [...years].map(([year, cards]) =>
    `<h2 class="year-marker">${year}</h2><div class="grid">${cards.map(renderCard).join("")}</div>`
  ).join("");
  attachHandlers(visible);
  watchPosters();
}

function renderCard(card) {
  const state = cardWatchState(card);
  const isSeries = !!card.episodes;
  const isOpen = isSeries && expanded.has(card.id);
  const { done, total } = cardCounts(card);
  const title = escapeHtml(card.show);
  const d = new Date();
  const today = [d.getFullYear(), d.getMonth() + 1, d.getDate()].map((n) => String(n).padStart(2, "0")).join("-");
  const soon = !card.sortDate || card.sortDate > today;
  const src = posterSrc(card);
  const hue = [...card.show].reduce((n, c) => n + c.charCodeAt(0), 0) % 360;

  const checkIcon = state === "full" ? CHECK_ICON : state === "partial" ? DASH_ICON : "";
  const checkClass = state === "full" ? "is-checked" : state === "partial" ? "is-indeterminate" : "";

  const episodes = isOpen ? `<div class="episodes">
      <button class="entry-markall" data-action="toggle-card" data-card="${card.id}">${state === "full" ? "Clear all" : "Mark all watched"}</button>
      ${card.episodes.map((ep) => {
        const checked = watched.has(episodeKey(card, ep));
        return `<div class="episode-row ${checked ? "is-checked" : ""}">
          <span class="episode-num">${ep.num}</span>
          <button class="episode-check ${checked ? "is-checked" : ""}" data-action="toggle-episode" data-card="${card.id}" data-ep="${ep.id}" aria-label="Mark episode ${ep.num} watched">${checked ? CHECK_ICON : ""}</button>
          <span class="episode-title">${escapeHtml(ep.title || "Untitled")}</span>
          <span class="episode-date">${formatShortDate(ep.date)}</span>
        </div>`;
      }).join("")}
    </div>` : "";

  return `
    <article class="entry ${state === "full" ? "is-fully-watched" : ""} ${isOpen ? "is-open" : ""}">
      <div class="poster" style="--h:${hue}" data-poster="${card.id}">
        <span class="poster-fallback">${title}</span>
        <img alt="" ${src ? `src="${escapeHtml(src)}"` : "hidden"} onerror="this.hidden=true">
        ${soon ? `<span class="soon">Soon</span>` : ""}
        <button class="entry-check ${checkClass}" data-action="${isSeries ? "toggle-expand" : "toggle-card"}" data-card="${card.id}" aria-label="${isSeries ? "Show episodes of" : "Mark watched:"} ${title}">${checkIcon}</button>
      </div>
      <div class="entry-main">
        <h3 class="entry-title">${title}${card.season ? ` <span class="entry-season">S${card.season}</span>` : ""}</h3>
        <div class="entry-date">${formatDate(card.sortDate)}</div>
        <div class="entry-meta"><span class="tag">${escapeHtml(card.type)}</span><span class="tag tag-phase">${escapeHtml(card.phase)}</span></div>
        ${isSeries ? `<button class="entry-expand" data-action="toggle-expand" data-card="${card.id}">${done}/${total} episodes ${isOpen ? "▴" : "▾"}</button>` : ""}
      </div>
      ${episodes}
    </article>`;
}

// ---------- posters (TMDB) ----------
const TMDB_KEY_STORE = "watchLedger.tmdbKey";
const POSTER_STORE = "watchLedger.posters.v1";
const store = {
  get(k) { try { return localStorage.getItem(k); } catch { return null; } },
  set(k, v) { try { localStorage.setItem(k, v); } catch {} },
};
let posterCache = {};
try { posterCache = JSON.parse(store.get(POSTER_STORE)) || {}; } catch {}
let posterObserver = null;

function posterSrc(card) { return card.poster || posterCache[card.id] || ""; }

async function tmdb(path, params = {}) {
  const key = store.get(TMDB_KEY_STORE);
  const url = new URL("https://api.themoviedb.org/3/" + path);
  const options = {};
  // Long keys are "read access tokens", short ones are classic API keys.
  if (key.length > 40) options.headers = { Authorization: `Bearer ${key}` };
  else params.api_key = key;
  Object.entries(params).forEach(([k, v]) => url.searchParams.set(k, v));
  const res = await fetch(url, options);
  if (!res.ok) throw new Error(res.status);
  return res.json();
}

async function findPoster(card) {
  const kind = card.episodes || card.type.includes("Series") ? "tv" : "movie";
  const query = card.show.replace(/ \((TV|TV Movie|Serial|MCU|Animated.*)\)$/, "");
  const year = Number((card.sortDate || "").slice(0, 4));
  const { results } = await tmdb(`search/${kind}`, { query });
  const yearOf = (r) => Number((r.release_date || r.first_air_date || "").slice(0, 4));
  const norm = (s) => (s || "").toLowerCase().replace(/[^a-z0-9]/g, "");
  // A series' later seasons air years after its first, so only require "not newer".
  const fits = results.filter((r) => !year || (kind === "tv" && card.season > 1
    ? yearOf(r) <= year : Math.abs(yearOf(r) - year) <= 1));
  const hit = fits.find((r) => norm(r.title || r.name) === norm(query)) || fits[0];
  if (!hit) return "";
  let path = hit.poster_path;
  if (kind === "tv" && card.season > 1) {
    try { path = (await tmdb(`tv/${hit.id}/season/${card.season}`)).poster_path || path; } catch {}
  }
  return path ? `https://image.tmdb.org/t/p/w342${path}` : "";
}

function watchPosters() {
  if (posterObserver) posterObserver.disconnect();
  if (!store.get(TMDB_KEY_STORE)) return;
  posterObserver = new IntersectionObserver((entries) => entries.forEach(async (entry) => {
    if (!entry.isIntersecting) return;
    posterObserver.unobserve(entry.target);
    const card = MCU_DATA.find((c) => c.id === entry.target.dataset.poster);
    if (card.poster || card.id in posterCache) return;
    try {
      posterCache[card.id] = await findPoster(card);
      store.set(POSTER_STORE, JSON.stringify(posterCache));
      const img = document.querySelector(`[data-poster="${card.id}"] img`);
      if (img && posterCache[card.id]) { img.src = posterCache[card.id]; img.hidden = false; }
    } catch (err) { console.error(err); }
  }), { rootMargin: "300px" });
  document.querySelectorAll("[data-poster]").forEach((el) => posterObserver.observe(el));
}

document.getElementById("posterKey").addEventListener("click", () => {
  const key = prompt("Paste your TMDB API key to load posters (leave empty to turn them off):", store.get(TMDB_KEY_STORE) || "");
  if (key === null) return;
  store.set(TMDB_KEY_STORE, key.trim());
  posterCache = {};
  store.set(POSTER_STORE, "{}");
  renderTimeline();
});

function attachHandlers(visible) {
  document.querySelectorAll('[data-action="toggle-card"]').forEach((btn) => {
    btn.addEventListener("click", () => {
      const card = MCU_DATA.find((c) => c.id === btn.dataset.card);
      toggleCard(card);
    });
  });
  document.querySelectorAll('[data-action="toggle-episode"]').forEach((btn) => {
    btn.addEventListener("click", (e) => {
      e.stopPropagation();
      const card = MCU_DATA.find((c) => c.id === btn.dataset.card);
      const ep = card.episodes.find((x) => x.id === btn.dataset.ep);
      toggleEpisode(card, ep);
    });
  });
  document.querySelectorAll('[data-action="toggle-expand"]').forEach((btn) => {
    btn.addEventListener("click", () => {
      const id = btn.dataset.card;
      expanded.has(id) ? expanded.delete(id) : expanded.add(id);
      renderTimeline();
    });
  });
}

// ---------- filter controls ----------
document.getElementById("search").addEventListener("input", (e) => {
  filters.search = e.target.value.trim();
  renderTimeline();
});

document.getElementById("hideWatched").addEventListener("change", (e) => {
  filters.hideWatched = e.target.checked;
  renderTimeline();
});

document.getElementById("resetFilters").addEventListener("click", () => {
  filters = { search: "", types: new Set(), phases: new Set(), hideWatched: false };
  document.getElementById("search").value = "";
  document.getElementById("hideWatched").checked = false;
  renderChips();
  renderTimeline();
});

// ============================================================
// GitHub Gist sync
// ============================================================
const syncModal = document.getElementById("syncModal");
const syncDot = document.getElementById("syncDot");
const syncStatus = document.getElementById("syncStatus");
const toastEl = document.getElementById("toast");

function showToast(msg, ms = 2500) {
  toastEl.textContent = msg;
  toastEl.hidden = false;
  clearTimeout(showToast._t);
  showToast._t = setTimeout(() => { toastEl.hidden = true; }, ms);
}

function setSyncStatus(msg, kind) {
  syncStatus.textContent = msg;
  syncStatus.className = "modal-status" + (kind ? ` is-${kind}` : "");
}

function updateSyncDot() {
  const cfg = loadSyncConfig();
  syncDot.className = "sync-dot" + (cfg && cfg.token && cfg.gistId ? " is-linked" : "");
}

document.getElementById("openSync").addEventListener("click", () => {
  const cfg = loadSyncConfig() || {};
  document.getElementById("tokenInput").value = cfg.token || "";
  document.getElementById("gistIdInput").value = cfg.gistId || "";
  setSyncStatus(cfg && cfg.gistId ? "Linked to a Gist on this device." : "Not linked yet.");
  syncModal.hidden = false;
});

document.getElementById("closeSync").addEventListener("click", () => { syncModal.hidden = true; });
syncModal.addEventListener("click", (e) => { if (e.target === syncModal) syncModal.hidden = true; });

document.getElementById("disconnectSync").addEventListener("click", () => {
  localStorage.removeItem(SYNC_KEY);
  document.getElementById("tokenInput").value = "";
  document.getElementById("gistIdInput").value = "";
  setSyncStatus("Disconnected. Your progress stays on this device only.");
  updateSyncDot();
});

document.getElementById("saveSync").addEventListener("click", async () => {
  const token = document.getElementById("tokenInput").value.trim();
  let gistId = document.getElementById("gistIdInput").value.trim();

  if (!token) {
    setSyncStatus("Paste a GitHub token first.", "error");
    return;
  }

  setSyncStatus("Connecting…");
  try {
    if (!gistId) {
      gistId = await createGist(token);
      document.getElementById("gistIdInput").value = gistId;
      saveSyncConfig({ token, gistId });
      setSyncStatus(`Created a new Gist (${gistId}). Use this same ID on your other device.`, "success");
      await pushToGist(token, gistId);
    } else {
      saveSyncConfig({ token, gistId });
      const remote = await pullFromGist(token, gistId);
      if (remote) {
        mergeRemote(remote);
        setSyncStatus("Synced — pulled your latest progress.", "success");
      } else {
        await pushToGist(token, gistId);
        setSyncStatus("Synced — pushed this device's progress.", "success");
      }
    }
    updateSyncDot();
    renderProgress();
    renderTimeline();
  } catch (err) {
    console.error(err);
    setSyncStatus(err.message || "Couldn't connect. Check your token and Gist ID.", "error");
    syncDot.className = "sync-dot is-error";
  }
});

async function createGist(token) {
  const res = await fetch("https://api.github.com/gists", {
    method: "POST",
    headers: {
      "Authorization": `Bearer ${token}`,
      "Accept": "application/vnd.github+json",
    },
    body: JSON.stringify({
      description: "Watch Ledger — MCU tracker progress",
      public: false,
      files: {
        [GIST_FILENAME]: { content: JSON.stringify({ watched: [...watched], updatedAt: Date.now() }, null, 2) },
      },
    }),
  });
  if (!res.ok) throw new Error(`Couldn't create Gist (${res.status}). Check the token's Gist permission.`);
  const data = await res.json();
  return data.id;
}

async function pushToGist(token, gistId) {
  const res = await fetch(`https://api.github.com/gists/${gistId}`, {
    method: "PATCH",
    headers: {
      "Authorization": `Bearer ${token}`,
      "Accept": "application/vnd.github+json",
    },
    body: JSON.stringify({
      files: {
        [GIST_FILENAME]: { content: JSON.stringify({ watched: [...watched], updatedAt: Date.now() }, null, 2) },
      },
    }),
  });
  if (!res.ok) throw new Error(`Couldn't save to Gist (${res.status}).`);
}

async function pullFromGist(token, gistId) {
  const res = await fetch(`https://api.github.com/gists/${gistId}`, {
    headers: { "Authorization": `Bearer ${token}`, "Accept": "application/vnd.github+json" },
  });
  if (!res.ok) throw new Error(`Couldn't reach that Gist (${res.status}). Check the ID.`);
  const data = await res.json();
  const file = data.files && data.files[GIST_FILENAME];
  if (!file) return null;
  try { return JSON.parse(file.content); } catch { return null; }
}

function mergeRemote(remote) {
  // Remote is treated as source of truth on manual link/pull.
  watched = new Set(remote.watched || []);
  saveWatchedLocal();
}

function scheduleSync() {
  const cfg = loadSyncConfig();
  if (!cfg || !cfg.token || !cfg.gistId) return;
  syncDirty = true;
  clearTimeout(syncTimer);
  syncDot.className = "sync-dot"; // syncing / neutral
  syncTimer = setTimeout(async () => {
    try {
      await pushToGist(cfg.token, cfg.gistId);
      syncDirty = false;
      syncDot.className = "sync-dot is-linked";
    } catch (err) {
      console.error(err);
      syncDot.className = "sync-dot is-error";
      showToast("Sync failed — will retry on your next change.");
    }
  }, 1500);
}

// Safety net: if the tab is hidden (switched app, closing) with unsaved
// changes, push immediately with a keepalive request instead of waiting
// for the debounce timer.
document.addEventListener("visibilitychange", () => {
  if (document.visibilityState !== "hidden" || !syncDirty) return;
  const cfg = loadSyncConfig();
  if (!cfg || !cfg.token || !cfg.gistId) return;
  clearTimeout(syncTimer);
  fetch(`https://api.github.com/gists/${cfg.gistId}`, {
    method: "PATCH",
    keepalive: true,
    headers: { "Authorization": `Bearer ${cfg.token}`, "Accept": "application/vnd.github+json" },
    body: JSON.stringify({
      files: { [GIST_FILENAME]: { content: JSON.stringify({ watched: [...watched], updatedAt: Date.now() }) } },
    }),
  }).catch(() => {});
  syncDirty = false;
});

async function autoPullOnLoad() {
  const cfg = loadSyncConfig();
  updateSyncDot();
  if (!cfg || !cfg.token || !cfg.gistId) return;
  try {
    const remote = await pullFromGist(cfg.token, cfg.gistId);
    if (remote) {
      // Simple rule: remote wins on load, since that's the whole point of syncing on open.
      mergeRemote(remote);
      renderProgress();
      renderTimeline();
      showToast("Synced with your other device.");
    }
    syncDot.className = "sync-dot is-linked";
  } catch (err) {
    console.error(err);
    syncDot.className = "sync-dot is-error";
  }
}

// ---------- init ----------
renderChips();
renderProgress();
renderTimeline();
autoPullOnLoad();

// ---------- intro ----------
(function intro() {
  const el = document.getElementById("intro");
  let seen = false;
  try { seen = sessionStorage.getItem("watchLedger.intro") === "1"; } catch {}
  if (seen || matchMedia("(prefers-reduced-motion: reduce)").matches) { el.remove(); return; }
  try { sessionStorage.setItem("watchLedger.intro", "1"); } catch {}
  const done = () => { el.classList.add("is-done"); setTimeout(() => el.remove(), 500); };
  el.addEventListener("click", done);
  setTimeout(done, 2600);
})();
