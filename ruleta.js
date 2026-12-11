/**
 * Motor del Gran Sorteo con Ruleta en Vivo — Seguros Equisuiza
 *
 * - Lista editable en tiempo real (pegar o escribir un nombre por línea).
 * - Guardado automático en localStorage para no perder nombres ni historial.
 * - Giro aleatorio criptográfico de 8 segundos exactos con curva de velocidad
 *   misteriosa (aceleración, amague de velocidad y frenado lento pin por pin).
 * - Tarjeta gigante minimalista del ganador con paleta institucional Equisuiza.
 */
(function () {
  const CFG = window.EQUISUIZA_CONFIG || {};
  const SPIN_DURATION_MS = 8000;
  const STORAGE_KEY_NAMES = "equisuiza_ruleta_names_v1";
  const STORAGE_KEY_WINNERS = "equisuiza_ruleta_winners_v1";

  // Paleta de gajos 100% institucional Seguros Equisuiza (tonos puros sin alterar)
  const WEDGE_COLORS = [
    { bg: "#003F36", text: "#FFFFFF" },
    { bg: "#C4F99B", text: "#001814" },
    { bg: "#087860", text: "#FFFFFF" },
    { bg: "#F5D027", text: "#001814" },
    { bg: "#D4C8FC", text: "#001814" },
    { bg: "#049B7E", text: "#FFFFFF" },
    { bg: "#F0AC3C", text: "#001814" },
    { bg: "#E1FFCB", text: "#001814" }
  ];

  const SAMPLE_NAMES = [
    "María Fernanda López",
    "Carlos Andrade",
    "Daniela Paredes",
    "Andrés Villacís",
    "Sofía Mendoza",
    "Jorge Zambrano",
    "Valeria Cedeño",
    "Mateo Herrera",
    "Gabriela Ortiz",
    "Sebastián Morales"
  ];

  const state = {
    allNames: [],          // [{ key, name }]
    eligibleNames: [],     // Activos en la ruleta
    winnerKeys: new Set(), // Claves normalizadas de ganadores previos
    winnersHistory: [],    // [{ round, name }]
    isSpinning: false,
    soundEnabled: true,
    sidebarHidden: false,
    sidebarHiddenBeforeFullscreen: false,
    isFullscreen: false,
    presentationMode: false,
    enteredApiFullscreen: false,
    rotation: 0,
    lastPointerIndex: -1,
    activeBulbsPhase: 0,
    pointerKickTimer: null,
    audioCtx: null,
    importedTable: null    // { fileName, headers, rows, hasHeader }
  };

  const els = {
    shell: document.getElementById("roulette-app"),
    main: document.getElementById("rlt-main"),
    canvas: document.getElementById("wheel-canvas"),
    wheelGlow: document.getElementById("wheel-glow"),
    pointer: document.getElementById("wheel-pointer"),
    confettiCanvas: document.getElementById("confetti-canvas"),
    liveStatusText: document.getElementById("live-status-text"),
    tickerLabel: document.querySelector(".ticker-label"),
    tickerName: document.getElementById("ticker-name"),
    btnSpin: document.getElementById("btn-spin"),
    btnSpinText: document.getElementById("btn-spin-text"),
    btnCenterSpin: document.getElementById("btn-center-spin"),
    hubLabel: document.getElementById("hub-label"),
    spinCountdown: document.getElementById("spin-countdown"),
    btnSound: document.getElementById("btn-sound"),
    btnToggleSidebar: document.getElementById("btn-toggle-sidebar"),
    btnFullscreen: document.getElementById("btn-fullscreen"),
    eligibleCountBadge: document.getElementById("eligible-count-badge"),
    excelDropzone: document.getElementById("excel-dropzone"),
    inputExcelFile: document.getElementById("input-excel-file"),
    excelMapper: document.getElementById("excel-mapper"),
    excelFileName: document.getElementById("excel-file-name"),
    btnCloseMapper: document.getElementById("btn-close-mapper"),
    selectColNombre: document.getElementById("select-col-nombre"),
    selectColApellido: document.getElementById("select-col-apellido"),
    namesTextarea: document.getElementById("names-textarea"),
    btnShuffle: document.getElementById("btn-shuffle"),
    btnLoadSample: document.getElementById("btn-load-sample"),
    btnClearNames: document.getElementById("btn-clear-names"),
    chkExcludeWinners: document.getElementById("chk-exclude-winners"),
    winnersHistoryBox: document.getElementById("winners-history-box"),
    winnersHistoryList: document.getElementById("winners-history-list"),
    btnResetWinners: document.getElementById("btn-reset-winners"),
    winnerModal: document.getElementById("winner-modal"),
    winnerName: document.getElementById("winner-name"),
    winnerRoundTag: document.getElementById("winner-round-tag"),
    btnCloseWinner: document.getElementById("btn-close-winner"),
    btnWinnerDismiss: document.getElementById("btn-winner-dismiss"),
    btnSpinAgain: document.getElementById("btn-spin-again"),
    pinGate: document.getElementById("pin-gate"),
    pinForm: document.getElementById("pin-form"),
    pinInput: document.getElementById("pin-input"),
    pinError: document.getElementById("pin-error")
  };

  const ctx = els.canvas.getContext("2d");

  function secureRandomFloat() {
    if (window.crypto && typeof window.crypto.getRandomValues === "function") {
      const arr = new Uint32Array(1);
      window.crypto.getRandomValues(arr);
      return arr[0] / 0x100000000;
    }
    return Math.random();
  }

  function secureRandomInt(maxExclusive) {
    if (maxExclusive <= 0) return 0;
    return Math.floor(secureRandomFloat() * maxExclusive);
  }

  function normalizeKey(str) {
    return String(str || "")
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .trim()
      .toLowerCase()
      .replace(/\s+/g, " ");
  }

  function escapeHtml(str) {
    return String(str || "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  /* ========================================================================
     1. Audio Web API (tick mecánico al pasar pines + fanfarria ganadora)
     ======================================================================== */
  function ensureAudioContext() {
    if (!state.soundEnabled) return null;
    if (!state.audioCtx) {
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      if (AudioCtx) {
        state.audioCtx = new AudioCtx();
      }
    }
    if (state.audioCtx && state.audioCtx.state === "suspended") {
      state.audioCtx.resume().catch(() => {});
    }
    return state.audioCtx;
  }

  function playTickSound(progress) {
    const audio = ensureAudioContext();
    if (!audio) return;
    try {
      const now = audio.currentTime;
      const osc = audio.createOscillator();
      const gain = audio.createGain();
      const baseFreq = progress > 0.72 ? 520 : 680 + (1 - progress) * 180;
      osc.type = "triangle";
      osc.frequency.setValueAtTime(baseFreq, now);
      osc.frequency.exponentialRampToValueAtTime(160, now + 0.045);

      gain.gain.setValueAtTime(progress > 0.72 ? 0.22 : 0.14, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.055);

      osc.connect(gain);
      gain.connect(audio.destination);
      osc.start(now);
      osc.stop(now + 0.06);
    } catch (_) {}
  }

  function playWinnerFanfare() {
    const audio = ensureAudioContext();
    if (!audio) return;
    try {
      const now = audio.currentTime;
      const notes = [523.25, 659.25, 783.99, 1046.5];
      notes.forEach((freq, idx) => {
        const osc = audio.createOscillator();
        const gain = audio.createGain();
        const t = now + idx * 0.11;
        osc.type = idx === notes.length - 1 ? "triangle" : "sine";
        osc.frequency.setValueAtTime(freq, t);

        gain.gain.setValueAtTime(0.001, t);
        gain.gain.linearRampToValueAtTime(0.18, t + 0.03);
        gain.gain.exponentialRampToValueAtTime(0.001, t + (idx === notes.length - 1 ? 1.1 : 0.45));

        osc.connect(gain);
        gain.connect(audio.destination);
        osc.start(t);
        osc.stop(t + 1.15);
      });
    } catch (_) {}
  }

  /* ========================================================================
     2. Curva de Velocidad Misteriosa (8s exactos, monotónica, con suspenso)
     ======================================================================== */
  function buildMysteryEasingLUT(mysteryWave) {
    const steps = 1000;
    const lut = new Float64Array(steps + 1);
    let acc = 0;

    for (let i = 0; i <= steps; i++) {
      const t = i / steps;
      let speed;

      if (t < 0.10) {
        const u = t / 0.10;
        speed = 0.25 + 1.15 * Math.sin((u * Math.PI) / 2);
      } else if (t < 0.34) {
        const u = (t - 0.10) / 0.24;
        speed = 1.4 - 0.28 * u;
      } else if (t < 0.50) {
        // Juego de velocidad misterioso: amague de frenado + impulso suave
        const u = (t - 0.34) / 0.16;
        const dip = Math.sin(u * Math.PI);
        const waveShift = 0.24 + mysteryWave * 0.14;
        speed = 1.12 - 0.42 * u - waveShift * dip + 0.18 * Math.sin(u * Math.PI * 2);
      } else if (t < 0.78) {
        const u = (t - 0.50) / 0.28;
        speed = 0.70 * Math.pow(1 - u, 1.55) + 0.12;
      } else if (t < 0.93) {
        const u = (t - 0.78) / 0.15;
        speed = 0.12 * Math.pow(1 - u, 1.35) + 0.022;
      } else {
        const u = (t - 0.93) / 0.07;
        speed = 0.022 * Math.pow(1 - u, 1.6) + 0.0018;
      }

      if (i > 0) acc += speed;
      lut[i] = acc;
    }

    const total = lut[steps] || 1;
    for (let i = 0; i <= steps; i++) {
      lut[i] = lut[i] / total;
    }
    lut[0] = 0;
    lut[steps] = 1;
    return lut;
  }

  function sampleLUT(lut, t) {
    if (t <= 0) return 0;
    if (t >= 1) return 1;
    const scaled = t * (lut.length - 1);
    const idx = Math.floor(scaled);
    const frac = scaled - idx;
    return lut[idx] + (lut[idx + 1] - lut[idx]) * frac;
  }

  /* ========================================================================
     3. Lectura, parseo y guardado automático de la lista editable
     ======================================================================== */
  function parseNamesText(rawText) {
    const lines = String(rawText || "").split(/\r?\n/);
    const result = [];
    const seen = new Set();

    lines.forEach((line) => {
      const cleaned = line.replace(/^[-•*\d.)\s]+/, "").trim();
      if (!cleaned) return;
      const key = normalizeKey(cleaned);
      if (!key || seen.has(key)) return;
      seen.add(key);
      result.push({ key, name: cleaned });
    });

    return result;
  }

  function persistState() {
    try {
      localStorage.setItem(STORAGE_KEY_NAMES, els.namesTextarea.value);
      localStorage.setItem(
        STORAGE_KEY_WINNERS,
        JSON.stringify({
          keys: Array.from(state.winnerKeys),
          history: state.winnersHistory
        })
      );
    } catch (_) {}
  }

  function restorePersistedState() {
    try {
      const savedText = localStorage.getItem(STORAGE_KEY_NAMES);
      if (savedText !== null) {
        els.namesTextarea.value = savedText;
      }
      const savedWinnersRaw = localStorage.getItem(STORAGE_KEY_WINNERS);
      if (savedWinnersRaw) {
        const parsed = JSON.parse(savedWinnersRaw);
        if (parsed && Array.isArray(parsed.keys)) {
          state.winnerKeys = new Set(parsed.keys);
        }
        if (parsed && Array.isArray(parsed.history)) {
          state.winnersHistory = parsed.history;
        }
      }
    } catch (_) {}
  }

  function syncFromTextarea() {
    state.allNames = parseNamesText(els.namesTextarea.value);
    persistState();
    rebuildEligibleList();
  }

  /* ========================================================================
     3B. Importación de Excel (.xlsx, .xls, .ods) y CSV (.csv, .tsv, .txt)
     ======================================================================== */
  function parseDelimitedText(text) {
    const cleanText = String(text || "").replace(/^\uFEFF/, "");
    const lines = cleanText.split(/\r?\n/).filter((l) => l.trim().length > 0);
    if (!lines.length) return [];

    // Detectar delimitador (tab, punto y coma muy común en Excel español, o coma)
    const sample = lines.slice(0, 5).join("\n");
    const tabCount = (sample.match(/\t/g) || []).length;
    const semiCount = (sample.match(/;/g) || []).length;
    const commaCount = (sample.match(/,/g) || []).length;
    const delim = tabCount > semiCount && tabCount > commaCount ? "\t" : semiCount > commaCount ? ";" : ",";

    return lines.map((line) => {
      const cells = [];
      let cur = "";
      let inQuotes = false;
      for (let i = 0; i < line.length; i++) {
        const ch = line[i];
        if (ch === '"') {
          if (inQuotes && line[i + 1] === '"') {
            cur += '"';
            i++;
          } else {
            inQuotes = !inQuotes;
          }
        } else if (ch === delim && !inQuotes) {
          cells.push(cur.trim());
          cur = "";
        } else {
          cur += ch;
        }
      }
      cells.push(cur.trim());
      return cells;
    });
  }

  function looksLikeHeaderRow(firstRow) {
    if (!Array.isArray(firstRow) || !firstRow.length) return false;
    const headerPatterns = [
      /\bnombre(s)?\b/,
      /\bapellido(s)?\b/,
      /\bname\b/,
      /\bsurname\b/,
      /\bparticipante(s)?\b/,
      /\bcolaborador(es|a|as)?\b/,
      /\bempleado(s|a|as)?\b/,
      /\bpersona(s)?\b/,
      /\bcorreo\b/,
      /\be-?mail\b/,
      /\bmail\b/,
      /\bmarca temporal\b/,
      /\btimestamp\b/,
      /\bfecha\b/,
      /\bhora\b/,
      /\barea\b/,
      /\bcargo\b/,
      /\bdepartamento\b/,
      /\bcedula\b/,
      /\bid\b/,
      /\bpregunta\b/,
      /\brespuesta\b/
    ];
    return firstRow.some((cell) => {
      const norm = normalizeKey(cell);
      if (!norm) return false;
      return headerPatterns.some((re) => re.test(norm));
    });
  }

  function columnHasData(dataRows, colIdx) {
    if (colIdx < 0 || !Array.isArray(dataRows) || !dataRows.length) return false;
    return dataRows.some((row) => row && row[colIdx] != null && String(row[colIdx]).trim() !== "");
  }

  function detectNameColumns(headers, dataRows) {
    const normHeaders = headers.map((h) => normalizeKey(h));
    let colNombre = -1;
    let colApellido = -1;

    const findMatchingCol = (predicate) => {
      // Priorizar columnas que coincidan Y tengan datos reales (evita columna "Nombre" vacía de MS Forms)
      const withData = normHeaders.findIndex((h, idx) => predicate(h, idx) && columnHasData(dataRows, idx));
      if (withData >= 0) return withData;
      return normHeaders.findIndex((h, idx) => predicate(h, idx));
    };

    // 1. Buscar columna combinada "Nombre y Apellido" / "Nombre completo"
    colNombre = findMatchingCol(
      (h) =>
        (h.includes("nombre") && h.includes("apellido")) ||
        h.includes("nombre completo") ||
        h.includes("full name")
    );

    // 2. Si no hay combinada, buscar "Nombre" y "Apellido" por separado
    if (colNombre < 0) {
      colNombre = findMatchingCol(
        (h) =>
          h.includes("nombre") ||
          /\bname\b/.test(h) ||
          h.includes("first name") ||
          h.includes("participante") ||
          h.includes("colaborador")
      );
      colApellido = findMatchingCol(
        (h, idx) =>
          idx !== colNombre &&
          (h.includes("apellido") || h.includes("last name") || h.includes("surname"))
      );
    }

    // 3. Fallback: primera columna con texto real que no sea fecha/correo/número
    if (colNombre < 0) {
      for (let c = 0; c < headers.length; c++) {
        const h = normHeaders[c] || "";
        if (
          /\b(fecha|marca|timestamp|hora|correo|email|mail|id)\b/.test(h)
        ) {
          continue;
        }
        const sampleVal = (dataRows[0] && dataRows[0][c] != null ? String(dataRows[0][c]) : "").trim();
        if (sampleVal && !sampleVal.includes("@") && !/^\d+([.,/-]\d+)*$/.test(sampleVal)) {
          colNombre = c;
          break;
        }
      }
    }

    if (colNombre < 0) colNombre = 0;
    return { colNombre, colApellido };
  }

  function applyImportedColumns() {
    const tbl = state.importedTable;
    if (!tbl) return;

    const colNom = Number(els.selectColNombre.value);
    const colApe = Number(els.selectColApellido.value);
    const extracted = [];

    tbl.rows.forEach((row) => {
      const n = colNom >= 0 && row[colNom] != null ? String(row[colNom]).trim() : "";
      const a = colApe >= 0 && colApe !== colNom && row[colApe] != null ? String(row[colApe]).trim() : "";
      const full = [n, a].filter(Boolean).join(" ").replace(/\s+/g, " ").trim();
      if (full) extracted.push(full);
    });

    state.winnerKeys.clear();
    state.winnersHistory = [];
    els.namesTextarea.value = extracted.join("\n");
    els.tickerLabel.textContent = "LISTOS PARA GIRAR";
    syncFromTextarea();
  }

  function populateColumnMapper(fileName, headers, rows, detected) {
    els.excelFileName.textContent = `📊 ${fileName}`;
    els.selectColNombre.innerHTML = "";
    els.selectColApellido.innerHTML = "";

    const noneOpt = document.createElement("option");
    noneOpt.value = "-1";
    noneOpt.textContent = "— Ninguna (ya incluido) —";
    els.selectColApellido.appendChild(noneOpt);

    headers.forEach((header, idx) => {
      const label = String(header || `Columna ${idx + 1}`).trim();
      const opt1 = document.createElement("option");
      opt1.value = String(idx);
      opt1.textContent = label;
      els.selectColNombre.appendChild(opt1);

      const opt2 = document.createElement("option");
      opt2.value = String(idx);
      opt2.textContent = label;
      els.selectColApellido.appendChild(opt2);
    });

    els.selectColNombre.value = String(detected.colNombre);
    els.selectColApellido.value = String(detected.colApellido);
    els.excelMapper.hidden = false;

    state.importedTable = { fileName, headers, rows };
    applyImportedColumns();
  }

  async function handleSpreadsheetFile(file) {
    if (!file || state.isSpinning) return;
    const ext = (file.name.split(".").pop() || "").toLowerCase();
    const allowedExts = new Set(["xlsx", "xls", "ods", "csv", "tsv", "txt"]);
    if (!allowedExts.has(ext)) {
      window.alert(
        "Archivo no válido. Sube un archivo de Excel (.xlsx, .xls, .ods) o CSV (.csv) con los nombres de los participantes."
      );
      return;
    }

    try {
      let matrix = [];

      if (ext === "csv" || ext === "tsv" || ext === "txt") {
        const text = await file.text();
        matrix = parseDelimitedText(text);
      } else if (typeof window.XLSX !== "undefined") {
        const buffer = await file.arrayBuffer();
        const workbook = window.XLSX.read(buffer, { type: "array" });
        const firstSheetName = workbook.SheetNames[0];
        if (!firstSheetName) throw new Error("El archivo no contiene hojas.");
        const sheet = workbook.Sheets[firstSheetName];
        matrix = window.XLSX.utils.sheet_to_json(sheet, { header: 1, defval: "" });
      } else {
        throw new Error(
          "Sin conexión para leer .xlsx directamente. Guarda tu hoja como CSV (UTF-8) desde Excel o Google Sheets y súbela aquí."
        );
      }

      // Quitar filas completamente vacías
      matrix = matrix.filter(
        (row) => Array.isArray(row) && row.some((cell) => String(cell == null ? "" : cell).trim() !== "")
      );

      if (!matrix.length) {
        window.alert("No se encontraron filas con datos en el archivo.");
        return;
      }

      const maxCols = matrix.reduce((m, r) => Math.max(m, r.length), 1);
      const hasHeader = looksLikeHeaderRow(matrix[0]);
      const headers = hasHeader
        ? Array.from({ length: maxCols }, (_, i) => String(matrix[0][i] || `Columna ${i + 1}`).trim())
        : Array.from({ length: maxCols }, (_, i) => `Columna ${i + 1}`);
      const dataRows = hasHeader ? matrix.slice(1) : matrix;

      const detected = detectNameColumns(headers, dataRows);
      populateColumnMapper(file.name, headers, dataRows, detected);
    } catch (err) {
      console.error("Error leyendo Excel/CSV:", err);
      window.alert("No se pudo leer el archivo: " + (err.message || "verifica que sea un Excel o CSV válido."));
    }
  }

  /* ========================================================================
     4. Renderizado de la Ruleta en Canvas HD (Colores Institucionales Puros)
     ======================================================================== */
  function resizeWheelCanvas() {
    const rect = els.wheelGlow.getBoundingClientRect();
    const dpr = Math.min(window.devicePixelRatio || 1, 2.5);
    const size = Math.max(320, Math.round(rect.width * dpr));
    if (els.canvas.width !== size || els.canvas.height !== size) {
      els.canvas.width = size;
      els.canvas.height = size;
    }
    drawWheel();
  }

  function truncateLabel(text, maxChars) {
    const clean = String(text || "").trim();
    if (clean.length <= maxChars) return clean;
    return clean.slice(0, maxChars - 1).trimEnd() + "…";
  }

  function getActivePointerIndex(rotation, count) {
    if (!count) return -1;
    const twoPi = Math.PI * 2;
    const sliceAngle = twoPi / count;
    const pointerLocal = (((-Math.PI / 2 - rotation) % twoPi) + twoPi) % twoPi;
    return Math.floor(pointerLocal / sliceAngle) % count;
  }

  function drawWheel() {
    const w = els.canvas.width;
    const h = els.canvas.height;
    const cx = w / 2;
    const cy = h / 2;
    const outerRadius = w * 0.485;
    const wheelRadius = w * 0.442;
    const items = state.eligibleNames;
    const count = items.length;

    ctx.clearRect(0, 0, w, h);

    // 1. Aro exterior institucional
    ctx.beginPath();
    ctx.arc(cx, cy, outerRadius, 0, Math.PI * 2);
    ctx.fillStyle = "#001814";
    ctx.fill();

    ctx.beginPath();
    ctx.arc(cx, cy, wheelRadius + w * 0.008, 0, Math.PI * 2);
    ctx.fillStyle = "#003F36";
    ctx.fill();

    // 2. Gajos
    if (count === 0) {
      const emptySlices = 8;
      const sliceAngle = (Math.PI * 2) / emptySlices;
      for (let i = 0; i < emptySlices; i++) {
        const start = state.rotation + i * sliceAngle;
        const end = start + sliceAngle;
        ctx.beginPath();
        ctx.moveTo(cx, cy);
        ctx.arc(cx, cy, wheelRadius, start, end);
        ctx.closePath();
        ctx.fillStyle = WEDGE_COLORS[i % WEDGE_COLORS.length].bg;
        ctx.fill();
        ctx.lineWidth = Math.max(1.5, w * 0.0025);
        ctx.strokeStyle = "#001814";
        ctx.stroke();
      }
    } else {
      const sliceAngle = (Math.PI * 2) / count;
      const activeIdx = getActivePointerIndex(state.rotation, count);

      for (let i = 0; i < count; i++) {
        const start = state.rotation + i * sliceAngle;
        const end = start + sliceAngle;
        const palette = WEDGE_COLORS[i % WEDGE_COLORS.length];

        ctx.beginPath();
        ctx.moveTo(cx, cy);
        ctx.arc(cx, cy, wheelRadius, start, end);
        ctx.closePath();
        ctx.fillStyle = palette.bg;
        ctx.fill();

        if (i === activeIdx && state.isSpinning) {
          ctx.fillStyle = "rgba(255, 255, 255, 0.14)";
          ctx.fill();
        }

        ctx.lineWidth = count > 80 ? Math.max(0.5, w * 0.001) : Math.max(1.2, w * 0.0024);
        ctx.strokeStyle = "#001814";
        ctx.stroke();

        // Nombre centrado en cada gajo (hasta 80 participantes; con más de 80 se mantiene limpia la rueda y se lee en el letrero superior)
        if (count <= 80) {
          ctx.save();
          ctx.translate(cx, cy);
          ctx.rotate(start + sliceAngle / 2);

          const fontSize = Math.max(
            w * 0.0085,
            Math.min(w * 0.036, (wheelRadius * 0.72 * sliceAngle) / 1.48)
          );
          ctx.font = `700 ${Math.round(fontSize)}px "Equisuiza", "Segoe UI", sans-serif`;
          ctx.fillStyle = palette.text;
          ctx.textAlign = "right";
          ctx.textBaseline = "middle";
          ctx.shadowBlur = 0;

          const maxChars = count <= 8 ? 22 : count <= 16 ? 18 : count <= 32 ? 15 : count <= 55 ? 12 : 9;
          const label = truncateLabel(items[i].name, maxChars);
          ctx.fillText(label, wheelRadius - w * 0.035, 0);
          ctx.restore();
        }
      }

      // Pines en cada división (se omiten si hay más de 60 gajos para no saturar el borde)
      if (count <= 60) {
        for (let i = 0; i < count; i++) {
          const pinAngle = state.rotation + i * sliceAngle;
          const px = cx + Math.cos(pinAngle) * (wheelRadius - w * 0.01);
          const py = cy + Math.sin(pinAngle) * (wheelRadius - w * 0.01);

          ctx.beginPath();
          ctx.arc(px, py, Math.max(2.5, w * 0.0062), 0, Math.PI * 2);
          ctx.fillStyle = "#F5D027";
          ctx.fill();
          ctx.lineWidth = Math.max(1, w * 0.002);
          ctx.strokeStyle = "#001814";
          ctx.stroke();
        }
      }
    }

    // 3. Luces del aro exterior (#F5D027 y #C4F99B)
    const bulbCount = 24;
    const bulbRadius = (outerRadius + wheelRadius) / 2 + w * 0.002;
    for (let i = 0; i < bulbCount; i++) {
      const a = (i / bulbCount) * Math.PI * 2;
      const bx = cx + Math.cos(a) * bulbRadius;
      const by = cy + Math.sin(a) * bulbRadius;
      const isLit = (i + state.activeBulbsPhase) % 2 === 0;

      ctx.beginPath();
      ctx.arc(bx, by, w * 0.0082, 0, Math.PI * 2);
      ctx.fillStyle = isLit ? "#F5D027" : "#C4F99B";
      ctx.shadowColor = isLit ? "#F5D027" : "#C4F99B";
      ctx.shadowBlur = isLit ? w * 0.014 : 0;
      ctx.fill();
    }
    ctx.shadowBlur = 0;

    // 4. Anillo interior decorativo
    ctx.beginPath();
    ctx.arc(cx, cy, wheelRadius * 0.25, 0, Math.PI * 2);
    ctx.strokeStyle = "#F5D027";
    ctx.lineWidth = Math.max(2, w * 0.0035);
    ctx.stroke();
  }

  function kickPointer() {
    els.pointer.classList.add("is-ticking");
    clearTimeout(state.pointerKickTimer);
    state.pointerKickTimer = setTimeout(() => {
      els.pointer.classList.remove("is-ticking");
    }, 65);
  }

  /* ========================================================================
     5. Giro Aleatorio de 8 Segundos con Misterio
     ======================================================================== */
  function startSpin() {
    if (state.isSpinning) return;
    const pool = state.eligibleNames;
    if (!pool.length) return;

    ensureAudioContext();
    state.isSpinning = true;
    els.wheelGlow.classList.add("is-spinning");
    els.btnSpin.disabled = true;
    els.btnCenterSpin.disabled = true;
    els.namesTextarea.disabled = true;
    els.btnSpinText.textContent = "Girando...";
    els.hubLabel.textContent = "SUERTE";
    els.tickerLabel.textContent = "GIRANDO";
    els.spinCountdown.hidden = false;

    const count = pool.length;
    const winnerIndex = secureRandomInt(count);
    const twoPi = Math.PI * 2;
    const sliceAngle = twoPi / count;

    // Punto de parada con suspenso en los bordes del gajo
    const dramaRoll = secureRandomFloat();
    let offsetRatio;
    if (dramaRoll < 0.35) {
      offsetRatio = 0.14 + secureRandomFloat() * 0.12;
    } else if (dramaRoll < 0.70) {
      offsetRatio = 0.74 + secureRandomFloat() * 0.12;
    } else {
      offsetRatio = 0.30 + secureRandomFloat() * 0.40;
    }

    const targetMod = (((-Math.PI / 2 - (winnerIndex + offsetRatio) * sliceAngle) % twoPi) + twoPi) % twoPi;
    const currentMod = ((state.rotation % twoPi) + twoPi) % twoPi;
    const deltaMod = (((targetMod - currentMod) % twoPi) + twoPi) % twoPi;

    const fullTurns = 7 + secureRandomInt(3);
    const startRotation = state.rotation;
    const totalDelta = fullTurns * twoPi + deltaMod;
    const easingLUT = buildMysteryEasingLUT(secureRandomFloat());

    const startTime = performance.now();
    state.lastPointerIndex = getActivePointerIndex(state.rotation, count);
    let lastBulbTick = startTime;

    function frame(now) {
      const elapsed = now - startTime;
      const t = Math.min(1, elapsed / SPIN_DURATION_MS);
      const eased = sampleLUT(easingLUT, t);

      state.rotation = startRotation + totalDelta * eased;

      const bulbInterval = t < 0.55 ? 85 : t < 0.85 ? 160 : 280;
      if (now - lastBulbTick >= bulbInterval) {
        state.activeBulbsPhase = (state.activeBulbsPhase + 1) % 2;
        lastBulbTick = now;
      }

      const currentIdx = getActivePointerIndex(state.rotation, count);
      if (currentIdx !== state.lastPointerIndex && currentIdx >= 0) {
        state.lastPointerIndex = currentIdx;
        kickPointer();
        playTickSound(t);
        els.tickerName.textContent = pool[currentIdx].name;
      }

      const remaining = Math.max(0, (SPIN_DURATION_MS - elapsed) / 1000);
      els.spinCountdown.textContent = remaining.toFixed(1) + "s";

      if (t > 0.75) {
        els.tickerLabel.textContent = "¡YA CASI...!";
      }

      drawWheel();

      if (t < 1) {
        requestAnimationFrame(frame);
      } else {
        finishSpin(pool[winnerIndex]);
      }
    }

    requestAnimationFrame(frame);
  }

  function finishSpin(winner) {
    state.isSpinning = false;
    els.wheelGlow.classList.remove("is-spinning");
    els.spinCountdown.hidden = true;
    els.namesTextarea.disabled = false;
    els.hubLabel.textContent = "GIRAR";
    els.tickerLabel.textContent = "★ GANADOR ★";
    els.tickerName.textContent = winner.name;

    state.winnerKeys.add(winner.key);
    state.winnersHistory.unshift({
      round: state.winnersHistory.length + 1,
      name: winner.name
    });
    persistState();

    setTimeout(() => {
      playWinnerFanfare();
      launchConfetti();
      showWinnerModal(winner.name, state.winnersHistory.length);
      rebuildEligibleList();
    }, 360);
  }

  /* ========================================================================
     6. Tarjeta Gigante Minimalista del Ganador
     ======================================================================== */
  function showWinnerModal(name, roundNumber) {
    els.winnerName.textContent = name;
    els.winnerRoundTag.textContent = `★ GANADOR · PREMIO #${roundNumber}`;
    els.winnerModal.hidden = false;
  }

  function closeWinnerModal() {
    els.winnerModal.hidden = true;
    updateSpinButtons();
  }

  /* ========================================================================
     7. Confeti Celebratorio en Canvas (60fps)
     ======================================================================== */
  function launchConfetti() {
    const c = els.confettiCanvas;
    const cctx = c.getContext("2d");
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    c.width = window.innerWidth * dpr;
    c.height = window.innerHeight * dpr;
    cctx.scale(dpr, dpr);

    const colors = ["#C4F99B", "#F5D027", "#F0AC3C", "#D4C8FC", "#087860", "#FFFFFF"];
    const pieces = [];
    for (let i = 0; i < 150; i++) {
      const fromLeft = i % 2 === 0;
      pieces.push({
        x: fromLeft ? window.innerWidth * 0.18 : window.innerWidth * 0.82,
        y: window.innerHeight * 0.65,
        vx: (fromLeft ? 1 : -1) * (3 + Math.random() * 10) + (Math.random() - 0.5) * 6,
        vy: -(8 + Math.random() * 13),
        w: 6 + Math.random() * 8,
        h: 4 + Math.random() * 5,
        rot: Math.random() * Math.PI * 2,
        vrot: (Math.random() - 0.5) * 0.25,
        color: colors[i % colors.length],
        alpha: 1
      });
    }

    const start = performance.now();
    function step(now) {
      const elapsed = now - start;
      cctx.clearRect(0, 0, window.innerWidth, window.innerHeight);

      let alive = false;
      pieces.forEach((p) => {
        p.x += p.vx;
        p.y += p.vy;
        p.vy += 0.32;
        p.vx *= 0.992;
        p.rot += p.vrot;
        if (elapsed > 2200) p.alpha = Math.max(0, p.alpha - 0.025);
        if (p.alpha > 0.01 && p.y < window.innerHeight + 40) {
          alive = true;
          cctx.save();
          cctx.globalAlpha = p.alpha;
          cctx.translate(p.x, p.y);
          cctx.rotate(p.rot);
          cctx.fillStyle = p.color;
          cctx.fillRect(-p.w / 2, -p.h / 2, p.w, p.h);
          cctx.restore();
        }
      });

      if (alive && elapsed < 4200) {
        requestAnimationFrame(step);
      } else {
        cctx.clearRect(0, 0, window.innerWidth, window.innerHeight);
      }
    }
    requestAnimationFrame(step);
  }

  /* ========================================================================
     8. UI, Controles y Eventos
     ======================================================================== */
  function updateSpinButtons() {
    const canSpin = !state.isSpinning && state.eligibleNames.length > 0;
    els.btnSpin.disabled = !canSpin;
    els.btnCenterSpin.disabled = !canSpin;

    if (!state.isSpinning) {
      if (state.eligibleNames.length === 0) {
        els.btnSpinText.textContent = state.allNames.length > 0
          ? "Todos ya ganaron (Restaura lista)"
          : "Agrega nombres para girar";
        els.tickerLabel.textContent = "EN ESPERA";
        els.tickerName.textContent = state.allNames.length > 0
          ? "Pulsa 'Restaurar todos' para volver a sortear"
          : isFullscreenActive()
            ? "Sal de pantalla completa para cargar la lista"
            : "Pega los nombres en el panel derecho →";
      } else {
        els.btnSpinText.textContent = `Girar Ruleta (${SPIN_DURATION_MS / 1000}s)`;
        if (els.tickerLabel.textContent !== "★ GANADOR ★") {
          els.tickerLabel.textContent = "LISTOS PARA GIRAR";
          els.tickerName.textContent = `${state.eligibleNames.length} ${
            state.eligibleNames.length === 1 ? "participante" : "participantes"
          } en la ruleta`;
        }
      }
    }
  }

  function rebuildEligibleList() {
    const exclude = els.chkExcludeWinners.checked;
    state.eligibleNames = exclude
      ? state.allNames.filter((item) => !state.winnerKeys.has(item.key))
      : state.allNames.slice();

    const activeCount = state.eligibleNames.length;
    els.eligibleCountBadge.textContent = String(activeCount);
    els.liveStatusText.textContent = `${activeCount} ${activeCount === 1 ? "participante" : "participantes"} en ruleta`;

    if (state.winnersHistory.length > 0) {
      els.winnersHistoryBox.hidden = false;
      els.winnersHistoryList.innerHTML = state.winnersHistory
        .map((w) => `<li><strong>${escapeHtml(w.name)}</strong><span>#${w.round}</span></li>`)
        .join("");
    } else {
      els.winnersHistoryBox.hidden = true;
    }

    updateSpinButtons();
    drawWheel();
  }

  const fsMediaQuery = window.matchMedia ? window.matchMedia("(display-mode: fullscreen)") : null;

  function isFullscreenActive() {
    return Boolean(
      state.presentationMode ||
      document.fullscreenElement ||
      document.webkitFullscreenElement ||
      (fsMediaQuery && fsMediaQuery.matches)
    );
  }

  function applySidebarUI(hidden) {
    els.main.classList.toggle("sidebar-collapsed", hidden);
    els.btnToggleSidebar.textContent = hidden ? "◧ Mostrar lista" : "◧ Ocultar lista";
    els.btnToggleSidebar.classList.toggle("is-active", hidden);
  }

  function handleApiFullscreenChange() {
    const hasApiFullscreen = Boolean(document.fullscreenElement || document.webkitFullscreenElement);
    if (hasApiFullscreen) {
      state.enteredApiFullscreen = true;
    } else if (state.enteredApiFullscreen) {
      // El usuario salió de pantalla completa del navegador (ej. tecla Esc)
      state.enteredApiFullscreen = false;
      state.presentationMode = false;
    }
    syncFullscreenUI();
  }

  function syncFullscreenUI() {
    const active = isFullscreenActive();
    const wasActive = state.isFullscreen;
    state.isFullscreen = active;

    if (els.shell) {
      els.shell.classList.toggle("is-fullscreen", active);
    }

    const canToggleExit = Boolean(
      document.fullscreenElement || document.webkitFullscreenElement || state.presentationMode
    );
    els.btnFullscreen.textContent = canToggleExit
      ? "✕ Salir pantalla completa"
      : "⛶ Pantalla completa";

    if (active && !wasActive) {
      state.sidebarHiddenBeforeFullscreen = state.sidebarHidden;
      applySidebarUI(true);
      if (document.activeElement === els.namesTextarea) {
        els.namesTextarea.blur();
      }
    } else if (!active && wasActive) {
      applySidebarUI(state.sidebarHiddenBeforeFullscreen);
    } else if (active) {
      applySidebarUI(true);
    }

    updateSpinButtons();
    requestAnimationFrame(resizeWheelCanvas);
    setTimeout(resizeWheelCanvas, 120);
  }

  function toggleSidebar() {
    if (isFullscreenActive()) return;
    state.sidebarHidden = !state.sidebarHidden;
    applySidebarUI(state.sidebarHidden);
    requestAnimationFrame(resizeWheelCanvas);
    setTimeout(resizeWheelCanvas, 40);
  }

  function toggleFullscreen() {
    const fsEl = document.fullscreenElement || document.webkitFullscreenElement;
    if (fsEl || state.presentationMode) {
      state.presentationMode = false;
      state.enteredApiFullscreen = false;
      if (fsEl) {
        const exit = document.exitFullscreen || document.webkitExitFullscreen;
        if (exit) {
          Promise.resolve(exit.call(document)).catch(() => {});
        }
      }
      syncFullscreenUI();
      return;
    }

    state.presentationMode = true;
    state.enteredApiFullscreen = false;
    syncFullscreenUI();

    const root = document.documentElement;
    const req = root.requestFullscreen || root.webkitRequestFullscreen;
    if (req) {
      try {
        Promise.resolve(req.call(root)).catch(() => {});
      } catch (_) {}
    }
  }

  function bindEvents() {
    // Subida de Excel / CSV por botón o arrastrar y soltar
    els.inputExcelFile.addEventListener("change", (ev) => {
      const file = ev.target.files && ev.target.files[0];
      if (file) handleSpreadsheetFile(file);
      ev.target.value = "";
    });

    ["dragenter", "dragover"].forEach((evt) => {
      els.excelDropzone.addEventListener(evt, (ev) => {
        ev.preventDefault();
        els.excelDropzone.classList.add("is-dragover");
      });
    });

    ["dragleave", "drop"].forEach((evt) => {
      els.excelDropzone.addEventListener(evt, (ev) => {
        ev.preventDefault();
        els.excelDropzone.classList.remove("is-dragover");
      });
    });

    els.excelDropzone.addEventListener("drop", (ev) => {
      const file = ev.dataTransfer && ev.dataTransfer.files && ev.dataTransfer.files[0];
      if (file) handleSpreadsheetFile(file);
    });

    els.selectColNombre.addEventListener("change", applyImportedColumns);
    els.selectColApellido.addEventListener("change", applyImportedColumns);
    els.btnCloseMapper.addEventListener("click", () => {
      els.excelMapper.hidden = true;
    });

    els.namesTextarea.addEventListener("input", () => {
      if (state.isSpinning) return;
      els.tickerLabel.textContent = "LISTOS PARA GIRAR";
      syncFromTextarea();
    });

    els.btnShuffle.addEventListener("click", () => {
      if (state.isSpinning) return;
      const list = parseNamesText(els.namesTextarea.value);
      for (let i = list.length - 1; i > 0; i--) {
        const j = secureRandomInt(i + 1);
        const tmp = list[i];
        list[i] = list[j];
        list[j] = tmp;
      }
      els.namesTextarea.value = list.map((x) => x.name).join("\n");
      syncFromTextarea();
    });

    els.btnLoadSample.addEventListener("click", () => {
      if (state.isSpinning) return;
      state.winnerKeys.clear();
      state.winnersHistory = [];
      els.namesTextarea.value = SAMPLE_NAMES.join("\n");
      els.tickerLabel.textContent = "LISTOS PARA GIRAR";
      syncFromTextarea();
    });

    els.btnClearNames.addEventListener("click", () => {
      if (state.isSpinning) return;
      if (els.namesTextarea.value.trim() && !window.confirm("¿Seguro que deseas borrar toda la lista de nombres?")) {
        return;
      }
      els.namesTextarea.value = "";
      els.excelMapper.hidden = true;
      state.importedTable = null;
      state.winnerKeys.clear();
      state.winnersHistory = [];
      els.tickerLabel.textContent = "EN ESPERA";
      syncFromTextarea();
    });

    els.chkExcludeWinners.addEventListener("change", () => {
      if (!state.isSpinning) rebuildEligibleList();
    });

    els.btnResetWinners.addEventListener("click", () => {
      if (state.isSpinning) return;
      state.winnerKeys.clear();
      state.winnersHistory = [];
      persistState();
      els.tickerLabel.textContent = "LISTOS PARA GIRAR";
      rebuildEligibleList();
    });

    els.btnSpin.addEventListener("click", startSpin);
    els.btnCenterSpin.addEventListener("click", startSpin);

    els.btnSound.addEventListener("click", () => {
      state.soundEnabled = !state.soundEnabled;
      els.btnSound.classList.toggle("is-on", state.soundEnabled);
      els.btnSound.textContent = state.soundEnabled ? "🔊 Sonido" : "🔇 Silencio";
      if (state.soundEnabled) ensureAudioContext();
    });

    els.btnToggleSidebar.addEventListener("click", toggleSidebar);
    els.btnFullscreen.addEventListener("click", toggleFullscreen);

    els.btnCloseWinner.addEventListener("click", closeWinnerModal);
    els.btnWinnerDismiss.addEventListener("click", closeWinnerModal);
    els.btnSpinAgain.addEventListener("click", () => {
      closeWinnerModal();
      if (state.eligibleNames.length > 0) {
        setTimeout(() => startSpin(), 180);
      }
    });

    document.addEventListener("fullscreenchange", handleApiFullscreenChange);
    document.addEventListener("webkitfullscreenchange", handleApiFullscreenChange);
    if (fsMediaQuery) {
      if (typeof fsMediaQuery.addEventListener === "function") {
        fsMediaQuery.addEventListener("change", syncFullscreenUI);
      } else if (typeof fsMediaQuery.addListener === "function") {
        fsMediaQuery.addListener(syncFullscreenUI);
      }
    }

    if (typeof ResizeObserver !== "undefined" && els.wheelGlow) {
      const wheelResizeObserver = new ResizeObserver(() => resizeWheelCanvas());
      wheelResizeObserver.observe(els.wheelGlow);
    }

    window.addEventListener("resize", resizeWheelCanvas);

    document.addEventListener("keydown", (ev) => {
      if (!els.pinGate.hidden) return;
      // No interceptar teclas mientras el usuario escribe en el textarea
      if (document.activeElement === els.namesTextarea) return;

      if (ev.key === "Escape") {
        if (!els.winnerModal.hidden) {
          closeWinnerModal();
        } else if (state.presentationMode) {
          state.presentationMode = false;
          state.enteredApiFullscreen = false;
          syncFullscreenUI();
        }
      } else if ((ev.key === " " || ev.code === "Space") && els.winnerModal.hidden) {
        ev.preventDefault();
        startSpin();
      } else if (ev.key === "f" || ev.key === "F") {
        toggleFullscreen();
      } else if (ev.key === "p" || ev.key === "P") {
        toggleSidebar();
      }
    });
  }

  function startRouletteApp() {
    restorePersistedState();

    // Si abren con ?demo=1 o aún no hay nada guardado, cargar ejemplo rápido solo con ?demo=1
    const params = new URLSearchParams(window.location.search);
    if (params.get("demo") === "1" && !els.namesTextarea.value.trim()) {
      els.namesTextarea.value = SAMPLE_NAMES.join("\n");
    }

    syncFromTextarea();
    syncFullscreenUI();
    resizeWheelCanvas();

    setInterval(() => {
      if (!state.isSpinning) {
        state.activeBulbsPhase = (state.activeBulbsPhase + 1) % 2;
        drawWheel();
      }
    }, 650);
  }

  function init() {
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
          startRouletteApp();
        } else {
          els.pinError.hidden = false;
          els.pinInput.select();
        }
      });
      return;
    }

    startRouletteApp();
  }

  init();
})();
