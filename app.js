(function () {
  const STORAGE_KEY_LIST = "bad_sz_tech_shortlist_v1";
  const STORAGE_KEY_NOTES = "bad_sz_tech_notes_v1";
  const prefersReducedMotion = () => window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;

  /* Apple Fluid Interface Spring Solver (damping ratio + response in seconds, §3-§5) */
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

          // Sub-step integration for numerical stability on fast flicks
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

  /* Apple Exponential Momentum Projection (§6) & Rubber-banding (§9) */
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
    category: "ALL",
    search: "",
    africaHigh: false,
    shenzhenOnly: false,
    hasPaper: false,
    onlyShortlisted: false,
    shortlist: loadJson(STORAGE_KEY_LIST, []),
    notes: loadJson(STORAGE_KEY_NOTES, {}),
    activeProjectId: null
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
    } catch (_) {}
  }

  function esc(str) {
    return String(str || "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  function isShortlisted(id) {
    return state.shortlist.includes(id);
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
      if (state.category !== "ALL" && p.category_id !== state.category) return false;
      if (state.africaHigh && !["Proven in Africa", "Very High", "High"].includes(p.africa_fit)) return false;
      if (state.shenzhenOnly && !p.shenzhen_local) return false;
      if (state.hasPaper && (!p.paper_url || p.paper_url === p.url)) return false;
      if (state.onlyShortlisted && !isShortlisted(p.id)) return false;
      if (q) {
        const hay = [p.index, p.name, p.organization, p.location, p.tagline, p.summary, p.category_name, p.key_metric, p.africa_notes, p.shenzhen_notes].join(" ").toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }

  /* Sliding Spring Category Pill (§3, §4 — independent X and Width springs) */
  const catXSpring = new Spring(0);
  const catWSpring = new Spring(0);
  let catInitialized = false;

  function syncCategoryIndicator(instant = false, scrollStrip = false) {
    const strip = document.getElementById("catStrip");
    const ind = document.getElementById("catIndicator");
    const active = strip.querySelector(".cat-tab.active");
    if (!ind || !active) return;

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

  /* Draggable, Interruptible Sheet Controller (§2, §3, §4, §5, §6, §7, §9) */
  function createSheetController(overlayId) {
    const overlay = document.getElementById(overlayId);
    const sheet = overlay.querySelector(".sheet");
    const bodyEl = overlay.querySelector(".sheet-body");
    const shell = document.getElementById("appShell");

    const isMobile = () => window.innerWidth < 720;
    const getClosedDist = () => isMobile() ? Math.max(480, window.innerHeight * 0.92) : Math.max(440, sheet.offsetWidth + 32);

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
      if (e.target.closest("button, a, input, textarea")) return;
      const onHandle = Boolean(e.target.closest(".sheet-head, .sheet-grabber-wrap"));
      const mobileTopScroll = isMobile() && bodyEl && bodyEl.scrollTop <= 0;
      if (!onHandle && !mobileTopScroll) return;

      activePointerId = e.pointerId;
      grabStartCoord = isMobile() ? e.clientY : e.clientX;
      grabBaseOffset = spring.value;
      history = [{ coord: grabStartCoord, t: performance.now() }];
      dragging = onHandle; // immediate grab on handle; hysteresis on body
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
      spring.stop(); // interrupt mid-flight animation seamlessly (§3)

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

  /* Floating Frosted Undo Toast (§13, §16 Agency) */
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
    toastTimer = setTimeout(hideToast, undoFn ? 4500 : 2400);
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
    const filtered = filterProjects();
    document.getElementById("resultCount").textContent = `${String(filtered.length).padStart(2, "0")} / ${DATA.projects.length}`;
    const btn = document.getElementById("shortlistToggleBtn");
    btn.textContent = `SHORTLIST [${state.shortlist.length}]`;
    btn.classList.toggle("has-items", state.shortlist.length > 0);
  }

  function initCategories() {
    const strip = document.getElementById("catStrip");
    const tabs = [{ id: "ALL", short_name: `ALL (${DATA.projects.length})` }, ...DATA.categories];
    const buttonsHtml = tabs
      .map((c) => `<button type="button" class="cat-tab ${state.category === c.id ? "active" : ""}" data-cat="${esc(c.id)}">${esc(c.short_name)}</button>`)
      .join("");
    strip.innerHTML = `<div id="catIndicator" class="cat-indicator"></div>${buttonsHtml}`;

    strip.querySelectorAll(".cat-tab").forEach((el) => {
      el.addEventListener("click", () => {
        state.category = el.getAttribute("data-cat");
        strip.querySelectorAll(".cat-tab").forEach((t) => t.classList.toggle("active", t === el));
        haptic(6);
        syncCategoryIndicator(false, true);
        renderHeader();
        renderGrid();
      });
    });
    requestAnimationFrame(() => syncCategoryIndicator(true, false));
  }

  function renderGrid() {
    const grid = document.getElementById("projectGrid");
    const items = filterProjects();
    if (!items.length) {
      grid.innerHTML = `<div class="empty">No matching references. Adjust category or quick filters.</div>`;
      return;
    }
    grid.innerHTML = items
      .map((p) => {
        const checked = isShortlisted(p.id);
        const hasDistinctPaper = p.paper_url && p.paper_url !== p.url;
        const africaStrong = ["Proven in Africa", "Very High"].includes(p.africa_fit);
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
              ${p.shenzhen_local ? `<span class="tag tag-sz">Shenzhen Visit</span>` : ""}
              ${state.notes[p.id] ? `<span class="tag tag-strong">Note Saved</span>` : ""}
            </div>
            <div class="card-metric">${esc(p.key_metric)}</div>
            <div class="card-actions">
              <button type="button" class="btn-check pressable ${checked ? "checked" : ""}" data-check="${esc(p.id)}" aria-pressed="${checked}">
                ${checked ? "[✓]" : "[ ]"}
              </button>
              <a class="btn-link pressable" href="${esc(p.url)}" target="_blank" rel="noopener noreferrer">Web ↗</a>
              <a class="btn-link pressable" href="${esc(hasDistinctPaper ? p.paper_url : p.url)}" target="_blank" rel="noopener noreferrer">${hasDistinctPaper ? "Paper ↗" : "Ref ↗"}</a>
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
  }

  function openDetail(id) {
    state.activeProjectId = id;
    const p = DATA.projects.find((x) => x.id === id);
    if (!p) return;
    const body = document.getElementById("detailBody");
    const checked = isShortlisted(p.id);
    const hasDistinctPaper = p.paper_url && p.paper_url !== p.url;
    document.getElementById("detailKicker").textContent = `${p.index}  |  ${p.category_name}`;

    body.innerHTML = `
      <img class="sheet-img" src="${esc(getImgSrc(p))}" alt="${esc(p.name)}" />
      <h2 class="sheet-title">${esc(p.name)}</h2>
      <div class="sheet-org">${esc(p.organization)} · ${esc(p.location)}</div>
      <div class="tags-row">
        <span class="tag tag-strong">Africa Fit: ${esc(p.africa_fit)}</span>
        <span class="tag">${esc(p.trl)}</span>
        ${p.shenzhen_local ? `<span class="tag tag-sz">Shenzhen Field Target</span>` : ""}
      </div>
      <div class="card-metric">${esc(p.key_metric)}</div>

      <div class="sheet-links">
        <a class="sheet-link-btn pressable primary" href="${esc(p.url)}" target="_blank" rel="noopener noreferrer">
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
            <button type="button" class="chip pressable" data-remove="${esc(p.id)}">Remove</button>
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
        return `${p.index}. ${p.name} (${p.location})\n   Africa Fit: ${p.africa_fit} | ${p.key_metric}\n   Web: ${p.url}${p.paper_url !== p.url ? `\n   Ref: ${p.paper_url}` : ""}${note}`;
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
      field_note: state.notes[p.id] || ""
    }));
    const blob = new Blob([JSON.stringify({ exported_at: new Date().toISOString(), count: items.length, shortlist: items }, null, 2)], { type: "application/json" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = "BAD_Shenzhen_Scout_Shortlist.json";
    a.click();
    haptic(8);
    showToast(`Exported ${items.length} item(s) to JSON`);
  }

  function renderAll() {
    renderHeader();
    renderGrid();
  }

  function bindEvents() {
    detailSheetCtrl = createSheetController("detailOverlay");
    drawerSheetCtrl = createSheetController("drawerOverlay");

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

    document.getElementById("searchInput").addEventListener("input", (e) => {
      state.search = e.target.value;
      renderAll();
    });

    const chipBindings = [
      ["chipAfrica", "africaHigh"],
      ["chipShenzhen", "shenzhenOnly"],
      ["chipPaper", "hasPaper"],
      ["chipShortlist", "onlyShortlisted"]
    ];
    chipBindings.forEach(([id, key]) => {
      const el = document.getElementById(id);
      el.addEventListener("click", () => {
        state[key] = !state[key];
        el.classList.toggle("active", state[key]);
        haptic(6);
        renderAll();
      });
    });

    document.getElementById("shortlistToggleBtn").addEventListener("click", openDrawer);
    document.getElementById("closeDetailBtn").addEventListener("click", () => detailSheetCtrl.close());
    document.getElementById("closeDrawerBtn").addEventListener("click", () => drawerSheetCtrl.close());
    document.getElementById("copySummaryBtn").addEventListener("click", copySummaryText);
    document.getElementById("exportJsonBtn").addEventListener("click", exportJson);
    document.getElementById("clearListBtn").addEventListener("click", () => {
      if (!state.shortlist.length) return showToast("Shortlist is already empty.");
      const prev = [...state.shortlist];
      state.shortlist = [];
      saveState();
      renderDrawerBody();
      renderAll();
      haptic(10);
      showToast(`Cleared ${prev.length} item(s)`, () => {
        state.shortlist = prev;
        saveState();
        renderDrawerBody();
        renderAll();
      });
    });
  }

  async function init() {
    if (!DATA) {
      const resp = await fetch("data/projects.json");
      DATA = await resp.json();
    }
    initCategories();
    bindEvents();
    renderAll();
  }

  document.addEventListener("DOMContentLoaded", init);
})();
