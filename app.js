/**
 * Controlador principal — Plataforma Retos de Navidad Seguros Equisuiza
 */
(function () {
  const CFG = window.EQUISUIZA_CONFIG;
  const CHALLENGES_API = window.EQUISUIZA_CHALLENGES;
  const STORAGE = window.EQUISUIZA_STORAGE;

  let appState = null;
  let draftPhotos = {}; // { [slotIndex]: { blob, fileName, width, height, sizeBytes, challengeId } }
  let slotErrors = {};  // { [slotIndex]: { title, message } }
  let previewUrls = {}; // { [slotIndex]: objectUrl }
  let toastTimer = null;
  let saveFlashTimer = null;

  const ALLOWED_IMAGE_MIMES = new Set([
    "image/jpeg",
    "image/jpg",
    "image/png",
    "image/webp",
    "image/heic",
    "image/heif",
    "image/gif",
    "image/bmp",
    "image/avif"
  ]);
  const ALLOWED_IMAGE_EXT_RE = /\.(jpe?g|png|webp|heic|heif|gif|bmp|avif)$/i;
  const BLOCKED_FILE_EXT_RE = /\.(svg|svgz|pdf|docx?|xlsx?|pptx?|csv|txt|zip|rar|7z|mp4|mov|avi|mkv|webm|mp3|wav|m4a|exe|msi|apk|html?|js|json|xml|psd|tiff?)$/i;
  const GALLERY_ACCEPT_ATTR =
    "image/jpeg,image/png,image/webp,image/heic,image/heif,image/gif,image/bmp,image/avif,.jpg,.jpeg,.png,.webp,.heic,.heif,.gif,.bmp,.avif";

  // Referencias DOM
  const els = {
    form: document.getElementById("challenge-form"),
    inputNombre: document.getElementById("input-nombre"),
    inputArea: document.getElementById("input-area"),
    errorNombre: document.getElementById("error-nombre"),
    errorArea: document.getElementById("error-area"),
    challengesContainer: document.getElementById("challenges-container"),
    autosavePill: document.getElementById("autosave-pill"),
    autosaveText: document.getElementById("autosave-text"),
    headerProgressPill: document.getElementById("header-progress-pill"),
    progressCounter: document.getElementById("progress-counter"),
    progressBarTrack: document.getElementById("progress-bar-track"),
    progressBarFill: document.getElementById("progress-bar-fill"),
    chipDatos: document.getElementById("chip-datos"),
    formGlobalError: document.getElementById("form-global-error"),
    btnSubmit: document.getElementById("btn-submit"),
    successScreen: document.getElementById("success-screen"),
    successSubtitle: document.getElementById("success-subtitle"),
    successMeta: document.getElementById("success-meta"),
    successGallery: document.getElementById("success-gallery"),
    btnNewParticipant: document.getElementById("btn-new-participant"),
    uploadOverlay: document.getElementById("upload-overlay"),
    uploadStatusTitle: document.getElementById("upload-status-title"),
    uploadStatusDesc: document.getElementById("upload-status-desc"),
    uploadProgressBar: document.getElementById("upload-progress-bar"),
    lightboxModal: document.getElementById("lightbox-modal"),
    lightboxImg: document.getElementById("lightbox-img"),
    lightboxCaption: document.getElementById("lightbox-caption"),
    lightboxClose: document.getElementById("lightbox-close"),
    demoBanner: document.getElementById("demo-banner"),
    btnOpenAdmin: document.getElementById("btn-open-admin"),
    btnFooterAdmin: document.getElementById("btn-footer-admin"),
    adminModal: document.getElementById("admin-modal"),
    adminClose: document.getElementById("admin-close"),
    adminSubmissionsList: document.getElementById("admin-submissions-list"),
    toast: document.getElementById("toast")
  };

  function isDriveConfigured() {
    return Boolean(CFG.GOOGLE_APPS_SCRIPT_URL && CFG.GOOGLE_APPS_SCRIPT_URL.trim().startsWith("http"));
  }

  function formatBytes(bytes) {
    if (!bytes || bytes < 1024) return (bytes || 0) + " B";
    if (bytes < 1024 * 1024) return Math.round(bytes / 1024) + " KB";
    return (bytes / (1024 * 1024)).toFixed(2) + " MB";
  }

  function sanitizeFilenamePart(str) {
    return String(str || "sin-dato")
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .replace(/[^a-zA-Z0-9]+/g, "_")
      .replace(/^_+|_+$/g, "")
      .slice(0, 32) || "participante";
  }

  function showToast(message, variant) {
    const isError = variant === "error";
    els.toast.classList.toggle("is-error", isError);
    els.toast.textContent = (isError ? "⚠ " : "") + message;
    els.toast.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => {
      els.toast.hidden = true;
    }, isError ? 5200 : 3200);
  }

  function createValidationError(title, message) {
    const err = new Error(message);
    err.alertTitle = title;
    return err;
  }

  function flashAutosave(label) {
    els.autosaveText.textContent = label || "Progreso guardado";
    els.autosavePill.classList.add("is-saved");
    clearTimeout(saveFlashTimer);
    saveFlashTimer = setTimeout(() => {
      els.autosavePill.classList.remove("is-saved");
      els.autosaveText.textContent = "Guardado automático";
    }, 1800);
  }

  function populateAreasSelect() {
    els.inputArea.innerHTML = "";
    const placeholder = document.createElement("option");
    placeholder.value = "";
    placeholder.textContent = "Selecciona tu área...";
    placeholder.disabled = true;
    placeholder.selected = true;
    els.inputArea.appendChild(placeholder);

    (CFG.AREAS || []).forEach((area) => {
      const opt = document.createElement("option");
      opt.value = area;
      opt.textContent = area;
      els.inputArea.appendChild(opt);
    });
  }

  function getAssignedChallenges() {
    return appState.assignedChallengeIds.map((id) => CHALLENGES_API.getChallengeById(id)).filter(Boolean);
  }

  function revokePreviewUrl(slotIndex) {
    if (previewUrls[slotIndex]) {
      URL.revokeObjectURL(previewUrls[slotIndex]);
      delete previewUrls[slotIndex];
    }
  }

  function getPreviewUrl(slotIndex, photo) {
    if (!photo || !photo.blob) return "";
    if (!previewUrls[slotIndex]) {
      previewUrls[slotIndex] = URL.createObjectURL(photo.blob);
    }
    return previewUrls[slotIndex];
  }

  function validateFormFields(showErrors) {
    const nombre = els.inputNombre.value.trim();
    const area = els.inputArea.value.trim();

    let ok = true;

    if (!nombre || nombre.length < 3) {
      ok = false;
      if (showErrors) {
        els.inputNombre.classList.add("is-invalid");
        els.errorNombre.textContent = "Ingresa tu nombre y apellido.";
      }
    } else {
      els.inputNombre.classList.remove("is-invalid");
      els.errorNombre.textContent = "";
    }

    if (!area) {
      ok = false;
      if (showErrors) {
        els.inputArea.classList.add("is-invalid");
        els.errorArea.textContent = "Selecciona tu área.";
      }
    } else {
      els.inputArea.classList.remove("is-invalid");
      els.errorArea.textContent = "";
    }

    return ok;
  }

  function updateProgressUI() {
    const required = CFG.REQUIRED_CHALLENGES || 3;
    let photoCount = 0;

    for (let i = 0; i < required; i++) {
      const hasPhoto = Boolean(draftPhotos[i] && draftPhotos[i].blob);
      if (hasPhoto) photoCount++;
      const chip = document.getElementById("chip-reto-" + i);
      if (chip) chip.classList.toggle("is-done", hasPhoto);
    }

    const datosOk = validateFormFields(false);
    els.chipDatos.classList.toggle("is-done", datosOk);

    const pct = Math.round((photoCount / required) * 100);
    els.headerProgressPill.textContent = photoCount + " / " + required + " fotos";
    els.progressCounter.textContent = photoCount + " de " + required + " fotos listas";
    els.progressBarTrack.setAttribute("aria-valuenow", String(photoCount));
    els.progressBarFill.style.width = pct + "%";
  }

  function createIconCamera() {
    return `<svg width="16" height="16" viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <path d="M23 19C23 20.1046 22.1046 21 21 21H3C1.89543 21 1 20.1046 1 19V8C1 6.89543 1.89543 6 3 6H7L9 3H15L17 6H21C22.1046 6 23 6.89543 23 8V19Z" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/>
      <circle cx="12" cy="13" r="4" stroke="currentColor" stroke-width="1.8"/>
    </svg>`;
  }

  function createIconGallery() {
    return `<svg width="16" height="16" viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <rect x="3" y="3" width="18" height="18" rx="2" stroke="currentColor" stroke-width="1.8"/>
      <circle cx="8.5" cy="8.5" r="1.5" fill="currentColor"/>
      <path d="M21 15L16 10L5 21" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/>
    </svg>`;
  }

  function renderChallenges() {
    const challenges = getAssignedChallenges();
    els.challengesContainer.innerHTML = "";

    challenges.forEach((challenge, index) => {
      const cat = CHALLENGES_API.getCategory(challenge.category);
      const photo = draftPhotos[index];
      const slotErr = slotErrors[index];
      const errorId = `slot-error-${index}`;
      const maxMb = CFG.IMAGE_MAX_FILE_MB || 15;

      const card = document.createElement("article");
      card.className = "challenge-card" + (photo ? " has-photo" : "") + (slotErr ? " has-error" : "");
      card.dataset.slotIndex = String(index);

      const alertHtml = slotErr
        ? `
          <div id="${errorId}" class="card-alert-error" role="alert">
            <span class="card-alert-icon" aria-hidden="true">!</span>
            <div class="card-alert-body">
              <strong class="card-alert-title">${escapeHtml(slotErr.title)}</strong>
              <p class="card-alert-msg">${escapeHtml(slotErr.message)}</p>
            </div>
            <button type="button" class="card-alert-close" data-action="dismiss-error" data-slot="${index}" aria-label="Cerrar alerta">✕</button>
          </div>
        `
        : "";

      const topHtml = `
        <div class="challenge-top">
          <div class="challenge-meta-left">
            <span class="challenge-number">Reto ${index + 1}</span>
            <span class="category-badge" style="background:${cat.badgeBg};color:${cat.badgeText};">
              ${cat.label}
            </span>
          </div>
          <span class="challenge-state-badge">${photo ? "Foto lista ✓" : "Pendiente"}</span>
        </div>
        <h3 class="challenge-prompt">${challenge.text}</h3>
        ${alertHtml}
      `;

      const camInputId = `file-camera-${index}`;
      const galInputId = `file-gallery-${index}`;
      const ariaInvalidAttr = `aria-invalid="${slotErr ? "true" : "false"}"` + (slotErr ? ` aria-describedby="${errorId}"` : "");

      let bodyHtml = "";
      if (photo && photo.blob) {
        const url = getPreviewUrl(index, photo);
        bodyHtml = `
          <div class="photo-preview-wrap">
            <div class="photo-frame" data-action="lightbox" data-slot="${index}" title="Toca para ampliar">
              <img src="${url}" alt="Foto del reto ${index + 1}" />
              <span class="photo-zoom-hint">Ampliar</span>
            </div>
            <div class="photo-meta-bar">
              <span class="photo-info">${photo.width}×${photo.height} px · ${formatBytes(photo.sizeBytes)}</span>
              <div class="photo-controls">
                <label class="btn-small" for="${galInputId}">Cambiar</label>
                <button type="button" class="btn-small btn-small-danger" data-action="remove" data-slot="${index}">Quitar</button>
              </div>
            </div>
          </div>
        `;
      } else {
        bodyHtml = `
          <div class="upload-zone" data-drop-slot="${index}">
            <div class="upload-zone-icon" aria-hidden="true">${createIconCamera()}</div>
            <p class="upload-zone-text">Toma la foto ahora o súbela desde tu galería</p>
            <div class="upload-actions">
              <label class="btn-upload-camera" for="${camInputId}">
                ${createIconCamera()}
                <span>Tomar foto</span>
              </label>
              <label class="btn-upload-gallery" for="${galInputId}">
                ${createIconGallery()}
                <span>Galería</span>
              </label>
            </div>
            <p class="upload-zone-hint">Solo fotos (JPG, PNG, WEBP o HEIC) · Máximo ${maxMb} MB</p>
          </div>
        `;
      }

      const inputsHtml = `
        <input id="${camInputId}" class="sr-file-input" type="file" accept="image/*" capture="environment" data-slot="${index}" ${ariaInvalidAttr} />
        <input id="${galInputId}" class="sr-file-input" type="file" accept="${GALLERY_ACCEPT_ATTR}" data-slot="${index}" ${ariaInvalidAttr} />
      `;

      card.innerHTML = topHtml + bodyHtml + inputsHtml;

      // Eventos de archivo
      card.querySelectorAll('input[type="file"]').forEach((input) => {
        input.addEventListener("change", (ev) => {
          const file = ev.target.files && ev.target.files[0];
          if (file) handlePhotoSelected(index, challenge, file, card);
          ev.target.value = "";
        });
      });

      // Drag & drop (útil en computadora)
      card.addEventListener("dragover", (ev) => {
        ev.preventDefault();
        card.classList.add("is-dragover");
      });
      card.addEventListener("dragleave", () => {
        card.classList.remove("is-dragover");
      });
      card.addEventListener("drop", (ev) => {
        ev.preventDefault();
        card.classList.remove("is-dragover");
        const file = ev.dataTransfer && ev.dataTransfer.files && ev.dataTransfer.files[0];
        if (file) handlePhotoSelected(index, challenge, file, card);
      });

      // Cerrar alerta de error
      const dismissBtn = card.querySelector('[data-action="dismiss-error"]');
      if (dismissBtn) {
        dismissBtn.addEventListener("click", () => {
          delete slotErrors[index];
          renderChallenges();
        });
      }

      // Click para ampliar o quitar
      const frame = card.querySelector('[data-action="lightbox"]');
      if (frame) {
        frame.addEventListener("click", () => {
          openLightbox(getPreviewUrl(index, photo), `Reto ${index + 1}: ${challenge.text}`);
        });
      }

      const removeBtn = card.querySelector('[data-action="remove"]');
      if (removeBtn) {
        removeBtn.addEventListener("click", async () => {
          revokePreviewUrl(index);
          delete draftPhotos[index];
          delete slotErrors[index];
          await STORAGE.deleteDraftPhoto(index);
          renderChallenges();
          updateProgressUI();
          flashAutosave("Foto eliminada");
        });
      }

      els.challengesContainer.appendChild(card);
    });
  }

  /**
   * FAIL-FAST Paso 1 (síncrono, 0 ms): rechaza archivos vacíos, formatos no permitidos
   * (PDF, videos, Word, SVG, etc.) y archivos demasiado pesados antes de leer bytes o mostrar spinner.
   */
  function validateImageFileSync(file) {
    if (!file) {
      throw createValidationError(
        "Archivo no válido",
        "No se pudo leer el archivo seleccionado. Intenta nuevamente."
      );
    }

    if (typeof file.size === "number" && file.size <= 0) {
      throw createValidationError(
        "Archivo no válido",
        "El archivo está vacío o dañado. Selecciona una fotografía válida."
      );
    }

    const mime = String(file.type || "").trim().toLowerCase();
    const name = String(file.name || "").trim();

    if (name && BLOCKED_FILE_EXT_RE.test(name)) {
      throw createValidationError(
        "Archivo no válido",
        "Solo se permiten fotografías (JPG, PNG, WEBP o HEIC). No se admiten documentos, videos ni archivos SVG."
      );
    }

    if (mime) {
      if (!ALLOWED_IMAGE_MIMES.has(mime)) {
        throw createValidationError(
          "Archivo no válido",
          "Solo se permiten fotografías (JPG, PNG, WEBP o HEIC). El archivo seleccionado no es una imagen permitida."
        );
      }
    } else if (!ALLOWED_IMAGE_EXT_RE.test(name)) {
      throw createValidationError(
        "Archivo no válido",
        "Solo se permiten fotografías (JPG, PNG, WEBP o HEIC). El archivo seleccionado no es una imagen válida."
      );
    }

    const maxMb = CFG.IMAGE_MAX_FILE_MB || 15;
    const maxBytes = maxMb * 1024 * 1024;
    if (file.size > maxBytes) {
      throw createValidationError(
        "Archivo demasiado pesado",
        `Este archivo pesa ${formatBytes(file.size)} y el límite máximo es ${maxMb} MB. Elige una foto más liviana o tómala directamente con la cámara.`
      );
    }
  }

  /**
   * FAIL-FAST Paso 2 (lectura mínima de 16 bytes): verifica la firma binaria real (magic bytes)
   * para bloquear archivos renombrados (ej. un PDF o texto renombrado a .jpg) sin intentar decodificarlos.
   */
  async function verifyImageMagicBytes(file) {
    if (typeof file.slice !== "function") return;
    let buf;
    try {
      buf = await file.slice(0, 16).arrayBuffer();
    } catch (_) {
      throw createValidationError(
        "Archivo no válido",
        "No se pudo leer el archivo. Verifica que sea una fotografía válida."
      );
    }

    const b = new Uint8Array(buf);
    if (b.length < 4) {
      throw createValidationError(
        "Archivo no válido",
        "El archivo está incompleto o dañado. Selecciona una fotografía válida."
      );
    }

    const isJpeg = b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff;
    const isPng =
      b.length >= 8 &&
      b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47 &&
      b[4] === 0x0d && b[5] === 0x0a && b[6] === 0x1a && b[7] === 0x0a;
    const isGif = b[0] === 0x47 && b[1] === 0x49 && b[2] === 0x46 && b[3] === 0x38;
    const isBmp = b[0] === 0x42 && b[1] === 0x4d;
    const isWebp =
      b.length >= 12 &&
      b[0] === 0x52 && b[1] === 0x49 && b[2] === 0x46 && b[3] === 0x46 &&
      b[8] === 0x57 && b[9] === 0x45 && b[10] === 0x42 && b[11] === 0x50;

    let isIsoImage = false;
    if (b.length >= 12 && b[4] === 0x66 && b[5] === 0x74 && b[6] === 0x79 && b[7] === 0x70) {
      const brand = String.fromCharCode(b[8], b[9], b[10], b[11]).toLowerCase();
      const allowedBrands = new Set([
        "heic", "heix", "hevc", "hevx", "heim", "heis", "hevm", "hevs", "mif1", "msf1", "avif", "avis"
      ]);
      isIsoImage = allowedBrands.has(brand);
    }

    if (!isJpeg && !isPng && !isGif && !isBmp && !isWebp && !isIsoImage) {
      throw createValidationError(
        "Archivo no válido",
        "El contenido del archivo no corresponde a una imagen real (puede estar dañado o no ser una foto)."
      );
    }
  }

  function withTimeout(promise, ms, timeoutError) {
    let timer;
    return Promise.race([
      promise.finally(() => clearTimeout(timer)),
      new Promise((_, reject) => {
        timer = setTimeout(() => reject(timeoutError), ms);
      })
    ]);
  }

  /**
   * Procesa la foto del celular manteniendo alta calidad (hasta 2048px, JPEG 88%)
   * para proyección en pantalla gigante, corrigiendo orientación EXIF y protegiendo la memoria.
   */
  async function processPhonePhoto(file) {
    const maxDim = CFG.IMAGE_MAX_DIMENSION || 2048;
    const quality = CFG.IMAGE_JPEG_QUALITY || 0.88;
    const maxMP = CFG.IMAGE_MAX_MEGAPIXELS || 50;
    const decodeTimeoutMs = CFG.IMAGE_DECODE_TIMEOUT_MS || 10000;

    let sourceImage = null;
    let srcWidth = 0;
    let srcHeight = 0;
    let shouldCloseBitmap = false;

    const timeoutErr = createValidationError(
      "Archivo demasiado pesado o dañado",
      "La imagen tardó demasiado en procesarse. Prueba con otra foto más liviana en formato JPG o PNG."
    );

    try {
      if (typeof window.createImageBitmap === "function") {
        sourceImage = await withTimeout(
          window.createImageBitmap(file, { imageOrientation: "from-image" }),
          decodeTimeoutMs,
          timeoutErr
        );
        srcWidth = sourceImage.width;
        srcHeight = sourceImage.height;
        shouldCloseBitmap = true;
      } else {
        throw new Error("fallback");
      }
    } catch (err) {
      if (err && err.alertTitle) throw err;
      sourceImage = await withTimeout(loadHtmlImage(file), decodeTimeoutMs, timeoutErr);
      srcWidth = sourceImage.naturalWidth || sourceImage.width;
      srcHeight = sourceImage.naturalHeight || sourceImage.height;
    }

    if (!srcWidth || !srcHeight) {
      if (shouldCloseBitmap && typeof sourceImage.close === "function") sourceImage.close();
      throw createValidationError(
        "Archivo no válido",
        "No se pudo leer la imagen. Verifica que sea una fotografía válida."
      );
    }

    // Guardia contra imágenes con resolución descomunal (evita colapsar la memoria del navegador)
    if (srcWidth * srcHeight > maxMP * 1000000 || Math.max(srcWidth, srcHeight) > 12000) {
      if (shouldCloseBitmap && typeof sourceImage.close === "function") sourceImage.close();
      throw createValidationError(
        "Archivo demasiado pesado",
        `La resolución de esta imagen (${srcWidth}×${srcHeight} px) es demasiado grande para procesarla de forma segura. Usa una fotografía estándar.`
      );
    }

    let targetW = srcWidth;
    let targetH = srcHeight;
    if (srcWidth > maxDim || srcHeight > maxDim) {
      const ratio = Math.min(maxDim / srcWidth, maxDim / srcHeight);
      targetW = Math.round(srcWidth * ratio);
      targetH = Math.round(srcHeight * ratio);
    }

    const canvas = document.createElement("canvas");
    canvas.width = targetW;
    canvas.height = targetH;
    const ctx = canvas.getContext("2d");
    if (!ctx) {
      if (shouldCloseBitmap && typeof sourceImage.close === "function") sourceImage.close();
      throw createValidationError(
        "No se pudo procesar la foto",
        "Tu navegador no pudo preparar la imagen. Intenta nuevamente."
      );
    }

    ctx.fillStyle = "#FFFFFF";
    ctx.fillRect(0, 0, targetW, targetH);
    ctx.drawImage(sourceImage, 0, 0, targetW, targetH);

    if (shouldCloseBitmap && typeof sourceImage.close === "function") {
      sourceImage.close();
    }

    const blob = await new Promise((resolve, reject) => {
      canvas.toBlob(
        (b) =>
          b
            ? resolve(b)
            : reject(
                createValidationError(
                  "Archivo no válido",
                  "No se pudo procesar la fotografía. Intenta con otra imagen JPG o PNG."
                )
              ),
        "image/jpeg",
        quality
      );
    });

    // Liberar memoria de canvas explícitamente en móviles
    canvas.width = 0;
    canvas.height = 0;

    return {
      blob,
      width: targetW,
      height: targetH,
      sizeBytes: blob.size,
      mimeType: "image/jpeg"
    };
  }

  function loadHtmlImage(file) {
    return new Promise((resolve, reject) => {
      const url = URL.createObjectURL(file);
      const img = new Image();
      img.onload = () => {
        URL.revokeObjectURL(url);
        resolve(img);
      };
      img.onerror = () => {
        URL.revokeObjectURL(url);
        reject(
          createValidationError(
            "Archivo no válido",
            "No se pudo leer la imagen. Si es formato HEIC o está dañada, intenta tomarla con la cámara o usar JPG/PNG."
          )
        );
      };
      img.src = url;
    });
  }

  function reportSlotError(slotIndex, err) {
    const title = (err && err.alertTitle) || "Archivo no válido";
    const message =
      (err && err.message) || "No se pudo cargar el archivo. Selecciona una foto válida (JPG, PNG, WEBP o HEIC).";

    slotErrors[slotIndex] = { title, message };
    renderChallenges();

    const updatedCard = els.challengesContainer.querySelector(`[data-slot-index="${slotIndex}"]`);
    if (updatedCard) {
      updatedCard.scrollIntoView({ behavior: "smooth", block: "nearest" });
    }
    showToast(`${title}: ${message}`, "error");
  }

  async function handlePhotoSelected(slotIndex, challenge, file, cardEl) {
    // 1. FAIL-FAST antes de tocar la UI o mostrar spinner (rechazo instantáneo)
    try {
      validateImageFileSync(file);
      await verifyImageMagicBytes(file);
    } catch (err) {
      console.warn("Archivo rechazado (fail-fast):", err);
      reportSlotError(slotIndex, err);
      return;
    }

    // 2. Solo si pasa los controles fail-fast, limpiamos errores previos y procesamos la foto
    delete slotErrors[slotIndex];
    const existingAlert = cardEl.querySelector(".card-alert-error");
    if (existingAlert) existingAlert.remove();
    cardEl.classList.remove("has-error", "needs-attention");

    const uploadZone = cardEl.querySelector(".upload-zone") || cardEl.querySelector(".photo-preview-wrap");
    if (uploadZone) {
      uploadZone.innerHTML = `<div class="card-processing"><span class="spinner spinner-sm"></span><span>Optimizando foto en calidad HD...</span></div>`;
    }

    try {
      const processed = await processPhonePhoto(file);
      const photoRecord = {
        challengeId: challenge.id,
        blob: processed.blob,
        width: processed.width,
        height: processed.height,
        sizeBytes: processed.sizeBytes,
        mimeType: processed.mimeType,
        originalName: file.name || `reto_${slotIndex + 1}.jpg`
      };

      revokePreviewUrl(slotIndex);
      draftPhotos[slotIndex] = photoRecord;
      delete slotErrors[slotIndex];
      await STORAGE.saveDraftPhoto(slotIndex, photoRecord);

      els.formGlobalError.hidden = true;
      renderChallenges();
      updateProgressUI();
      flashAutosave(`Foto ${slotIndex + 1} guardada`);
      showToast(`Foto del Reto ${slotIndex + 1} guardada automáticamente`);
    } catch (err) {
      console.error(err);
      reportSlotError(slotIndex, err);
    }
  }

  function blobToBase64(blob) {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onloadend = () => {
        const result = String(reader.result || "");
        const commaIdx = result.indexOf(",");
        resolve(commaIdx >= 0 ? result.slice(commaIdx + 1) : result);
      };
      reader.onerror = () => reject(new Error("No se pudo convertir la foto para el envío."));
      reader.readAsDataURL(blob);
    });
  }

  async function postToAppsScript(payload, retries = 1) {
    const url = CFG.GOOGLE_APPS_SCRIPT_URL.trim();
    try {
      const res = await fetch(url, {
        method: "POST",
        headers: {
          "Content-Type": "text/plain;charset=utf-8"
        },
        body: JSON.stringify(payload),
        redirect: "follow"
      });
      if (!res.ok) {
        throw new Error("El servidor de Google Drive devolvió estado " + res.status);
      }
      const text = await res.text();
      let data = {};
      try {
        data = JSON.parse(text);
      } catch (_) {
        throw new Error("Respuesta inesperada del script de Google Drive. Verifica los permisos de publicación.");
      }
      if (!data.ok) {
        throw new Error(data.error || "Error al guardar en Google Drive.");
      }
      return data;
    } catch (err) {
      if (retries > 0) {
        await new Promise((r) => setTimeout(r, 900));
        return postToAppsScript(payload, retries - 1);
      }
      throw err;
    }
  }

  function setUploadModal(visible, title, desc, percent) {
    els.uploadOverlay.hidden = !visible;
    if (title) els.uploadStatusTitle.textContent = title;
    if (desc) els.uploadStatusDesc.textContent = desc;
    if (typeof percent === "number") {
      els.uploadProgressBar.style.width = Math.max(5, Math.min(100, percent)) + "%";
    }
  }

  function buildPhotoFilename(area, nombre, index, challengeId) {
    const safeArea = sanitizeFilenamePart(area);
    const safeName = sanitizeFilenamePart(nombre);
    return `${safeArea}_${safeName}_Reto${index + 1}_${challengeId}.jpg`;
  }

  async function handleFormSubmit(ev) {
    ev.preventDefault();
    els.formGlobalError.hidden = true;

    const fieldsValid = validateFormFields(true);
    const challenges = getAssignedChallenges();
    const missingSlots = [];

    challenges.forEach((_, idx) => {
      const card = els.challengesContainer.querySelector(`[data-slot-index="${idx}"]`);
      const hasPhoto = Boolean(draftPhotos[idx] && draftPhotos[idx].blob);
      if (!hasPhoto) {
        missingSlots.push(idx + 1);
        if (card) card.classList.add("needs-attention");
      } else if (card) {
        card.classList.remove("needs-attention");
      }
    });

    if (!fieldsValid || missingSlots.length > 0) {
      const msgs = [];
      if (!fieldsValid) msgs.push("completa tu nombre y selecciona tu área");
      if (missingSlots.length > 0) msgs.push("sube la foto faltante del Reto " + missingSlots.join(", "));
      els.formGlobalError.textContent = "Antes de enviar, por favor " + msgs.join(" y ") + ".";
      els.formGlobalError.hidden = false;
      els.formGlobalError.scrollIntoView({ behavior: "smooth", block: "center" });
      return;
    }

    const nombre = els.inputNombre.value.trim();
    const area = els.inputArea.value.trim();
    const submissionId = appState.participantId || ("eq-" + Date.now().toString(36));

    els.btnSubmit.disabled = true;

    try {
      let submissionMeta = null;

      if (isDriveConfigured()) {
        // Subida real secuencial a Google Drive vía Google Apps Script
        setUploadModal(true, "Conectando con Google Drive...", "Preparando tus 3 fotos en calidad HD", 10);
        const uploadedItems = [];
        let folderUrl = "";

        for (let i = 0; i < challenges.length; i++) {
          const challenge = challenges[i];
          const cat = CHALLENGES_API.getCategory(challenge.category);
          const photo = draftPhotos[i];
          const fileName = buildPhotoFilename(area, nombre, i, challenge.id);

          setUploadModal(
            true,
            `Subiendo foto ${i + 1} de ${challenges.length}...`,
            `Guardando "${cat.label}" en Google Drive (${formatBytes(photo.sizeBytes)})`,
            20 + i * 25
          );

          const base64Data = await blobToBase64(photo.blob);
          const resp = await postToAppsScript({
            action: "uploadPhoto",
            submissionId,
            photoIndex: i + 1,
            nombre,
            area,
            challengeId: challenge.id,
            challengeCategory: cat.label,
            challengeText: challenge.text,
            fileName,
            mimeType: photo.mimeType || "image/jpeg",
            base64Data
          });

          if (resp.folderUrl) folderUrl = resp.folderUrl;
          uploadedItems.push({
            photoIndex: i + 1,
            challengeId: challenge.id,
            challengeCategory: cat.label,
            challengeText: challenge.text,
            fileName,
            fileUrl: resp.fileUrl || ""
          });
        }

        setUploadModal(true, "Registrando tu participación...", "Guardando resumen en el evento", 92);
        await postToAppsScript({
          action: "finalizeSubmission",
          submissionId,
          nombre,
          area,
          folderUrl,
          items: uploadedItems
        });

        setUploadModal(true, "¡Listo!", "Tus 3 fotos ya están en Google Drive", 100);
        submissionMeta = {
          mode: "drive",
          submittedAt: new Date().toISOString(),
          folderUrl,
          fileNames: uploadedItems.map((x) => x.fileName)
        };
      } else {
        // Modo demo local (mientras aún no pegan la URL de Google Apps Script)
        setUploadModal(true, "Guardando en modo prueba local...", "Preparando tus 3 fotos", 30);
        const items = [];
        for (let i = 0; i < challenges.length; i++) {
          const challenge = challenges[i];
          const cat = CHALLENGES_API.getCategory(challenge.category);
          const photo = draftPhotos[i];
          const fileName = buildPhotoFilename(area, nombre, i, challenge.id);
          setUploadModal(true, `Procesando foto ${i + 1} de ${challenges.length}...`, fileName, 40 + i * 20);
          await new Promise((r) => setTimeout(r, 250));
          items.push({
            photoIndex: i + 1,
            challengeId: challenge.id,
            challengeCategory: cat.label,
            challengeText: challenge.text,
            fileName,
            blob: photo.blob,
            width: photo.width,
            height: photo.height,
            sizeBytes: photo.sizeBytes
          });
        }

        await STORAGE.saveDemoSubmission({
          id: submissionId + "-" + Date.now(),
          nombre,
          area,
          submittedAt: new Date().toISOString(),
          items
        });

        setUploadModal(true, "¡Registro de prueba completado!", "Puedes verlo y descargarlo en 'Ver envíos de prueba'", 100);
        submissionMeta = {
          mode: "demo",
          submittedAt: new Date().toISOString(),
          fileNames: items.map((x) => x.fileName)
        };
      }

      appState = STORAGE.saveState({
        ...appState,
        form: { nombre, area },
        submitted: true,
        submissionMeta
      });

      await new Promise((r) => setTimeout(r, 350));
      setUploadModal(false);
      renderSuccessScreen();
      window.scrollTo({ top: 0, behavior: "smooth" });
    } catch (err) {
      console.error("Error al enviar:", err);
      setUploadModal(false);
      els.formGlobalError.textContent =
        "No se pudieron enviar las fotos: " +
        (err.message || "Revisa tu conexión a internet e intenta de nuevo. Tus fotos siguen guardadas aquí.");
      els.formGlobalError.hidden = false;
      els.formGlobalError.scrollIntoView({ behavior: "smooth", block: "center" });
    } finally {
      els.btnSubmit.disabled = false;
    }
  }

  function renderSuccessScreen() {
    els.form.hidden = true;
    els.successScreen.hidden = false;

    const { nombre, area } = appState.form;
    const meta = appState.submissionMeta || {};
    const dateStr = meta.submittedAt
      ? new Date(meta.submittedAt).toLocaleString("es-EC", {
          day: "2-digit",
          month: "short",
          hour: "2-digit",
          minute: "2-digit"
        })
      : "";

    els.successSubtitle.textContent =
      meta.mode === "demo"
        ? "¡Gracias, " + nombre + "! Tu envío de Rodeo Equisuiza se guardó en el modo de prueba local de este navegador."
        : "¡Gracias, " + nombre + "! Tus 3 fotos de Rodeo Equisuiza se guardaron en el repositorio oficial de Google Drive.";

    els.successMeta.innerHTML = `<strong>${escapeHtml(nombre)}</strong> · ${escapeHtml(area)}${
      dateStr ? " · Enviado: " + escapeHtml(dateStr) : ""
    }`;

    const challenges = getAssignedChallenges();
    els.successGallery.innerHTML = "";
    challenges.forEach((ch, idx) => {
      const photo = draftPhotos[idx];
      const div = document.createElement("div");
      div.className = "success-thumb";
      const url = photo && photo.blob ? getPreviewUrl(idx, photo) : "";
      div.innerHTML = `
        ${url ? `<img src="${url}" alt="Foto reto ${idx + 1}" />` : ""}
        <p><strong>Reto ${idx + 1}:</strong> ${escapeHtml(ch.text)}</p>
      `;
      els.successGallery.appendChild(div);
    });

    updateProgressUI();
  }

  function escapeHtml(str) {
    return String(str || "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  function openLightbox(src, caption) {
    els.lightboxImg.src = src;
    els.lightboxCaption.textContent = caption || "";
    els.lightboxModal.hidden = false;
  }

  function closeLightbox() {
    els.lightboxModal.hidden = true;
    els.lightboxImg.src = "";
  }

  async function openAdminModal() {
    els.adminModal.hidden = false;
    els.adminSubmissionsList.innerHTML = `<p class="modal-desc">Cargando envíos locales...</p>`;

    const submissions = await STORAGE.getDemoSubmissions();
    if (!submissions.length) {
      els.adminSubmissionsList.innerHTML = `<p class="modal-desc">Todavía no hay envíos guardados en este navegador. Completa un formulario de prueba para ver las fotos aquí.</p>`;
      return;
    }

    els.adminSubmissionsList.innerHTML = "";
    submissions.forEach((sub) => {
      const wrap = document.createElement("div");
      wrap.className = "admin-item";
      const when = new Date(sub.submittedAt).toLocaleString("es-EC");

      const photosHtml = (sub.items || [])
        .map((item) => {
          const url = item.blob ? URL.createObjectURL(item.blob) : "";
          return `
            <div class="admin-photo-card">
              ${url ? `<img src="${url}" alt="${escapeHtml(item.fileName)}" />` : ""}
              <div class="admin-photo-foot">
                <span><strong>Reto ${item.photoIndex}:</strong> ${escapeHtml(item.challengeCategory)}</span>
                <span>${item.width || ""}×${item.height || ""} · ${formatBytes(item.sizeBytes)}</span>
                ${
                  url
                    ? `<a class="btn-download-mini" href="${url}" download="${escapeHtml(item.fileName)}">Descargar JPG</a>`
                    : ""
                }
              </div>
            </div>
          `;
        })
        .join("");

      wrap.innerHTML = `
        <div class="admin-item-head">
          <div>
            <strong>${escapeHtml(sub.nombre)}</strong> · ${escapeHtml(sub.area)}
          </div>
          <span>${escapeHtml(when)}</span>
        </div>
        <div class="admin-photos-row">${photosHtml}</div>
      `;
      els.adminSubmissionsList.appendChild(wrap);
    });
  }

  function bindEvents() {
    // Autoguardado continuo en Nombre y Área
    const saveFormField = () => {
      appState = STORAGE.saveState({
        ...appState,
        form: {
          nombre: els.inputNombre.value,
          area: els.inputArea.value
        }
      });
      validateFormFields(false);
      updateProgressUI();
      flashAutosave("Datos guardados");
    };

    els.inputNombre.addEventListener("input", saveFormField);
    els.inputArea.addEventListener("change", saveFormField);

    els.form.addEventListener("submit", handleFormSubmit);

    // Lightbox
    els.lightboxClose.addEventListener("click", closeLightbox);
    els.lightboxModal.addEventListener("click", (ev) => {
      if (ev.target === els.lightboxModal) closeLightbox();
    });

    // Nuevo participante (por si comparten celular o hacen pruebas)
    els.btnNewParticipant.addEventListener("click", async () => {
      const confirmed = window.confirm(
        "¿Deseas iniciar un nuevo registro con 3 retos nuevos al azar en este dispositivo?"
      );
      if (!confirmed) return;

      Object.keys(previewUrls).forEach((k) => revokePreviewUrl(k));
      draftPhotos = {};
      slotErrors = {};
      appState = await STORAGE.resetParticipantProgress();

      els.inputNombre.value = "";
      els.inputArea.value = "";
      els.successScreen.hidden = true;
      els.form.hidden = false;

      renderChallenges();
      updateProgressUI();
      showToast("Se asignaron 3 retos nuevos al azar");
      window.scrollTo({ top: 0, behavior: "smooth" });
    });

    // Panel demo local
    els.btnOpenAdmin.addEventListener("click", openAdminModal);
    els.btnFooterAdmin.addEventListener("click", openAdminModal);
    els.adminClose.addEventListener("click", () => {
      els.adminModal.hidden = true;
    });
    els.adminModal.addEventListener("click", (ev) => {
      if (ev.target === els.adminModal) els.adminModal.hidden = true;
    });

    document.addEventListener("keydown", (ev) => {
      if (ev.key === "Escape") {
        closeLightbox();
        els.adminModal.hidden = true;
      }
    });
  }

  async function init() {
    populateAreasSelect();
    appState = STORAGE.getOrCreateState();

    // Restaurar campos guardados
    els.inputNombre.value = (appState.form && appState.form.nombre) || "";
    const savedArea = (appState.form && appState.form.area) || "";
    if (savedArea && (CFG.AREAS || []).includes(savedArea)) {
      els.inputArea.value = savedArea;
    }

    // Restaurar fotos guardadas en IndexedDB
    try {
      draftPhotos = await STORAGE.getAllDraftPhotos();
    } catch (e) {
      console.warn("IndexedDB no disponible:", e);
      draftPhotos = {};
    }

    // Mostrar aviso de modo prueba si aún no se pega URL de Apps Script
    const params = new URLSearchParams(window.location.search);
    if (!isDriveConfigured()) {
      els.demoBanner.hidden = false;
      els.btnFooterAdmin.hidden = false;
    } else if (params.get("admin") === "1") {
      els.btnFooterAdmin.hidden = false;
    }

    bindEvents();
    renderChallenges();
    updateProgressUI();

    if (appState.submitted) {
      renderSuccessScreen();
    } else if (Object.keys(draftPhotos).length > 0 || appState.form.nombre) {
      showToast("Recuperamos tu progreso guardado automáticamente");
    }

    if (params.get("admin") === "1") {
      openAdminModal();
    }
  }

  init();
})();
