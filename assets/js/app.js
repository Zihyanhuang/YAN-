(function () {
  "use strict";

  const TOPIC_META = {
    "輔具": { emoji: "🦽", label: "輔具" },
    "長照": { emoji: "🏡", label: "長照" },
    "遠距醫療": { emoji: "📡", label: "遠距醫療" },
    "智慧醫療": { emoji: "🤖", label: "智慧醫療" }
  };

  const STORAGE_KEY_SAVED = "warm_expo_saved_ids_v1";

  const state = {
    exhibitions: [],
    meta: null,
    scrapeLog: null,
    savedIds: loadSavedIds(),
    filters: {
      search: "",
      region: "all",
      status: "all",
      year: "all",
      sort: "upcoming_first",
      topics: new Set(),
      topicLogic: "OR"
    }
  };

  // DOM Elements
  const els = {
    scheduleRuleText: document.getElementById("scheduleRuleText"),
    lastUpdatedText: document.getElementById("lastUpdatedText"),
    nextUpdateText: document.getElementById("nextUpdateText"),
    statTotal: document.getElementById("statTotal"),
    statDomestic: document.getElementById("statDomestic"),
    statInternational: document.getElementById("statInternational"),
    statUpcoming: document.getElementById("statUpcoming"),
    searchInput: document.getElementById("searchInput"),
    clearSearchBtn: document.getElementById("clearSearchBtn"),
    yearFilter: document.getElementById("yearFilter"),
    sortOrder: document.getElementById("sortOrder"),
    regionButtons: document.querySelectorAll("[data-region]"),
    statusButtons: document.querySelectorAll("[data-status]"),
    topicButtons: document.querySelectorAll("[data-topic].topic-btn"),
    logicButtons: document.querySelectorAll("[data-logic]"),
    savedCountBadge: document.getElementById("savedCountBadge"),
    resetFiltersBtn: document.getElementById("resetFiltersBtn"),
    emptyResetBtn: document.getElementById("emptyResetBtn"),
    resultsSummary: document.getElementById("resultsSummary"),
    activeChips: document.getElementById("activeChips"),
    exhibitionGrid: document.getElementById("exhibitionGrid"),
    emptyState: document.getElementById("emptyState"),
    detailModal: document.getElementById("detailModal"),
    detailModalBody: document.getElementById("detailModalBody"),
    closeDetailModal: document.getElementById("closeDetailModal"),
    crawlerModal: document.getElementById("crawlerModal"),
    openCrawlerModalBtn: document.getElementById("openCrawlerModalBtn"),
    closeCrawlerModal: document.getElementById("closeCrawlerModal"),
    crawlerOverviewGrid: document.getElementById("crawlerOverviewGrid"),
    crawlerSourcesBody: document.getElementById("crawlerSourcesBody"),
    toast: document.getElementById("toast")
  };

  function loadSavedIds() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY_SAVED);
      return new Set(raw ? JSON.parse(raw) : []);
    } catch {
      return new Set();
    }
  }

  function persistSavedIds() {
    try {
      localStorage.setItem(STORAGE_KEY_SAVED, JSON.stringify([...state.savedIds]));
    } catch {
      // Ignore storage quota errors
    }
  }

  function escapeHtml(str) {
    return String(str ?? "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }

  function getTodayISO() {
    const now = new Date();
    const y = now.getFullYear();
    const m = String(now.getMonth() + 1).padStart(2, "0");
    const d = String(now.getDate()).padStart(2, "0");
    return `${y}-${m}-${d}`;
  }

  function parseISODateLocal(isoDate) {
    const [y, m, d] = String(isoDate).split("-").map(Number);
    return new Date(y, (m || 1) - 1, d || 1);
  }

  function getExhibitionStatus(item) {
    const todayStr = getTodayISO();
    const today = parseISODateLocal(todayStr);
    const start = parseISODateLocal(item.start_date);
    const end = parseISODateLocal(item.end_date || item.start_date);

    if (today >= start && today <= end) {
      return { key: "ongoing", label: "🟢 展出中", css: "status-ongoing", daysDiff: 0 };
    }
    if (start > today) {
      const daysDiff = Math.ceil((start - today) / (1000 * 60 * 60 * 24));
      const label = daysDiff <= 30 ? `🔥 倒數 ${daysDiff} 天開展` : `🌟 即將開展（${daysDiff} 天後）`;
      return { key: "upcoming", label, css: "status-upcoming", daysDiff };
    }
    return { key: "ended", label: "📁 已結束", css: "status-ended", daysDiff: -1 };
  }

  function formatDateRange(start, end) {
    if (!end || start === end) return start.replace(/-/g, "/");
    const s = start.replace(/-/g, "/");
    const e = end.replace(/-/g, "/");
    if (s.slice(0, 5) === e.slice(0, 5)) {
      return `${s} ~ ${e.slice(5)}`;
    }
    return `${s} ~ ${e}`;
  }

  function formatDateTimeDisplay(isoStr) {
    if (!isoStr) return "每週自動更新";
    const dt = new Date(isoStr);
    if (Number.isNaN(dt.getTime())) return isoStr;
    const y = dt.getFullYear();
    const m = String(dt.getMonth() + 1).padStart(2, "0");
    const d = String(dt.getDate()).padStart(2, "0");
    const hh = String(dt.getHours()).padStart(2, "0");
    const mm = String(dt.getMinutes()).padStart(2, "0");
    return `${y}/${m}/${d} ${hh}:${mm}`;
  }

  function formatNextUpdateDisplay(isoStr) {
    if (!isoStr) return "每週一 09:00";
    const target = new Date(isoStr);
    if (Number.isNaN(target.getTime())) return isoStr;
    const now = new Date();
    const diffMs = target - now;
    const formatted = formatDateTimeDisplay(isoStr);
    if (diffMs <= 0) {
      return `排程待執行（${formatted}）`;
    }
    const diffDays = Math.ceil(diffMs / (1000 * 60 * 60 * 24));
    return `${formatted}（約 ${diffDays} 天後）`;
  }

  async function loadData() {
    let data = null;
    let log = null;

    if (window.location.protocol !== "file:") {
      try {
        const [resExpo, resLog] = await Promise.all([
          fetch("data/exhibitions.json", { cache: "no-store" }),
          fetch("data/scrape_log.json", { cache: "no-store" })
        ]);
        if (resExpo.ok) data = await resExpo.json();
        if (resLog.ok) log = await resLog.json();
      } catch {
        // Fallback to preloaded script data
      }
    }

    if (!data && window.__EXHIBITIONS_DATA__) {
      data = window.__EXHIBITIONS_DATA__;
    }
    if (!log && window.__SCRAPE_LOG__) {
      log = window.__SCRAPE_LOG__;
    }

    state.meta = data || { exhibitions: [] };
    state.exhibitions = Array.isArray(state.meta.exhibitions) ? state.meta.exhibitions : [];
    state.scrapeLog = log || null;
  }

  function populateYearOptions() {
    const years = [...new Set(state.exhibitions.map((e) => String(e.start_date || "").slice(0, 4)).filter(Boolean))].sort();
    const current = els.yearFilter.value;
    els.yearFilter.innerHTML = `<option value="all">全部年份</option>`;
    years.forEach((y) => {
      const opt = document.createElement("option");
      opt.value = y;
      opt.textContent = `${y} 年`;
      els.yearFilter.appendChild(opt);
    });
    if ([...els.yearFilter.options].some((o) => o.value === current)) {
      els.yearFilter.value = current;
    }
  }

  function updateHeaderAndStats() {
    if (state.meta) {
      els.scheduleRuleText.textContent = state.meta.update_interval || "每週自動更新一次";
      els.lastUpdatedText.textContent = formatDateTimeDisplay(state.meta.last_updated);
      els.nextUpdateText.textContent = formatNextUpdateDisplay(state.meta.next_scheduled_update);
    }

    const total = state.exhibitions.length;
    const domestic = state.exhibitions.filter((e) => e.region === "國內").length;
    const intl = state.exhibitions.filter((e) => e.region === "國外").length;
    const activeCount = state.exhibitions.filter((e) => {
      const st = getExhibitionStatus(e).key;
      return st === "ongoing" || st === "upcoming";
    }).length;

    els.statTotal.textContent = total;
    els.statDomestic.textContent = domestic;
    els.statInternational.textContent = intl;
    els.statUpcoming.textContent = activeCount;
    els.savedCountBadge.textContent = state.savedIds.size;

    // Update topic counts
    Object.keys(TOPIC_META).forEach((topic) => {
      const countEl = document.getElementById(`count-${topic}`);
      if (countEl) {
        countEl.textContent = state.exhibitions.filter((e) => (e.topics || []).includes(topic)).length;
      }
    });
  }

  function getFilteredExhibitions() {
    const { search, region, status, year, sort, topics, topicLogic } = state.filters;
    const q = search.trim().toLowerCase();

    const list = state.exhibitions.filter((item) => {
      if (region !== "all" && item.region !== region) return false;

      if (year !== "all" && !String(item.start_date || "").startsWith(year)) return false;

      const st = getExhibitionStatus(item).key;
      if (status === "active" && st !== "ongoing" && st !== "upcoming") return false;
      if (status === "ended" && st !== "ended") return false;
      if (status === "saved" && !state.savedIds.has(item.id)) return false;

      if (topics.size > 0) {
        const itemTopics = item.topics || [];
        if (topicLogic === "AND") {
          for (const t of topics) {
            if (!itemTopics.includes(t)) return false;
          }
        } else {
          let matched = false;
          for (const t of topics) {
            if (itemTopics.includes(t)) {
              matched = true;
              break;
            }
          }
          if (!matched) return false;
        }
      }

      if (q) {
        const haystack = [
          item.title,
          item.subtitle,
          item.country,
          item.city,
          item.venue,
          item.organizer,
          item.summary,
          ...(item.topics || []),
          ...(item.highlights || [])
        ]
          .join(" ")
          .toLowerCase();
        if (!haystack.includes(q)) return false;
      }

      return true;
    });

    list.sort((a, b) => {
      if (sort === "date_asc") {
        return a.start_date.localeCompare(b.start_date);
      }
      if (sort === "date_desc") {
        return b.start_date.localeCompare(a.start_date);
      }
      // upcoming_first: ongoing (0) -> upcoming (1, nearest first) -> ended (2, newest first)
      const sa = getExhibitionStatus(a);
      const sb = getExhibitionStatus(b);
      const rank = { ongoing: 0, upcoming: 1, ended: 2 };
      if (rank[sa.key] !== rank[sb.key]) {
        return rank[sa.key] - rank[sb.key];
      }
      if (sa.key === "ended") {
        return b.start_date.localeCompare(a.start_date);
      }
      return a.start_date.localeCompare(b.start_date);
    });

    return list;
  }

  function renderActiveChips() {
    const chips = [];
    const { region, status, year, topics, topicLogic, search } = state.filters;

    if (region !== "all") chips.push(`區域：${region}`);
    if (status === "active") chips.push("檔期：展出中 / 即將開展");
    if (status === "ended") chips.push("檔期：已結束歷屆");
    if (status === "saved") chips.push("只看：我的關注");
    if (year !== "all") chips.push(`年份：${year}`);
    if (topics.size > 0) {
      chips.push(`主題 (${topicLogic === "AND" ? "同時符合" : "任一符合"})：${[...topics].join("、")}`);
    }
    if (search.trim()) chips.push(`關鍵字：「${search.trim()}」`);

    els.activeChips.innerHTML = chips
      .map((c) => `<span class="filter-chip">${escapeHtml(c)}</span>`)
      .join("");
  }

  function renderExhibitions() {
    const filtered = getFilteredExhibitions();
    renderActiveChips();

    els.resultsSummary.textContent = `共顯示 ${filtered.length} 場展覽公告（總資料庫 ${state.exhibitions.length} 場）`;

    if (filtered.length === 0) {
      els.exhibitionGrid.innerHTML = "";
      els.emptyState.classList.remove("hidden");
      return;
    }

    els.emptyState.classList.add("hidden");

    els.exhibitionGrid.innerHTML = filtered
      .map((item) => {
        const st = getExhibitionStatus(item);
        const isSaved = state.savedIds.has(item.id);
        const regionClass = item.region === "國內" ? "region-domestic" : "region-intl";
        const regionFlag = item.region === "國內" ? "🇹🇼" : "🌏";
        const topicBadges = (item.topics || [])
          .map((t) => {
            const meta = TOPIC_META[t] || { emoji: "🏷️", label: t };
            return `<span class="topic-tag" data-topic="${escapeHtml(t)}">${meta.emoji} ${escapeHtml(meta.label)}</span>`;
          })
          .join("");

        return `
          <article class="expo-card ${st.key === "ended" ? "is-ended" : ""}" data-id="${escapeHtml(item.id)}">
            <div class="card-top-badges">
              <span class="region-badge ${regionClass}">
                ${regionFlag} ${escapeHtml(item.region)}｜${escapeHtml(item.country)}${item.city ? "・" + escapeHtml(item.city) : ""}
              </span>
              <span class="status-badge ${st.css}">${escapeHtml(st.label)}</span>
            </div>

            <h2 class="card-title">${escapeHtml(item.title)}</h2>
            <p class="card-subtitle">${escapeHtml(item.subtitle || "")}</p>

            <div class="card-info-list">
              <div class="info-item">
                <span class="info-icon">📅</span>
                <span>${escapeHtml(formatDateRange(item.start_date, item.end_date))}</span>
              </div>
              <div class="info-item">
                <span class="info-icon">📍</span>
                <span>${escapeHtml(item.venue)}</span>
              </div>
              <div class="info-item">
                <span class="info-icon">🏢</span>
                <span>主辦：${escapeHtml(item.organizer)}</span>
              </div>
            </div>

            <p class="card-summary">${escapeHtml(item.summary)}</p>

            <div class="card-topics">${topicBadges}</div>

            <div class="card-footer">
              <div class="card-actions">
                <button type="button" class="btn-card btn-card-primary js-detail-btn" data-id="${escapeHtml(item.id)}">
                  查看詳情
                </button>
                <a class="btn-card" href="${escapeHtml(item.source_url)}" target="_blank" rel="noopener noreferrer">
                  官網 ↗
                </a>
              </div>
              <div class="card-actions">
                <button
                  type="button"
                  class="btn-save js-save-btn ${isSaved ? "saved" : ""}"
                  data-id="${escapeHtml(item.id)}"
                  title="${isSaved ? "取消關注" : "加入我的關注"}"
                  aria-label="${isSaved ? "取消關注" : "加入我的關注"}"
                >
                  ${isSaved ? "★" : "☆"}
                </button>
              </div>
            </div>
          </article>
        `;
      })
      .join("");
  }

  function openDetailModal(id) {
    const item = state.exhibitions.find((e) => e.id === id);
    if (!item) return;

    const st = getExhibitionStatus(item);
    const isSaved = state.savedIds.has(item.id);
    const topicBadges = (item.topics || [])
      .map((t) => {
        const meta = TOPIC_META[t] || { emoji: "🏷️", label: t };
        return `<span class="topic-tag" data-topic="${escapeHtml(t)}">${meta.emoji} ${escapeHtml(meta.label)}</span>`;
      })
      .join("");

    const highlights = (item.highlights || [])
      .map((h) => `<span class="highlight-chip">✨ ${escapeHtml(h)}</span>`)
      .join("");

    els.detailModalBody.innerHTML = `
      <div class="card-top-badges" style="padding-right:42px;">
        <span class="region-badge ${item.region === "國內" ? "region-domestic" : "region-intl"}">
          ${item.region === "國內" ? "🇹🇼 國內展覽" : "🌏 國外展覽"}｜${escapeHtml(item.country)} ${item.city ? "・" + escapeHtml(item.city) : ""}
        </span>
        <span class="status-badge ${st.css}">${escapeHtml(st.label)}</span>
      </div>

      <h2 id="modalTitle" class="modal-title">${escapeHtml(item.title)}</h2>
      <p class="modal-subtitle">${escapeHtml(item.subtitle || "")}</p>

      <div class="card-topics">${topicBadges}</div>

      <div class="card-info-list">
        <div class="info-item"><span class="info-icon">📅</span><span><strong>展出日期：</strong>${escapeHtml(formatDateRange(item.start_date, item.end_date))}</span></div>
        <div class="info-item"><span class="info-icon">🕒</span><span><strong>開放時間：</strong>${escapeHtml(item.hours || "依大會公告")}</span></div>
        <div class="info-item"><span class="info-icon">📍</span><span><strong>展覽場館：</strong>${escapeHtml(item.venue)}</span></div>
        <div class="info-item"><span class="info-icon">🏢</span><span><strong>主辦單位：</strong>${escapeHtml(item.organizer)}</span></div>
        <div class="info-item"><span class="info-icon">🤖</span><span><strong>爬蟲來源：</strong>${escapeHtml(item.source_name)}（更新日：${escapeHtml(item.crawled_at || "-")}）</span></div>
      </div>

      <h3 class="modal-section-heading">📖 展覽簡介</h3>
      <p style="margin:0;color:var(--text-secondary);">${escapeHtml(item.summary)}</p>

      ${highlights ? `<h3 class="modal-section-heading">🌟 展覽亮點關鍵字</h3><div class="highlights-list">${highlights}</div>` : ""}

      <div class="modal-actions-bar">
        <a class="btn-card btn-card-primary" href="${escapeHtml(item.source_url)}" target="_blank" rel="noopener noreferrer">
          前往官方網站 ↗
        </a>
        <button type="button" class="btn-card js-ics-btn" data-id="${escapeHtml(item.id)}">
          📅 匯出至行事曆 (.ics)
        </button>
        <button type="button" class="btn-card js-modal-save-btn" data-id="${escapeHtml(item.id)}">
          ${isSaved ? "★ 已關注（點擊取消）" : "☆ 加入我的關注"}
        </button>
      </div>
    `;

    els.detailModal.classList.remove("hidden");
  }

  function openCrawlerModal() {
    const log = state.scrapeLog || {};
    const sources = Array.isArray(log.sources_checked) ? log.sources_checked : [];

    els.crawlerOverviewGrid.innerHTML = `
      <div class="crawler-kpi">
        <div class="crawler-kpi-label">排程頻率</div>
        <div class="crawler-kpi-val">每週一 09:00</div>
      </div>
      <div class="crawler-kpi">
        <div class="crawler-kpi-label">上次爬蟲時間</div>
        <div class="crawler-kpi-val">${escapeHtml(formatDateTimeDisplay(state.meta?.last_updated || log.last_run))}</div>
      </div>
      <div class="crawler-kpi">
        <div class="crawler-kpi-label">下次預定更新</div>
        <div class="crawler-kpi-val">${escapeHtml(formatDateTimeDisplay(state.meta?.next_scheduled_update || log.next_run))}</div>
      </div>
      <div class="crawler-kpi">
        <div class="crawler-kpi-label">監測網站總數</div>
        <div class="crawler-kpi-val">${sources.length || state.meta?.total_sources_checked || 11} 個官方來源</div>
      </div>
    `;

    els.crawlerSourcesBody.innerHTML = sources
      .map(
        (s) => `
        <tr>
          <td><strong>${escapeHtml(s.name)}</strong></td>
          <td>${escapeHtml(s.region)}</td>
          <td><span class="status-badge status-ongoing">✓ ${escapeHtml(s.status)}</span></td>
          <td>${escapeHtml(s.matched)} 場</td>
        </tr>
      `
      )
      .join("");

    els.crawlerModal.classList.remove("hidden");
  }

  function downloadICS(id) {
    const item = state.exhibitions.find((e) => e.id === id);
    if (!item) return;

    const dtStart = item.start_date.replace(/-/g, "");
    const endObj = parseISODateLocal(item.end_date || item.start_date);
    endObj.setDate(endObj.getDate() + 1); // ICS DTEND for all-day is exclusive
    const dtEnd = `${endObj.getFullYear()}${String(endObj.getMonth() + 1).padStart(2, "0")}${String(
      endObj.getDate()
    ).padStart(2, "0")}`;

    const icsContent = [
      "BEGIN:VCALENDAR",
      "VERSION:2.0",
      "PRODID:-//WarmSunExpoPortal//ZH-TW",
      "BEGIN:VEVENT",
      `UID:${item.id}@warm-expo-portal`,
      `DTSTAMP:${dtStart}T090000Z`,
      `DTSTART;VALUE=DATE:${dtStart}`,
      `DTEND;VALUE=DATE:${dtEnd}`,
      `SUMMARY:${item.title}`,
      `LOCATION:${item.venue} (${item.country}${item.city ? " " + item.city : ""})`,
      `DESCRIPTION:${item.summary}\\n官方網址：${item.source_url}`,
      "END:VEVENT",
      "END:VCALENDAR"
    ].join("\r\n");

    const blob = new Blob([icsContent], { type: "text/calendar;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `${item.id}.ics`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
    showToast("📅 已匯出展覽行事曆 (.ics)");
  }

  function toggleSaved(id) {
    if (state.savedIds.has(id)) {
      state.savedIds.delete(id);
      showToast("已從「我的關注」移除");
    } else {
      state.savedIds.add(id);
      showToast("⭐ 已加入「我的關注」");
    }
    persistSavedIds();
    els.savedCountBadge.textContent = state.savedIds.size;
    renderExhibitions();
  }

  let toastTimer = null;
  function showToast(msg) {
    els.toast.textContent = msg;
    els.toast.classList.remove("hidden");
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => {
      els.toast.classList.add("hidden");
    }, 2400);
  }

  function resetAllFilters() {
    state.filters.search = "";
    state.filters.region = "all";
    state.filters.status = "all";
    state.filters.year = "all";
    state.filters.sort = "upcoming_first";
    state.filters.topics.clear();
    state.filters.topicLogic = "OR";

    els.searchInput.value = "";
    els.clearSearchBtn.classList.add("hidden");
    els.yearFilter.value = "all";
    els.sortOrder.value = "upcoming_first";

    els.regionButtons.forEach((b) => b.classList.toggle("active", b.dataset.region === "all"));
    els.statusButtons.forEach((b) => b.classList.toggle("active", b.dataset.status === "all"));
    els.topicButtons.forEach((b) => b.classList.remove("active"));
    els.logicButtons.forEach((b) => b.classList.toggle("active", b.dataset.logic === "OR"));

    renderExhibitions();
  }

  function bindEvents() {
    els.searchInput.addEventListener("input", (e) => {
      state.filters.search = e.target.value;
      els.clearSearchBtn.classList.toggle("hidden", !e.target.value);
      renderExhibitions();
    });

    els.clearSearchBtn.addEventListener("click", () => {
      state.filters.search = "";
      els.searchInput.value = "";
      els.clearSearchBtn.classList.add("hidden");
      renderExhibitions();
    });

    els.yearFilter.addEventListener("change", (e) => {
      state.filters.year = e.target.value;
      renderExhibitions();
    });

    els.sortOrder.addEventListener("change", (e) => {
      state.filters.sort = e.target.value;
      renderExhibitions();
    });

    els.regionButtons.forEach((btn) => {
      btn.addEventListener("click", () => {
        state.filters.region = btn.dataset.region;
        els.regionButtons.forEach((b) => b.classList.toggle("active", b === btn));
        renderExhibitions();
      });
    });

    els.statusButtons.forEach((btn) => {
      btn.addEventListener("click", () => {
        state.filters.status = btn.dataset.status;
        els.statusButtons.forEach((b) => b.classList.toggle("active", b === btn));
        renderExhibitions();
      });
    });

    els.topicButtons.forEach((btn) => {
      btn.addEventListener("click", () => {
        const topic = btn.dataset.topic;
        if (state.filters.topics.has(topic)) {
          state.filters.topics.delete(topic);
          btn.classList.remove("active");
        } else {
          state.filters.topics.add(topic);
          btn.classList.add("active");
        }
        renderExhibitions();
      });
    });

    els.logicButtons.forEach((btn) => {
      btn.addEventListener("click", () => {
        state.filters.topicLogic = btn.dataset.logic;
        els.logicButtons.forEach((b) => b.classList.toggle("active", b === btn));
        renderExhibitions();
      });
    });

    els.resetFiltersBtn.addEventListener("click", resetAllFilters);
    els.emptyResetBtn.addEventListener("click", resetAllFilters);

    // Event delegation for exhibition cards
    els.exhibitionGrid.addEventListener("click", (e) => {
      const detailBtn = e.target.closest(".js-detail-btn");
      if (detailBtn) {
        openDetailModal(detailBtn.dataset.id);
        return;
      }
      const saveBtn = e.target.closest(".js-save-btn");
      if (saveBtn) {
        toggleSaved(saveBtn.dataset.id);
      }
    });

    // Event delegation inside detail modal
    els.detailModalBody.addEventListener("click", (e) => {
      const icsBtn = e.target.closest(".js-ics-btn");
      if (icsBtn) {
        downloadICS(icsBtn.dataset.id);
        return;
      }
      const saveBtn = e.target.closest(".js-modal-save-btn");
      if (saveBtn) {
        toggleSaved(saveBtn.dataset.id);
        openDetailModal(saveBtn.dataset.id);
      }
    });

    els.closeDetailModal.addEventListener("click", () => els.detailModal.classList.add("hidden"));
    els.detailModal.addEventListener("click", (e) => {
      if (e.target === els.detailModal) els.detailModal.classList.add("hidden");
    });

    els.openCrawlerModalBtn.addEventListener("click", openCrawlerModal);
    els.closeCrawlerModal.addEventListener("click", () => els.crawlerModal.classList.add("hidden"));
    els.crawlerModal.addEventListener("click", (e) => {
      if (e.target === els.crawlerModal) els.crawlerModal.classList.add("hidden");
    });

    document.addEventListener("keydown", (e) => {
      if (e.key === "Escape") {
        els.detailModal.classList.add("hidden");
        els.crawlerModal.classList.add("hidden");
      }
    });
  }

  async function init() {
    await loadData();
    populateYearOptions();
    updateHeaderAndStats();
    bindEvents();
    renderExhibitions();
  }

  init();
})();
