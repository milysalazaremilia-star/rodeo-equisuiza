/**
 * Capa de persistencia local robusta:
 * - localStorage: guarda los 3 retos asignados, datos del formulario y estado del envío.
 * - IndexedDB: guarda las fotos en alta calidad (Blobs), evitando el límite de ~5MB
 *   de localStorage para que el usuario pueda cerrar la app, bloquear el celular o
 *   recargar la página sin perder absolutamente nada de su progreso.
 */
(function (global) {
  const STATE_KEY = "equisuiza_navidad_state_v1";
  const DB_NAME = "EquisuizaNavidadDB";
  const DB_VERSION = 1;
  const STORE_DRAFT_PHOTOS = "draftPhotos";
  const STORE_DEMO_SUBMISSIONS = "demoSubmissions";

  let dbPromise = null;

  function openDB() {
    if (dbPromise) return dbPromise;
    dbPromise = new Promise((resolve, reject) => {
      if (!("indexedDB" in global)) {
        reject(new Error("IndexedDB no disponible en este navegador."));
        return;
      }
      const req = global.indexedDB.open(DB_NAME, DB_VERSION);
      req.onupgradeneeded = (event) => {
        const db = event.target.result;
        if (!db.objectStoreNames.contains(STORE_DRAFT_PHOTOS)) {
          db.createObjectStore(STORE_DRAFT_PHOTOS, { keyPath: "slotIndex" });
        }
        if (!db.objectStoreNames.contains(STORE_DEMO_SUBMISSIONS)) {
          db.createObjectStore(STORE_DEMO_SUBMISSIONS, { keyPath: "id" });
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error || new Error("Error al abrir IndexedDB"));
    });
    return dbPromise;
  }

  function generateId() {
    if (global.crypto && typeof global.crypto.randomUUID === "function") {
      return global.crypto.randomUUID();
    }
    return "eq-" + Date.now().toString(36) + "-" + Math.random().toString(36).slice(2, 9);
  }

  function loadState() {
    try {
      const raw = global.localStorage.getItem(STATE_KEY);
      if (!raw) return null;
      const parsed = JSON.parse(raw);
      if (!parsed || !Array.isArray(parsed.assignedChallengeIds)) return null;
      return parsed;
    } catch (e) {
      console.warn("No se pudo leer el estado guardado:", e);
      return null;
    }
  }

  function saveState(state) {
    try {
      const payload = {
        ...state,
        updatedAt: new Date().toISOString()
      };
      global.localStorage.setItem(STATE_KEY, JSON.stringify(payload));
      return payload;
    } catch (e) {
      console.warn("No se pudo guardar el estado en localStorage:", e);
      return state;
    }
  }

  function getOrCreateState() {
    const existing = loadState();
    const challengeAPI = global.EQUISUIZA_CHALLENGES;
    const required = (global.EQUISUIZA_CONFIG && global.EQUISUIZA_CONFIG.REQUIRED_CHALLENGES) || 3;

    if (
      existing &&
      existing.assignedChallengeIds.length === required &&
      existing.assignedChallengeIds.every((id) => Boolean(challengeAPI.getChallengeById(id)))
    ) {
      return existing;
    }

    const picked = challengeAPI.pickRandomChallenges(required);
    const fresh = {
      participantId: generateId(),
      assignedChallengeIds: picked.map((c) => c.id),
      form: {
        nombre: "",
        area: ""
      },
      submitted: false,
      submissionMeta: null,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString()
    };
    return saveState(fresh);
  }

  async function saveDraftPhoto(slotIndex, photoRecord) {
    const db = await openDB();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_DRAFT_PHOTOS, "readwrite");
      const store = tx.objectStore(STORE_DRAFT_PHOTOS);
      store.put({
        slotIndex,
        ...photoRecord,
        updatedAt: new Date().toISOString()
      });
      tx.oncomplete = () => resolve(true);
      tx.onerror = () => reject(tx.error || new Error("No se pudo guardar la foto"));
    });
  }

  async function getAllDraftPhotos() {
    const db = await openDB();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_DRAFT_PHOTOS, "readonly");
      const store = tx.objectStore(STORE_DRAFT_PHOTOS);
      const req = store.getAll();
      req.onsuccess = () => {
        const map = {};
        (req.result || []).forEach((item) => {
          map[item.slotIndex] = item;
        });
        resolve(map);
      };
      req.onerror = () => reject(req.error || new Error("Error leyendo fotos guardadas"));
    });
  }

  async function deleteDraftPhoto(slotIndex) {
    const db = await openDB();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_DRAFT_PHOTOS, "readwrite");
      tx.objectStore(STORE_DRAFT_PHOTOS).delete(slotIndex);
      tx.oncomplete = () => resolve(true);
      tx.onerror = () => reject(tx.error);
    });
  }

  async function clearAllDraftPhotos() {
    const db = await openDB();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_DRAFT_PHOTOS, "readwrite");
      tx.objectStore(STORE_DRAFT_PHOTOS).clear();
      tx.oncomplete = () => resolve(true);
      tx.onerror = () => reject(tx.error);
    });
  }

  async function saveDemoSubmission(record) {
    const db = await openDB();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_DEMO_SUBMISSIONS, "readwrite");
      tx.objectStore(STORE_DEMO_SUBMISSIONS).put(record);
      tx.oncomplete = () => resolve(record);
      tx.onerror = () => reject(tx.error);
    });
  }

  async function getDemoSubmissions() {
    const db = await openDB();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_DEMO_SUBMISSIONS, "readonly");
      const req = tx.objectStore(STORE_DEMO_SUBMISSIONS).getAll();
      req.onsuccess = () => {
        const list = (req.result || []).sort(
          (a, b) => new Date(b.submittedAt).getTime() - new Date(a.submittedAt).getTime()
        );
        resolve(list);
      };
      req.onerror = () => reject(req.error);
    });
  }

  async function resetParticipantProgress() {
    global.localStorage.removeItem(STATE_KEY);
    await clearAllDraftPhotos();
    return getOrCreateState();
  }

  global.EQUISUIZA_STORAGE = {
    getOrCreateState,
    saveState,
    saveDraftPhoto,
    getAllDraftPhotos,
    deleteDraftPhoto,
    clearAllDraftPhotos,
    saveDemoSubmission,
    getDemoSubmissions,
    resetParticipantProgress
  };
})(window);
