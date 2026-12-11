/**
 * Configuración central de la plataforma Retos de Navidad — Seguros Equisuiza.
 *
 * Para conectar con Google Drive:
 * 1. Sigue la guía en README.md para desplegar google-apps-script/Code.gs.
 * 2. Pega la URL de tu aplicación web de Apps Script en GOOGLE_APPS_SCRIPT_URL.
 *    Mientras esté vacía, la app funcionará en "Modo Demo Local" (guarda envíos
 *    en este navegador para que puedas probar todo el flujo antes del evento).
 */
window.EQUISUIZA_CONFIG = {
  // Pega aquí la URL que termina en /exec de Google Apps Script
  GOOGLE_APPS_SCRIPT_URL: "https://script.google.com/macros/s/AKfycbzHGwP4MT9onkbKTbr3oUbkCynm4g0GjBrwYO_36-cbrv6TB_EGJX-kOGlHloAOJZkI/exec",

  // Datos del evento
  EVENT_NAME: "Rodeo Equisuiza",
  EVENT_SUBTITLE: "Retos Fotográficos Oficiales",
  REQUIRED_CHALLENGES: 3,

  // PIN opcional para proteger proyeccion.html (solo uso interno).
  // Déjalo vacío "" para entrar directo, o pon una clave ej. "2026" antes del evento.
  PROJECTION_PIN: "",

  // Calidad de imagen pensada para proyección en pantalla gigante del evento:
  // conserva alta definición de celular (hasta 2048px lado mayor, JPEG 88%)
  // corrigiendo orientación EXIF y evitando archivos gigantes que fallen en Wi-Fi.
  IMAGE_MAX_DIMENSION: 2048,
  IMAGE_JPEG_QUALITY: 0.88,
  IMAGE_MAX_FILE_MB: 15,
  IMAGE_MAX_MEGAPIXELS: 50,
  IMAGE_DECODE_TIMEOUT_MS: 10000,

  // Lista oficial de áreas para seleccionar en el formulario
  AREAS: [
    "Talento Humano",
    "Técnico & Reaseguros",
    "Negocios & Marketing",
    "Operaciones",
    "Transformación IA",
    "Finanzas & Riesgos",
    "Legal & Cumplimiento"
  ]
};
