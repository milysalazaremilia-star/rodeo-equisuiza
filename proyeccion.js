/**
 * Motor de Proyección en Vivo — Rodeo Equisuiza
 *
 * Agrupa automáticamente todas las fotos que pertenecen a la misma pregunta
 * en slides equilibrados de 2, 3 o máximo 4 fotos (sin dejar fotos sueltas
 * cuando una pregunta tiene 2 o más respuestas, y proyectando el 100% sin
 * importar cuántos slides salgan).
 */
(function () {
  const CFG = window.EQUISUIZA_CONFIG;
  const CHALLENGES_API = window.EQUISUIZA_CHALLENGES;
  const STORAGE = window.EQUISUIZA_STORAGE;

  const AUTO_REFRESH_MS = 6000;
  const IDLE_HIDE_CONTROLS_MS = 3500;

  const state = {
    slides: [],
    currentIndex: 0,
    totalPhotos: 0,
    isPlaying: true,
    isDemoMode: false,
    isRefreshing: false,
    intervalMs: 8000,
    slideTimer: null,
    refreshTimer: null,
    idleTimer: null,
    liveFlashTimer: null,
    objectUrls: [],
    fallbackDataCache: {},
    orientationCache: {}
  };

  const els = {
    shell: document.getElementById("projection-app"),
    categoryPill: document.getElementById("slide-category-pill"),
    counterPill: document.getElementById("slide-counter-pill"),
    liveStatusPill: document.getElementById("live-status-pill"),
    liveStatusText: document.getElementById("live-status-text"),
    questionBanner: document.getElementById("question-banner"),
    questionKicker: document.getElementById("question-kicker"),
    questionPartBadge: document.getElementById("question-part-badge"),
    questionTitle: document.getElementById("question-title"),
    stage: document.getElementById("slide-stage"),
    emptyState: document.getElementById("empty-state"),
    emptyDesc: document.getElementById("empty-desc"),
    btnEmptyRefresh: document.getElementById("btn-empty-refresh"),
    btnEmptyDemo: document.getElementById("btn-empty-demo"),
    controlsDock: document.getElementById("controls-dock"),
    btnPrev: document.getElementById("btn-prev"),
    btnPlayPause: document.getElementById("btn-play-pause"),
    btnNext: document.getElementById("btn-next"),
    selectInterval: document.getElementById("select-interval"),
    btnRefresh: document.getElementById("btn-refresh"),
    btnToggleDemo: document.getElementById("btn-toggle-demo"),
    btnFullscreen: document.getElementById("btn-fullscreen"),
    timerBarFill: document.getElementById("timer-bar-fill"),
    pinGate: document.getElementById("pin-gate"),
    pinForm: document.getElementById("pin-form"),
    pinInput: document.getElementById("pin-input"),
    pinError: document.getElementById("pin-error")
  };

  function isDriveConfigured() {
    return Boolean(CFG.GOOGLE_APPS_SCRIPT_URL && CFG.GOOGLE_APPS_SCRIPT_URL.trim().startsWith("http"));
  }

  function normalizeText(str) {
    return String(str || "")
      .trim()
      .toLowerCase()
      .replace(/\s+/g, " ");
  }

  function resolveChallengeMeta(challengeId, challengeText) {
    let found = null;
    if (challengeId) {
      found = CHALLENGES_API.getChallengeById(challengeId);
    }
    if (!found && challengeText) {
      const norm = normalizeText(challengeText);
      found = CHALLENGES_API.CHALLENGES.find((c) => normalizeText(c.text) === norm) || null;
    }
    if (found) {
      return {
        key: found.id,
        order: CHALLENGES_API.CHALLENGES.indexOf(found),
        text: found.text,
        category: CHALLENGES_API.getCategory(found.category)
      };
    }
    return {
      key: "custom-" + normalizeText(challengeText),
      order: 999,
      text: challengeText || "Reto fotográfico",
      category: {
        id: "rodeo",
        label: "Rodeo Equisuiza",
        badgeBg: "#FFF1D6",
        badgeText: "#003F36"
      }
    };
  }

  /**
   * Divide N fotos de la misma pregunta en lotes equilibrados de 2, 3 o máximo 4 fotos.
   * Ejemplos:
   *  - 1 -> [1]
   *  - 2 -> [2]
   *  - 3 -> [3]
   *  - 4 -> [4]
   *  - 5 -> [3, 2]  (evita dejar 1 foto sola)
   *  - 6 -> [3, 3]
   *  - 7 -> [4, 3]
   *  - 8 -> [4, 4]
   *  - 9 -> [3, 3, 3]
   *  - 10 -> [4, 3, 3]
   */
  function computeBalancedChunks(total) {
    if (total <= 0) return [];
    if (total <= 4) return [total];

    const numSlides = Math.ceil(total / 4);
    const base = Math.floor(total / numSlides);
    const remainder = total % numSlides;
    const sizes = [];

    for (let i = 0; i < numSlides; i++) {
      sizes.push(i < remainder ? base + 1 : base);
    }
    return sizes;
  }

  /**
   * Agrupa todas las fotos por pregunta y SEPARA verticales de horizontales
   * para que nunca se mezclen orientaciones en un mismo slide.
   * Cada grupo (vertical u horizontal) se reparte en slides equilibrados de 2, 3 o 4 (o 1 si solo hay 1).
   */
  function buildSlidesFromPhotos(photos) {
    const groupsMap = new Map();

    (photos || []).forEach((photo) => {
      const meta = resolveChallengeMeta(photo.challengeId, photo.challengeText);
      if (!groupsMap.has(meta.key)) {
        groupsMap.set(meta.key, {
          meta,
          portrait: [],
          landscape: []
        });
      }
      const bucket = photo.orientation === "portrait" ? "portrait" : "landscape";
      groupsMap.get(meta.key)[bucket].push(photo);
    });

    const groups = Array.from(groupsMap.values()).sort((a, b) => a.meta.order - b.meta.order);
    const slides = [];

    groups.forEach((group) => {
      const totalInQuestion = group.portrait.length + group.landscape.length;
      const questionChunks = [];

      // Primero las verticales juntas (en lotes de 2, 3, 4 o 1), luego las horizontales juntas
      [
        { orientation: "portrait", items: group.portrait },
        { orientation: "landscape", items: group.landscape }
      ].forEach(({ orientation, items }) => {
        if (!items.length) return;
        const chunkSizes = computeBalancedChunks(items.length);
        let cursor = 0;
        chunkSizes.forEach((size) => {
          const slice = items.slice(cursor, cursor + size);
          cursor += size;
          questionChunks.push({ orientation, photos: slice });
        });
      });

      questionChunks.forEach((chunk, idx) => {
        slides.push({
          challengeKey: group.meta.key,
          challengeText: group.meta.text,
          category: group.meta.category,
          orientation: chunk.orientation,
          partIndex: idx + 1,
          partTotal: questionChunks.length,
          totalInQuestion: totalInQuestion,
          photos: chunk.photos
        });
      });
    });

    return slides;
  }

  function getPhotoCacheKey(photo) {
    return (photo && (photo.id || photo.fileId || photo.imageUrl)) || "";
  }

  function probeImageOrientation(photo) {
    const key = getPhotoCacheKey(photo);
    if (photo.orientation === "portrait" || photo.orientation === "landscape") {
      if (key) state.orientationCache[key] = photo.orientation;
      return Promise.resolve(photo.orientation);
    }
    if (key && state.orientationCache[key]) {
      return Promise.resolve(state.orientationCache[key]);
    }

    const src = state.fallbackDataCache[photo.fileId] || photo.imageUrl;
    if (!src) return Promise.resolve("landscape");

    return new Promise((resolve) => {
      const img = new Image();
      let settled = false;
      const finish = (orient, persist) => {
        if (settled) return;
        settled = true;
        if (persist && key) state.orientationCache[key] = orient;
        resolve(orient);
      };

      const timer = setTimeout(() => finish("landscape", false), 3500);
      img.onload = () => {
        clearTimeout(timer);
        const orient = img.naturalHeight > img.naturalWidth * 1.03 ? "portrait" : "landscape";
        finish(orient, true);
      };
      img.onerror = () => {
        clearTimeout(timer);
        finish("landscape", false);
      };
      img.src = src;
    });
  }

  async function resolveOrientationsForPhotos(photos) {
    const list = photos || [];
    await Promise.all(list.map((p) => probeImageOrientation(p)));
    return list.map((p) => {
      const key = getPhotoCacheKey(p);
      return {
        ...p,
        orientation: p.orientation || state.orientationCache[key] || "landscape"
      };
    });
  }

  function revokeAllObjectUrls() {
    state.objectUrls.forEach((u) => URL.revokeObjectURL(u));
    state.objectUrls = [];
  }

  async function fetchPhotosFromDrive() {
    const baseUrl = CFG.GOOGLE_APPS_SCRIPT_URL.trim();
    const sep = baseUrl.includes("?") ? "&" : "?";
    const res = await fetch(baseUrl + sep + "action=getGallery&t=" + Date.now(), {
      method: "GET",
      redirect: "follow"
    });
    if (!res.ok) throw new Error("HTTP " + res.status);
    const data = await res.json();
    if (!data.ok) throw new Error(data.error || "No se pudo leer la galería de Google Drive");
    return data.photos || [];
  }

  async function fetchPhotosFromLocalIndexedDB() {
    revokeAllObjectUrls();
    const submissions = await STORAGE.getDemoSubmissions();
    const photos = [];

    submissions.forEach((sub) => {
      (sub.items || []).forEach((item) => {
        if (!item.blob) return;
        const url = URL.createObjectURL(item.blob);
        state.objectUrls.push(url);
        const orient =
          item.width && item.height
            ? item.height > item.width * 1.03
              ? "portrait"
              : "landscape"
            : undefined;
        photos.push({
          id: sub.id + "-" + item.photoIndex,
          nombre: sub.nombre || "Participante",
          area: sub.area || "Equisuiza",
          challengeId: item.challengeId || "",
          challengeText: item.challengeText || "",
          imageUrl: url,
          orientation: orient,
          submittedAt: sub.submittedAt
        });
      });
    });

    return photos;
  }

  /**
   * Genera una galería de ejemplo atractiva con fotos VERTICALES (9:16 / 3:4) y HORIZONTALES (4:3)
   * mezcladas en casos de 5 (3+2), 4 verticales, 3 verticales, 2 verticales y 1 vertical.
   */
  function generateDemoPhotos() {
    const palettes = [
      ["#003F36", "#087860", "#F5D027"],
      ["#001814", "#087860", "#C4F99B"],
      ["#003F36", "#049B7E", "#F0AC3C"],
      ["#087860", "#003F36", "#D4C8FC"],
      ["#001814", "#003F36", "#C4F99B"]
    ];

    function makeMockPhotoUrl(title, person, area, idx, orientation) {
      const [c1, c2, accent] = palettes[idx % palettes.length];
      const isPortrait = orientation === "portrait";
      const w = isPortrait ? 900 : 1200;
      const h = isPortrait ? 1350 : 900;
      const cx = w / 2;
      const figY = isPortrait ? 560 : 355;
      const labelY = isPortrait ? 850 : 545;
      const orientBadge = isPortrait ? "FOTO VERTICAL (CELULAR)" : "FOTO HORIZONTAL";

      const svg = `
        <svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}">
          <defs>
            <linearGradient id="g" x1="0" y1="0" x2="1" y2="1">
              <stop offset="0%" stop-color="${c1}"/>
              <stop offset="100%" stop-color="${c2}"/>
            </linearGradient>
          </defs>
          <rect width="${w}" height="${h}" fill="url(#g)"/>
          <circle cx="${w - 180}" cy="180" r="240" fill="${accent}" opacity="0.16"/>
          <circle cx="190" cy="${h - 200}" r="260" fill="#001814" opacity="0.22"/>
          <rect x="40" y="40" width="${w - 80}" height="${h - 80}" rx="22" fill="none" stroke="#F4FFEB" stroke-opacity="0.24" stroke-width="2" stroke-dasharray="10 10"/>
          <rect x="${cx - 185}" y="82" width="370" height="44" rx="22" fill="rgba(0,24,20,0.45)" stroke="${accent}" stroke-opacity="0.55"/>
          <text x="${cx}" y="111" text-anchor="middle" font-family="Segoe UI, Arial, sans-serif" font-size="18" font-weight="700" letter-spacing="2" fill="${accent}">${orientBadge}</text>
          <g transform="translate(${cx} ${figY})" fill="none" stroke="#F4FFEB" stroke-opacity="0.9">
            <circle cx="-72" cy="-35" r="48" stroke-width="4" fill="#F4FFEB" fill-opacity="0.12"/>
            <path d="M-142 105 C-142 40 -108 14 -72 14 C-36 14 -2 40 -2 105" stroke-width="4" stroke-linecap="round"/>
            <circle cx="72" cy="-25" r="46" stroke-width="4" fill="${accent}" fill-opacity="0.22"/>
            <path d="M4 105 C4 45 36 20 72 20 C108 20 140 45 140 105" stroke-width="4" stroke-linecap="round"/>
          </g>
          <text x="${cx}" y="${labelY}" text-anchor="middle" font-family="Segoe UI, Arial, sans-serif" font-size="30" font-weight="600" fill="#F4FFEB" opacity="0.94">${escapeXml(title)}</text>
          <text x="${cx}" y="${labelY + 46}" text-anchor="middle" font-family="Segoe UI, Arial, sans-serif" font-size="22" fill="${accent}" opacity="0.95">${escapeXml(person)} · ${escapeXml(area)}</text>
        </svg>
      `;
      return "data:image/svg+xml;charset=utf-8," + encodeURIComponent(svg);
    }

    const demoSpecs = [
      // Pregunta con 5 respuestas (3 verticales + 2 horizontales) -> se separan automáticamente:
      // Slide 1: 3 verticales · Slide 2: 2 horizontales (nunca se mezclan)
      { chId: "inn-4", nombre: "María Fernanda López", area: "Negocios & Marketing", orient: "portrait" },
      { chId: "inn-4", nombre: "Carlos Andrade", area: "Transformación IA", orient: "landscape" },
      { chId: "inn-4", nombre: "Daniela Paredes", area: "Talento Humano", orient: "portrait" },
      { chId: "inn-4", nombre: "Andrés Villacís", area: "Técnico & Reaseguros", orient: "portrait" },
      { chId: "inn-4", nombre: "Sofía Mendoza", area: "Operaciones", orient: "landscape" },

      // Pregunta con 4 fotos VERTICALES -> 4 columnas verticales completas
      { chId: "nav-1", nombre: "Jorge Zambrano", area: "Finanzas & Riesgos", orient: "portrait" },
      { chId: "nav-1", nombre: "Valeria Cedeño", area: "Legal & Cumplimiento", orient: "portrait" },
      { chId: "nav-1", nombre: "Mateo Herrera", area: "Transformación IA", orient: "portrait" },
      { chId: "nav-1", nombre: "Gabriela Ortiz", area: "Negocios & Marketing", orient: "portrait" },

      // Pregunta con 4 fotos HORIZONTALES -> cuadrícula 2x2 horizontal
      { chId: "din-2", nombre: "Esteban Molina", area: "Operaciones", orient: "landscape" },
      { chId: "din-2", nombre: "Carolina Suárez", area: "Negocios & Marketing", orient: "landscape" },
      { chId: "din-2", nombre: "Ricardo León", area: "Técnico & Reaseguros", orient: "landscape" },
      { chId: "din-2", nombre: "Natalia Bravo", area: "Finanzas & Riesgos", orient: "landscape" },

      // Pregunta con 3 fotos HORIZONTALES -> 2 arriba + 1 centrada abajo
      { chId: "din-1", nombre: "Sebastián Morales", area: "Operaciones", orient: "landscape" },
      { chId: "din-1", nombre: "Camila Vera", area: "Talento Humano", orient: "landscape" },
      { chId: "din-1", nombre: "Diego Salazar", area: "Técnico & Reaseguros", orient: "landscape" },

      // Pregunta con 2 fotos VERTICALES -> par vertical elegante
      { chId: "cer-1", nombre: "Paola Guerrero", area: "Finanzas & Riesgos", orient: "portrait" },
      { chId: "cer-1", nombre: "Luis Fernando Ríos", area: "Legal & Cumplimiento", orient: "portrait" },

      // Pregunta con 1 foto VERTICAL -> marco vertical centrado
      { chId: "nav-3", nombre: "Andrea Benítez", area: "Talento Humano", orient: "portrait" }
    ];

    return demoSpecs.map((item, idx) => {
      const ch = CHALLENGES_API.getChallengeById(item.chId);
      return {
        id: "demo-" + idx,
        nombre: item.nombre,
        area: item.area,
        challengeId: item.chId,
        challengeText: ch ? ch.text : "",
        orientation: item.orient,
        imageUrl: makeMockPhotoUrl("RODEO EQUISUIZA", item.nombre, item.area, idx, item.orient)
      };
    });
  }

  function escapeXml(str) {
    return String(str || "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  function escapeHtml(str) {
    return escapeXml(str);
  }

  async function loadFallbackPhoto(fileId, imgEl, backdropEl, fallbackEl) {
    if (!fileId || !isDriveConfigured()) {
      if (fallbackEl) fallbackEl.textContent = "Imagen no disponible";
      return;
    }

    if (state.fallbackDataCache[fileId]) {
      imgEl.src = state.fallbackDataCache[fileId];
      if (backdropEl) backdropEl.src = state.fallbackDataCache[fileId];
      if (fallbackEl) fallbackEl.remove();
      return;
    }

    try {
      const baseUrl = CFG.GOOGLE_APPS_SCRIPT_URL.trim();
      const sep = baseUrl.includes("?") ? "&" : "?";
      const res = await fetch(baseUrl + sep + "action=getPhotoData&fileId=" + encodeURIComponent(fileId), {
        redirect: "follow"
      });
      const data = await res.json();
      if (data.ok && data.dataUrl) {
        state.fallbackDataCache[fileId] = data.dataUrl;
        imgEl.src = data.dataUrl;
        if (backdropEl) backdropEl.src = data.dataUrl;
        if (fallbackEl) fallbackEl.remove();
      } else if (fallbackEl) {
        fallbackEl.textContent = "No se pudo cargar esta foto";
      }
    } catch (_) {
      if (fallbackEl) fallbackEl.textContent = "Sin conexión con Drive";
    }
  }

  /**
   * Aplica el encuadre seguro por tarjeta (solo usa fondo difuminado si una foto
   * es ultra-alta o panorámica extrema respecto a su recuadro).
   */
  function syncSmartOrientationLayout(tilesInfo) {
    requestAnimationFrame(() => {
      tilesInfo.forEach(({ tile, img, photo }) => {
        if (!img.naturalWidth || !img.naturalHeight) return;

        // Registrar orientación real si antes no estaba en caché (ej. tras cargar fallback Drive)
        const key = getPhotoCacheKey(photo);
        if (key) {
          state.orientationCache[key] =
            img.naturalHeight > img.naturalWidth * 1.03 ? "portrait" : "landscape";
        }

        const rect = tile.getBoundingClientRect();
        if (!rect.width || !rect.height) return;

        const imgRatio = img.naturalWidth / img.naturalHeight;
        const tileRatio = rect.width / rect.height;
        const mismatch = Math.max(imgRatio / tileRatio, tileRatio / imgRatio);

        tile.classList.toggle("fit-contain", mismatch > 1.32);
      });
    });
  }

  function renderCurrentSlide() {
    if (!state.slides.length) {
      els.questionBanner.hidden = true;
      els.stage.hidden = true;
      els.emptyState.hidden = false;
      els.categoryPill.hidden = true;
      els.counterPill.textContent = "Slide 0 / 0";
      els.timerBarFill.style.transition = "none";
      els.timerBarFill.style.width = "0%";
      showControlsTemporarily(true);
      return;
    }

    if (state.currentIndex >= state.slides.length) state.currentIndex = 0;
    if (state.currentIndex < 0) state.currentIndex = state.slides.length - 1;

    const slide = state.slides[state.currentIndex];
    const count = slide.photos.length;

    els.emptyState.hidden = true;
    els.questionBanner.hidden = false;
    els.stage.hidden = false;

    // Header meta
    els.categoryPill.hidden = false;
    els.categoryPill.textContent = slide.category.label;
    els.categoryPill.style.background = slide.category.badgeBg;
    els.categoryPill.style.color = slide.category.badgeText;

    els.counterPill.textContent = `Slide ${state.currentIndex + 1} / ${state.slides.length}`;

    // Question header
    els.questionKicker.textContent = `RETO · ${slide.category.label.toUpperCase()} (${slide.totalInQuestion} ${
      slide.totalInQuestion === 1 ? "foto" : "fotos"
    })`;
    if (slide.partTotal > 1) {
      els.questionPartBadge.hidden = false;
      els.questionPartBadge.textContent = `Parte ${slide.partIndex} de ${slide.partTotal}`;
    } else {
      els.questionPartBadge.hidden = true;
    }
    els.questionTitle.textContent = slide.challengeText;

    // Layout dedicado según cantidad (1, 2, 3 o 4) y orientación pura (portrait o landscape)
    const stageOrientClass = slide.orientation === "portrait" ? "is-portrait-stage" : "is-landscape-stage";
    els.stage.className = `slide-stage layout-${Math.min(4, Math.max(1, count))} ${stageOrientClass}`;
    els.stage.innerHTML = "";

    const tilesInfo = [];

    slide.photos.forEach((photo) => {
      const tile = document.createElement("article");
      tile.className = "photo-tile";

      const backdrop = document.createElement("img");
      backdrop.className = "photo-backdrop";
      backdrop.alt = "";
      backdrop.setAttribute("aria-hidden", "true");
      backdrop.decoding = "async";

      const img = document.createElement("img");
      img.className = "photo-main";
      img.alt = `${photo.nombre} — ${slide.challengeText}`;
      img.decoding = "async";

      tilesInfo.push({ tile, img, photo });

      img.addEventListener("load", () => {
        syncSmartOrientationLayout(tilesInfo);
      });

      let fallbackTried = false;
      img.addEventListener("error", () => {
        if (fallbackTried) return;
        fallbackTried = true;
        const loader = document.createElement("div");
        loader.className = "photo-loading-fallback";
        loader.textContent = "Cargando foto...";
        tile.appendChild(loader);
        loadFallbackPhoto(photo.fileId, img, backdrop, loader);
      });

      const initialSrc = state.fallbackDataCache[photo.fileId] || photo.imageUrl;
      backdrop.src = initialSrc;
      img.src = initialSrc;

      const caption = document.createElement("div");
      caption.className = "photo-caption";
      caption.innerHTML = `
        <span class="photo-person">${escapeHtml(photo.nombre)}</span>
        <span class="photo-area-tag">${escapeHtml(photo.area)}</span>
      `;

      tile.appendChild(backdrop);
      tile.appendChild(img);
      tile.appendChild(caption);
      els.stage.appendChild(tile);

      if (img.complete && img.naturalWidth) {
        syncSmartOrientationLayout(tilesInfo);
      }
    });

    state.currentTilesInfo = { tilesInfo };

    restartSlideTimer();
    preloadNextSlideImages();
  }

  function preloadNextSlideImages() {
    if (state.slides.length <= 1) return;
    const nextIdx = (state.currentIndex + 1) % state.slides.length;
    const next = state.slides[nextIdx];
    if (!next || !Array.isArray(next.photos)) return;
    next.photos.forEach((photo) => {
      const src = state.fallbackDataCache[photo.fileId] || photo.imageUrl;
      if (src) {
        const pre = new Image();
        pre.src = src;
      }
    });
  }

  function restartSlideTimer() {
    clearTimeout(state.slideTimer);
    els.timerBarFill.style.transition = "none";
    els.timerBarFill.style.width = "0%";

    if (!state.isPlaying || state.slides.length <= 1) {
      return;
    }

    // Forzar reflow para reiniciar animación fluida de la barra de progreso
    void els.timerBarFill.offsetWidth;
    els.timerBarFill.style.transition = `width ${state.intervalMs}ms linear`;
    els.timerBarFill.style.width = "100%";

    state.slideTimer = setTimeout(() => {
      nextSlide();
    }, state.intervalMs);
  }

  function nextSlide() {
    if (!state.slides.length) return;
    state.currentIndex = (state.currentIndex + 1) % state.slides.length;
    renderCurrentSlide();
  }

  function prevSlide() {
    if (!state.slides.length) return;
    state.currentIndex = (state.currentIndex - 1 + state.slides.length) % state.slides.length;
    renderCurrentSlide();
  }

  function togglePlayPause() {
    state.isPlaying = !state.isPlaying;
    els.btnPlayPause.textContent = state.isPlaying ? "⏸ Pausar" : "▶ Reanudar";
    if (state.isPlaying) {
      restartSlideTimer();
      showControlsTemporarily(false);
    } else {
      clearTimeout(state.slideTimer);
      els.timerBarFill.style.transition = "none";
      showControlsTemporarily(true);
    }
  }

  function showControlsTemporarily(keepVisible) {
    els.shell.classList.remove("controls-hidden");
    clearTimeout(state.idleTimer);
    if (!keepVisible && state.isPlaying && state.slides.length > 0) {
      state.idleTimer = setTimeout(() => {
        els.shell.classList.add("controls-hidden");
      }, IDLE_HIDE_CONTROLS_MS);
    }
  }

  function flashNewPhotosBadge(addedCount, sourceLabel, totalCount) {
    const baseText = `${sourceLabel} · ${totalCount} ${totalCount === 1 ? "foto" : "fotos"}`;
    clearTimeout(state.liveFlashTimer);

    if (addedCount > 0 && els.liveStatusPill) {
      els.liveStatusPill.classList.add("is-updated");
      els.liveStatusText.textContent = `+${addedCount} ${addedCount === 1 ? "nueva" : "nuevas"} · ${baseText}`;
      state.liveFlashTimer = setTimeout(() => {
        els.liveStatusPill.classList.remove("is-updated");
        els.liveStatusText.textContent = baseText;
      }, 4000);
    } else {
      if (els.liveStatusPill) els.liveStatusPill.classList.remove("is-updated");
      els.liveStatusText.textContent = baseText;
    }
  }

  function scheduleNextRefresh() {
    clearTimeout(state.refreshTimer);
    state.refreshTimer = setTimeout(async () => {
      if (!state.isDemoMode) {
        await refreshGallery(true);
      }
      scheduleNextRefresh();
    }, AUTO_REFRESH_MS);
  }

  async function refreshGallery(silent) {
    if (state.isDemoMode) {
      const demoPhotos = generateDemoPhotos();
      applyPhotos(demoPhotos, "Modo demostración", true);
      return;
    }

    if (state.isRefreshing) return;
    state.isRefreshing = true;

    if (!silent) {
      els.liveStatusText.textContent = "Sincronizando...";
    }

    try {
      let photos = [];
      let sourceLabel = "";

      if (isDriveConfigured()) {
        photos = await fetchPhotosFromDrive();
        sourceLabel = "Drive en vivo";
      } else {
        photos = await fetchPhotosFromLocalIndexedDB();
        sourceLabel = "Prueba local";
      }

      photos = await resolveOrientationsForPhotos(photos);
      applyPhotos(photos, sourceLabel, !silent);
    } catch (err) {
      console.error("Error cargando galería:", err);
      els.liveStatusText.textContent = state.slides.length
        ? `Reintentando conexión... · ${state.totalPhotos} ${state.totalPhotos === 1 ? "foto" : "fotos"}`
        : "Reintentando conexión...";
      if (!state.slides.length) {
        els.emptyDesc.textContent =
          "No se pudo conectar con Google Drive todavía (" +
          (err.message || "verifica config.js") +
          "). Reintentará automáticamente en unos segundos.";
        renderCurrentSlide();
      }
    } finally {
      state.isRefreshing = false;
    }
  }

  function applyPhotos(photos, sourceLabel, forceRender) {
    const prevSlide = state.slides[state.currentIndex];
    const prevKey = prevSlide ? prevSlide.challengeKey + "-" + prevSlide.partIndex : "";
    const prevCurrentPhotoIds = prevSlide
      ? prevSlide.photos.map((p) => p.id || p.fileId || p.imageUrl).join("|")
      : "";
    const prevSlidesCount = state.slides.length;
    const prevTotalPhotos = state.totalPhotos;

    const newSlides = buildSlidesFromPhotos(photos);
    const hadNoSlides = prevSlidesCount === 0;
    const addedCount = !hadNoSlides && photos.length > prevTotalPhotos ? photos.length - prevTotalPhotos : 0;

    state.totalPhotos = photos.length;
    state.slides = newSlides;

    flashNewPhotosBadge(addedCount, sourceLabel, photos.length);

    if (prevKey && newSlides.length) {
      const matchIdx = newSlides.findIndex((s) => s.challengeKey + "-" + s.partIndex === prevKey);
      state.currentIndex = matchIdx >= 0 ? matchIdx : Math.min(state.currentIndex, newSlides.length - 1);
    } else {
      state.currentIndex = 0;
    }

    const updatedCurrentSlide = newSlides[state.currentIndex];
    const nextCurrentPhotoIds = updatedCurrentSlide
      ? updatedCurrentSlide.photos.map((p) => p.id || p.fileId || p.imageUrl).join("|")
      : "";
    const currentSlideChanged = prevCurrentPhotoIds !== nextCurrentPhotoIds;

    if (forceRender || hadNoSlides || state.isDemoMode || newSlides.length === 0 || currentSlideChanged) {
      renderCurrentSlide();
    } else {
      // Actualiza contador sin interrumpir el slide que están viendo en pantalla
      els.counterPill.textContent = `Slide ${state.currentIndex + 1} / ${state.slides.length}`;
      // Si antes solo había 1 slide (sin temporizador) y ahora llegaron más, arranca la rotación automática
      if (prevSlidesCount <= 1 && newSlides.length > 1 && state.isPlaying) {
        restartSlideTimer();
      }
      preloadNextSlideImages();
    }
  }

  function toggleDemoMode(forceOn) {
    state.isDemoMode = typeof forceOn === "boolean" ? forceOn : !state.isDemoMode;
    els.btnToggleDemo.classList.toggle("is-active", state.isDemoMode);
    els.btnToggleDemo.textContent = state.isDemoMode ? "★ Salir de Demo" : "★ Demo";
    state.currentIndex = 0;
    refreshGallery(false);
  }

  function toggleFullscreen() {
    if (!document.fullscreenElement) {
      document.documentElement.requestFullscreen().catch(() => {});
    } else {
      document.exitFullscreen().catch(() => {});
    }
  }

  function bindEvents() {
    els.btnNext.addEventListener("click", () => {
      nextSlide();
      showControlsTemporarily(false);
    });
    els.btnPrev.addEventListener("click", () => {
      prevSlide();
      showControlsTemporarily(false);
    });
    els.btnPlayPause.addEventListener("click", togglePlayPause);

    els.selectInterval.addEventListener("change", () => {
      state.intervalMs = Number(els.selectInterval.value) || 8000;
      restartSlideTimer();
    });

    els.btnRefresh.addEventListener("click", () => {
      if (state.isDemoMode) toggleDemoMode(false);
      else refreshGallery(false);
    });

    els.btnEmptyRefresh.addEventListener("click", () => refreshGallery(false));
    els.btnEmptyDemo.addEventListener("click", () => toggleDemoMode(true));
    els.btnToggleDemo.addEventListener("click", () => toggleDemoMode());
    els.btnFullscreen.addEventListener("click", toggleFullscreen);

    document.addEventListener("fullscreenchange", () => {
      els.btnFullscreen.textContent = document.fullscreenElement ? "✕ Salir pantalla completa" : "⛶ Pantalla completa";
      if (state.currentTilesInfo) {
        syncSmartOrientationLayout(state.currentTilesInfo.tilesInfo);
      }
    });

    window.addEventListener("resize", () => {
      if (state.currentTilesInfo) {
        syncSmartOrientationLayout(state.currentTilesInfo.tilesInfo);
      }
    });

    document.addEventListener("mousemove", () => showControlsTemporarily(false));
    document.addEventListener("touchstart", () => showControlsTemporarily(false), { passive: true });

    document.addEventListener("keydown", (ev) => {
      if (ev.key === "ArrowRight" || ev.key === "PageDown") {
        ev.preventDefault();
        nextSlide();
      } else if (ev.key === "ArrowLeft" || ev.key === "PageUp") {
        ev.preventDefault();
        prevSlide();
      } else if (ev.key === " " || ev.code === "Space") {
        ev.preventDefault();
        togglePlayPause();
      } else if (ev.key === "f" || ev.key === "F") {
        toggleFullscreen();
      } else if (ev.key === "r" || ev.key === "R") {
        refreshGallery(false);
      }
    });
  }

  async function startProjection() {
    const params = new URLSearchParams(window.location.search);
    if (params.get("demo") === "1") {
      toggleDemoMode(true);
    } else {
      await refreshGallery(false);
    }

    scheduleNextRefresh();

    document.addEventListener("visibilitychange", () => {
      if (!document.hidden && !state.isDemoMode) {
        refreshGallery(true);
      }
    });

    showControlsTemporarily(false);
  }

  async function init() {
    bindEvents();

    const requiredPin = String((CFG && CFG.PROJECTION_PIN) || "").trim();
    const sessionKey = "equisuiza_proj_auth_v1";
    if (requiredPin && sessionStorage.getItem(sessionKey) !== requiredPin) {
      els.pinGate.hidden = false;
      els.pinInput.focus();
      els.pinForm.addEventListener("submit", (ev) => {
        ev.preventDefault();
        if (els.pinInput.value.trim() === requiredPin) {
          sessionStorage.setItem(sessionKey, requiredPin);
          els.pinError.hidden = true;
          els.pinGate.hidden = true;
          startProjection();
        } else {
          els.pinError.hidden = false;
          els.pinInput.select();
        }
      });
      return;
    }

    await startProjection();
  }

  init();
})();
