(function () {
  const STORAGE_KEY_LIST = "bad_sz_tech_shortlist_v1";
  const STORAGE_KEY_NOTES = "bad_sz_tech_notes_v1";
  const STORAGE_KEY_PROFILE = "bad_sz_outreach_profile_v1";
  const STORAGE_KEY_EMAILED = "bad_sz_emailed_v1";
  const IS_OFFLINE = Boolean(window.__IS_OFFLINE__);

  const DEFAULT_PROFILE = {
    visitDates: "[Visit Dates in Shenzhen]",
    senderName: "[Your Name]",
    senderRole: "[Your Role]",
    senderContact: "[Email / Phone / WeChat]"
  };

  const prefersReducedMotion = () => window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;

  /* Apple Fluid Interface Spring Solver */
  class Spring {
    constructor(initial = 0, onUpdate = null) {
      this.value = initial;
      this.target = initial;
      this.velocity = 0;
      this.damping = 1.0;
      this.response = 0.35;
      this.onUpdate = onUpdate;
      this.onRest = null;
      this.raf = null;
      this.lastTs = 0;
    }

    stop() {
      if (this.raf) {
        cancelAnimationFrame(this.raf);
        this.raf = null;
      }
    }

    set(val) {
      this.stop();
      this.value = val;
      this.target = val;
      this.velocity = 0;
      if (this.onUpdate) this.onUpdate(this.value);
    }

    to(target, opts = {}) {
      this.target = target;
      if (opts.velocity !== undefined) this.velocity = opts.velocity;
      if (opts.damping !== undefined) this.damping = opts.damping;
      if (opts.response !== undefined) this.response = opts.response;
      this.onRest = opts.onRest || null;

      if (prefersReducedMotion()) {
        this.value = target;
        this.velocity = 0;
        if (this.onUpdate) this.onUpdate(this.value);
        if (this.onRest) this.onRest();
        return;
      }

      if (!this.raf) {
        this.lastTs = performance.now();
        const step = (now) => {
          const dt = Math.min(0.032, Math.max(0.001, (now - this.lastTs) / 1000));
          this.lastTs = now;
          const omega = (2 * Math.PI) / Math.max(0.05, this.response);
          const stiffness = omega * omega;
          const dampCoeff = 2 * this.damping * omega;

          const steps = 2;
          const h = dt / steps;
          for (let i = 0; i < steps; i++) {
            const disp = this.value - this.target;
            const accel = -stiffness * disp - dampCoeff * this.velocity;
            this.velocity += accel * h;
            this.value += this.velocity * h;
          }

          if (this.onUpdate) this.onUpdate(this.value);

          if (Math.abs(this.value - this.target) < 0.35 && Math.abs(this.velocity) < 1.5) {
            this.value = this.target;
            this.velocity = 0;
            this.raf = null;
            if (this.onUpdate) this.onUpdate(this.value);
            const cb = this.onRest;
            this.onRest = null;
            if (cb) cb();
            return;
          }
          this.raf = requestAnimationFrame(step);
        };
        this.raf = requestAnimationFrame(step);
      }
    }
  }

  function project(velocityPxPerSec, decel = 0.994) {
    return (velocityPxPerSec / 1000) * decel / (1 - decel);
  }

  function rubberband(overshoot, dim, c = 0.55) {
    return (overshoot * dim * c) / (dim + c * Math.abs(overshoot));
  }

  function haptic(ms = 8) {
    try { if (navigator.vibrate) navigator.vibrate(ms); } catch (_) {}
  }

  let DATA = window.__EMBEDDED_DATA__ || null;
  let state = {
    view: window.__INITIAL_VIEW__ || "home",
    search: "",
    rapidOnly: false,
    africaHigh: false,
    hasEmailOnly: false,
    onlyShortlisted: false,
    shortlist: loadJson(STORAGE_KEY_LIST, []),
    notes: loadJson(STORAGE_KEY_NOTES, {}),
    profile: { ...DEFAULT_PROFILE, ...loadJson(STORAGE_KEY_PROFILE, {}) },
    emailed: loadJson(STORAGE_KEY_EMAILED, {}),
    activeProjectId: null,
    activeEmailProjectId: null,
    emailBodyEdited: false
  };

  function loadJson(k, fallback) {
    try {
      const raw = localStorage.getItem(k);
      return raw ? JSON.parse(raw) : fallback;
    } catch (_) {
      return fallback;
    }
  }

  function saveState() {
    try {
      localStorage.setItem(STORAGE_KEY_LIST, JSON.stringify(state.shortlist));
      localStorage.setItem(STORAGE_KEY_NOTES, JSON.stringify(state.notes));
      localStorage.setItem(STORAGE_KEY_PROFILE, JSON.stringify(state.profile));
      localStorage.setItem(STORAGE_KEY_EMAILED, JSON.stringify(state.emailed));
    } catch (_) {}
  }

  function esc(str) {
    return String(str || "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  function routeHref(viewName) {
    if (IS_OFFLINE) {
      return viewName === "home" ? "#/" : `#/${viewName}`;
    }
    return viewName === "home" ? "index.html" : `${viewName}.html`;
  }

  function resolveInitialView() {
    if (IS_OFFLINE) {
      const hash = (window.location.hash || "").replace(/^#\/?/, "").trim();
      if (!hash) return "home";
      if (hash === "all" || /^cat0[1-7]$/.test(hash)) return hash;
      return "home";
    }
    return window.__INITIAL_VIEW__ || "home";
  }

  function isShortlisted(id) {
    return state.shortlist.includes(id);
  }

  function isEmailed(id) {
    return Boolean(state.emailed[id]);
  }

  function markEmailed(id, flag) {
    if (flag) state.emailed[id] = new Date().toISOString();
    else delete state.emailed[id];
    saveState();
    renderGrid();
  }

  function toggleShortlist(id) {
    if (isShortlisted(id)) {
      state.shortlist = state.shortlist.filter((x) => x !== id);
    } else {
      state.shortlist = [...state.shortlist, id];
    }
    haptic(8);
    saveState();
    renderHeader();
    if (state.onlyShortlisted) {
      renderGrid();
      return;
    }
    const checked = isShortlisted(id);
    document.querySelectorAll(`.btn-check[data-check="${id}"]`).forEach((btn) => {
      btn.classList.toggle("checked", checked);
      btn.setAttribute("aria-pressed", String(checked));
      btn.textContent = checked ? "[✓]" : "[ ]";
    });
  }

  function getImgSrc(p) {
    if (window.__EMBEDDED_IMAGES__ && window.__EMBEDDED_IMAGES__[p.id]) {
      return window.__EMBEDDED_IMAGES__[p.id];
    }
    return p.image_rel;
  }

  function filterProjects() {
    const q = state.search.trim().toLowerCase();
    return DATA.projects.filter((p) => {
      if (state.view !== "all" && state.view !== "home" && p.category_id !== state.view) return false;
      if (state.rapidOnly && !p.rapid_construction) return false;
      if (state.africaHigh && !["Proven in Africa", "Very High", "High"].includes(p.africa_fit)) return false;
      if (state.hasEmailOnly && !p.contact_email) return false;
      if (state.onlyShortlisted && !isShortlisted(p.id)) return false;
      if (q) {
        const hay = [
          p.index, p.name, p.organization, p.location, p.tagline, p.summary,
          p.category_name, p.key_metric, p.africa_notes, p.shenzhen_notes
        ].join(" ").toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }

  /* Sliding Spring Category Pill */
  const catXSpring = new Spring(0);
  const catWSpring = new Spring(0);
  let catInitialized = false;

  function syncCategoryIndicator(instant = false, scrollStrip = false) {
    const strip = document.getElementById("catStrip");
    const ind = document.getElementById("catIndicator");
    if (!strip || !ind) return;
    const active = strip.querySelector(".cat-tab.active");
    if (!active) return;

    const targetX = active.offsetLeft;
    const targetW = active.offsetWidth;
    const apply = () => {
      ind.style.transform = `translate3d(${catXSpring.value}px, 0, 0)`;
      ind.style.width = `${Math.max(0, catWSpring.value)}px`;
    };
    catXSpring.onUpdate = apply;
    catWSpring.onUpdate = apply;

    if (instant || !catInitialized) {
      catXSpring.set(targetX);
      catWSpring.set(targetW);
      catInitialized = true;
    } else {
      catXSpring.to(targetX, { damping: 1.0, response: 0.28 });
      catWSpring.to(targetW, { damping: 1.0, response: 0.28 });
    }
    if (scrollStrip) {
      const wrap = document.querySelector(".cat-strip-wrap");
      if (wrap) {
        const targetLeft = active.offsetLeft - (wrap.clientWidth - active.offsetWidth) / 2;
        wrap.scrollTo({ left: Math.max(0, targetLeft), behavior: prefersReducedMotion() ? "auto" : "smooth" });
      }
    }
  }

  /* Draggable, Interruptible Sheet Controller */
  function createSheetController(overlayId) {
    const overlay = document.getElementById(overlayId);
    const sheet = overlay.querySelector(".sheet");
    const bodyEl = overlay.querySelector(".sheet-body");
    const shell = document.getElementById("appShell");

    const isMobile = () => window.innerWidth < 720;
    const getClosedDist = () => isMobile() ? Math.max(480, window.innerHeight * 0.92) : Math.max(460, sheet.offsetWidth + 32);

    let isOpen = false;
    let dragging = false;
    let grabStartCoord = 0;
    let grabBaseOffset = 0;
    let history = [];
    let activePointerId = null;

    function applyOffset(px) {
      const dist = getClosedDist();
      const progress = Math.max(0, Math.min(1, 1 - px / dist));
      if (isMobile()) {
        sheet.style.transform = `translate3d(0, ${px}px, 0)`;
      } else {
        sheet.style.transform = `translate3d(${px}px, 0, 0)`;
      }
      sheet.style.opacity = prefersReducedMotion() ? String(progress) : "1";
      overlay.style.background = `rgba(20, 20, 20, ${(0.38 * progress).toFixed(3)})`;
      overlay.style.backdropFilter = `blur(${(6 * progress).toFixed(1)}px)`;
      overlay.style.webkitBackdropFilter = `blur(${(6 * progress).toFixed(1)}px)`;

      if (shell && !prefersReducedMotion()) {
        const sc = 1 - 0.026 * progress;
        const rad = 16 * progress;
        shell.classList.toggle("is-pushed", progress > 0.002);
        shell.style.transform = progress > 0.002 ? `scale(${sc.toFixed(4)})` : "none";
        shell.style.borderRadius = progress > 0.002 ? `${rad.toFixed(1)}px` : "0px";
      }
    }

    const spring = new Spring(getClosedDist(), applyOffset);

    function open() {
      const wasOpen = overlay.classList.contains("open");
      overlay.classList.add("open");
      if (!wasOpen) {
        spring.set(getClosedDist());
      }
      isOpen = true;
      spring.to(0, { damping: 1.0, response: 0.34 });
    }

    function close(velocity = 0) {
      isOpen = false;
      const dist = getClosedDist();
      spring.to(dist, {
        velocity,
        damping: 1.0,
        response: 0.30,
        onRest: () => {
          if (!isOpen) {
            overlay.classList.remove("open");
            if (shell) {
              shell.classList.remove("is-pushed");
              shell.style.transform = "none";
              shell.style.borderRadius = "0px";
            }
          }
        }
      });
    }

    function onPointerDown(e) {
      if (e.button && e.button !== 0) return;
      if (e.target.closest("button, a, input, textarea, label")) return;
      const onHandle = Boolean(e.target.closest(".sheet-head, .sheet-grabber-wrap"));
      const mobileTopScroll = isMobile() && bodyEl && bodyEl.scrollTop <= 0;
      if (!onHandle && !mobileTopScroll) return;

      activePointerId = e.pointerId;
      grabStartCoord = isMobile() ? e.clientY : e.clientX;
      grabBaseOffset = spring.value;
      history = [{ coord: grabStartCoord, t: performance.now() }];
      dragging = onHandle;
    }

    function onPointerMove(e) {
      if (activePointerId !== e.pointerId) return;
      const coord = isMobile() ? e.clientY : e.clientX;
      const delta = coord - grabStartCoord;

      if (!dragging) {
        if (delta > 8 && (!bodyEl || bodyEl.scrollTop <= 0)) {
          dragging = true;
          grabStartCoord = coord;
          grabBaseOffset = spring.value;
        } else if (delta < -6) {
          activePointerId = null;
          return;
        } else {
          return;
        }
      }

      try { sheet.setPointerCapture(e.pointerId); } catch (_) {}
      spring.stop();

      const rawOffset = grabBaseOffset + (coord - grabStartCoord);
      const dim = getClosedDist();
      const clamped = rawOffset < 0 ? rubberband(rawOffset, dim, 0.35) : rawOffset;
      applyOffset(clamped);
      spring.value = clamped;

      const now = performance.now();
      history.push({ coord, t: now });
      history = history.filter((pt) => now - pt.t <= 90);
    }

    function onPointerEnd(e) {
      if (activePointerId !== e.pointerId) return;
      activePointerId = null;
      if (!dragging) return;
      dragging = false;

      let velocity = 0;
      if (history.length >= 2) {
        const first = history[0];
        const last = history[history.length - 1];
        const dt = (last.t - first.t) / 1000;
        if (dt > 0.005) velocity = (last.coord - first.coord) / dt;
      }

      const dim = getClosedDist();
      const projected = spring.value + project(velocity, 0.994);
      if (projected > dim * 0.30) {
        haptic(6);
        close(velocity);
      } else {
        isOpen = true;
        const flicked = Math.abs(velocity) > 350;
        spring.to(0, { velocity, damping: flicked ? 0.84 : 1.0, response: 0.34 });
      }
    }

    sheet.addEventListener("pointerdown", onPointerDown);
    sheet.addEventListener("pointermove", onPointerMove);
    sheet.addEventListener("pointerup", onPointerEnd);
    sheet.addEventListener("pointercancel", onPointerEnd);

    overlay.addEventListener("click", (e) => {
      if (e.target === overlay) close();
    });

    return { open, close };
  }

  let detailSheetCtrl = null;
  let drawerSheetCtrl = null;
  let emailSheetCtrl = null;

  /* Floating Frosted Undo Toast */
  const toastYSpring = new Spring(140);
  let toastTimer = null;

  function showToast(message, undoFn = null) {
    const toast = document.getElementById("toast");
    const msgEl = document.getElementById("toastMsg");
    const undoBtn = document.getElementById("toastUndoBtn");
    msgEl.textContent = message;

    if (undoFn) {
      undoBtn.style.display = "inline-flex";
      undoBtn.onclick = () => {
        undoFn();
        hideToast();
      };
    } else {
      undoBtn.style.display = "none";
      undoBtn.onclick = null;
    }

    toast.classList.add("visible");
    toastYSpring.onUpdate = (y) => {
      const p = Math.max(0, Math.min(1, 1 - y / 140));
      toast.style.transform = `translate3d(-50%, ${y}%, 0)`;
      toast.style.opacity = String(p);
    };
    toastYSpring.to(0, { damping: 0.86, response: 0.32 });

    clearTimeout(toastTimer);
    toastTimer = setTimeout(hideToast, undoFn ? 4500 : 2600);
  }

  function hideToast() {
    const toast = document.getElementById("toast");
    toastYSpring.to(140, {
      damping: 1.0,
      response: 0.25,
      onRest: () => toast.classList.remove("visible")
    });
  }

  function renderHeader() {
    const countEl = document.getElementById("resultCount");
    const backLink = document.getElementById("backHomeLink");
    if (backLink) {
      backLink.style.display = state.view === "home" ? "none" : "inline-flex";
      backLink.setAttribute("href", routeHref("home"));
    }

    if (state.view === "home") {
      countEl.textContent = `${DATA.projects.length} REFS`;
    } else {
      const filtered = filterProjects();
      const scopeTotal = state.view === "all"
        ? DATA.projects.length
        : DATA.projects.filter((p) => p.category_id === state.view).length;
      countEl.textContent = `${String(filtered.length).padStart(2, "0")} / ${scopeTotal}`;
    }

    const btn = document.getElementById("shortlistToggleBtn");
    btn.textContent = `SHORTLIST [${state.shortlist.length}]`;
    btn.classList.toggle("has-items", state.shortlist.length > 0);
  }

  function renderHomeIndex() {
    const container = document.getElementById("homeView");
    if (!container) return;
    const rows = DATA.categories.map((c) => {
      const count = DATA.projects.filter((p) => p.category_id === c.id).length;
      const isSz = c.id === "cat07";
      return `
        <a class="cat-index-item pressable" href="${esc(routeHref(c.id))}" data-nav="${esc(c.id)}">
          <span class="cat-index-num">${esc(c.num)}</span>
          <span class="cat-index-title-wrap">
            <span class="cat-index-title">${esc(c.name)}</span>
          </span>
          <span class="cat-index-meta">
            ${isSz ? `<span class="cat-index-badge">SZ · EMAIL</span>` : ""}
            <span class="cat-index-count">${String(count).padStart(2, "0")}</span>
            <span class="cat-index-arrow" aria-hidden="true">→</span>
          </span>
        </a>
      `;
    }).join("");

    container.innerHTML = `
      <section class="cat-index-stage" aria-label="Technology Domains">
        <div class="cat-index-kicker">SHENZHEN CONSTRUCTION TECH SCOUT · 07 DOMAINS · ${DATA.projects.length} REFERENCES</div>
        <nav class="cat-index-list">
          ${rows}
        </nav>
        <a class="cat-index-footer-link pressable" href="${esc(routeHref("all"))}" data-nav="all">
          <span>Explore all ${DATA.projects.length} references</span><span aria-hidden="true">→</span>
        </a>
      </section>
    `;
  }

  function renderSubpageChrome() {
    const isAll = state.view === "all";
    const cat = DATA.categories.find((c) => c.id === state.view);
    const scopeProjects = isAll
      ? DATA.projects
      : DATA.projects.filter((p) => p.category_id === state.view);

    const kickerEl = document.getElementById("subpageKicker");
    const titleEl = document.getElementById("subpageTitle");
    const descEl = document.getElementById("subpageDesc");
    if (kickerEl && titleEl && descEl) {
      if (isAll) {
        kickerEl.textContent = `COMPLETE ARCHIVE  |  ${DATA.projects.length} REFERENCES`;
        titleEl.textContent = "All Scouted Technologies";
        descEl.textContent = DATA.meta.subtitle;
      } else if (cat) {
        kickerEl.textContent = `DOMAIN ${cat.num}  |  ${scopeProjects.length} REFERENCES`;
        titleEl.textContent = cat.name;
        descEl.textContent = cat.abstract;
      }
    }

    // Category switcher strip
    const strip = document.getElementById("catStrip");
    if (strip) {
      const tabs = [
        ...DATA.categories.map((c) => ({ id: c.id, label: c.short_name })),
        { id: "all", label: `ALL (${DATA.projects.length})` }
      ];
      const buttonsHtml = tabs
        .map((t) => `<a class="cat-tab ${state.view === t.id ? "active" : ""}" href="${esc(routeHref(t.id))}" data-cat="${esc(t.id)}">${esc(t.label)}</a>`)
        .join("");
      strip.innerHTML = `<div id="catIndicator" class="cat-indicator"></div>${buttonsHtml}`;
      requestAnimationFrame(() => syncCategoryIndicator(true, true));
    }

    // Filter chip visibility
    const chipRapid = document.getElementById("chipRapid");
    const chipHasEmail = document.getElementById("chipHasEmail");
    const outreachBar = document.getElementById("outreachBar");
    if (chipRapid) {
      chipRapid.style.display = (state.view === "cat07" || state.view === "all") ? "inline-flex" : "none";
      chipRapid.classList.toggle("active", state.rapidOnly);
    }
    if (chipHasEmail) {
      chipHasEmail.style.display = state.view === "cat07" ? "inline-flex" : "none";
      chipHasEmail.classList.toggle("active", state.hasEmailOnly);
    }
    if (outreachBar) {
      outreachBar.style.display = state.view === "cat07" ? "block" : "none";
      syncProfileInputs("bar");
    }
  }

  function syncProfileInputs(scope) {
    const prefix = scope === "bar" ? "bar" : "outreach";
    const map = [
      [`${prefix}Dates`, "visitDates"],
      [`${prefix}Name`, "senderName"],
      [`${prefix}Role`, "senderRole"],
      [`${prefix}Contact`, "senderContact"]
    ];
    map.forEach(([elId, key]) => {
      const el = document.getElementById(elId);
      if (el && el.value !== state.profile[key]) {
        el.value = state.profile[key];
      }
    });
  }

  function renderGrid() {
    const grid = document.getElementById("projectGrid");
    if (!grid || state.view === "home") return;
    const items = filterProjects();
    if (!items.length) {
      grid.innerHTML = `<div class="empty">No matching references. Adjust search or quick filters.</div>`;
      return;
    }
    grid.innerHTML = items
      .map((p) => {
        const checked = isShortlisted(p.id);
        const emailed = isEmailed(p.id);
        const hasDistinctPaper = p.paper_url && p.paper_url !== p.url;
        const africaStrong = ["Proven in Africa", "Very High"].includes(p.africa_fit);

        const thirdAction = p.shenzhen_local
          ? `<button type="button" class="btn-email pressable ${emailed ? "sent" : ""}" data-email="${esc(p.id)}">${emailed ? "Emailed ✓" : "Email ✉"}</button>`
          : `<a class="btn-link pressable" href="${esc(hasDistinctPaper ? p.paper_url : p.url)}" target="_blank" rel="noopener noreferrer">${hasDistinctPaper ? "Paper ↗" : "Ref ↗"}</a>`;

        return `
          <article class="card" data-id="${esc(p.id)}">
            <div class="card-head">
              <span class="card-cat">${esc(p.short_category)}</span>
              <span class="card-num">${esc(p.index)}</span>
            </div>
            <div class="card-img-wrap" data-open="${esc(p.id)}">
              <img class="card-img" src="${esc(getImgSrc(p))}" alt="${esc(p.name)}" loading="lazy" />
            </div>
            <h2 class="card-title" data-open="${esc(p.id)}">${esc(p.name)}</h2>
            <div class="card-loc">${esc(p.location)} · ${esc(p.organization)}</div>
            <p class="card-tagline">${esc(p.tagline)}</p>
            <div class="tags-row">
              <span class="tag ${africaStrong ? "tag-strong" : ""}">Africa: ${esc(p.africa_fit)}</span>
              <span class="tag">${esc(p.trl)}</span>
              ${p.rapid_construction ? `<span class="tag tag-strong">Rapid Build</span>` : ""}
              ${p.shenzhen_local ? `<span class="tag tag-sz">Shenzhen Visit</span>` : ""}
              ${emailed ? `<span class="tag tag-strong">Emailed ✓</span>` : ""}
              ${state.notes[p.id] ? `<span class="tag tag-strong">Note Saved</span>` : ""}
            </div>
            <div class="card-metric">${esc(p.key_metric)}</div>
            <div class="card-actions">
              <button type="button" class="btn-check pressable ${checked ? "checked" : ""}" data-check="${esc(p.id)}" aria-pressed="${checked}">
                ${checked ? "[✓]" : "[ ]"}
              </button>
              <a class="btn-link pressable" href="${esc(p.url)}" target="_blank" rel="noopener noreferrer">Web ↗</a>
              ${thirdAction}
              <button type="button" class="btn-detail pressable" data-open="${esc(p.id)}">Detail</button>
            </div>
          </article>
        `;
      })
      .join("");

    grid.querySelectorAll("[data-check]").forEach((btn) => {
      btn.addEventListener("click", () => toggleShortlist(btn.getAttribute("data-check")));
    });
    grid.querySelectorAll("[data-open]").forEach((el) => {
      el.addEventListener("click", () => openDetail(el.getAttribute("data-open")));
    });
    grid.querySelectorAll("[data-email]").forEach((btn) => {
      btn.addEventListener("click", () => openEmailComposer(btn.getAttribute("data-email")));
    });
  }

  function openDetail(id) {
    state.activeProjectId = id;
    const p = DATA.projects.find((x) => x.id === id);
    if (!p) return;
    const body = document.getElementById("detailBody");
    const checked = isShortlisted(p.id);
    const emailed = isEmailed(p.id);
    const hasDistinctPaper = p.paper_url && p.paper_url !== p.url;
    document.getElementById("detailKicker").textContent = `${p.index}  |  ${p.category_name}`;

    const emailBtnHtml = p.shenzhen_local ? `
      <button type="button" id="detailEmailTrigger" class="sheet-link-btn pressable primary">
        <span>${emailed ? "Emailed ✓ — Edit / Resend Meeting Request" : "Send Meeting Request Email ✉"} (${esc(p.contact_email || "Web Portal")})</span>
        <span>✉</span>
      </button>
    ` : "";

    body.innerHTML = `
      <img class="sheet-img" src="${esc(getImgSrc(p))}" alt="${esc(p.name)}" />
      <h2 class="sheet-title">${esc(p.name)}</h2>
      <div class="sheet-org">${esc(p.organization)} · ${esc(p.location)}</div>
      <div class="tags-row">
        <span class="tag tag-strong">Africa Fit: ${esc(p.africa_fit)}</span>
        <span class="tag">${esc(p.trl)}</span>
        ${p.rapid_construction ? `<span class="tag tag-strong">Rapid Construction</span>` : ""}
        ${p.shenzhen_local ? `<span class="tag tag-sz">Shenzhen Field Target</span>` : ""}
      </div>
      <div class="card-metric">${esc(p.key_metric)}</div>

      <div class="sheet-links">
        ${emailBtnHtml}
        <a class="sheet-link-btn pressable ${p.shenzhen_local ? "" : "primary"}" href="${esc(p.url)}" target="_blank" rel="noopener noreferrer">
          <span>Official Website (${esc(p.url_display)})</span><span>↗</span>
        </a>
        <a class="sheet-link-btn pressable" href="${esc(p.paper_url || p.url)}" target="_blank" rel="noopener noreferrer">
          <span>${hasDistinctPaper ? esc(p.paper_title) : "Technical Documentation / Overview"}</span><span>↗</span>
        </a>
      </div>

      <div class="sheet-section">
        <div class="sheet-label">Technical Overview</div>
        <p>${esc(p.summary)}</p>
      </div>
      <div class="sheet-section">
        <div class="sheet-label">Africa Deployment Assessment</div>
        <p>${esc(p.africa_notes)}</p>
      </div>
      <div class="sheet-section">
        <div class="sheet-label">Shenzhen & Computational Context</div>
        <p>${esc(p.shenzhen_notes)}</p>
      </div>
      <div class="sheet-section">
        <div class="sheet-label">Field Notes (Saved Locally on Device)</div>
        <textarea id="detailNoteInput" class="notes-box" placeholder="Add scouting notes, contacts, or follow-up questions...">${esc(state.notes[p.id] || "")}</textarea>
      </div>
    `;

    const trigger = document.getElementById("detailEmailTrigger");
    if (trigger) {
      trigger.onclick = () => {
        detailSheetCtrl.close();
        setTimeout(() => openEmailComposer(p.id), 160);
      };
    }

    const toggleBtn = document.getElementById("detailShortlistBtn");
    toggleBtn.textContent = checked ? "✓ IN SHORTLIST (REMOVE)" : "+ ADD TO SHORTLIST";
    toggleBtn.classList.toggle("dark", !checked);
    toggleBtn.onclick = () => {
      toggleShortlist(p.id);
      const nowChecked = isShortlisted(p.id);
      toggleBtn.textContent = nowChecked ? "✓ IN SHORTLIST (REMOVE)" : "+ ADD TO SHORTLIST";
      toggleBtn.classList.toggle("dark", !nowChecked);
      showToast(nowChecked ? `Added ${p.index} to shortlist` : `Removed ${p.index} from shortlist`);
    };

    const noteInput = document.getElementById("detailNoteInput");
    noteInput.addEventListener("input", () => {
      const val = noteInput.value.trim();
      if (val) state.notes[p.id] = val;
      else delete state.notes[p.id];
      saveState();
      renderGrid();
    });

    body.scrollTop = 0;
    detailSheetCtrl.open();
  }

  /* Customized Email Builder for Founder Ali Basbous */
  function buildCustomizedEmail(p) {
    const prof = state.profile;
    const dates = (prof.visitDates || "").trim() || DEFAULT_PROFILE.visitDates;
    const senderName = (prof.senderName || "").trim() || DEFAULT_PROFILE.senderName;
    const senderRole = (prof.senderRole || "").trim() || DEFAULT_PROFILE.senderRole;
    const senderContact = (prof.senderContact || "").trim() || DEFAULT_PROFILE.senderContact;
    const recipient = p.contact_label || `${p.name} Team`;
    const hub = p.visit_hub || p.location;
    const focus = p.email_focus || p.summary;

    const subject = `Meeting Request in Shenzhen — BAD (Built by Associative Data) & ${p.name}`;
    const body = [
      `Dear ${recipient},`,
      ``,
      `I am writing on behalf of BAD — Built by Associative Data, an international architecture, master planning, and computational design practice founded by Ali Basbous, with offices in Barcelona, Dublin, and Beirut and active projects across Africa, the Middle East, Europe, and Asia. Through our studio and in-house research unit (BADRx), we pair data-driven architectural workflows with industrialized rapid-construction systems.`,
      ``,
      `During an upcoming Shenzhen scouting visit (${dates}), our founder Ali Basbous would be delighted to meet with your team — and, if possible, visit ${hub}. We are particularly interested in ${focus} and how your system could support rapid housing, hospitality, and institutional projects we are developing in Africa and internationally.`,
      ``,
      `Would someone from your leadership or international business team be available for a 45-minute meeting during ${dates}? We are flexible on scheduling and happy to visit your offices.`,
      ``,
      `Best regards,`,
      `${senderName}`,
      `${senderRole}, BAD — Built by Associative Data`,
      `https://builtbyassociativedata.com | ${senderContact}`
    ].join("\n");

    return { subject, body };
  }

  function updateEmailSendLinks() {
    const to = (document.getElementById("emailToInput").value || "").trim();
    const cc = (document.getElementById("emailCcInput").value || "").trim();
    const su = document.getElementById("emailSubjectInput").value || "";
    const body = document.getElementById("emailBodyInput").value || "";

    const gmailParams = new URLSearchParams();
    gmailParams.set("view", "cm");
    gmailParams.set("fs", "1");
    if (to) gmailParams.set("to", to);
    if (cc) gmailParams.set("cc", cc);
    gmailParams.set("su", su);
    gmailParams.set("body", body);
    const gmailUrl = `https://mail.google.com/mail/?${gmailParams.toString()}`;

    const mailtoQuery = [];
    if (cc) mailtoQuery.push(`cc=${encodeURIComponent(cc)}`);
    mailtoQuery.push(`subject=${encodeURIComponent(su)}`);
    mailtoQuery.push(`body=${encodeURIComponent(body)}`);
    const mailtoUrl = `mailto:${encodeURIComponent(to)}?${mailtoQuery.join("&")}`;

    document.getElementById("emailGmailBtn").setAttribute("href", gmailUrl);
    document.getElementById("emailMailtoBtn").setAttribute("href", mailtoUrl);
  }

  function syncMarkSentButton(pid) {
    const btn = document.getElementById("emailMarkSentBtn");
    if (!btn) return;
    const sent = isEmailed(pid);
    btn.textContent = sent ? "Sent ✓" : "Mark Sent";
    btn.classList.toggle("dark", sent);
  }

  function openEmailComposer(id) {
    const p = DATA.projects.find((x) => x.id === id);
    if (!p) return;
    state.activeEmailProjectId = id;
    state.emailBodyEdited = false;

    document.getElementById("emailKicker").textContent = `${p.index}  |  FOUNDER MEETING OUTREACH`;
    document.getElementById("emailCompanyTitle").textContent = p.name;
    document.getElementById("emailCompanyMeta").textContent = `${p.organization} · ${p.visit_hub || p.location}`;

    const toInput = document.getElementById("emailToInput");
    const ccInput = document.getElementById("emailCcInput");
    const subjInput = document.getElementById("emailSubjectInput");
    const bodyInput = document.getElementById("emailBodyInput");
    const noticeEl = document.getElementById("emailPortalNotice");

    toInput.value = p.contact_email || "";
    ccInput.value = p.contact_cc || "";

    if (!p.contact_email) {
      noticeEl.style.display = "flex";
      noticeEl.innerHTML = `
        <span>No direct public email indexed — paste an email above or use their contact portal:</span>
        <a href="${esc(p.url)}" target="_blank" rel="noopener noreferrer">${esc(p.url_display)} ↗</a>
      `;
    } else {
      noticeEl.style.display = "none";
      noticeEl.innerHTML = "";
    }

    syncProfileInputs("outreach");
    const tpl = buildCustomizedEmail(p);
    subjInput.value = tpl.subject;
    bodyInput.value = tpl.body;
    updateEmailSendLinks();
    syncMarkSentButton(p.id);

    document.getElementById("emailBody").scrollTop = 0;
    emailSheetCtrl.open();
  }

  function renderDrawerBody() {
    const body = document.getElementById("drawerBody");
    const items = DATA.projects.filter((p) => isShortlisted(p.id));
    if (!items.length) {
      body.innerHTML = `<div class="empty">No items shortlisted yet. Tap [ ] on any project card to build your scouting checklist.</div>`;
      return;
    }
    body.innerHTML = items
      .map((p) => `
        <div class="shortlist-item">
          <div class="shortlist-item-top">
            <strong>${esc(p.index)} | ${esc(p.name)}</strong>
            <div style="display:flex;gap:0.35rem;align-items:center;">
              ${p.shenzhen_local ? `<button type="button" class="chip pressable" data-drawer-email="${esc(p.id)}">Email ✉</button>` : ""}
              <button type="button" class="chip pressable" data-remove="${esc(p.id)}">Remove</button>
            </div>
          </div>
          <div class="card-loc">${esc(p.location)} · Africa: ${esc(p.africa_fit)}</div>
          <div style="font-size:0.75rem;"><a href="${esc(p.url)}" target="_blank" rel="noopener noreferrer" style="text-decoration:underline;">${esc(p.url)}</a></div>
          ${state.notes[p.id] ? `<div class="card-metric">Note: ${esc(state.notes[p.id])}</div>` : ""}
        </div>
      `)
      .join("");
    body.querySelectorAll("[data-remove]").forEach((btn) => {
      btn.addEventListener("click", () => {
        toggleShortlist(btn.getAttribute("data-remove"));
        renderDrawerBody();
      });
    });
    body.querySelectorAll("[data-drawer-email]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const pid = btn.getAttribute("data-drawer-email");
        drawerSheetCtrl.close();
        setTimeout(() => openEmailComposer(pid), 160);
      });
    });
  }

  function openDrawer() {
    renderDrawerBody();
    drawerSheetCtrl.open();
  }

  function copySummaryText() {
    const items = DATA.projects.filter((p) => isShortlisted(p.id));
    if (!items.length) return showToast("Shortlist is empty — add items first.");
    const lines = [
      "BAD — SHENZHEN CONSTRUCTION TECH SCOUT SHORTLIST",
      "=================================================",
      ...items.map((p) => {
        const note = state.notes[p.id] ? `\n   Note: ${state.notes[p.id]}` : "";
        const email = p.contact_email ? `\n   Email: ${p.contact_email}` : "";
        return `${p.index}. ${p.name} (${p.location})\n   Africa Fit: ${p.africa_fit} | ${p.key_metric}\n   Web: ${p.url}${email}${p.paper_url !== p.url ? `\n   Ref: ${p.paper_url}` : ""}${note}`;
      })
    ];
    const txt = lines.join("\n\n");
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(txt)
        .then(() => { haptic(10); showToast("Copied shortlist for WeChat / WhatsApp"); })
        .catch(() => showToast("Copy failed — use Export JSON"));
    } else {
      showToast("Use Export JSON on this browser");
    }
  }

  function exportJson() {
    const items = DATA.projects.filter((p) => isShortlisted(p.id)).map((p) => ({
      ...p,
      field_note: state.notes[p.id] || "",
      emailed: Boolean(state.emailed[p.id])
    }));
    const blob = new Blob([JSON.stringify({ exported_at: new Date().toISOString(), count: items.length, shortlist: items }, null, 2)], { type: "application/json" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = "BAD_Shenzhen_Scout_Shortlist.json";
    a.click();
    haptic(8);
    showToast(`Exported ${items.length} item(s) to JSON`);
  }

  function renderView() {
    state.view = resolveInitialView();
    const homeEl = document.getElementById("homeView");
    const subEl = document.getElementById("subpageView");
    const isHome = state.view === "home";

    if (homeEl) homeEl.style.display = isHome ? "block" : "none";
    if (subEl) subEl.style.display = isHome ? "none" : "block";

    if (isHome) {
      renderHomeIndex();
    } else {
      renderSubpageChrome();
      renderGrid();
    }
    renderHeader();
  }

  function bindEvents() {
    detailSheetCtrl = createSheetController("detailOverlay");
    drawerSheetCtrl = createSheetController("drawerOverlay");
    emailSheetCtrl = createSheetController("emailOverlay");

    let lastWidth = window.innerWidth;
    window.addEventListener("scroll", () => {
      document.body.classList.toggle("is-scrolled", window.scrollY > 8);
    }, { passive: true });
    window.addEventListener("resize", () => {
      if (window.innerWidth !== lastWidth) {
        lastWidth = window.innerWidth;
        syncCategoryIndicator(true, false);
      }
    }, { passive: true });

    if (IS_OFFLINE) {
      window.addEventListener("hashchange", () => {
        state.search = "";
        const searchEl = document.getElementById("searchInput");
        if (searchEl) searchEl.value = "";
        window.scrollTo(0, 0);
        renderView();
      });
    }

    const searchInput = document.getElementById("searchInput");
    if (searchInput) {
      searchInput.addEventListener("input", (e) => {
        state.search = e.target.value;
        renderHeader();
        renderGrid();
      });
    }

    const chipBindings = [
      ["chipRapid", "rapidOnly"],
      ["chipAfrica", "africaHigh"],
      ["chipHasEmail", "hasEmailOnly"],
      ["chipShortlist", "onlyShortlisted"]
    ];
    chipBindings.forEach(([id, key]) => {
      const el = document.getElementById(id);
      if (!el) return;
      el.addEventListener("click", () => {
        state[key] = !state[key];
        el.classList.toggle("active", state[key]);
        haptic(6);
        renderHeader();
        renderGrid();
      });
    });

    // Outreach bar toggle
    const outreachToggle = document.getElementById("outreachBarToggle");
    if (outreachToggle) {
      outreachToggle.addEventListener("click", () => {
        document.getElementById("outreachBar").classList.toggle("open");
      });
    }

    // Bind both outreach bar inputs and email sheet profile inputs cleanly
    const profileBindings = [
      ["outreachDates", "visitDates"],
      ["outreachName", "senderName"],
      ["outreachRole", "senderRole"],
      ["outreachContact", "senderContact"],
      ["barDates", "visitDates"],
      ["barName", "senderName"],
      ["barRole", "senderRole"],
      ["barContact", "senderContact"]
    ];
    profileBindings.forEach(([elId, key]) => {
      const el = document.getElementById(elId);
      if (!el) return;
      el.addEventListener("input", () => {
        state.profile[key] = el.value;
        saveState();
        syncProfileInputs(elId.startsWith("bar") ? "outreach" : "bar");
        if (state.activeEmailProjectId && !state.emailBodyEdited) {
          const p = DATA.projects.find((x) => x.id === state.activeEmailProjectId);
          if (p) {
            const tpl = buildCustomizedEmail(p);
            document.getElementById("emailSubjectInput").value = tpl.subject;
            document.getElementById("emailBodyInput").value = tpl.body;
            updateEmailSendLinks();
          }
        }
      });
    });

    ["emailToInput", "emailCcInput", "emailSubjectInput"].forEach((id) => {
      const el = document.getElementById(id);
      if (el) el.addEventListener("input", updateEmailSendLinks);
    });
    const emailBodyInput = document.getElementById("emailBodyInput");
    if (emailBodyInput) {
      emailBodyInput.addEventListener("input", () => {
        state.emailBodyEdited = true;
        updateEmailSendLinks();
      });
    }

    document.getElementById("emailResetBtn").addEventListener("click", () => {
      const p = DATA.projects.find((x) => x.id === state.activeEmailProjectId);
      if (!p) return;
      state.emailBodyEdited = false;
      const tpl = buildCustomizedEmail(p);
      document.getElementById("emailSubjectInput").value = tpl.subject;
      document.getElementById("emailBodyInput").value = tpl.body;
      updateEmailSendLinks();
      showToast("Template reset to latest trip profile");
    });

    document.getElementById("emailGmailBtn").addEventListener("click", () => {
      if (state.activeEmailProjectId) {
        markEmailed(state.activeEmailProjectId, true);
        syncMarkSentButton(state.activeEmailProjectId);
      }
    });
    document.getElementById("emailMailtoBtn").addEventListener("click", () => {
      if (state.activeEmailProjectId) {
        markEmailed(state.activeEmailProjectId, true);
        syncMarkSentButton(state.activeEmailProjectId);
      }
    });
    document.getElementById("emailCopyBtn").addEventListener("click", () => {
      const to = document.getElementById("emailToInput").value.trim();
      const su = document.getElementById("emailSubjectInput").value.trim();
      const body = document.getElementById("emailBodyInput").value;
      const full = `To: ${to || "[Paste recipient email]"}\nSubject: ${su}\n\n${body}`;
      if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(full)
          .then(() => { haptic(8); showToast("Copied customized email"); })
          .catch(() => showToast("Copy failed — select and copy text"));
      } else {
        showToast("Select and copy email text");
      }
    });
    document.getElementById("emailMarkSentBtn").addEventListener("click", () => {
      if (!state.activeEmailProjectId) return;
      const next = !isEmailed(state.activeEmailProjectId);
      markEmailed(state.activeEmailProjectId, next);
      syncMarkSentButton(state.activeEmailProjectId);
      showToast(next ? "Marked company as Emailed ✓" : "Cleared Emailed status");
    });

    document.getElementById("shortlistToggleBtn").addEventListener("click", openDrawer);
    document.getElementById("closeDetailBtn").addEventListener("click", () => detailSheetCtrl.close());
    document.getElementById("closeDrawerBtn").addEventListener("click", () => drawerSheetCtrl.close());
    document.getElementById("closeEmailBtn").addEventListener("click", () => emailSheetCtrl.close());
    document.getElementById("copySummaryBtn").addEventListener("click", copySummaryText);
    document.getElementById("exportJsonBtn").addEventListener("click", exportJson);
    document.getElementById("clearListBtn").addEventListener("click", () => {
      if (!state.shortlist.length) return showToast("Shortlist is already empty.");
      const prev = [...state.shortlist];
      state.shortlist = [];
      saveState();
      renderDrawerBody();
      renderHeader();
      renderGrid();
      haptic(10);
      showToast(`Cleared ${prev.length} item(s)`, () => {
        state.shortlist = prev;
        saveState();
        renderDrawerBody();
        renderHeader();
        renderGrid();
      });
    });
  }

  async function init() {
    if (!DATA) {
      const resp = await fetch("data/projects.json");
      DATA = await resp.json();
    }
    bindEvents();
    renderView();
  }

  document.addEventListener("DOMContentLoaded", init);
})();
