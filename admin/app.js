const STORAGE_KEY = "postamats-admin-auth";
const API_ORIGIN_STORAGE_KEY = "postamatsApiOrigin";

function normalizeApiBaseOrigin(raw) {
  let o = String(raw || "")
    .trim()
    .replace(/\/+$/, "");
  if (!o) {
    return o;
  }
  o = o.replace(/\/admin\/?$/i, "");
  return o.replace(/\/+$/, "") || o;
}

(function applyApiOriginFromQuery() {
  try {
    const params = new URLSearchParams(window.location.search);
    const fromQuery = params.get("apiOrigin") || params.get("api");
    if (fromQuery && String(fromQuery).trim()) {
      sessionStorage.setItem(
        API_ORIGIN_STORAGE_KEY,
        normalizeApiBaseOrigin(String(fromQuery).trim()),
      );
    }
  } catch (_) {
    /* ignore */
  }
})();

const authScreen = document.getElementById("auth-screen");
const appShell = document.getElementById("app-shell");
const loginForm = document.getElementById("login-form");
const loginInput = document.getElementById("login-input");
const passwordInput = document.getElementById("password-input");
const submitButton = document.getElementById("submit-button");
const logoutButton = document.getElementById("logout-button");
const adminBadgeName = document.getElementById("admin-badge-name");
const navLinks = Array.from(document.querySelectorAll("[data-section]"));
const sectionPanels = Array.from(document.querySelectorAll("[data-section-panel]"));
const toastStack = document.getElementById("toast-stack");
const growthSummary = document.getElementById("growth-summary");
const growthChart = document.getElementById("growth-chart");
const usersMetric = document.getElementById("metric-users");
const citiesMetric = document.getElementById("metric-cities");
const lockersMetric = document.getElementById("metric-lockers");
const usersTotal = document.getElementById("users-total");
const usersTableBody = document.getElementById("users-table-body");
const usersEmpty = document.getElementById("users-empty");
const usersPrevPage = document.getElementById("users-prev-page");
const usersNextPage = document.getElementById("users-next-page");
const usersPageLabel = document.getElementById("users-page-label");
const usersSearchInput = document.getElementById("users-search-input");
const usersSearchButton = document.getElementById("users-search-button");
const usersFilterVerification = document.getElementById("users-filter-verification");
const usersFilterBlocked = document.getElementById("users-filter-blocked");
const userDetailModal = document.getElementById("user-detail-modal");
const userDetailBody = document.getElementById("user-detail-body");
const userDetailModalTitle = document.getElementById("user-detail-modal-title");
const lockerDetailModal = document.getElementById("locker-detail-modal");
const lockerDetailBody = document.getElementById("locker-detail-body");
const lockerDetailModalTitle = document.getElementById("locker-detail-modal-title");
const verificationTableBody = document.getElementById("verification-table-body");
const verificationEmpty = document.getElementById("verification-empty");
const verificationCount = document.getElementById("verification-count");
const citiesTableBody = document.getElementById("cities-table-body");
const citiesEmpty = document.getElementById("cities-empty");
const lockersTableBody = document.getElementById("lockers-table-body");
const lockersEmpty = document.getElementById("lockers-empty");
const rentalsTableBody = document.getElementById("rentals-table-body");
const rentalsEmpty = document.getElementById("rentals-empty");
const rentalsTotal = document.getElementById("rentals-total");
const rentalsFilterStatus = document.getElementById("rentals-filter-status");
const rentalsFilterCity = document.getElementById("rentals-filter-city");
const rentalsFilterLocker = document.getElementById("rentals-filter-locker");
const rentalsFilterOverdue = document.getElementById("rentals-filter-overdue");
const pendingReservationsPanel = document.getElementById("pending-reservations");
const pendingReservationsBody = document.getElementById("pending-reservations-body");
const pendingReservationsEmpty = document.getElementById("pending-reservations-empty");
const pendingReservationsPagination = document.getElementById("pending-reservations-pagination");
const pendingReservationsPageLabel = document.getElementById("pending-reservations-page");
const pendingReservationsPrev = document.getElementById("pending-reservations-prev");
const pendingReservationsNext = document.getElementById("pending-reservations-next");
const rentalDetailModal = document.getElementById("rental-detail-modal");
const rentalDetailBody = document.getElementById("rental-detail-body");
const rentalDetailModalTitle = document.getElementById("rental-detail-modal-title");
const productsTableBody = document.getElementById("products-table-body");
const productsEmpty = document.getElementById("products-empty");
const productsTotal = document.getElementById("products-total");
const productsSearchInput = document.getElementById("products-search-input");
const productsFilterActive = document.getElementById("products-filter-active");
const productsSearchButton = document.getElementById("products-search-button");
const productsPrevPage = document.getElementById("products-prev-page");
const productsNextPage = document.getElementById("products-next-page");
const productsPageLabel = document.getElementById("products-page-label");
const productNewButton = document.getElementById("product-new-button");
const productDetailModal = document.getElementById("product-detail-modal");
const productDetailBody = document.getElementById("product-detail-body");
const productDetailModalTitle = document.getElementById("product-detail-modal-title");
const weekdayPricingPanel = document.getElementById("weekday-pricing-panel");
const weekdayPricingInputs = weekdayPricingPanel
  ? Array.from(weekdayPricingPanel.querySelectorAll("input[data-weekday]"))
  : [];
const weekdayPricingSave = document.getElementById("weekday-pricing-save");
const weekdayPricingCount = document.getElementById("weekday-pricing-count");
const auditTableBody = document.getElementById("audit-table-body");
const auditEmpty = document.getElementById("audit-empty");
const auditTotal = document.getElementById("audit-total");
const auditRefreshButton = document.getElementById("audit-refresh-button");
const auditPrevPage = document.getElementById("audit-prev-page");
const auditNextPage = document.getElementById("audit-next-page");
const auditPageLabel = document.getElementById("audit-page-label");
const modalBackdrop = document.getElementById("modal-backdrop");
const cityModal = document.getElementById("city-modal");
const lockerModal = document.getElementById("locker-modal");
const cityForm = document.getElementById("city-form");
const productCategoryModal = document.getElementById("product-category-modal");
const productCategoryForm = document.getElementById("product-category-form");
const cityDetailModal = document.getElementById("city-detail-modal");
const cityDetailBody = document.getElementById("city-detail-body");
const cityDetailModalTitle = document.getElementById("city-detail-modal-title");
const lockerForm = document.getElementById("locker-form");
const lockerCitySelect = document.getElementById("locker-city-select");
const lockerDiscoveryButton = document.getElementById("locker-discovery-button");
const lockerDiscoveryState = document.getElementById("locker-discovery-state");
const lockerCandidatesEmpty = document.getElementById("locker-candidates-empty");
const lockerCandidatesList = document.getElementById("locker-candidates-list");
const lockerNameInput = document.getElementById("locker-name-input");
const lockerAddressInput = document.getElementById("locker-address-input");
const lockerSubmitButton = document.getElementById("locker-submit-button");
const modalOpenButtons = Array.from(document.querySelectorAll("[data-open-modal]"));
const modalCloseButtons = Array.from(document.querySelectorAll("[data-close-modal]"));

const state = {
  accessToken: "",
  refreshToken: "",
  admin: null,
  activeSection: "home",
  isSubmitting: false,
  modalSubmitting: false,
  overview: null,
  users: [],
  usersMeta: { total: 0, page: 1, limit: 20 },
  usersPage: 1,
  usersListKey: "",
  usersSearchQuery: "",
  usersFilterVerification: "",
  usersFilterBlocked: "",
  userDetail: null,
  verificationQueue: [],
  cities: [],
  lockers: [],
  externalLockerCandidates: [],
  hasLoadedExternalLockerCandidates: false,
  selectedExternalLockerCandidate: null,
  lockerDetail: null,
  cityDetail: null,
  rentals: [],
  rentalsMeta: { total: 0 },
  rentalsFilterStatus: "",
  rentalsFilterCityId: "",
  rentalsFilterLockerId: "",
  rentalsFilterOverdue: false,
  rentalDetail: null,
  productCategories: [],
  products: [],
  productsMeta: { total: 0, page: 1, limit: 50 },
  productsListKey: "",
  productsSearch: "",
  productsFilterActive: "",
  productDetail: null,
  productDetailIsNew: false,
  weekdayPricing: null,
  auditEvents: [],
  auditMeta: { total: 0, page: 1, limit: 50 },
  inventory: {
    lockers: [],
    selectedLockerId: "",
    focusCellId: "",
    onlyFree: false,
    cells: [],
    // Постамат, чьи ячейки сейчас в cells: selectedLockerId меняется раньше,
    // чем приходят новые ячейки, а при ошибке загрузки старая сетка остаётся.
    cellsLockerId: "",
    products: [],
    productSearch: "",
    productOnlyActive: true,
    selectedProductId: "",
    activeCellId: "",
    isLoading: false,
    isPlacing: false,
    isConfirming: false,
    isServicing: false,
    productSearchTimer: null,
  },
};

let verificationPollTimerId = null;

function startVerificationPolling() {
  if (verificationPollTimerId != null) {
    return;
  }
  verificationPollTimerId = window.setInterval(() => {
    if (!state.accessToken || state.activeSection !== "verification") {
      return;
    }
    if (typeof document !== "undefined" && document.visibilityState === "hidden") {
      return;
    }
    loadVerificationQueue();
  }, 40000);
}

function stopVerificationPolling() {
  if (verificationPollTimerId == null) {
    return;
  }
  window.clearInterval(verificationPollTimerId);
  verificationPollTimerId = null;
}

function saveSession() {
  localStorage.setItem(
    STORAGE_KEY,
    JSON.stringify({
      accessToken: state.accessToken,
      refreshToken: state.refreshToken,
      admin: state.admin,
    }),
  );
}

function clearSession() {
  stopVerificationPolling();
  state.accessToken = "";
  state.refreshToken = "";
  state.admin = null;
  state.overview = null;
  state.users = [];
  state.usersMeta = { total: 0, page: 1, limit: 20 };
  state.usersPage = 1;
  state.usersListKey = "";
  state.usersSearchQuery = "";
  state.usersFilterVerification = "";
  state.usersFilterBlocked = "";
  state.userDetail = null;
  state.verificationQueue = [];
  state.cities = [];
  state.lockers = [];
  state.externalLockerCandidates = [];
  state.hasLoadedExternalLockerCandidates = false;
  state.selectedExternalLockerCandidate = null;
  state.lockerDetail = null;
  state.cityDetail = null;
  state.rentals = [];
  state.rentalsMeta = { total: 0 };
  state.rentalsFilterStatus = "";
  state.rentalsFilterCityId = "";
  state.rentalsFilterLockerId = "";
  state.rentalsFilterOverdue = false;
  state.rentalDetail = null;
  state.productCategories = [];
  state.products = [];
  state.productsMeta = { total: 0, page: 1, limit: 50 };
  state.productsListKey = "";
  state.productsSearch = "";
  state.productsFilterActive = "";
  state.productDetail = null;
  state.productDetailIsNew = false;
  state.auditEvents = [];
  state.auditMeta = { total: 0, page: 1, limit: 50 };
  localStorage.removeItem(STORAGE_KEY);
  if (usersSearchInput) {
    usersSearchInput.value = "";
  }
  if (usersFilterVerification) {
    usersFilterVerification.value = "";
  }
  if (usersFilterBlocked) {
    usersFilterBlocked.value = "";
  }
  if (rentalsFilterStatus) {
    rentalsFilterStatus.value = "";
  }
  if (rentalsFilterCity) {
    rentalsFilterCity.value = "";
  }
  if (rentalsFilterLocker) {
    rentalsFilterLocker.value = "";
  }
  if (rentalsFilterOverdue) {
    rentalsFilterOverdue.checked = false;
  }
  if (productsSearchInput) {
    productsSearchInput.value = "";
  }
  if (productsFilterActive) {
    productsFilterActive.value = "";
  }
}

function showToast(kind, message) {
  const toast = document.createElement("div");
  toast.className = `toast toast-${kind}`;
  toast.innerHTML = `
    <div>
      <div class="toast-title">${kind === "success" ? "Успешно" : "Ошибка"}</div>
      <div class="toast-message">${message}</div>
    </div>
  `;
  toastStack.appendChild(toast);

  window.setTimeout(() => {
    toast.style.opacity = "0";
    toast.style.transform = "translateY(-10px)";
  }, 3400);

  window.setTimeout(() => {
    toast.remove();
  }, 3800);
}

function formatNumber(value) {
  return new Intl.NumberFormat("ru-RU").format(value || 0);
}

function formatDate(value) {
  if (!value) {
    return "—";
  }
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) {
    return "—";
  }
  return new Intl.DateTimeFormat("ru-RU", {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
  }).format(date);
}

function formatDateTime(value, timeZone) {
  if (!value) {
    return "—";
  }
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) {
    return "—";
  }
  return new Intl.DateTimeFormat("ru-RU", {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    timeZone,
  }).format(date);
}

// День выдачи бронь хранит как полночь московского дня. Считать его в
// таймзоне браузера нельзя: на машине западнее Москвы дата съедет на сутки
// назад, и оператор назовёт клиенту не тот день. Москва — расчётный пояс
// всего проекта (см. LOCAL_DAY_TZ в backend/utils/reservation_utils.py).
function formatPickupDate(value) {
  if (!value) {
    return "—";
  }
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) {
    return "—";
  }
  return new Intl.DateTimeFormat("ru-RU", {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    timeZone: "Europe/Moscow",
  }).format(date);
}

// Срок брони хранится парой (тип, значение): "day"/3 → «3 дня».
const RENTAL_DURATION_FORMS = {
  hour: ["час", "часа", "часов"],
  day: ["день", "дня", "дней"],
  week: ["неделя", "недели", "недель"],
  month: ["месяц", "месяца", "месяцев"],
};

function formatRentalDuration(durationType, durationValue) {
  const value = Number(durationValue) || 0;
  const forms = RENTAL_DURATION_FORMS[String(durationType || "").toLowerCase()];
  if (!forms || !value) {
    return value ? `${value} ${durationType || ""}`.trim() : "—";
  }
  const mod100 = value % 100;
  const mod10 = value % 10;
  let form = forms[2];
  if (mod100 < 11 || mod100 > 14) {
    if (mod10 === 1) {
      form = forms[0];
    } else if (mod10 >= 2 && mod10 <= 4) {
      form = forms[1];
    }
  }
  return `${value} ${form}`;
}

function formatMoney(amount, currency) {
  const cur = currency || "RUB";
  try {
    return new Intl.NumberFormat("ru-RU", { style: "currency", currency: cur }).format(Number(amount) || 0);
  } catch (e) {
    return `${amount} ${cur}`;
  }
}

function escapeHtml(value) {
  if (value === null || value === undefined) {
    return "";
  }
  return String(value)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

/** target клика может быть текстовым узлом внутри кнопки — у него нет .closest() */
function clickTargetElement(event) {
  const t = event.target;
  if (t && t.nodeType === Node.TEXT_NODE) {
    return t.parentElement;
  }
  return t instanceof Element ? t : null;
}

function renderStatusPill(status) {
  const labels = {
    available: "\u0414\u043e\u0441\u0442\u0443\u043f\u0435\u043d",
    awaiting_confirmation: "\u041d\u0430 \u043f\u0440\u043e\u0432\u0435\u0440\u043a\u0435",
    occupied: "\u0417\u0430\u043d\u044f\u0442\u0430",
    vacant: "\u0421\u0432\u043e\u0431\u043e\u0434\u043d\u0430",
    opened: "\u041e\u0442\u043a\u0440\u044b\u0442\u0430",
    reserved: "\u0417\u0430\u0440\u0435\u0437\u0435\u0440\u0432.",
    rented: "\u0412 \u0430\u0440\u0435\u043d\u0434\u0435",
    maintenance: "\u0421\u0435\u0440\u0432\u0438\u0441",
    damaged: "\u041f\u043e\u0432\u0440\u0435\u0436\u0434\u0435\u043d",
    online: "\u041e\u043d\u043b\u0430\u0439\u043d",
    offline: "\u041e\u0444\u043b\u0430\u0439\u043d",
    active: "\u0410\u043a\u0442\u0438\u0432\u0435\u043d",
    approved: "\u041e\u0434\u043e\u0431\u0440\u0435\u043d",
    rejected: "\u041e\u0442\u043a\u043b\u043e\u043d\u0435\u043d",
    blocked: "\u0417\u0430\u0431\u043b\u043e\u043a.",
    failed: "\u041e\u0448\u0438\u0431\u043a\u0430",
    completed: "\u0417\u0430\u0432\u0435\u0440\u0448\u0435\u043d",
    return_in_progress: "\u0412\u043e\u0437\u0432\u0440\u0430\u0442",
    scheduled: "Выдача в день брони",
    pickup_ready: "\u041a \u0432\u044b\u0434\u0430\u0447\u0435",
    pickup_opened: "\u0412\u044b\u0434\u0430\u0447\u0430",
    overdue: "\u041f\u0440\u043e\u0441\u0440\u043e\u0447\u0435\u043d",
    // \u0421\u0442\u0430\u0442\u0443\u0441\u044b \u0431\u0440\u043e\u043d\u0438 \u0438 \u043f\u043b\u0430\u0442\u0435\u0436\u0430 \u2014 \u043a\u0430\u0440\u0442\u043e\u0447\u043a\u0430 \u0430\u0440\u0435\u043d\u0434\u044b \u043f\u043e\u043a\u0430\u0437\u044b\u0432\u0430\u0435\u0442 \u0438 \u0438\u0445.
    created: "\u0421\u043e\u0437\u0434\u0430\u043d\u0430",
    awaiting_payment: "\u0416\u0434\u0451\u0442 \u043e\u043f\u043b\u0430\u0442\u044b",
    payment_authorized: "\u041e\u043f\u043b\u0430\u0447\u0435\u043d\u0430",
    confirmed: "\u041f\u043e\u0434\u0442\u0432\u0435\u0440\u0436\u0434\u0435\u043d\u0430",
    expired: "\u0418\u0441\u0442\u0435\u043a\u043b\u0430",
    cancelled: "\u041e\u0442\u043c\u0435\u043d\u0435\u043d\u0430",
    pending: "\u0412 \u043e\u0431\u0440\u0430\u0431\u043e\u0442\u043a\u0435",
    authorized: "\u0417\u0430\u0445\u043e\u043b\u0434\u0438\u0440\u043e\u0432\u0430\u043d",
    captured: "\u0421\u043f\u0438\u0441\u0430\u043d",
    refunded: "\u0412\u043e\u0437\u0432\u0440\u0430\u0449\u0451\u043d",
    incident: "\u0418\u043d\u0446\u0438\u0434\u0435\u043d\u0442",
  };
  const label = labels[status] || (status || "unknown").replaceAll("_", " ");
  return `<span class="status-pill status-${status}">${label}</span>`;
}

function setLoginLoading(isLoading) {
  state.isSubmitting = isLoading;
  submitButton.disabled = isLoading;
  submitButton.textContent = isLoading ? "Проверяю..." : "Войти";
}

function setModalSubmitting(isLoading, button) {
  state.modalSubmitting = isLoading;
  button.disabled = isLoading;
  if (button === lockerSubmitButton) {
    updateLockerSubmitAvailability();
  }
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const CITY_TIMEZONES = [
  { value: "Europe/Minsk", label: "Минск (UTC+3)" },
  { value: "Europe/Moscow", label: "Москва, СПб (UTC+3)" },
  { value: "Europe/Kaliningrad", label: "Калининград (UTC+2)" },
  { value: "Europe/Samara", label: "Самара (UTC+4)" },
  { value: "Asia/Yekaterinburg", label: "Екатеринбург (UTC+5)" },
  { value: "Asia/Omsk", label: "Омск (UTC+6)" },
  { value: "Asia/Krasnoyarsk", label: "Красноярск (UTC+7)" },
  { value: "Asia/Novosibirsk", label: "Новосибирск (UTC+7)" },
  { value: "Asia/Irkutsk", label: "Иркутск (UTC+8)" },
  { value: "Asia/Yakutsk", label: "Якутск (UTC+9)" },
  { value: "Asia/Vladivostok", label: "Владивосток (UTC+10)" },
  { value: "Asia/Magadan", label: "Магадан (UTC+11)" },
  { value: "Asia/Kamchatka", label: "Камчатка (UTC+12)" },
  { value: "Asia/Almaty", label: "Алматы (UTC+5)" },
  { value: "Asia/Tashkent", label: "Ташкент (UTC+5)" },
  { value: "Asia/Tbilisi", label: "Тбилиси (UTC+4)" },
  { value: "Asia/Yerevan", label: "Ереван (UTC+4)" },
  { value: "Europe/Kyiv", label: "Киев (UTC+2)" },
  { value: "Europe/Vilnius", label: "Вильнюс (UTC+2)" },
  { value: "UTC", label: "UTC (UTC+0)" },
];
const DEFAULT_CITY_TIMEZONE = "Europe/Minsk";

const CITY_NAME_TRANSLIT_MAP = {
  а: "a", б: "b", в: "v", г: "g", д: "d", е: "e", ё: "e", ж: "zh", з: "z",
  и: "i", й: "i", к: "k", л: "l", м: "m", н: "n", о: "o", п: "p", р: "r",
  с: "s", т: "t", у: "u", ф: "f", х: "h", ц: "ts", ч: "ch", ш: "sh", щ: "sch",
  ъ: "", ы: "y", ь: "", э: "e", ю: "yu", я: "ya",
};

function slugifyForCity(input) {
  const raw = String(input || "").trim().toLowerCase();
  if (!raw) return "";
  let out = "";
  for (const ch of raw) {
    if (CITY_NAME_TRANSLIT_MAP[ch] !== undefined) {
      out += CITY_NAME_TRANSLIT_MAP[ch];
    } else if (/[a-z0-9]/.test(ch)) {
      out += ch;
    } else if (/[\s\-_]/.test(ch)) {
      out += "-";
    }
  }
  return out.replace(/-{2,}/g, "-").replace(/^-+|-+$/g, "");
}

function buildCityTimezoneOptions(selectedValue) {
  const value = (selectedValue || DEFAULT_CITY_TIMEZONE).trim();
  const known = CITY_TIMEZONES.some((tz) => tz.value === value);
  const list = known ? CITY_TIMEZONES : [{ value, label: value }, ...CITY_TIMEZONES];
  return list
    .map(
      (tz) =>
        `<option value="${escapeHtml(tz.value)}"${tz.value === value ? " selected" : ""}>${escapeHtml(tz.label)}</option>`,
    )
    .join("");
}

function populateCityTimezoneSelect(selectEl, selectedValue) {
  if (!selectEl) return;
  selectEl.innerHTML = buildCityTimezoneOptions(selectedValue);
}

function parseUuidMultiline(value) {
  const raw = String(value || "").trim();
  if (!raw) {
    return [];
  }
  const parts = raw
    .split(/[\s,;]+/)
    .map((x) => x.trim())
    .filter(Boolean);
  const out = [];
  const seen = new Set();
  for (const token of parts) {
    if (!UUID_RE.test(token)) {
      throw new Error(`Некорректный UUID: ${token}`);
    }
    const normalized = token.toLowerCase();
    if (seen.has(normalized)) {
      continue;
    }
    seen.add(normalized);
    out.push(token);
  }
  return out;
}

function inferImageMimeType(file) {
  const fromType = String(file?.type || "").toLowerCase();
  if (fromType) {
    return fromType;
  }
  const name = String(file?.name || "").toLowerCase();
  if (name.endsWith(".jpg") || name.endsWith(".jpeg")) {
    return "image/jpeg";
  }
  if (name.endsWith(".png")) {
    return "image/png";
  }
  if (name.endsWith(".webp")) {
    return "image/webp";
  }
  return "";
}

function pickFiles({ multiple = false, accept = "image/*" } = {}) {
  return new Promise((resolve) => {
    const input = document.createElement("input");
    input.type = "file";
    input.accept = accept;
    input.multiple = Boolean(multiple);
    input.style.position = "fixed";
    input.style.left = "-9999px";
    document.body.appendChild(input);
    input.addEventListener(
      "change",
      () => {
        const files = Array.from(input.files || []);
        input.remove();
        resolve(files);
      },
      { once: true },
    );
    input.click();
  });
}

async function uploadAdminProductImageFile(file, kind) {
  const mimeType = inferImageMimeType(file);
  if (!["image/jpeg", "image/png", "image/webp"].includes(mimeType)) {
    throw new Error("Допустимы только JPG/PNG/WEBP.");
  }
  const presignPayload = await authorizedRequest("/api/admin/uploads/presign", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      fileName: file.name || "image",
      mimeType,
      fileSize: Number(file.size) || 0,
      kind,
    }),
  });
  const presignData = presignPayload?.data || {};
  if (!presignData.uploadUrl || !presignData.fileId) {
    throw new Error("Не удалось получить ссылку загрузки.");
  }
  // Если backend вернул относительный путь (filesystem-провайдер) — дополняем апи-origin'ом.
  const uploadTargetUrl =
    presignData.uploadUrl.startsWith("http://") || presignData.uploadUrl.startsWith("https://")
      ? presignData.uploadUrl
      : apiUrl(presignData.uploadUrl);
  const uploadResp = await fetch(uploadTargetUrl, {
    method: presignData.method || "PUT",
    headers: presignData.headers || { "Content-Type": mimeType },
    body: file,
  });
  if (!uploadResp.ok) {
    throw new Error("Ошибка загрузки файла в хранилище.");
  }
  return String(presignData.fileId);
}

function _portNumber(loc) {
  if (loc.port) {
    return parseInt(loc.port, 10);
  }
  return loc.protocol === "https:" ? 443 : 80;
}

function _assumeApiOnSameHostPort8000(loc) {
  const { protocol, hostname } = loc;
  if (protocol === "file:" || !hostname) {
    return false;
  }
  const pn = _portNumber(loc);
  if (pn === 8000 || pn === 80 || pn === 443) {
    return false;
  }
  if (hostname === "localhost" || hostname === "127.0.0.1") {
    return true;
  }
  if (/^(192\.168\.|10\.|172\.(1[6-9]|2[0-9]|3[01])\.)/.test(hostname)) {
    return true;
  }
  return false;
}

function apiBaseOrigin() {
  if (typeof window.__POSTAMATS_API_ORIGIN__ === "string" && window.__POSTAMATS_API_ORIGIN__.trim()) {
    return normalizeApiBaseOrigin(window.__POSTAMATS_API_ORIGIN__);
  }
  try {
    const fromSession = sessionStorage.getItem(API_ORIGIN_STORAGE_KEY);
    if (fromSession && fromSession.trim()) {
      return normalizeApiBaseOrigin(fromSession.trim());
    }
    const fromLocal = localStorage.getItem(API_ORIGIN_STORAGE_KEY);
    if (fromLocal && fromLocal.trim()) {
      return normalizeApiBaseOrigin(fromLocal.trim());
    }
  } catch (_) {
    /* ignore */
  }
  const meta = document.querySelector('meta[name="postamats-api-origin"]');
  if (meta && meta.getAttribute("content") && meta.getAttribute("content").trim()) {
    return normalizeApiBaseOrigin(meta.getAttribute("content").trim());
  }
  const loc = window.location;
  const { protocol, hostname } = loc;
  if (protocol === "file:" || !hostname) {
    return normalizeApiBaseOrigin("http://127.0.0.1:8000");
  }
  if (_assumeApiOnSameHostPort8000(loc)) {
    return normalizeApiBaseOrigin(`${protocol}//${hostname}:8000`);
  }
  const p = loc.port ? `:${loc.port}` : "";
  return normalizeApiBaseOrigin(`${protocol}//${hostname}${p}`);
}

function apiUrl(path) {
  const normalized = path.startsWith("/") ? path : `/${path}`;
  return new URL(normalized, `${apiBaseOrigin()}/`).href;
}

async function parseError(response) {
  try {
    const payload = await response.json();
    if (payload && typeof payload.detail === "string") {
      return payload.detail;
    }
    if (Array.isArray(payload?.detail)) {
      const first = payload.detail[0];
      if (first && typeof first.msg === "string") {
        return first.msg;
      }
    }
  } catch (error) {
    console.error(error);
  }
  return "Не удалось выполнить запрос";
}

function resourcePathFromResolvedUrl(resolvedUrl) {
  try {
    const u = new URL(resolvedUrl);
    return u.pathname + u.search;
  } catch (_) {
    return resolvedUrl;
  }
}

function humanizeApiErrorMessage(message, resourcePath) {
  const m = (message || "").trim();
  const pathHint = resourcePath ? ` Путь: ${resourcePath}.` : "";
  if (/^not\s*found$/i.test(m)) {
    let base;
    try {
      base = apiBaseOrigin();
    } catch (_) {
      base = "(не удалось определить)";
    }
    let pageOrigin = "";
    try {
      pageOrigin = `${window.location.protocol}//${window.location.host}`;
    } catch (_) {
      pageOrigin = "";
    }
    const sameHost =
      pageOrigin && base && pageOrigin.replace(/\/$/, "") === String(base).replace(/\/$/, "");
    if (sameHost) {
      return `API вернуло 404.${pathHint} Частая причина — в настройках указан URL с «/admin» (нужен только корень API, например http://127.0.0.1:8000). Перезапустите backend с актуальным кодом, если маршрутов каталога ещё нет.`;
    }
    return `Запрос ушёл на ${base}, ответ «Not Found».${pathHint} Если админка с другого порта — ?apiOrigin=http://127.0.0.1:8000 или meta postamats-api-origin / window.__POSTAMATS_API_ORIGIN__ (без /admin в конце).`;
  }
  return message;
}

async function fetchJson(url, options = {}) {
  const resolvedUrl =
    url.startsWith("http://") || url.startsWith("https://") ? url : apiUrl(url);
  const response = await fetch(resolvedUrl, options);
  if (!response.ok) {
    throw new Error(
      humanizeApiErrorMessage(await parseError(response), resourcePathFromResolvedUrl(resolvedUrl)),
    );
  }
  if (response.status === 204) {
    return null;
  }
  return response.json();
}

async function fetchCurrentAdmin(accessToken) {
  const payload = await fetchJson("/api/admin/auth/me", {
    method: "GET",
    headers: {
      Authorization: `Bearer ${accessToken}`,
    },
  });
  return payload.data.admin;
}

async function refreshSession() {
  const payload = await fetchJson("/api/admin/auth/refresh", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${state.refreshToken}`,
    },
  });
  state.accessToken = payload.data.accessToken;
  state.refreshToken = payload.data.refreshToken;
  state.admin = payload.data.admin;
  saveSession();
}

async function authorizedRequest(url, options = {}, allowRetry = true) {
  const resolvedUrl =
    url.startsWith("http://") || url.startsWith("https://") ? url : apiUrl(url);
  const headers = new Headers(options.headers || {});
  headers.set("Authorization", `Bearer ${state.accessToken}`);

  const response = await fetch(resolvedUrl, {
    ...options,
    headers,
  });

  if (response.status === 401 && allowRetry && state.refreshToken) {
    try {
      await refreshSession();
    } catch (error) {
      // Сессию отозвали (сменили пароль или выключили доступ) — панель
      // должна сразу вернуться на экран входа, а не сыпать ошибками.
      console.error(error);
      handleAccessRevoked();
      throw new Error("Сессия закрыта, войдите заново");
    }
    return authorizedRequest(url, options, false);
  }

  if (!response.ok) {
    const detail = await parseError(response);
    if (response.status === 403 && detail === "ACCESS_DISABLED") {
      // Доступ выключили из раздела «Франшизы» — сразу на экран входа,
      // иначе панель осталась бы висеть с бесполезными ошибками.
      handleAccessRevoked();
      throw new Error("Доступ отключён администратором");
    }
    throw new Error(
      humanizeApiErrorMessage(detail, resourcePathFromResolvedUrl(resolvedUrl)),
    );
  }

  if (response.status === 204) {
    return null;
  }

  return response.json();
}

function showAuthScreen() {
  authScreen.classList.remove("hidden");
  appShell.classList.add("hidden");
  closePhotoLightbox({ restoreFocus: false });
  closeModal();
}

function handleAccessRevoked() {
  clearSession();
  showAuthScreen();
  setActiveSection("home");
}

function showAppShell() {
  authScreen.classList.add("hidden");
  appShell.classList.remove("hidden");
  adminBadgeName.textContent = state.admin ? state.admin.name : "Admin";
  applyRoleVisibility();
}

const FRANCHISE_HIDDEN_SECTIONS = ["cities", "catalog", "feedback", "audit", "franchises"];
const SUPER_ADMIN_ONLY_SECTIONS = ["franchises"];

// Раздел «Обратная связь» живёт в собственной IIFE ниже по файлу; сюда он
// кладёт хендл, чтобы deep-link из уведомления мог открыть карточку.
let feedbackSection = null;

function adminRole() {
  return (state.admin && state.admin.role) || "";
}

function isFranchiseAdmin() {
  return adminRole() === "franchise";
}

/** Города текущего франчайзи (пустой массив — не франшиза). */
function franchiseCityIds() {
  if (!isFranchiseAdmin()) {
    return [];
  }
  return ((state.admin && state.admin.cities) || []).map((city) => String(city.id));
}

/** Подпись скоупа: «Псков» или «Псков, Великие Луки». */
function franchiseCityNames() {
  return ((state.admin && state.admin.cities) || [])
    .map((city) => city.name)
    .filter(Boolean)
    .join(", ");
}

/** Прячет разделы и кнопки, недоступные текущей роли. */
function applyRoleVisibility() {
  const franchise = isFranchiseAdmin();
  const superAdmin = adminRole() === "super_admin";

  navLinks.forEach((link) => {
    const section = link.dataset.section;
    let hidden = false;
    if (franchise && FRANCHISE_HIDDEN_SECTIONS.includes(section)) {
      hidden = true;
    }
    if (!superAdmin && SUPER_ADMIN_ONLY_SECTIONS.includes(section)) {
      hidden = true;
    }
    link.classList.toggle("hidden", hidden);
  });

  document.querySelectorAll("[data-franchise-hidden]").forEach((el) => {
    el.classList.toggle("hidden", franchise);
  });
  document.querySelectorAll("[data-franchise-only]").forEach((el) => {
    el.classList.toggle("hidden", !franchise);
  });

  const badgeScope = document.getElementById("admin-badge-scope");
  if (badgeScope) {
    const cityNames = franchiseCityNames();
    badgeScope.textContent = franchise && cityNames ? `Франшиза · ${cityNames}` : "";
    badgeScope.classList.toggle("hidden", !franchise || !cityNames);
  }

  // Если активный раздел стал недоступен (например, после смены аккаунта),
  // возвращаемся на главную.
  const activeLink = navLinks.find((link) => link.dataset.section === state.activeSection);
  if (activeLink && activeLink.classList.contains("hidden")) {
    setActiveSection("home");
  }
}

function setActiveSection(sectionName) {
  // Скрытый для роли раздел не открываем даже по прямой ссылке (?section=).
  const requestedLink = navLinks.find((link) => link.dataset.section === sectionName);
  if (requestedLink && requestedLink.classList.contains("hidden")) {
    sectionName = "home";
  }
  state.activeSection = sectionName;
  navLinks.forEach((link) => {
    link.classList.toggle("is-active", link.dataset.section === sectionName);
  });
  sectionPanels.forEach((panel) => {
    panel.classList.toggle("hidden", panel.dataset.sectionPanel !== sectionName);
  });
}

function openModal(modalType) {
  modalBackdrop.classList.remove("hidden");
  cityModal.classList.add("hidden");
  lockerModal.classList.add("hidden");
  if (userDetailModal) {
    userDetailModal.classList.add("hidden");
  }
  if (lockerDetailModal) {
    lockerDetailModal.classList.add("hidden");
  }
  if (cityDetailModal) {
    cityDetailModal.classList.add("hidden");
  }
  if (rentalDetailModal) {
    rentalDetailModal.classList.add("hidden");
  }
  if (productDetailModal) {
    productDetailModal.classList.add("hidden");
  }
  if (productCategoryModal) {
    productCategoryModal.classList.add("hidden");
  }

  if (modalType === "city") {
    prepareCityCreateModal();
    cityModal.classList.remove("hidden");
  }

  if (modalType === "locker") {
    populateLockerCitySelect();
    resetLockerCreateState({ preserveCity: true });
    lockerModal.classList.remove("hidden");
    if (lockerCitySelect.value) {
      loadExternalLockerCandidates();
    }
  }

  if (modalType === "product-category" && productCategoryModal) {
    productCategoryModal.classList.remove("hidden");
  }

  if (modalType === "franchise") {
    // Раздел франшиз живёт отдельным модулем внизу файла.
    window.openFranchiseCreateModal?.();
  }
}

function closeModal() {
  modalBackdrop.classList.add("hidden");
  // Модалки, добавленные отдельными модулями (франшизы), закрываем скопом.
  modalBackdrop
    .querySelectorAll(".modal-card")
    .forEach((card) => card.classList.add("hidden"));
  cityModal.classList.add("hidden");
  lockerModal.classList.add("hidden");
  if (userDetailModal) {
    userDetailModal.classList.add("hidden");
  }
  if (lockerDetailModal) {
    lockerDetailModal.classList.add("hidden");
  }
  if (cityDetailModal) {
    cityDetailModal.classList.add("hidden");
  }
  if (rentalDetailModal) {
    rentalDetailModal.classList.add("hidden");
  }
  if (productDetailModal) {
    productDetailModal.classList.add("hidden");
  }
  if (productCategoryModal) {
    productCategoryModal.classList.add("hidden");
  }
  state.userDetail = null;
  state.lockerDetail = null;
  state.cityDetail = null;
  state.rentalDetail = null;
  state.productDetail = null;
  state.productDetailIsNew = false;
  resetLockerCreateState();
  if (userDetailBody) {
    userDetailBody.innerHTML = "";
  }
  if (lockerDetailBody) {
    lockerDetailBody.innerHTML = "";
  }
  if (cityDetailBody) {
    cityDetailBody.innerHTML = "";
  }
  if (rentalDetailBody) {
    rentalDetailBody.innerHTML = "";
  }
  if (productDetailBody) {
    productDetailBody.innerHTML = "";
  }
  const inventoryPlaceModalEl = document.getElementById("inventory-place-modal");
  const inventoryServiceModalEl = document.getElementById("inventory-service-modal");
  if (inventoryPlaceModalEl) {
    inventoryPlaceModalEl.classList.add("hidden");
  }
  if (inventoryServiceModalEl) {
    inventoryServiceModalEl.classList.add("hidden");
  }
  if (state.inventory) {
    state.inventory.activeCellId = "";
    state.inventory.selectedProductId = "";
    state.inventory.isConfirming = false;
  }
}

// =====================
// Просмотр фото возврата (лайтбокс)
// =====================
// Лайтбокс — не .modal-card: любая модалка при открытии прячет соседние
// карточки, а closeModal() гасит всё внутри #modal-backdrop. Поэтому он
// лежит отдельным слоем на уровне body, и карточка аренды под ним остаётся.

const photoLightboxState = {
  photos: [],
  index: 0,
  opener: null,
  touchStartX: null,
};

let photoLightboxEls = null;

function getPhotoLightboxEls() {
  if (photoLightboxEls) {
    return photoLightboxEls;
  }
  const root = document.getElementById("photo-lightbox");
  if (!root) {
    return null;
  }
  photoLightboxEls = {
    root,
    stage: root.querySelector("[data-lightbox-stage]"),
    image: document.getElementById("photo-lightbox-image"),
    counter: document.getElementById("photo-lightbox-counter"),
    meta: document.getElementById("photo-lightbox-meta"),
    note: document.getElementById("photo-lightbox-note"),
    original: document.getElementById("photo-lightbox-original"),
    strip: document.getElementById("photo-lightbox-strip"),
    prev: root.querySelector("[data-lightbox-prev]"),
    next: root.querySelector("[data-lightbox-next]"),
    close: root.querySelector("[data-lightbox-close]"),
  };
  return photoLightboxEls;
}

/**
 * Ссылка на файл для src/href. public_media_url на filesystem-хранилище
 * отдаёт путь от корня API (/assets/runtime-uploads/…), а админка может
 * жить на другом origin — дополняем так же, как uploadUrl при загрузке.
 */
function resolveMediaUrl(url) {
  const raw = String(url ?? "").trim();
  if (!raw) {
    return "";
  }
  if (/^https?:\/\//i.test(raw) || raw.startsWith("//")) {
    return raw;
  }
  // Любая другая схема (javascript:, data: …) — это не ссылка на наш файл.
  if (/^[a-z][a-z0-9+.-]*:/i.test(raw)) {
    return "";
  }
  return apiUrl(raw);
}

function isPhotoLightboxOpen() {
  const els = getPhotoLightboxEls();
  return Boolean(els && !els.root.classList.contains("hidden"));
}

/**
 * photos — [{id, url}] как в API; startIndex — индекс в этом же массиве.
 * meta и note кладутся через textContent, экранировать их не нужно.
 */
function openPhotoLightbox(photos, startIndex = 0, { meta = "", note = "" } = {}, opener = null) {
  const els = getPhotoLightboxEls();
  const source = Array.isArray(photos) ? photos : [];
  const startId = source[startIndex]?.id;
  const list = source
    .map((photo) => ({ id: String(photo?.id || ""), src: resolveMediaUrl(photo?.url) }))
    .filter((photo) => photo.src);
  if (!els || !list.length) {
    showToast("error", "У фото нет публичной ссылки — открыть не получится.");
    return;
  }

  photoLightboxState.photos = list;
  photoLightboxState.opener =
    opener instanceof HTMLElement
      ? opener
      : document.activeElement instanceof HTMLElement
        ? document.activeElement
        : null;

  els.meta.textContent = meta || "";
  els.meta.classList.toggle("hidden", !meta);
  els.note.textContent = note || "";
  els.note.classList.toggle("hidden", !note);

  const single = list.length < 2;
  els.prev.classList.toggle("hidden", single);
  els.next.classList.toggle("hidden", single);
  els.strip.classList.toggle("hidden", single);
  els.strip.innerHTML = single
    ? ""
    : list
        .map(
          (photo, index) => `
            <button type="button" class="photo-lightbox__thumb" data-lightbox-index="${index}" aria-label="Фото ${index + 1} из ${list.length}">
              <img src="${escapeHtml(photo.src)}" alt="" loading="lazy" decoding="async" />
            </button>
          `,
        )
        .join("");

  const found = list.findIndex((photo) => startId && photo.id === String(startId));
  els.root.classList.remove("hidden");
  document.documentElement.classList.add("photo-lightbox-open");
  showPhotoLightboxIndex(found >= 0 ? found : 0);
  els.close.focus({ preventScroll: true });
}

function showPhotoLightboxIndex(nextIndex) {
  const els = getPhotoLightboxEls();
  const list = photoLightboxState.photos;
  if (!els || !list.length) {
    return;
  }
  const index = ((nextIndex % list.length) + list.length) % list.length;
  photoLightboxState.index = index;
  const photo = list[index];

  if (els.image.getAttribute("src") !== photo.src) {
    els.stage.classList.remove("is-broken");
    els.stage.classList.add("is-loading");
    els.image.setAttribute("src", photo.src);
    if (els.image.complete && els.image.naturalWidth) {
      els.stage.classList.remove("is-loading");
    }
  } else if (els.image.complete) {
    // Тот же кадр ещё раз (клик по активной миниатюре): load/error уже не
    // придут, поэтому состояние берём у самой картинки, а не сбрасываем.
    els.stage.classList.remove("is-loading");
    els.stage.classList.toggle("is-broken", !els.image.naturalWidth);
  }
  els.image.alt = `Фото ${index + 1} из ${list.length}`;
  els.counter.textContent = list.length > 1 ? `${index + 1} / ${list.length}` : "";
  els.original.href = photo.src;

  els.strip.querySelectorAll("[data-lightbox-index]").forEach((thumb) => {
    const active = Number(thumb.getAttribute("data-lightbox-index")) === index;
    thumb.classList.toggle("is-active", active);
    if (active) {
      thumb.setAttribute("aria-current", "true");
      thumb.scrollIntoView({ block: "nearest", inline: "nearest" });
    } else {
      thumb.removeAttribute("aria-current");
    }
  });

  // Соседние кадры подгружаем заранее, чтобы стрелки листали без пустой паузы.
  if (list.length > 1) {
    [index - 1, index + 1].forEach((i) => {
      const neighbour = list[(i + list.length) % list.length];
      const preload = new Image();
      preload.src = neighbour.src;
    });
  }
}

function closePhotoLightbox({ restoreFocus = true } = {}) {
  const els = getPhotoLightboxEls();
  if (!els || els.root.classList.contains("hidden")) {
    return;
  }
  els.root.classList.add("hidden");
  document.documentElement.classList.remove("photo-lightbox-open");
  els.image.removeAttribute("src");
  els.stage.classList.remove("is-loading", "is-broken");
  els.strip.innerHTML = "";
  const opener = photoLightboxState.opener;
  photoLightboxState.photos = [];
  photoLightboxState.opener = null;
  if (restoreFocus && opener && opener.isConnected) {
    opener.focus({ preventScroll: true });
  }
}

(function bindPhotoLightbox() {
  const els = getPhotoLightboxEls();
  if (!els) {
    return;
  }

  els.image.addEventListener("load", () => {
    els.stage.classList.remove("is-loading");
  });
  els.image.addEventListener("error", () => {
    if (!els.image.getAttribute("src")) {
      return;
    }
    els.stage.classList.remove("is-loading");
    els.stage.classList.add("is-broken");
  });

  els.root.addEventListener("click", (event) => {
    const target = clickTargetElement(event);
    if (!target) {
      return;
    }
    if (target.closest("[data-lightbox-close]")) {
      closePhotoLightbox();
      return;
    }
    if (target.closest("[data-lightbox-prev]")) {
      showPhotoLightboxIndex(photoLightboxState.index - 1);
      return;
    }
    if (target.closest("[data-lightbox-next]")) {
      showPhotoLightboxIndex(photoLightboxState.index + 1);
      return;
    }
    const thumb = target.closest("[data-lightbox-index]");
    if (thumb) {
      showPhotoLightboxIndex(Number(thumb.getAttribute("data-lightbox-index")) || 0);
      return;
    }
    // Клик мимо кадра и кнопок — по затемнению — закрывает просмотр.
    if (target === els.root || target.hasAttribute("data-lightbox-backdrop")) {
      closePhotoLightbox();
    }
  });

  // Свайп по кадру на телефоне листает фото.
  els.stage.addEventListener(
    "touchstart",
    (event) => {
      photoLightboxState.touchStartX = event.touches.length === 1 ? event.touches[0].clientX : null;
    },
    { passive: true },
  );
  els.stage.addEventListener(
    "touchend",
    (event) => {
      const startX = photoLightboxState.touchStartX;
      photoLightboxState.touchStartX = null;
      if (startX === null || photoLightboxState.photos.length < 2 || !event.changedTouches.length) {
        return;
      }
      const dx = event.changedTouches[0].clientX - startX;
      if (Math.abs(dx) < 40) {
        return;
      }
      showPhotoLightboxIndex(photoLightboxState.index + (dx < 0 ? 1 : -1));
    },
    { passive: true },
  );

  document.addEventListener("keydown", (event) => {
    if (!isPhotoLightboxOpen()) {
      return;
    }
    if (event.key === "Escape") {
      event.preventDefault();
      closePhotoLightbox();
      return;
    }
    if (event.key === "ArrowLeft" || event.key === "ArrowRight") {
      if (photoLightboxState.photos.length > 1) {
        event.preventDefault();
        showPhotoLightboxIndex(photoLightboxState.index + (event.key === "ArrowLeft" ? -1 : 1));
      }
      return;
    }
    if (event.key === "Tab") {
      // Фокус не уходит под затемнение, в карточку аренды.
      const focusables = Array.from(els.root.querySelectorAll("a[href], button:not([disabled])")).filter(
        (el) => el.getClientRects().length > 0,
      );
      if (!focusables.length) {
        return;
      }
      const first = focusables[0];
      const last = focusables[focusables.length - 1];
      const active = document.activeElement;
      if (event.shiftKey && (active === first || !els.root.contains(active))) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && (active === last || !els.root.contains(active))) {
        event.preventDefault();
        first.focus();
      }
    }
  });
})();

function populateLockerCitySelect() {
  const currentValue = lockerCitySelect.value;
  lockerCitySelect.innerHTML = "";

  if (!state.cities.length) {
    const option = document.createElement("option");
    option.value = "";
    option.textContent = "Сначала добавьте город";
    lockerCitySelect.appendChild(option);
    lockerSubmitButton.disabled = true;
    return;
  }

  state.cities.forEach((city) => {
    const option = document.createElement("option");
    option.value = city.id;
    option.textContent = city.name;
    if (String(city.id) === String(currentValue)) {
      option.selected = true;
    }
    lockerCitySelect.appendChild(option);
  });
  if (!lockerCitySelect.value && state.cities[0]) {
    lockerCitySelect.value = state.cities[0].id;
  }
  updateLockerSubmitAvailability();
}

function setLockerDiscoveryLoading(isLoading) {
  if (!lockerDiscoveryButton) {
    return;
  }
  lockerDiscoveryButton.disabled = isLoading;
  lockerDiscoveryButton.textContent = isLoading ? "Ищем..." : "Найти постаматы";
}

function setLockerDiscoveryState(message = "") {
  if (!lockerDiscoveryState) {
    return;
  }
  const text = String(message || "").trim();
  lockerDiscoveryState.textContent = text;
  lockerDiscoveryState.classList.toggle("hidden", !text);
}

function updateLockerSubmitAvailability() {
  if (!lockerSubmitButton) {
    return;
  }
  lockerSubmitButton.disabled = Boolean(
    state.modalSubmitting || !state.cities.length || !state.selectedExternalLockerCandidate,
  );
}

function resetLockerCreateState({ preserveCity = false } = {}) {
  state.externalLockerCandidates = [];
  state.hasLoadedExternalLockerCandidates = false;
  state.selectedExternalLockerCandidate = null;

  if (lockerCandidatesList) {
    lockerCandidatesList.innerHTML = "";
  }
  if (lockerCandidatesEmpty) {
    lockerCandidatesEmpty.classList.remove("hidden");
    lockerCandidatesEmpty.textContent = lockerCitySelect.value
      ? "Нажмите «Найти постаматы», чтобы загрузить доступные точки."
      : "Сначала выберите город и загрузите список точек.";
  }
  setLockerDiscoveryState("");

  if (lockerForm && !preserveCity) {
    lockerForm.reset();
  }

  if (lockerNameInput) {
    lockerNameInput.value = "";
  }
  if (lockerAddressInput) {
    lockerAddressInput.value = "";
  }
  if (lockerForm?.elements?.status) {
    lockerForm.elements.status.value = "online";
  }

  updateLockerSubmitAvailability();
}

function selectExternalLockerCandidate(candidateId) {
  const candidate = state.externalLockerCandidates.find(
    (item) => String(item.externalLockerId) === String(candidateId),
  );
  state.selectedExternalLockerCandidate = candidate || null;

  if (candidate) {
    lockerNameInput.value = candidate.name || "";
    lockerAddressInput.value = candidate.address || "";
    setLockerDiscoveryState(
      `Выбран постамат ${candidate.name}. При необходимости поменяйте название и нажмите «Создать постамат».`,
    );
  } else {
    lockerNameInput.value = "";
    lockerAddressInput.value = "";
  }

  renderLockerCandidates();
  updateLockerSubmitAvailability();
}

function renderLockerCandidates() {
  if (!lockerCandidatesList || !lockerCandidatesEmpty) {
    return;
  }

  lockerCandidatesList.innerHTML = "";

  if (!lockerCitySelect.value) {
    lockerCandidatesEmpty.classList.remove("hidden");
    lockerCandidatesEmpty.textContent = "Сначала выберите город и загрузите список точек.";
    updateLockerSubmitAvailability();
    return;
  }

  if (!state.hasLoadedExternalLockerCandidates) {
    lockerCandidatesEmpty.classList.remove("hidden");
    lockerCandidatesEmpty.textContent = "Нажмите «Найти постаматы», чтобы загрузить доступные точки.";
    updateLockerSubmitAvailability();
    return;
  }

  if (!state.externalLockerCandidates.length) {
    lockerCandidatesEmpty.classList.remove("hidden");
    lockerCandidatesEmpty.textContent = "Новых постаматов для этого города не найдено.";
    updateLockerSubmitAvailability();
    return;
  }

  lockerCandidatesEmpty.classList.add("hidden");
  lockerCandidatesList.innerHTML = state.externalLockerCandidates
    .map((candidate) => {
      const isSelected =
        state.selectedExternalLockerCandidate &&
        String(state.selectedExternalLockerCandidate.externalLockerId) ===
          String(candidate.externalLockerId);
      return `
        <label class="locker-candidate-card${isSelected ? " is-selected" : ""}">
          <div class="locker-candidate-top">
            <div>
              <p class="locker-candidate-title">${escapeHtml(candidate.name || "Постамат")}</p>
              <p class="locker-candidate-address">${escapeHtml(candidate.address || "Адрес не указан")}</p>
            </div>
            <input
              class="locker-candidate-radio"
              type="radio"
              name="locker-candidate"
              value="${escapeHtml(candidate.externalLockerId)}"
              ${isSelected ? "checked" : ""}
            />
          </div>
          <p class="locker-candidate-meta">
            ${escapeHtml(candidate.cityName || "Без города")} · ${escapeHtml(candidate.provider || "esi")} · ID ${escapeHtml(candidate.externalLockerId)}
          </p>
        </label>
      `;
    })
    .join("");

  updateLockerSubmitAvailability();
}

async function loadExternalLockerCandidates() {
  const cityId = String(lockerCitySelect?.value || "").trim();
  if (!cityId) {
    resetLockerCreateState({ preserveCity: true });
    showToast("error", "Сначала выберите город.");
    return;
  }

  state.externalLockerCandidates = [];
  state.hasLoadedExternalLockerCandidates = false;
  state.selectedExternalLockerCandidate = null;
  if (lockerNameInput) {
    lockerNameInput.value = "";
  }
  if (lockerAddressInput) {
    lockerAddressInput.value = "";
  }
  renderLockerCandidates();
  setLockerDiscoveryLoading(true);
  setLockerDiscoveryState("Запрашиваем постаматы по API...");

  try {
    const payload = await authorizedRequest(
      `/api/admin/lockers/external-candidates?cityId=${encodeURIComponent(cityId)}`,
    );
    state.externalLockerCandidates = payload.data.items || [];
    state.hasLoadedExternalLockerCandidates = true;
    renderLockerCandidates();

    if (state.externalLockerCandidates.length) {
      setLockerDiscoveryState(
        `Найдено ${formatNumber(state.externalLockerCandidates.length)} новых постаматов. Выберите нужный вариант.`,
      );
      selectExternalLockerCandidate(state.externalLockerCandidates[0].externalLockerId);
    } else {
      setLockerDiscoveryState("API не вернул новых постаматов для выбранного города.");
    }
  } catch (error) {
    console.error(error);
    state.externalLockerCandidates = [];
    state.hasLoadedExternalLockerCandidates = true;
    state.selectedExternalLockerCandidate = null;
    renderLockerCandidates();
    setLockerDiscoveryState("Не удалось получить список постаматов.");
    showToast("error", error.message || "Не удалось загрузить постаматы");
  } finally {
    setLockerDiscoveryLoading(false);
    updateLockerSubmitAvailability();
  }
}

function renderOverview() {
  const metrics = state.overview?.metrics || {
    users: 0,
    cities: 0,
    lockers: 0,
    newUsersLast14Days: 0,
  };
  const series = state.overview?.userGrowth || [];

  usersMetric.textContent = formatNumber(metrics.users);
  citiesMetric.textContent = formatNumber(metrics.cities);
  lockersMetric.textContent = formatNumber(metrics.lockers);
  growthSummary.textContent = `${formatNumber(metrics.newUsersLast14Days)} новых пользователей`;

  if (!series.length) {
    growthChart.innerHTML = `<div class="empty-state">Нет данных для диаграммы.</div>`;
    return;
  }

  const maxCount = Math.max(...series.map((item) => item.count), 1);
  growthChart.innerHTML = series
    .map((item) => {
      const height = Math.max((item.count / maxCount) * 100, item.count > 0 ? 12 : 4);
      return `
        <div class="chart-column">
          <span class="chart-value">${item.count}</span>
          <div class="chart-bar-shell">
            <div class="chart-bar-fill" style="height: ${height}%"></div>
          </div>
          <span class="chart-label">${item.label}</span>
        </div>
      `;
    })
    .join("");
}

function syncUsersPageForFilters() {
  const ctx = `${state.usersSearchQuery}|${state.usersFilterVerification}|${state.usersFilterBlocked}`;
  if (ctx !== state.usersListKey) {
    state.usersPage = 1;
    state.usersListKey = ctx;
  }
}

function syncProductsPageForFilters() {
  const ctx = `${state.productsSearch}|${state.productsFilterActive}`;
  if (ctx !== state.productsListKey) {
    state.productsMeta.page = 1;
    state.productsListKey = ctx;
  }
}

function buildAdminUsersPath() {
  const params = new URLSearchParams();
  params.set("page", String(state.usersPage || 1));
  const q = state.usersSearchQuery.trim();
  if (q) {
    params.set("q", q);
    params.set("limit", "50");
  } else {
    params.set("limit", "20");
  }
  if (state.usersFilterVerification) {
    params.set("verificationStatus", state.usersFilterVerification);
  }
  if (state.usersFilterBlocked === "true" || state.usersFilterBlocked === "false") {
    params.set("isBlocked", state.usersFilterBlocked);
  }
  return `/api/admin/users?${params.toString()}`;
}

function usersHasActiveFilters() {
  return Boolean(
    state.usersSearchQuery.trim() ||
      state.usersFilterVerification ||
      state.usersFilterBlocked,
  );
}

function renderUsers() {
  usersTotal.textContent = `${formatNumber(state.usersMeta.total || 0)} пользователей`;
  usersTableBody.innerHTML = "";

  if (!state.users.length) {
    usersEmpty.classList.remove("hidden");
    usersEmpty.textContent = usersHasActiveFilters()
      ? "По запросу или фильтрам ничего не найдено."
      : "Пока нет пользователей.";
  } else {
    usersEmpty.classList.add("hidden");
    usersTableBody.innerHTML = state.users
      .map(
        (user) => `
        <tr>
          <td>
            <strong>${escapeHtml(user.name)}</strong>
            <div class="section-meta">${escapeHtml(user.email || "Без email")}</div>
          </td>
          <td>${escapeHtml(user.phone)}</td>
          <td>${escapeHtml(user.preferredCityName || "—")}</td>
          <td>${renderStatusPill(user.verificationStatus)}</td>
          <td>${formatDate(user.createdAt)}</td>
          <td class="data-table-col-actions">
            <button type="button" class="ghost-button table-inline-button" data-open-user="${escapeHtml(user.id)}">
              Открыть
            </button>
          </td>
        </tr>
      `,
      )
      .join("");
  }

  const total = state.usersMeta.total ?? state.users.length;
  const page = state.usersMeta.page ?? state.usersPage ?? 1;
  const limit = state.usersMeta.limit ?? 20;
  if (usersPageLabel) {
    const pages = Math.max(1, Math.ceil(total / limit) || 1);
    usersPageLabel.textContent = `Стр. ${page} из ${pages}`;
  }
  if (usersPrevPage) {
    usersPrevPage.disabled = page <= 1;
  }
  if (usersNextPage) {
    usersNextPage.disabled = page * limit >= total;
  }
}

function renderVerificationQueue() {
  if (!verificationTableBody || !verificationEmpty || !verificationCount) {
    return;
  }
  verificationCount.textContent = `${formatNumber(state.verificationQueue.length)} заявок`;
  verificationTableBody.innerHTML = "";

  if (!state.verificationQueue.length) {
    verificationEmpty.classList.remove("hidden");
    return;
  }

  verificationEmpty.classList.add("hidden");
  verificationTableBody.innerHTML = state.verificationQueue
    .map(
      (item) => `
        <tr>
          <td>
            <strong>${escapeHtml(item.userName)}</strong>
            <div class="section-meta">${escapeHtml(item.userEmail || "Без email")}</div>
          </td>
          <td>${escapeHtml(item.userPhone)}</td>
          <td>${escapeHtml(item.documentType)} · ${escapeHtml(item.documentNumber)}</td>
          <td>${formatDateTime(item.createdAt)}</td>
          <td class="data-table-col-actions">
            <button type="button" class="ghost-button table-inline-button" data-open-user="${item.userId}">
              Карточка
            </button>
          </td>
        </tr>
      `,
    )
    .join("");
}

function docLinkRow(label, url) {
  if (url) {
    const safe = escapeHtml(url);
    return `<a class="doc-link" href="${safe}" target="_blank" rel="noopener noreferrer">${label}</a>`;
  }
  return `<span class="muted-inline">нет публичной ссылки</span>`;
}

const BONUS_TYPE_LABELS = {
  order_accrual: "Начисление за аренду",
  order_spend: "Оплата заказа бонусами",
  order_spend_refund: "Возврат за отменённый заказ",
  admin_accrual: "Начисление вручную",
  admin_withdrawal: "Списание вручную",
};

/** Бонусный счёт клиента: баланс, ручные операции и история. */
function renderUserBonusBlock(bonus) {
  if (!bonus) {
    return "";
  }

  const rows = (bonus.transactions || [])
    .map((t) => {
      const rubles = (Number(t.amount) || 0) / 100;
      const sign = rubles < 0 ? "−" : "+";
      return `
      <tr>
        <td>${formatDateTime(t.createdAt)}</td>
        <td>${escapeHtml(BONUS_TYPE_LABELS[t.type] || t.type)}</td>
        <td>${sign}${formatMoney(Math.abs(rubles), "RUB")}</td>
        <td>${escapeHtml(t.comment || "—")}</td>
      </tr>
    `;
    })
    .join("");

  // Франшизе баланс показываем, но раздавать бонусы она не может: это деньги
  // всей сети, а не одного города. Бэкенд отвечает 403, здесь просто не
  // рисуем форму, чтобы кнопка не вела в отказ.
  const adjustForm = bonus.canAdjust
    ? `
      <div class="user-detail-action-row">
        <label class="field">
          <span>Сумма, ₽</span>
          <input id="user-bonus-amount" type="number" min="1" step="1" placeholder="500" />
        </label>
      </div>
      <label class="field">
        <span>Основание (видно клиенту в истории)</span>
        <input id="user-bonus-comment" type="text" placeholder="Например: компенсация за задержку" />
      </label>
      <div class="user-detail-action-row">
        <button type="button" class="primary-button" data-user-action="bonus-accrue">Начислить</button>
        <button type="button" class="table-danger-button" data-user-action="bonus-withdraw">Списать</button>
      </div>
    `
    : `<p class="muted-inline">Начисление и списание бонусов доступно администраторам сети.</p>`;

  return `
    <div class="detail-block">
      <h4 class="detail-block-title">Бонусы</h4>
      <ul class="detail-list">
        <li><span>Баланс</span><strong>${formatMoney((Number(bonus.balance) || 0) / 100, bonus.currency)}</strong></li>
      </ul>
      ${adjustForm}
      <div class="table-scroll">
        <table class="data-table data-table-compact">
          <thead>
            <tr><th>Дата</th><th>Операция</th><th>Сумма</th><th>Основание</th></tr>
          </thead>
          <tbody>${rows || `<tr><td colspan="4" class="muted-inline">Операций нет</td></tr>`}</tbody>
        </table>
      </div>
    </div>
  `;
}

function renderUserDetailModal() {
  if (!userDetailBody || !userDetailModalTitle) {
    return;
  }
  const d = state.userDetail;
  if (!d || !d.user) {
    userDetailBody.innerHTML = `<div class="empty-state">Нет данных.</div>`;
    return;
  }

  const u = d.user;
  const v = d.verification;
  userDetailModalTitle.textContent = u.name || "Пользователь";

  const canModerate = v && v.status === "pending_review";
  const moderationBlock = canModerate
    ? `
      <div class="detail-block">
        <h4 class="detail-block-title">Решение по верификации</h4>
        <div class="user-detail-action-row">
          <button type="button" class="primary-button" data-user-action="approve">Подтвердить</button>
        </div>
        <label class="field">
          <span>Причина отклонения</span>
          <textarea id="user-reject-reason" rows="3" placeholder="Обязательно при отклонении"></textarea>
        </label>
        <button type="button" class="table-danger-button" data-user-action="reject">Отклонить верификацию</button>
      </div>
    `
    : v
      ? `
      <div class="detail-block">
        <h4 class="detail-block-title">Заявка верификации</h4>
        <p>Статус: ${renderStatusPill(v.status)}</p>
        ${v.rejectReason ? `<p class="reject-reason">Причина: ${escapeHtml(v.rejectReason)}</p>` : ""}
      </div>
    `
      : `<div class="detail-block"><p class="muted-inline">Заявок верификации нет.</p></div>`;

  const verificationDocs =
    v
      ? `
    <div class="detail-block">
      <h4 class="detail-block-title">Документы</h4>
      <p class="doc-meta">${escapeHtml(v.documentType)} · ${escapeHtml(v.documentNumber)}</p>
      <div class="doc-links">
        ${docLinkRow("Лицевая сторона", v.frontUrl)}
        ${docLinkRow("Страница с пропиской", v.backUrl)}
        ${docLinkRow("Селфи", v.selfieUrl)}
      </div>
    </div>
  `
      : "";

  const blockBlock = u.isBlocked
    ? `<p class="muted-inline">Заблокирован${u.blockedReason ? `: ${escapeHtml(u.blockedReason)}` : ""}</p>`
    : `
    <div class="detail-block">
      <h4 class="detail-block-title">Блокировка</h4>
      <label class="field">
        <span>Причина (необязательно)</span>
        <input id="user-block-reason" type="text" placeholder="Кратко, зачем блокируете" />
      </label>
      <button type="button" class="table-danger-button" data-user-action="block">Заблокировать пользователя</button>
    </div>
  `;

  // Строка целиком кликабельна: карточку открывают, когда клиент написал в
  // поддержку, и оператору нужно провалиться в аренду с первого тапа — на
  // узком экране колонка с кнопкой уезжает за правый край таблицы.
  const rentalsRows = (d.rentals || [])
    .map(
      (r) => `
      <tr class="row-clickable" data-open-rental-from-user="${escapeHtml(r.id)}" title="Открыть аренду">
        <td>
          <strong>${escapeHtml(r.productName || "Товар не определён")}</strong>
          <div class="section-meta">${formatDateTime(r.startsAt || r.createdAt)} — ${formatDateTime(r.plannedEndAt)}</div>
        </td>
        <td>
          ${escapeHtml(r.pickupLockerName || "—")}
          <div class="section-meta">${escapeHtml(r.cityName || "")}</div>
        </td>
        <td>${renderStatusPill(r.status)}${r.isOverdue ? ` <span class="overdue-badge" title="Просрочено">!</span>` : ""}</td>
        <td class="data-table-col-actions">
          <button type="button" class="ghost-button table-inline-button" data-open-rental-from-user="${escapeHtml(r.id)}">Открыть</button>
        </td>
      </tr>
    `,
    )
    .join("");

  const paymentsRows = (d.payments || [])
    .map(
      (p) => `
      <tr>
        <td><code>${escapeHtml(p.id)}</code></td>
        <td>${renderStatusPill(p.status)}</td>
        <td>${escapeHtml(p.type)}</td>
        <td>${formatMoney(p.amount, p.currency)}</td>
        <td>${formatDateTime(p.createdAt)}</td>
      </tr>
    `,
    )
    .join("");

  const bonusBlock = renderUserBonusBlock(d.bonus);

  userDetailBody.innerHTML = `
    <div class="user-detail-grid">
      <div class="detail-block">
        <h4 class="detail-block-title">Профиль</h4>
        <ul class="detail-list">
          <li><span>Телефон</span><strong>${escapeHtml(u.phone)}</strong></li>
          <li><span>Email</span><strong>${escapeHtml(u.email || "—")}</strong></li>
          <li><span>Город</span><strong>${escapeHtml(u.preferredCityName || "—")}</strong></li>
          <li><span>Дата рождения</span><strong>${escapeHtml(u.birthDate || "—")}</strong></li>
          <li><span>Верификация (профиль)</span><strong>${renderStatusPill(u.verificationStatus)}</strong></li>
          <li><span>Регистрация</span><strong>${formatDateTime(u.createdAt)}</strong></li>
        </ul>
      </div>
      ${verificationDocs}
      ${moderationBlock}
      ${blockBlock}
    </div>
    ${bonusBlock}
    <div class="detail-block">
      <h4 class="detail-block-title">Последние аренды</h4>
      <div class="table-scroll">
        <table class="data-table data-table-compact">
          <thead>
            <tr><th>Товар и срок</th><th>Постамат</th><th>Статус</th><th class="data-table-col-actions">Аренда</th></tr>
          </thead>
          <tbody>${rentalsRows || `<tr><td colspan="4" class="muted-inline">Нет аренд</td></tr>`}</tbody>
        </table>
      </div>
    </div>
    <div class="detail-block">
      <h4 class="detail-block-title">Последние платежи</h4>
      <div class="table-scroll">
        <table class="data-table data-table-compact">
          <thead>
            <tr><th>ID</th><th>Статус</th><th>Тип</th><th>Сумма</th><th>Создан</th></tr>
          </thead>
          <tbody>${paymentsRows || `<tr><td colspan="5" class="muted-inline">Нет платежей</td></tr>`}</tbody>
        </table>
      </div>
    </div>
  `;
}

function openUserDetailModal() {
  if (!userDetailModal) {
    return;
  }
  modalBackdrop.classList.remove("hidden");
  cityModal.classList.add("hidden");
  lockerModal.classList.add("hidden");
  if (lockerDetailModal) {
    lockerDetailModal.classList.add("hidden");
  }
  if (cityDetailModal) {
    cityDetailModal.classList.add("hidden");
  }
  if (rentalDetailModal) {
    rentalDetailModal.classList.add("hidden");
  }
  userDetailModal.classList.remove("hidden");
}

function openCityDetailModal() {
  if (!cityDetailModal) {
    return;
  }
  modalBackdrop.classList.remove("hidden");
  cityModal.classList.add("hidden");
  lockerModal.classList.add("hidden");
  if (userDetailModal) {
    userDetailModal.classList.add("hidden");
  }
  if (lockerDetailModal) {
    lockerDetailModal.classList.add("hidden");
  }
  if (rentalDetailModal) {
    rentalDetailModal.classList.add("hidden");
  }
  cityDetailModal.classList.remove("hidden");
}

function openLockerDetailModal() {
  if (!lockerDetailModal) {
    return;
  }
  modalBackdrop.classList.remove("hidden");
  cityModal.classList.add("hidden");
  lockerModal.classList.add("hidden");
  if (userDetailModal) {
    userDetailModal.classList.add("hidden");
  }
  if (cityDetailModal) {
    cityDetailModal.classList.add("hidden");
  }
  if (rentalDetailModal) {
    rentalDetailModal.classList.add("hidden");
  }
  lockerDetailModal.classList.remove("hidden");
}

function openRentalDetailModal() {
  if (!rentalDetailModal) {
    return;
  }
  modalBackdrop.classList.remove("hidden");
  cityModal.classList.add("hidden");
  lockerModal.classList.add("hidden");
  if (userDetailModal) {
    userDetailModal.classList.add("hidden");
  }
  if (lockerDetailModal) {
    lockerDetailModal.classList.add("hidden");
  }
  if (cityDetailModal) {
    cityDetailModal.classList.add("hidden");
  }
  rentalDetailModal.classList.remove("hidden");
}

async function openUserDetail(userId) {
  const raw = String(userId ?? "").trim();
  if (!raw || !UUID_RE.test(raw)) {
    showToast("error", "Некорректный ID пользователя. Обновите список и попробуйте снова.");
    return;
  }
  openUserDetailModal();
  if (userDetailBody) {
    userDetailBody.innerHTML = `<div class="empty-state">Загрузка…</div>`;
  }
  try {
    const payload = await authorizedRequest(`/api/admin/users/${encodeURIComponent(raw)}`);
    state.userDetail = payload.data;
    renderUserDetailModal();
  } catch (error) {
    console.error(error);
    showToast("error", error.message || "Не удалось загрузить карточку");
    closeModal();
  }
}

async function refreshUserDetail(userId) {
  const raw = String(userId ?? "").trim();
  if (!raw || !UUID_RE.test(raw)) {
    return;
  }
  try {
    const payload = await authorizedRequest(`/api/admin/users/${encodeURIComponent(raw)}`);
    state.userDetail = payload.data;
    renderUserDetailModal();
  } catch (error) {
    console.error(error);
  }
}

async function reloadUserContext() {
  await loadUsersOnly();
  if (state.activeSection === "verification") {
    await loadVerificationQueue();
  }
  const uid = state.userDetail?.user?.id;
  if (uid && userDetailModal && !userDetailModal.classList.contains("hidden")) {
    await refreshUserDetail(uid);
  }
}

async function loadVerificationQueue() {
  if (!verificationTableBody) {
    return;
  }
  try {
    const payload = await authorizedRequest("/api/admin/verification-queue");
    state.verificationQueue = payload.data.items || [];
    renderVerificationQueue();
  } catch (error) {
    console.error(error);
    showToast("error", error.message || "Не удалось загрузить очередь верификации");
  }
}

let userDetailActionBusy = false;

async function handleUserDetailClick(event) {
  const root = clickTargetElement(event);
  if (!root) {
    return;
  }

  // Обратный переход к тому, что уже есть в карточке аренды («Открыть
  // карточку пользователя»): из клиента — в конкретную аренду.
  const rentalBtn = root.closest("[data-open-rental-from-user]");
  if (rentalBtn) {
    const rid = (rentalBtn.getAttribute("data-open-rental-from-user") || "").trim();
    await openRentalDetail(rid);
    return;
  }

  const btn = root.closest("[data-user-action]");
  if (!btn || userDetailActionBusy) {
    return;
  }
  const action = btn.dataset.userAction;
  const userId = state.userDetail?.user?.id;
  if (!action || !userId) {
    return;
  }

  userDetailActionBusy = true;
  btn.disabled = true;
  try {
    const safeId = encodeURIComponent(userId);
    if (action === "approve") {
      await authorizedRequest(`/api/admin/users/${safeId}/approve-verification`, { method: "POST" });
      showToast("success", "Верификация подтверждена.");
      await reloadUserContext();
    } else if (action === "reject") {
      const reasonEl = document.getElementById("user-reject-reason");
      const reason = (reasonEl && reasonEl.value ? reasonEl.value : "").trim();
      if (!reason) {
        showToast("error", "Укажите причину отклонения.");
        return;
      }
      await authorizedRequest(`/api/admin/users/${safeId}/reject-verification`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ reason }),
      });
      showToast("success", "Верификация отклонена.");
      await reloadUserContext();
    } else if (action === "bonus-accrue" || action === "bonus-withdraw") {
      const direction = action === "bonus-accrue" ? "accrue" : "withdraw";
      const amountEl = document.getElementById("user-bonus-amount");
      const commentEl = document.getElementById("user-bonus-comment");
      const rubles = Math.floor(Number(amountEl && amountEl.value));
      const comment = (commentEl && commentEl.value ? commentEl.value : "").trim();
      if (!Number.isFinite(rubles) || rubles <= 0) {
        showToast("error", "Укажите сумму в рублях — целым числом больше нуля.");
        return;
      }
      if (!comment) {
        showToast("error", "Укажите основание операции.");
        return;
      }
      const verb = direction === "accrue" ? "Начислить" : "Списать";
      if (!window.confirm(`${verb} ${rubles} ₽ бонусами? Клиент увидит операцию в истории.`)) {
        return;
      }
      await authorizedRequest(`/api/admin/users/${safeId}/bonuses`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        // Сумма в API — в минорных единицах, как и все остальные деньги.
        body: JSON.stringify({ amount: rubles * 100, direction, comment }),
      });
      showToast("success", direction === "accrue" ? "Бонусы начислены." : "Бонусы списаны.");
      await reloadUserContext();
    } else if (action === "block") {
      if (!window.confirm("Заблокировать пользователя? Он не сможет пользоваться сервисом.")) {
        return;
      }
      const reasonEl = document.getElementById("user-block-reason");
      const reason = (reasonEl && reasonEl.value ? reasonEl.value : "").trim();
      await authorizedRequest(`/api/admin/users/${safeId}/block`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(reason ? { reason } : {}),
      });
      showToast("success", "Пользователь заблокирован.");
      await reloadUserContext();
    }
  } catch (error) {
    console.error(error);
    showToast("error", error.message || "Действие не выполнено");
  } finally {
    userDetailActionBusy = false;
    btn.disabled = false;
  }
}

function handleOpenUserFromTable(event) {
  const root = clickTargetElement(event);
  if (!root) {
    return;
  }
  const button = root.closest("[data-open-user]");
  if (!button) {
    return;
  }
  const userId = (button.getAttribute("data-open-user") || button.dataset.openUser || "").trim();
  openUserDetail(userId);
}

function syncUserFiltersFromDom() {
  if (usersFilterVerification) {
    state.usersFilterVerification = usersFilterVerification.value;
  }
  if (usersFilterBlocked) {
    state.usersFilterBlocked = usersFilterBlocked.value;
  }
}

function renderCities() {
  citiesTableBody.innerHTML = "";

  if (!state.cities.length) {
    citiesEmpty.classList.remove("hidden");
    return;
  }

  citiesEmpty.classList.add("hidden");
  citiesTableBody.innerHTML = state.cities
    .map(
      (city) => `
        <tr>
          <td><strong>${escapeHtml(city.name)}</strong></td>
          <td>${escapeHtml(city.slug)}</td>
          <td>${escapeHtml(city.timezone)}</td>
          <td>${renderStatusPill(city.isActive ? "active" : "offline")}</td>
          <td>${formatNumber(city.lockerCount ?? 0)}</td>
          <td class="data-table-col-actions">
            <button type="button" class="ghost-button table-inline-button" data-open-city="${escapeHtml(city.id)}">
              Открыть
            </button>
          </td>
        </tr>
      `,
    )
    .join("");
}

function renderCityDetailModal() {
  if (!cityDetailBody || !cityDetailModalTitle) {
    return;
  }
  const d = state.cityDetail;
  if (!d || !d.city) {
    cityDetailBody.innerHTML = `<div class="empty-state">Нет данных.</div>`;
    return;
  }
  const c = d.city;
  cityDetailModalTitle.textContent = c.name || "Город";

  const lockersRows = (d.lockers || [])
    .map(
      (loc) => `
      <tr>
        <td><strong>${escapeHtml(loc.name)}</strong></td>
        <td>${escapeHtml(loc.address)}</td>
        <td>${renderStatusPill(loc.status)}</td>
        <td class="data-table-col-actions">
          <button type="button" class="ghost-button table-inline-button" data-city-open-locker="${escapeHtml(loc.id)}">
            Постамат
          </button>
        </td>
      </tr>`,
    )
    .join("");

  cityDetailBody.innerHTML = `
    <div class="user-detail-grid">
      <div class="detail-block">
        <h4 class="detail-block-title">Сводка</h4>
        <ul class="detail-list">
          <li><span>Постаматов</span><strong>${formatNumber(c.lockerCount ?? 0)}</strong></li>
          <li><span>Пользователей с этим городом в профиле</span><strong>${formatNumber(c.usersWithPreferredCityCount ?? 0)}</strong></li>
          <li><span>Создан</span><strong>${formatDateTime(c.createdAt)}</strong></li>
          <li><span>Обновлён</span><strong>${formatDateTime(c.updatedAt)}</strong></li>
        </ul>
      </div>
      <div class="detail-block">
        <h4 class="detail-block-title">Редактирование</h4>
        <label class="field"><span>Название города</span><input id="city-edit-name" type="text" value="${escapeHtml(c.name)}" /></label>
        <label class="field"><span>Часовой пояс</span>
          <select id="city-edit-timezone">${buildCityTimezoneOptions(c.timezone)}</select>
        </label>
        <label class="checkbox-field">
          <input id="city-edit-active" type="checkbox" ${c.isActive ? "checked" : ""} />
          <span>Активный город (показывать пользователям)</span>
        </label>
        <details class="locker-advanced">
          <summary>Расширенные настройки</summary>
          <label class="field"><span>Slug (для ссылок)</span><input id="city-edit-slug" type="text" value="${escapeHtml(c.slug)}" /></label>
          <label class="field"><span>Порядок в списке (меньше — выше)</span><input id="city-edit-sort" type="number" value="${Number(c.sortOrder) || 0}" /></label>
        </details>
        <div class="user-detail-action-row">
          <button type="button" class="primary-button" data-city-action="save">Сохранить</button>
        </div>
      </div>
      <div class="detail-block">
        <h4 class="detail-block-title">Постаматы в городе</h4>
        <div class="table-scroll">
          <table class="data-table data-table-compact">
            <thead><tr><th>Название</th><th>Адрес</th><th>Статус</th><th class="data-table-col-actions">Действия</th></tr></thead>
            <tbody>${
              lockersRows ||
              `<tr><td colspan="4" class="muted-inline">Нет постаматов — город можно удалить</td></tr>`
            }</tbody>
          </table>
        </div>
        <p class="muted-inline city-delete-hint">Удаление возможно только если постаматов нет (сначала перенесите или удалите точки в разделе «Постаматы»).</p>
        <div class="user-detail-action-row">
          <button type="button" class="table-danger-button" data-city-action="delete">Удалить город</button>
        </div>
      </div>
    </div>
  `;
}

async function openCityDetail(cityId) {
  const raw = String(cityId ?? "").trim();
  if (!raw || !UUID_RE.test(raw)) {
    showToast("error", "Некорректный ID города.");
    return;
  }
  openCityDetailModal();
  if (cityDetailBody) {
    cityDetailBody.innerHTML = `<div class="empty-state">Загрузка…</div>`;
  }
  try {
    const payload = await authorizedRequest(`/api/admin/cities/${encodeURIComponent(raw)}`);
    state.cityDetail = payload.data;
    renderCityDetailModal();
  } catch (error) {
    console.error(error);
    showToast("error", error.message || "Не удалось загрузить город");
    closeModal();
  }
}

async function refreshCityDetail(cityId) {
  const raw = String(cityId ?? "").trim();
  if (!raw || !UUID_RE.test(raw)) {
    return;
  }
  try {
    const payload = await authorizedRequest(`/api/admin/cities/${encodeURIComponent(raw)}`);
    state.cityDetail = payload.data;
    renderCityDetailModal();
  } catch (error) {
    console.error(error);
  }
}

async function loadCitiesOnly() {
  try {
    const citiesPayload = await authorizedRequest("/api/admin/cities");
    state.cities = citiesPayload.data.cities;
    renderCities();
  } catch (error) {
    console.error(error);
    showToast("error", error.message || "Не удалось обновить города");
  }
}

let cityDetailBusy = false;

async function handleCityDetailClick(event) {
  const root = clickTargetElement(event);
  if (!root) {
    return;
  }

  const lockerJump = root.closest("[data-city-open-locker]");
  if (lockerJump && !cityDetailBusy) {
    const lid = (lockerJump.getAttribute("data-city-open-locker") || "").trim();
    if (!lid) {
      return;
    }
    cityDetailBusy = true;
    try {
      if (cityDetailModal) {
        cityDetailModal.classList.add("hidden");
      }
      state.cityDetail = null;
      if (cityDetailBody) {
        cityDetailBody.innerHTML = "";
      }
      await openLockerDetail(lid);
    } finally {
      cityDetailBusy = false;
    }
    return;
  }

  const btn = root.closest("[data-city-action]");
  if (!btn || cityDetailBusy) {
    return;
  }
  const action = btn.dataset.cityAction;
  const cityId = state.cityDetail?.city?.id;
  if (!action || !cityId) {
    return;
  }
  const safeId = encodeURIComponent(cityId);

  cityDetailBusy = true;
  btn.disabled = true;
  try {
    if (action === "save") {
      const slugVal = String(document.getElementById("city-edit-slug")?.value || "").trim();
      const nameVal = String(document.getElementById("city-edit-name")?.value || "").trim();
      const tzVal = String(document.getElementById("city-edit-timezone")?.value || "").trim();
      if (!nameVal) {
        showToast("error", "Название города не может быть пустым.");
        return;
      }
      if (!tzVal) {
        showToast("error", "Выберите часовой пояс.");
        return;
      }
      const body = {
        name: nameVal,
        slug: slugVal || slugifyForCity(nameVal),
        timezone: tzVal,
        sortOrder: Number(document.getElementById("city-edit-sort")?.value || 0),
        isActive: Boolean(document.getElementById("city-edit-active")?.checked),
      };
      await authorizedRequest(`/api/admin/cities/${safeId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      showToast("success", `Город «${nameVal}» сохранён.`);
      await loadAdminData();
      await refreshCityDetail(cityId);
      return;
    }
    if (action === "delete") {
      const lockers = state.cityDetail?.city?.lockerCount ?? 0;
      if (lockers > 0) {
        showToast("error", "Сначала удалите или перенесите постаматы, привязанные к этому городу.");
        return;
      }
      if (!window.confirm("Удалить город безвозвратно?")) {
        return;
      }
      await authorizedRequest(`/api/admin/cities/${safeId}/delete`, { method: "POST" });
      showToast("success", "Город удалён.");
      closeModal();
      await loadAdminData();
    }
  } catch (error) {
    console.error(error);
    showToast("error", error.message || "Действие не выполнено");
  } finally {
    cityDetailBusy = false;
    btn.disabled = false;
  }
}

function renderLockers() {
  lockersTableBody.innerHTML = "";

  if (!state.lockers.length) {
    lockersEmpty.classList.remove("hidden");
    return;
  }

  lockersEmpty.classList.add("hidden");
  lockersTableBody.innerHTML = state.lockers
    .map(
      (locker) => `
        <tr>
          <td><strong>${escapeHtml(locker.name)}</strong></td>
          <td>${escapeHtml(locker.cityName || "—")}</td>
          <td>${escapeHtml(locker.address)}</td>
          <td>${renderStatusPill(locker.status)}</td>
          <td>${formatNumber(locker.availableUnitCount || 0)}</td>
          <td class="data-table-col-actions">
            <button type="button" class="ghost-button table-inline-button" data-open-locker="${escapeHtml(locker.id)}">
              Настроить
            </button>
          </td>
        </tr>
      `,
    )
    .join("");
}

const LOCKER_CELL_STATUSES = ["vacant", "occupied", "reserved", "opened", "fault", "disabled"];

function lockerCellStatusOptions(selected) {
  return LOCKER_CELL_STATUSES.map(
    (s) => `<option value="${s}"${s === selected ? " selected" : ""}>${s}</option>`,
  ).join("");
}

function parseWorkingHoursInput(text) {
  const raw = String(text || "").trim();
  if (!raw) {
    return null;
  }
  try {
    return JSON.parse(raw);
  } catch (error) {
    throw new Error("Часы работы: невалидный JSON");
  }
}

function parseOptionalCoord(value) {
  const t = String(value ?? "").trim();
  if (!t) {
    return null;
  }
  const n = Number(t.replace(",", "."));
  if (Number.isNaN(n)) {
    throw new Error("Некорректные координаты");
  }
  return n;
}

function renderLockerDetailModal() {
  if (!lockerDetailBody || !lockerDetailModalTitle) {
    return;
  }
  const d = state.lockerDetail;
  if (!d || !d.locker) {
    lockerDetailBody.innerHTML = `<div class="empty-state">Нет данных.</div>`;
    return;
  }
  const L = d.locker;
  lockerDetailModalTitle.textContent = L.name || "Постамат";

  const cityOptions = state.cities
    .map(
      (c) =>
        `<option value="${escapeHtml(c.id)}"${String(c.id) === String(L.cityId) ? " selected" : ""}>${escapeHtml(c.name)}</option>`,
    )
    .join("");

  let whText = "";
  if (L.workingHours && typeof L.workingHours === "object") {
    whText = JSON.stringify(L.workingHours, null, 2);
  } else if (L.workingHours) {
    whText = String(L.workingHours);
  }

  const productsRows = (d.productSummaries || [])
    .map(
      (p) => `
      <tr>
        <td>${escapeHtml(p.name)}</td>
        <td>${p.priceFrom != null ? `${formatNumber(p.priceFrom / 100)} ₽` : "—"}</td>
      </tr>`,
    )
    .join("");

  const cellsRows = (d.cells || [])
    .map((cell) => {
      const inv = cell.inventoryUnit;
      const productLine = inv
        ? escapeHtml(inv.productName || "—")
        : '<span class="muted-inline">Свободно</span>';
      return `
        <tr>
          <td>${escapeHtml(cell.label || cell.externalCellId || "—")}</td>
          <td>${escapeHtml(cell.size || "—")}</td>
          <td>${renderStatusPill(cell.status)}</td>
          <td>${productLine}</td>
          <td class="data-table-col-actions">
            <button type="button" class="table-danger-button table-inline-button" data-locker-action="open-cell" data-cell-id="${escapeHtml(cell.id)}">Открыть ячейку</button>
          </td>
        </tr>`;
    })
    .join("");

  const incidentsRows = (d.incidents || [])
    .map(
      (item) => `
      <tr>
        <td>${escapeHtml(item.kind || "incident")}</td>
        <td>${escapeHtml(item.title || "Инцидент")}</td>
        <td class="muted-inline">${escapeHtml(item.details || "—")}</td>
      </tr>`,
    )
    .join("");

  const eventsRows = (d.recentEvents || [])
    .slice(0, 25)
    .map(
      (ev) => `
      <tr>
        <td>${formatDateTime(ev.createdAt)}</td>
        <td>${escapeHtml(ev.eventType)}</td>
        <td>${escapeHtml(ev.source || "")}</td>
        <td class="muted-inline">${escapeHtml(ev.rentalId)}</td>
      </tr>`,
    )
    .join("");

  lockerDetailBody.innerHTML = `
    <div class="user-detail-grid">
      <div class="detail-block">
        <h4 class="detail-block-title">Параметры точки</h4>
        <form id="locker-edit-form" class="locker-edit-form">
          <label class="field"><span>Название</span><input id="locker-edit-name" type="text" value="${escapeHtml(L.name)}" /></label>
          <label class="field"><span>Адрес</span><input id="locker-edit-address" type="text" value="${escapeHtml(L.address)}" /></label>
          <label class="field"><span>Город</span><select id="locker-edit-city">${cityOptions}</select></label>
          <label class="field"><span>Статус точки</span>
            <select id="locker-edit-status">
              <option value="online"${L.status === "online" ? " selected" : ""}>online</option>
              <option value="offline"${L.status === "offline" ? " selected" : ""}>offline</option>
              <option value="maintenance"${L.status === "maintenance" ? " selected" : ""}>maintenance</option>
              <option value="degraded"${L.status === "degraded" ? " selected" : ""}>degraded</option>
            </select>
          </label>
          <details class="locker-advanced">
            <summary>Расширенные настройки</summary>
            <label class="field"><span>Партнёр</span><input id="locker-edit-partner" type="text" value="${escapeHtml(L.partnerName || "")}" /></label>
            <label class="field"><span>Внешний ID</span><input id="locker-edit-external-id" type="text" value="${escapeHtml(L.externalLockerId || "")}" /></label>
            <label class="field"><span>Провайдер</span><input id="locker-edit-provider" type="text" value="${escapeHtml(L.externalProvider || "")}" /></label>
            <label class="field"><span>Широта</span><input id="locker-edit-lat" type="text" value="${L.lat != null ? escapeHtml(String(L.lat)) : ""}" /></label>
            <label class="field"><span>Долгота</span><input id="locker-edit-lon" type="text" value="${L.lon != null ? escapeHtml(String(L.lon)) : ""}" /></label>
            <label class="field"><span>Часы работы (JSON)</span><textarea id="locker-edit-hours" rows="4">${escapeHtml(whText)}</textarea></label>
          </details>
          <div class="user-detail-action-row">
            <button type="button" class="primary-button" data-locker-action="save-locker">Сохранить изменения</button>
            <button type="button" class="table-danger-button" data-locker-action="delete-locker">
              Удалить постамат
            </button>
          </div>
        </form>
      </div>
      <div class="detail-block">
        <h4 class="detail-block-title">Ячейки</h4>
        <p class="muted-inline">Размещение товаров и обслуживание — в разделе «Размещение товаров».</p>
        <div class="table-scroll">
          <table class="data-table data-table-compact">
            <thead><tr><th>Ячейка</th><th>Размер</th><th>Статус</th><th>Товар</th><th class="data-table-col-actions">Действия</th></tr></thead>
            <tbody>${
              cellsRows || `<tr><td colspan="5" class="muted-inline">Ячеек пока нет — добавьте ниже</td></tr>`
            }</tbody>
          </table>
        </div>
        <details class="locker-advanced">
          <summary>Добавить ячейку</summary>
          <div class="locker-add-cell-row">
            <input id="locker-new-cell-label" type="text" placeholder="Метка" />
            <input id="locker-new-cell-ext" type="text" placeholder="Внешний ID" />
            <input id="locker-new-cell-size" type="text" placeholder="Размер" />
            <label class="checkbox-field locker-inline-check"><input id="locker-new-cell-return" type="checkbox" checked /><span>Приём возврата</span></label>
            <button type="button" class="primary-button" data-locker-action="add-cell">Добавить</button>
          </div>
        </details>
      </div>
      <div class="detail-block">
        <h4 class="detail-block-title">Доступные товары</h4>
        <div class="table-scroll">
          <table class="data-table data-table-compact">
            <thead><tr><th>Товар</th><th>Цена от</th></tr></thead>
            <tbody>${
              productsRows ||
              `<tr><td colspan="2" class="muted-inline">Нет доступных позиций по инвентарю</td></tr>`
            }</tbody>
          </table>
        </div>
      </div>
      <div class="detail-block">
        <h4 class="detail-block-title">Инциденты и рассинхрон</h4>
        <div class="table-scroll">
          <table class="data-table data-table-compact">
            <thead><tr><th>Тип</th><th>Заголовок</th><th>Детали</th></tr></thead>
            <tbody>${
              incidentsRows || `<tr><td colspan="3" class="muted-inline">Пока всё чисто</td></tr>`
            }</tbody>
          </table>
        </div>
      </div>
      <div class="detail-block">
        <h4 class="detail-block-title">События по арендам на этой точке</h4>
        <div class="table-scroll">
          <table class="data-table data-table-compact">
            <thead><tr><th>Время</th><th>Событие</th><th>Источник</th><th>Аренда</th></tr></thead>
            <tbody>${
              eventsRows || `<tr><td colspan="4" class="muted-inline">Пока нет событий</td></tr>`
            }</tbody>
          </table>
        </div>
      </div>
    </div>
  `;
}

async function openLockerDetail(lockerId) {
  const raw = String(lockerId ?? "").trim();
  if (!raw || !UUID_RE.test(raw)) {
    showToast("error", "Некорректный ID постамата.");
    return;
  }
  openLockerDetailModal();
  if (lockerDetailBody) {
    lockerDetailBody.innerHTML = `<div class="empty-state">Загрузка…</div>`;
  }
  try {
    const payload = await authorizedRequest(`/api/admin/lockers/${encodeURIComponent(raw)}`);
    state.lockerDetail = payload.data;
    renderLockerDetailModal();
  } catch (error) {
    console.error(error);
    showToast("error", error.message || "Не удалось загрузить постамат");
    closeModal();
  }
}

async function refreshLockerDetail(lockerId) {
  const raw = String(lockerId ?? "").trim();
  if (!raw || !UUID_RE.test(raw)) {
    return;
  }
  try {
    const payload = await authorizedRequest(`/api/admin/lockers/${encodeURIComponent(raw)}`);
    state.lockerDetail = payload.data;
    renderLockerDetailModal();
  } catch (error) {
    console.error(error);
  }
}

async function loadLockersOnly() {
  try {
    const lockersPayload = await authorizedRequest("/api/admin/lockers");
    state.lockers = lockersPayload.data.lockers;
    renderLockers();
  } catch (error) {
    console.error(error);
    showToast("error", error.message || "Не удалось обновить постаматы");
  }
}

let lockerDetailBusy = false;

async function handleLockerDetailClick(event) {
  const root = clickTargetElement(event);
  if (!root) {
    return;
  }
  const btn = root.closest("[data-locker-action]");
  if (!btn || lockerDetailBusy) {
    return;
  }
  const action = btn.dataset.lockerAction;
  const lockerId = state.lockerDetail?.locker?.id;
  if (!action || !lockerId) {
    return;
  }
  const safeLid = encodeURIComponent(lockerId);

  lockerDetailBusy = true;
  btn.disabled = true;
  try {
    if (action === "save-locker") {
      const whRaw = document.getElementById("locker-edit-hours")?.value ?? "";
      let workingHours;
      try {
        workingHours = parseWorkingHoursInput(whRaw);
      } catch (e) {
        showToast("error", e.message || "Ошибка JSON");
        return;
      }
      let lat;
      let lon;
      try {
        lat = parseOptionalCoord(document.getElementById("locker-edit-lat")?.value);
        lon = parseOptionalCoord(document.getElementById("locker-edit-lon")?.value);
      } catch (e) {
        showToast("error", e.message || "Ошибка координат");
        return;
      }
      const body = {
        name: String(document.getElementById("locker-edit-name")?.value || "").trim(),
        address: String(document.getElementById("locker-edit-address")?.value || "").trim(),
        cityId: String(document.getElementById("locker-edit-city")?.value || ""),
        status: String(document.getElementById("locker-edit-status")?.value || "online"),
        partnerName: String(document.getElementById("locker-edit-partner")?.value || "").trim() || null,
        externalLockerId: String(document.getElementById("locker-edit-external-id")?.value || "").trim() || null,
        externalProvider: String(document.getElementById("locker-edit-provider")?.value || "").trim() || null,
        lat,
        lon,
        workingHours,
      };
      await authorizedRequest(`/api/admin/lockers/${safeLid}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      showToast("success", "Постамат обновлён.");
      await refreshLockerDetail(lockerId);
      await loadLockersOnly();
      return;
    }

    if (action === "delete-locker") {
      if (
        !window.confirm(
          "Удалить постамат безвозвратно? Допустимо только если нет броней, аренд, движений инвентаря и единиц в ячейках.",
        )
      ) {
        return;
      }
      await authorizedRequest(`/api/admin/lockers/${safeLid}/delete`, { method: "POST" });
      showToast("success", "Постамат удалён.");
      state.lockerDetail = null;
      closeModal();
      await loadLockersOnly();
      return;
    }

    if (action === "add-cell") {
      const label = String(document.getElementById("locker-new-cell-label")?.value || "").trim() || null;
      const externalCellId =
        String(document.getElementById("locker-new-cell-ext")?.value || "").trim() || null;
      const size = String(document.getElementById("locker-new-cell-size")?.value || "").trim() || null;
      const supportsReturn = Boolean(document.getElementById("locker-new-cell-return")?.checked);
      await authorizedRequest(`/api/admin/lockers/${safeLid}/cells`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ label, externalCellId, size, supportsReturn }),
      });
      showToast("success", "Ячейка добавлена.");
      document.getElementById("locker-new-cell-label").value = "";
      document.getElementById("locker-new-cell-ext").value = "";
      document.getElementById("locker-new-cell-size").value = "";
      await refreshLockerDetail(lockerId);
      await loadLockersOnly();
      return;
    }

    if (action === "assign-unit") {
      const cellId = btn.getAttribute("data-cell-id");
      if (!cellId) {
        return;
      }
      const inventoryUnitId = String(document.getElementById(`cell-unit-${cellId}`)?.value || "").trim();
      if (!UUID_RE.test(inventoryUnitId)) {
        showToast("error", "Введите UUID юнита.");
        return;
      }
      await authorizedRequest(
        `/api/admin/lockers/${safeLid}/cells/${encodeURIComponent(cellId)}/assign-unit`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ inventoryUnitId }),
        },
      );
      showToast("success", "Юнит привязан к ячейке.");
      await refreshLockerDetail(lockerId);
      await loadLockersOnly();
      return;
    }

    if (action === "unassign-unit") {
      const cellId = btn.getAttribute("data-cell-id");
      if (!cellId) {
        return;
      }
      await authorizedRequest(
        `/api/admin/lockers/${safeLid}/cells/${encodeURIComponent(cellId)}/assignment`,
        {
          method: "DELETE",
        },
      );
      showToast("success", "Привязка снята.");
      await refreshLockerDetail(lockerId);
      await loadLockersOnly();
      return;
    }

    if (action === "save-cell") {
      const cellId = btn.getAttribute("data-cell-id");
      if (!cellId) {
        return;
      }
      const sel = document.getElementById(`cell-status-${cellId}`);
      const status = sel ? String(sel.value || "") : "";
      await authorizedRequest(`/api/admin/lockers/${safeLid}/cells/${encodeURIComponent(cellId)}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ status }),
      });
      showToast("success", "Ячейка обновлена.");
      await refreshLockerDetail(lockerId);
      await loadLockersOnly();
      return;
    }

    if (action === "open-cell") {
      const cellId = btn.getAttribute("data-cell-id");
      if (!cellId) {
        return;
      }
      if (
        !window.confirm(
          "Отправить команду открытия ячейки на постамат? Используйте только при сбое выдачи/возврата.",
        )
      ) {
        return;
      }
      await authorizedRequest(`/api/admin/lockers/${safeLid}/open-cell`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ cellId }),
      });
      showToast("success", "Команда открытия отправлена.");
      await refreshLockerDetail(lockerId);
      return;
    }
  } catch (error) {
    console.error(error);
    showToast("error", error.message || "Действие не выполнено");
  } finally {
    lockerDetailBusy = false;
    btn.disabled = false;
  }
}

function handleOpenLockerFromTable(event) {
  const root = clickTargetElement(event);
  if (!root) {
    return;
  }
  const button = root.closest("[data-open-locker]");
  if (!button) {
    return;
  }
  const lockerId = (button.getAttribute("data-open-locker") || button.dataset.openLocker || "").trim();
  openLockerDetail(lockerId);
}

const RENTAL_DELETABLE_STATUSES = new Set(["completed", "cancelled", "incident"]);

function rentalIsDeletable(status) {
  return RENTAL_DELETABLE_STATUSES.has(String(status || ""));
}

function rentalCanCancel(status) {
  const s = String(status || "");
  return s !== "completed" && s !== "cancelled" && s !== "scheduled";
}

// «Снять» — только пока вещь в ячейке и её не забирали: бэкенд вернёт
// клиенту деньги и сменит PIN ячейки. Вещь у клиента — это «Завершить».
function rentalCanBeTakenBack(status) {
  return String(status || "") === "pickup_ready";
}

function rentalIsTerminalForDetailActions(status) {
  return !rentalCanCancel(status);
}

function syncRentalsFiltersFromDom() {
  if (rentalsFilterStatus) {
    state.rentalsFilterStatus = String(rentalsFilterStatus.value || "");
  }
  if (rentalsFilterCity) {
    state.rentalsFilterCityId = String(rentalsFilterCity.value || "");
  }
  if (rentalsFilterLocker) {
    state.rentalsFilterLockerId = String(rentalsFilterLocker.value || "");
  }
  if (rentalsFilterOverdue) {
    state.rentalsFilterOverdue = Boolean(rentalsFilterOverdue.checked);
  }
}

function populateRentalsCityLockerSelects() {
  if (!rentalsFilterCity || !rentalsFilterLocker) {
    return;
  }
  const cityVal = state.rentalsFilterCityId;
  const lockerVal = state.rentalsFilterLockerId;

  rentalsFilterCity.innerHTML = '<option value="">Все</option>';
  (state.cities || []).forEach((c) => {
    const opt = document.createElement("option");
    opt.value = c.id;
    opt.textContent = c.name;
    rentalsFilterCity.appendChild(opt);
  });
  if (cityVal && [...rentalsFilterCity.options].some((o) => o.value === cityVal)) {
    rentalsFilterCity.value = cityVal;
  }

  rentalsFilterLocker.innerHTML = '<option value="">Все</option>';
  (state.lockers || []).forEach((l) => {
    const opt = document.createElement("option");
    opt.value = l.id;
    opt.textContent = l.name || l.address || l.id;
    rentalsFilterLocker.appendChild(opt);
  });
  if (lockerVal && [...rentalsFilterLocker.options].some((o) => o.value === lockerVal)) {
    rentalsFilterLocker.value = lockerVal;
  }
}

function rentalsLocationParams() {
  const params = new URLSearchParams();
  if (state.rentalsFilterCityId) {
    params.set("city_id", state.rentalsFilterCityId);
  }
  if (state.rentalsFilterLockerId) {
    params.set("locker_id", state.rentalsFilterLockerId);
  }
  return params;
}

function buildAdminRentalsPath() {
  const params = rentalsLocationParams();
  if (state.rentalsFilterStatus) {
    params.set("status", state.rentalsFilterStatus);
  }
  if (state.rentalsFilterOverdue) {
    params.set("overdue_only", "true");
  }
  params.set("page", "1");
  params.set("limit", "50");
  const q = params.toString();
  return `/api/admin/rentals?${q}`;
}

let pendingReservationsRequest = 0;
let pendingReservationsPage = 1;

async function loadRentalsOnly() {
  if (!rentalsTableBody) {
    return;
  }
  const requestId = ++pendingReservationsRequest;
  pendingReservationsPanel?.classList.add("hidden");
  try {
    const payload = await authorizedRequest(buildAdminRentalsPath());
    state.rentals = payload.data.rentals || [];
    state.rentalsMeta = payload.meta || { total: state.rentals.length };
    renderRentals();
  } catch (error) {
    console.error(error);
    showToast("error", error.message || "Не удалось загрузить аренды");
  }
  if (requestId === pendingReservationsRequest) {
    await loadPendingReservations(1);
  }
}

async function loadPendingReservations(page) {
  if (!pendingReservationsPanel) {
    return;
  }
  const requestId = ++pendingReservationsRequest;
  if (state.rentalsFilterStatus || state.rentalsFilterOverdue) {
    return;
  }

  const params = rentalsLocationParams();
  params.set("page", String(page));
  try {
    const { data, meta } = await authorizedRequest(`/api/admin/rentals/pending-reservations?${params}`);
    if (requestId !== pendingReservationsRequest) {
      return;
    }
    const list = data.reservations;
    pendingReservationsPage = meta.page;
    pendingReservationsBody.innerHTML = list.map((row) => `
      <tr>
        <td>
          <button type="button" class="link-button" data-open-user="${escapeHtml(row.user.id)}">${escapeHtml(row.user.name)}</button>
          <div class="section-meta">${escapeHtml(row.user.phone || "")}</div>
        </td>
        <td>${escapeHtml(row.product.name)}</td>
        <td>
          ${escapeHtml(row.pickupLocker.name)}
          <div class="section-meta">${escapeHtml(row.pickupLocker.cityName)}</div>
        </td>
        <td>${renderStatusPill(row.status)}</td>
        <td>${formatDateTime(row.startsAt, "Europe/Moscow")}</td>
        <td>${formatDateTime(row.plannedEndAt, "Europe/Moscow")}</td>
      </tr>
    `).join("");
    pendingReservationsEmpty.classList.toggle("hidden", list.length > 0);
    pendingReservationsPagination.classList.toggle("hidden", page === 1 && !meta.hasMore);
    pendingReservationsPageLabel.textContent = `Страница ${formatNumber(page)}`;
    pendingReservationsPrev.disabled = page === 1;
    pendingReservationsNext.disabled = !meta.hasMore;
    pendingReservationsPanel.classList.toggle("hidden", page === 1 && list.length === 0);
  } catch (error) {
    if (requestId === pendingReservationsRequest) {
      console.error(error);
      showToast("error", error.message || "Не удалось загрузить брони");
    }
  }
}

function renderRentals() {
  if (!rentalsTableBody || !rentalsEmpty || !rentalsTotal) {
    return;
  }
  const list = state.rentals || [];
  rentalsTotal.textContent = `${formatNumber(state.rentalsMeta.total || list.length)} аренд`;

  if (!list.length) {
    rentalsTableBody.innerHTML = "";
    rentalsEmpty.classList.remove("hidden");
    return;
  }
  rentalsEmpty.classList.add("hidden");

  rentalsTableBody.innerHTML = list
    .map((row) => {
      const canDel = rentalIsDeletable(row.status);
      const canRel = rentalCanBeTakenBack(row.status);
      const overdueTag = row.isOverdue
        ? ` <span class="overdue-badge" title="Просрочено">!</span>`
        : "";
      const cancelBtn = canRel
        ? `<button type="button" class="ghost-button table-inline-button" data-rental-cancel="${escapeHtml(row.id)}">Снять</button>`
        : "";
      const deleteBtn = canDel
        ? `<button type="button" class="table-danger-button table-inline-button" data-rental-delete="${escapeHtml(row.id)}">Удалить</button>`
        : "";
      return `
        <tr class="row-clickable" data-open-rental="${escapeHtml(row.id)}" title="Открыть аренду">
          <td>
            ${
              row.user?.id
                ? `<button type="button" class="link-button" data-open-user="${escapeHtml(row.user.id)}">${escapeHtml(row.user.name || "—")}</button>`
                : `<strong>${escapeHtml(row.user?.name || "—")}</strong>`
            }
            <div class="section-meta">${escapeHtml(row.user?.phone || "")}</div>
          </td>
          <td>${escapeHtml(row.product?.name || "—")}</td>
          <td>
            ${escapeHtml(row.pickupLocker?.name || "—")}
            <div class="section-meta">${escapeHtml(row.pickupLocker?.cityName || "")}</div>
          </td>
          <td>${renderStatusPill(row.status)}${overdueTag}</td>
          <td>${formatDateTime(row.plannedEndAt)}</td>
          <td class="data-table-col-actions rental-actions-cell">
            <button type="button" class="ghost-button table-inline-button" data-open-rental="${escapeHtml(row.id)}">Открыть</button>
            ${cancelBtn}
            ${deleteBtn}
          </td>
        </tr>
      `;
    })
    .join("");
}

// Подпись к фото возврата: кто и когда прислал. Без отчёта — когда сдали.
function rentalReturnReportMeta(d) {
  const report = d?.returnReport;
  if (!report) {
    return "";
  }
  if (!report.id) {
    return `Возврат · ${formatDateTime(report.returnedAt)}`;
  }
  const author = report.source === "admin" ? "Оператор" : d.user?.name || "Клиент";
  return `${author} · ${formatDateTime(report.createdAt || report.returnedAt)}`;
}

/**
 * «до 14:05» для окна досылки фото. Пояс — браузера, как у formatDateTime
 * рядом. Пустая строка — окна нет: фото уже пришли, срок вышел или бэкенд
 * поле не прислал. Карточка могла провисеть открытой, поэтому сверяем с часами.
 */
function returnPhotosDeadlineLabel(source) {
  const raw = source?.attachPhotosUntil;
  if (!raw) {
    return "";
  }
  const date = new Date(raw);
  if (Number.isNaN(date.getTime()) || date.getTime() <= Date.now()) {
    return "";
  }
  return new Intl.DateTimeFormat("ru-RU", { hour: "2-digit", minute: "2-digit" }).format(date);
}

/**
 * Блок «Фото при возврате». data.returnReport: null — через постамат аренду
 * не возвращали (блока нет); expected без фото — вернули, но кадра нет.
 * Решение «в аренду» — только в карточке той аренды, чей возврат юнит сейчас
 * и ждёт (pendingReview): у старой аренды того же юнита статус юнита тоже
 * «На проверке», но фото там чужие.
 */
function renderRentalReturnPhotosBlock(d) {
  const report = d?.returnReport;
  if (!report) {
    return "";
  }
  const photos = Array.isArray(report.photos) ? report.photos : [];
  const isPending = report.pendingReview === true && Boolean(d.inventoryUnit?.id);
  // Дверца могла закрыть возврат раньше кнопки — тогда фото ещё в пути.
  const photosDeadline = photos.length ? "" : returnPhotosDeadlineLabel(report);

  const photosHtml = photos.length
    ? `<div class="return-photos-grid">${photos
        .map((photo, index) => {
          const src = resolveMediaUrl(photo.url);
          if (!src) {
            return `<div class="return-photo return-photo--missing">Нет ссылки на файл</div>`;
          }
          return `<button type="button" class="return-photo" data-return-photo-index="${index}" aria-label="Открыть фото ${index + 1} из ${photos.length}"><img src="${escapeHtml(src)}" alt="" loading="lazy" decoding="async" /></button>`;
        })
        .join("")}</div>`
    : photosDeadline
      ? `<div class="return-photos-empty return-photos-empty--waiting" role="note">
          <strong>Фото пока нет — клиент может дослать до ${escapeHtml(photosDeadline)}</strong>
          <span>Если пришлёт, придёт отдельное уведомление.</span>
        </div>`
      : `<div class="return-photos-empty" role="note">
          <strong>Клиент не приложил фото</strong>
          <span>Состояние вещи можно проверить только на месте.</span>
        </div>`;

  const noteHtml = report.note
    ? `<p class="return-photos-note"><span class="return-photos-note__label">Комментарий клиента</span>${escapeHtml(report.note)}</p>`
    : "";

  // Забрать на ремонт отсюда нельзя: изъятие физическое (дверца, пустая
  // ячейка), а карточку открывают по уведомлению вдали от постамата. Ведём
  // в «Размещение» к этой ячейке — там обычная кнопка «Забрать».
  const actionsHtml = isPending
    ? `<div class="return-photos-actions">
        <p class="return-photos-actions__hint">Товар ждёт проверки. Всё хорошо — верните его в аренду. Нужен ремонт — заберите у постамата через «Размещение».</p>
        <button type="button" class="primary-button" data-return-confirm-ready>Всё в порядке</button>
        ${d.cell?.id ? `<button type="button" class="ghost-button" data-return-open-inventory>Забрать на ремонт в «Размещении»</button>` : ""}
      </div>`
    : "";

  return `
    <div class="detail-block return-photos-block${isPending ? " return-photos-block--pending" : ""}">
      <div class="return-photos-head">
        <h4 class="detail-block-title">Фото при возврате</h4>
        ${photos.length ? `<span class="return-photos-count">${formatNumber(photos.length)} фото</span>` : ""}
      </div>
      <p class="return-photos-meta">${escapeHtml(rentalReturnReportMeta(d))}</p>
      ${photosHtml}
      ${noteHtml}
      ${actionsHtml}
    </div>
  `;
}

// Из карточки аренды — в «Размещение» к ячейке, где сейчас лежит юнит.
// Сначала постамат самой ячейки (cell.lockerId), затем возврата и выдачи —
// останавливаемся на том, в чьей сетке эта ячейка нашлась.
async function openRentalCellInInventory() {
  const d = state.rentalDetail;
  const cellId = d?.cell?.id;
  if (!cellId) {
    return;
  }
  const lockerIds = [d.cell.lockerId, d.returnLocker?.id, d.rental?.pickupLocker?.id]
    .map((id) => String(id || "").trim())
    .filter((id, index, list) => UUID_RE.test(id) && list.indexOf(id) === index);

  closeModal();
  setActiveSection("inventory");
  state.inventory.focusCellId = cellId;

  const knownLockerIds = () =>
    lockerIds.filter((id) => (state.inventory.lockers || []).some((locker) => locker.id === id));
  if (!knownLockerIds().length) {
    await loadInventoryLockers();
  }
  const candidates = knownLockerIds();
  for (const lockerId of candidates) {
    state.inventory.selectedLockerId = lockerId;
    renderInventoryLockerOptions();
    await loadInventoryCells();
    if ((state.inventory.cells || []).some((cell) => cell.id === cellId)) {
      return;
    }
  }
  if (!candidates.length) {
    // Ни один постамат не подошёл (например, выключен) — раздел хотя бы в
    // актуальном виде, дальше оператор выберет постамат сам.
    await bootstrapInventorySection();
  }
  showToast("error", "Не нашли ячейку в «Размещении» — выберите постамат вручную.");
}

function renderRentalDetailModal() {
  if (!rentalDetailBody || !rentalDetailModalTitle) {
    return;
  }
  const d = state.rentalDetail;
  const r = d?.rental;
  if (!r) {
    rentalDetailBody.innerHTML = `<div class="empty-state">Нет данных.</div>`;
    return;
  }

  rentalDetailModalTitle.textContent = `Аренда ${r.id.slice(0, 8)}…`;

  const u = d.user;
  const inv = d.inventoryUnit;
  const term = rentalIsTerminalForDetailActions(r.status);
  const canTakeBack = rentalCanBeTakenBack(r.status);
  const canDeferPickup = canTakeBack && d.reservation && Date.parse(r.startsAt) > Date.now() + 3600000;
  const canDeleteRecord = rentalIsDeletable(r.status);
  const manualReturn = d.manualReturn || d.manualReturnPlacement;
  const pickupCell = r.pickupCell;
  const canAcceptReturn = pickupCell?.label && (
    d.manualReturn?.cellId === pickupCell.id ||
    d.manualReturnPlacement?.cells?.some((cell) => cell.id === pickupCell.id)
  );

  const eventsRows = (r.events || [])
    .map(
      (ev) => `
      <tr>
        <td>${formatDateTime(ev.createdAt)}</td>
        <td><code>${escapeHtml(ev.eventType)}</code></td>
        <td>${escapeHtml(ev.fromStatus || "—")} → ${escapeHtml(ev.toStatus || "—")}</td>
        <td>${escapeHtml(ev.source)}</td>
      </tr>
    `,
    )
    .join("");

  const operatorBlock = r.status === "incident"
    ? `
    <div class="detail-block">
      <h4 class="detail-block-title">Инцидент</h4>
      <p class="muted-inline">Если товар у клиента, верните заказ в аренду. Срок останется прежним.</p>
      <div class="user-detail-action-row">
        <button type="button" class="ghost-button" data-rental-detail-restore>Вернуть в аренду</button>
      </div>
      <div class="user-detail-action-row">
        <label class="field">
          <span>Где приняли товар</span>
          <select data-incident-destination>
            ${canAcceptReturn ? `<option value="cell">В ячейке №${escapeHtml(pickupCell.label)}</option>` : ""}
            <option value="in-person">Лично, вне постамата</option>
          </select>
        </label>
        <button type="button" class="primary-button" data-rental-detail-confirm-returned="${escapeHtml(pickupCell?.id || "")}">Завершить аренду</button>
      </div>
      ${canAcceptReturn ? "" : `<p class="muted-inline">Возврат в ячейку недоступен. Завершайте аренду только после личного приёма товара.</p>`}
    </div>
  `
    : term
    ? ""
    : `
    <div class="detail-block">
      <h4 class="detail-block-title">Оператор</h4>
      <p class="muted-inline">${
        canTakeBack
          ? "Снять — отменить аренду, которую ещё не забрали: клиенту вернутся деньги, PIN ячейки сменится. "
          : manualReturn
            ? "Примите возврат, когда проверите товар и положите его в ячейку."
            : "Принудительно завершить — закрыть как успешный возврат."
      }</p>
      <div class="user-detail-action-row">
        ${canDeferPickup ? `<button type="button" class="ghost-button" data-rental-detail-defer>Отложить выдачу до начала брони</button>` : ""}
        ${canTakeBack ? `<button type="button" class="ghost-button" data-rental-detail-cancel>Снять аренду</button>` : ""}
        ${manualReturn ? "" : `<button type="button" class="table-danger-button" data-rental-detail-force-complete>Форс-мажор: завершить</button>`}
      </div>
      ${manualReturn ? `
        <details class="rental-manual-return">
          <summary class="ghost-button">Принять ручной возврат</summary>
          <p>Постамат «${escapeHtml(manualReturn.lockerName)}»</p>
          ${pickupCell?.label ? `<p>Ячейка выдачи <strong>${escapeHtml(pickupCell.label)}</strong></p>` : ""}
          ${canAcceptReturn ? `
            <p class="muted-inline">Перед подтверждением убедитесь, что товар исправен и лежит в закрытой ячейке.</p>
            <button type="button" class="primary-button" data-rental-detail-confirm-returned="${escapeHtml(pickupCell.id)}">Подтвердить возврат</button>
          ` : `<p class="muted-inline">${pickupCell?.label ? "Ячейка выдачи сейчас недоступна для возврата." : "Номер ячейки выдачи не определён."}</p>`}
        </details>
      ` : ""}
    </div>
  `;

  const deleteBlock = canDeleteRecord
    ? `
    <div class="detail-block">
      <h4 class="detail-block-title">Запись</h4>
      <button type="button" class="table-danger-button" data-rental-detail-delete>Удалить из базы</button>
      <p class="muted-inline">Только для завершённых, отменённых или инцидентных аренд. Необратимо.</p>
    </div>
  `
    : "";

  const res = d.reservation;
  const tl = d.timeline || {};
  const payments = d.payments || [];

  const paymentsRows = payments
    .map(
      (p) => `
      <tr>
        <td>${formatDateTime(p.createdAt)}</td>
        <td>${escapeHtml(p.type)}</td>
        <td>${renderStatusPill(p.status)}</td>
        <td>${formatMoney((p.amount || 0) / 100, p.currency)}</td>
        <td>${p.providerPaymentId ? `<code>${escapeHtml(p.providerPaymentId)}</code>` : "—"}</td>
        <td>${escapeHtml(p.failureCode || "")}</td>
      </tr>
    `,
    )
    .join("");

  const userBlock = u
    ? `<ul class="detail-list">
        <li><span>Имя</span><strong><button type="button" class="link-button" data-open-user-from-rental="${escapeHtml(u.id)}">${escapeHtml(u.name)}</button></strong></li>
        <li><span>Телефон</span><strong>${escapeHtml(u.phone)}</strong></li>
        <li><span>Email</span><strong>${escapeHtml(u.email || "—")}</strong></li>
        <li><span>Город</span><strong>${escapeHtml(u.cityName || "—")}</strong></li>
        <li><span>Верификация</span><strong>${renderStatusPill(u.verificationStatus)}</strong></li>
        <li><span>Регистрация</span><strong>${formatDateTime(u.registeredAt)}</strong></li>
        <li><span>Последний вход</span><strong>${formatDateTime(u.lastLoginAt)}</strong></li>
        <li><span>Аренд всего</span><strong>${formatNumber(u.rentalsTotal || 0)}</strong></li>
        <li><span>Из них завершено</span><strong>${formatNumber(u.rentalsCompleted || 0)}</strong></li>
        <li><span>Сейчас на руках</span><strong>${formatNumber(u.rentalsActive || 0)}</strong></li>
        <li><span>Просрочек</span><strong>${formatNumber(u.rentalsOverdue || 0)}</strong></li>
      </ul>
      ${u.isBlocked ? `<p class="reject-reason">Заблокирован${u.blockedReason ? `: ${escapeHtml(u.blockedReason)}` : ""}</p>` : ""}
      <button type="button" class="ghost-button table-inline-button" data-open-user-from-rental="${escapeHtml(u.id)}">Открыть карточку пользователя</button>`
    : `<p class="muted-inline">—</p>`;

  const reservationBlock = res
    ? `<ul class="detail-list">
        <li><span>Оформлена</span><strong>${formatDateTime(res.createdAt)}</strong></li>
        <li><span>Срок аренды</span><strong>${escapeHtml(formatRentalDuration(res.durationType, res.durationValue))}</strong></li>
        <li><span>Тариф</span><strong>${escapeHtml(res.pricePlanName || "—")}</strong></li>
        <li><span>Дата выдачи</span><strong>${res.pickupAt ? formatPickupDate(res.pickupAt) : "сразу"}</strong></li>
        <li><span>Подтверждена</span><strong>${formatDateTime(res.confirmedAt)}</strong></li>
        <li><span>Сумма</span><strong>${formatMoney((res.quotedAmount || 0) / 100, res.currency)}</strong></li>
        <li><span>Статус брони</span><strong>${renderStatusPill(res.status)}</strong></li>
        <li><span>ID</span><strong><code>${escapeHtml(res.id)}</code></strong></li>
      </ul>`
    : `<p class="muted-inline">Аренда создана без брони.</p>`;

  rentalDetailBody.innerHTML = `
    <div class="user-detail-grid">
      <div class="detail-block">
        <h4 class="detail-block-title">Статус</h4>
        <p>${renderStatusPill(r.status)}${tl.isOverdue ? ` <span class="overdue-badge" title="Просрочено">!</span>` : ""}</p>
        <ul class="detail-list">
          <li><span>PIN выдачи</span><strong>${escapeHtml(r.pickupPin || "—")}</strong></li>
          <li><span>Аренда создана</span><strong>${formatDateTime(tl.createdAt)}</strong></li>
          <li><span>Начало</span><strong>${formatDateTime(r.startsAt)}</strong></li>
          <li><span>Забрать до</span><strong>${formatDateTime(tl.pickupExpiresAt)}</strong></li>
          <li><span>План окончания</span><strong>${formatDateTime(r.plannedEndAt)}</strong></li>
          <li><span>Факт окончания</span><strong>${formatDateTime(r.actualEndAt)}</strong></li>
          ${tl.overdueStartedAt ? `<li><span>Просрочка с</span><strong>${formatDateTime(tl.overdueStartedAt)}</strong></li>` : ""}
          ${tl.cancelReason ? `<li><span>Причина снятия</span><strong>${escapeHtml(tl.cancelReason)}</strong></li>` : ""}
        </ul>
      </div>
      ${r.status === "incident" ? operatorBlock : ""}
      ${renderRentalReturnPhotosBlock(d)}
      <div class="detail-block">
        <h4 class="detail-block-title">Пользователь</h4>
        ${userBlock}
      </div>
      <div class="detail-block">
        <h4 class="detail-block-title">Бронь</h4>
        ${reservationBlock}
      </div>
      <div class="detail-block">
        <h4 class="detail-block-title">Товар и юнит</h4>
        <ul class="detail-list">
          <li><span>Товар</span><strong>${escapeHtml(r.product?.name || "—")}</strong></li>
          <li><span>Юнит</span><strong>${inv ? escapeHtml(inv.id) : "—"}</strong></li>
          <li><span>Статус юнита</span><strong>${inv ? renderStatusPill(inv.status) : "—"}</strong></li>
          <li><span>Серийный №</span><strong>${escapeHtml(inv?.serialNumber || "—")}</strong></li>
          <li><span>Штрихкод</span><strong>${escapeHtml(inv?.barcode || "—")}</strong></li>
        </ul>
      </div>
      <div class="detail-block">
        <h4 class="detail-block-title">Постамат</h4>
        <ul class="detail-list">
          <li><span>Выдача</span><strong>${escapeHtml(r.pickupLocker?.name || "—")}</strong></li>
          <li><span>Адрес</span><strong>${escapeHtml(r.pickupLocker?.address || "—")}</strong></li>
          <li><span>Город</span><strong>${escapeHtml(d.pickupCityName || "—")}</strong></li>
          <li><span>Ячейка выдачи</span><strong>${escapeHtml(pickupCell?.label || "Не определена")}</strong></li>
          <li><span>Статус ячейки</span><strong>${pickupCell ? renderStatusPill(pickupCell.status) : "—"}</strong></li>
          ${d.returnLocker ? `<li><span>Возврат в</span><strong>${escapeHtml(d.returnLocker.name || "—")}</strong></li>` : ""}
        </ul>
      </div>
      <div class="detail-block">
        <h4 class="detail-block-title">Деньги</h4>
        <ul class="detail-list">
          <li><span>Предавторизация</span><strong>${formatMoney((r.paymentSummary?.preauthAmount || 0) / 100, r.paymentSummary?.currency)}</strong></li>
          <li><span>Списано</span><strong>${formatMoney((r.paymentSummary?.capturedAmount || 0) / 100, r.paymentSummary?.currency)}</strong></li>
        </ul>
      </div>
    </div>
    ${r.status === "incident" ? "" : operatorBlock}
    ${deleteBlock}
    <div class="detail-block">
      <h4 class="detail-block-title">Платежи</h4>
      <div class="table-scroll">
        <table class="data-table data-table-compact">
          <thead>
            <tr><th>Создан</th><th>Тип</th><th>Статус</th><th>Сумма</th><th>ID в ЮKassa</th><th>Ошибка</th></tr>
          </thead>
          <tbody>${paymentsRows || `<tr><td colspan="6" class="muted-inline">Платежей нет</td></tr>`}</tbody>
        </table>
      </div>
    </div>
    <div class="detail-block">
      <h4 class="detail-block-title">События</h4>
      <div class="table-scroll">
        <table class="data-table data-table-compact">
          <thead>
            <tr><th>Время</th><th>Событие</th><th>Переход</th><th>Источник</th></tr>
          </thead>
          <tbody>${eventsRows || `<tr><td colspan="4" class="muted-inline">Нет событий</td></tr>`}</tbody>
        </table>
      </div>
    </div>
  `;
}

async function openRentalDetail(rentalId) {
  const raw = String(rentalId ?? "").trim();
  if (!raw || !UUID_RE.test(raw)) {
    showToast("error", "Некорректный ID аренды.");
    return;
  }
  openRentalDetailModal();
  if (rentalDetailBody) {
    rentalDetailBody.innerHTML = `<div class="empty-state">Загрузка…</div>`;
  }
  try {
    const payload = await authorizedRequest(`/api/admin/rentals/${encodeURIComponent(raw)}`);
    state.rentalDetail = payload.data;
    renderRentalDetailModal();
  } catch (error) {
    console.error(error);
    showToast("error", error.message || "Не удалось загрузить аренду");
    closeModal();
  }
}

async function refreshRentalDetail(rentalId) {
  const raw = String(rentalId ?? "").trim();
  if (!raw || !UUID_RE.test(raw)) {
    return;
  }
  try {
    const payload = await authorizedRequest(`/api/admin/rentals/${encodeURIComponent(raw)}`);
    state.rentalDetail = payload.data;
    renderRentalDetailModal();
  } catch (error) {
    console.error(error);
  }
}

async function reloadRentalsContext() {
  await loadRentalsOnly();
  const rid = state.rentalDetail?.rental?.id;
  if (rid && rentalDetailModal && !rentalDetailModal.classList.contains("hidden")) {
    await refreshRentalDetail(rid);
  }
}

let rentalsTableBusy = false;

async function handleRentalsTableClick(event) {
  const root = clickTargetElement(event);
  if (!root || rentalsTableBusy) {
    return;
  }
  // Имя арендатора в таблице — ссылка в его карточку. Секцию не меняем:
  // карточка живёт в модалке, и после закрытия оператор остаётся в аренде.
  const userBtn = root.closest("[data-open-user]");
  if (userBtn) {
    const uid = (userBtn.getAttribute("data-open-user") || "").trim();
    await openUserDetail(uid);
    return;
  }

  const cancelBtn = root.closest("[data-rental-cancel]");
  if (cancelBtn) {
    const id = (cancelBtn.getAttribute("data-rental-cancel") || "").trim();
    if (
      !window.confirm(
        "Снять аренду? Клиенту вернутся деньги, PIN ячейки сменится, вещь останется в ячейке и снова станет доступна.",
      )
    ) {
      return;
    }
    rentalsTableBusy = true;
    cancelBtn.disabled = true;
    try {
      await authorizedRequest(`/api/admin/rentals/${encodeURIComponent(id)}/cancel`, { method: "POST" });
      showToast("success", "Аренда снята.");
      await reloadRentalsContext();
    } catch (error) {
      console.error(error);
      showToast("error", error.message || "Не удалось снять аренду");
    } finally {
      rentalsTableBusy = false;
      cancelBtn.disabled = false;
    }
    return;
  }
  const deleteBtn = root.closest("[data-rental-delete]");
  if (deleteBtn) {
    const id = (deleteBtn.getAttribute("data-rental-delete") || "").trim();
    if (!window.confirm("Удалить запись об аренде из базы? Действие необратимо.")) {
      return;
    }
    rentalsTableBusy = true;
    deleteBtn.disabled = true;
    try {
      await authorizedRequest(`/api/admin/rentals/${encodeURIComponent(id)}`, { method: "DELETE" });
      showToast("success", "Запись удалена.");
      await loadRentalsOnly();
    } catch (error) {
      console.error(error);
      showToast("error", error.message || "Не удалось удалить");
    } finally {
      rentalsTableBusy = false;
      deleteBtn.disabled = false;
    }
    return;
  }

  // Проверяется последним: атрибут висит и на кнопке «Открыть», и на всей
  // строке, поэтому кнопки «Снять»/«Удалить» должны разобраться раньше —
  // иначе клик по ним всплыл бы до строки и просто открыл карточку.
  const openBtn = root.closest("[data-open-rental]");
  if (openBtn) {
    const id = (openBtn.getAttribute("data-open-rental") || "").trim();
    openRentalDetail(id);
  }
}

let rentalDetailActionBusy = false;

async function handleRentalDetailClick(event) {
  const root = clickTargetElement(event);
  if (!root) {
    return;
  }
  // Просмотр фото ничего не меняет — доступен и пока идёт действие.
  const photoBtn = root.closest("[data-return-photo-index]");
  if (photoBtn) {
    const report = state.rentalDetail?.returnReport;
    if (report) {
      openPhotoLightbox(
        report.photos,
        Number(photoBtn.getAttribute("data-return-photo-index")) || 0,
        { meta: rentalReturnReportMeta(state.rentalDetail), note: report.note || "" },
        photoBtn,
      );
    }
    return;
  }
  if (rentalDetailActionBusy) {
    return;
  }
  if (root.closest("[data-return-open-inventory]")) {
    await openRentalCellInInventory();
    return;
  }
  const userBtn = root.closest("[data-open-user-from-rental]");
  if (userBtn) {
    const uid = (userBtn.getAttribute("data-open-user-from-rental") || "").trim();
    closeModal();
    await openUserDetail(uid);
    return;
  }

  const btn = root.closest(
    "[data-rental-detail-defer], [data-rental-detail-cancel], [data-rental-detail-restore], [data-rental-detail-confirm-returned], [data-rental-detail-force-complete], [data-rental-detail-delete], [data-return-confirm-ready]",
  );
  if (!btn) {
    return;
  }

  const rid = state.rentalDetail?.rental?.id;
  if (!rid) {
    return;
  }
  const safeId = encodeURIComponent(rid);

  rentalDetailActionBusy = true;
  btn.disabled = true;
  try {
    if (btn.hasAttribute("data-rental-detail-defer")) {
      await authorizedRequest(`/api/admin/rentals/${safeId}/defer-pickup`, { method: "POST" });
      showToast("success", "Выдача отложена до начала оплаченной брони.");
      await reloadRentalsContext();
    } else if (btn.hasAttribute("data-rental-detail-cancel")) {
      if (
        !window.confirm(
          "Снять аренду? Клиенту вернутся деньги, PIN ячейки сменится, вещь останется в ячейке и снова станет доступна.",
        )
      ) {
        return;
      }
      await authorizedRequest(`/api/admin/rentals/${safeId}/cancel`, { method: "POST" });
      showToast("success", "Аренда снята.");
      await reloadRentalsContext();
    } else if (btn.hasAttribute("data-rental-detail-restore")) {
      if (
        !window.confirm(
          "Подтвердите, что товар остался у клиента, а ячейка возврата пуста. Клиент сможет оформить возврат заново.",
        )
      ) {
        return;
      }
      const result = await authorizedRequest(`/api/admin/rentals/${safeId}/restore`, { method: "POST" });
      const restored = result.data.rental;
      showToast("success", restored.status === "overdue" ? "Аренда восстановлена. Срок уже истёк." : "Аренда восстановлена.");
      if (restored.checkCell) window.alert("Проверьте ячейку. Постамат не подтвердил сброс кода.");
      await reloadRentalsContext();
      if (state.inventory.selectedLockerId) await loadInventoryCells();
    } else if (btn.hasAttribute("data-rental-detail-confirm-returned")) {
      const detail = state.rentalDetail;
      const incident = detail.rental.status === "incident";
      const destination = rentalDetailBody.querySelector("[data-incident-destination]")?.value;
      if (incident && !destination) return;
      const inPerson = incident && destination === "in-person";
      const attempt = detail.manualReturn;
      const guard = incident ? "?incident_only=true" : "";
      if (incident && !window.confirm(inPerson
        ? "Товар проверен и принят лично, ячейка пуста? Аренда завершится. Для новой выдачи разместите товар в постамате."
        : `Товар проверен и лежит в закрытой ячейке №${detail.rental.pickupCell.label} постамата «${detail.rental.pickupLocker?.name || "выдачи"}»? Аренда завершится, товар станет доступен для бронирования.`
      )) return;
      if (inPerson) {
        const result = await authorizedRequest(`/api/admin/rentals/${safeId}/return-in-person`, { method: "POST" });
        if (result.data.rental.checkCell) window.alert("Аренда завершена. Проверьте ячейку перед использованием, сброс кода не подтверждён.");
      } else if (attempt?.requestId) {
        await authorizedRequest(
          `/api/admin/rentals/${safeId}/confirm-returned/${encodeURIComponent(attempt.requestId)}${guard}`,
          { method: "POST" },
        );
      } else {
        await authorizedRequest(`/api/admin/rentals/${safeId}/manual-return${guard}`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ cellId: btn.dataset.rentalDetailConfirmReturned }),
        });
      }
      showToast("success", inPerson
        ? "Аренда завершена. Товар принят без размещения."
        : "Возврат подтверждён, товар снова доступен для аренды.");
      await reloadRentalsContext();
      if (state.inventory.selectedLockerId) {
        await loadInventoryCells();
      }
    } else if (btn.hasAttribute("data-rental-detail-force-complete")) {
      if (
        !window.confirm(
          "Принудительно завершить аренду? Используйте при потере вебхуков или форс-мажоре. Юнит вернётся в доступные.",
        )
      ) {
        return;
      }
      await authorizedRequest(`/api/admin/rentals/${safeId}/force-complete`, { method: "POST" });
      showToast("success", "Аренда принудительно завершена.");
      await reloadRentalsContext();
    } else if (btn.hasAttribute("data-rental-detail-delete")) {
      if (!window.confirm("Удалить запись об аренде? Необратимо.")) {
        return;
      }
      await authorizedRequest(`/api/admin/rentals/${safeId}`, { method: "DELETE" });
      showToast("success", "Удалено.");
      closeModal();
      await loadRentalsOnly();
    } else if (btn.hasAttribute("data-return-confirm-ready")) {
      const report = state.rentalDetail?.returnReport;
      const unitId = state.rentalDetail?.inventoryUnit?.id;
      if (!unitId || report?.pendingReview !== true) {
        return;
      }
      const photoCount =
        Number(report.photoCount) || (Array.isArray(report.photos) ? report.photos.length : 0);
      const question =
        photoCount > 0
          ? "Подтвердить, что с вещью всё в порядке? Товар снова станет доступен для аренды."
          : "Фото возврата нет. Всё равно подтвердить, что с вещью всё в порядке? Товар снова станет доступен для аренды.";
      if (!window.confirm(question)) {
        return;
      }
      // Юнит, а не ячейка: карточке аренды сетка ячеек не нужна. Комментарий
      // уходит в журнал движений — пишем, на чём проверка основана на самом деле.
      await authorizedRequest("/api/admin/inventory/confirm-ready", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          inventoryUnitId: unitId,
          comment: photoCount > 0 ? "Проверено по фото возврата" : "Проверено после возврата (без фото)",
        }),
      });
      showToast("success", "Возврат проверен, товар снова доступен для аренды.");
      await reloadRentalsContext();
      if (state.inventory.selectedLockerId) {
        await loadInventoryCells();
      }
    }
  } catch (error) {
    console.error(error);
    showToast("error", error.message || "Действие не выполнено");
  } finally {
    rentalDetailActionBusy = false;
    btn.disabled = false;
  }
}

function formatJsonSnippet(obj, maxLen) {
  if (obj == null) {
    return "—";
  }
  try {
    const s = JSON.stringify(obj);
    if (s.length <= maxLen) {
      return s;
    }
    return `${s.slice(0, maxLen)}…`;
  } catch {
    return "—";
  }
}

function escapeForTextareaContent(s) {
  return String(s)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");
}

async function loadProductCategories() {
  const payload = await authorizedRequest("/api/admin/product-categories");
  state.productCategories = payload.data.categories || [];
}

function buildProductsQuery() {
  const params = new URLSearchParams();
  params.set("page", String(state.productsMeta.page || 1));
  params.set("limit", String(state.productsMeta.limit || 50));
  if (state.productsSearch && state.productsSearch.trim()) {
    params.set("q", state.productsSearch.trim());
  }
  if (state.productsFilterActive === "true" || state.productsFilterActive === "false") {
    params.set("isActive", state.productsFilterActive);
  }
  return `/api/admin/products?${params.toString()}`;
}

async function loadProducts() {
  if (!productsTableBody) {
    return;
  }
  syncProductsPageForFilters();
  try {
    const payload = await authorizedRequest(buildProductsQuery());
    state.products = payload.data.products || [];
    state.productsMeta = payload.meta || state.productsMeta;
    renderProducts();
  } catch (error) {
    console.error(error);
    showToast("error", error.message || "Не удалось загрузить каталог");
  }
}

function renderProducts() {
  if (!productsTableBody || !productsEmpty || !productsTotal) {
    return;
  }
  const list = state.products || [];
  const total = state.productsMeta.total ?? list.length;
  productsTotal.textContent = `${formatNumber(total)} товаров`;
  if (!list.length) {
    productsTableBody.innerHTML = "";
    productsEmpty.classList.remove("hidden");
  } else {
    productsEmpty.classList.add("hidden");
    productsTableBody.innerHTML = list
      .map(
        (p) => `
      <tr>
        <td>${escapeHtml(p.name)}</td>
        <td class="muted-inline">${escapeHtml(p.slug)}</td>
        <td>${escapeHtml(p.categoryName || "—")}</td>
        <td>${formatNumber(p.unitCount ?? 0)}</td>
        <td>${renderStatusPill(p.isActive ? "online" : "offline")}</td>
        <td>
          <label class="weekday-pricing-toggle" title="Цена зависит от дня недели">
            <input type="checkbox" data-weekday-pricing-product="${escapeHtml(p.id)}"${
              p.weekdayPricingEnabled ? " checked" : ""
            } aria-label="Цена по дням недели: ${escapeHtml(p.name)}" />
          </label>
        </td>
        <td class="data-table-col-actions">
          <button type="button" class="ghost-button table-inline-button" data-open-product="${escapeHtml(p.id)}">Открыть</button>
          <button type="button" class="table-danger-button table-inline-button" data-delete-product="${escapeHtml(p.id)}">Удалить</button>
        </td>
      </tr>`,
      )
      .join("");
  }

  const page = state.productsMeta.page || 1;
  const limit = state.productsMeta.limit || 50;
  if (productsPageLabel) {
    const pages = Math.max(1, Math.ceil(total / limit) || 1);
    productsPageLabel.textContent = `Стр. ${page} из ${pages}`;
  }
  if (productsPrevPage) {
    productsPrevPage.disabled = page <= 1;
  }
  if (productsNextPage) {
    productsNextPage.disabled = page * limit >= total;
  }
}

function openProductModalShell() {
  modalBackdrop.classList.remove("hidden");
  cityModal.classList.add("hidden");
  lockerModal.classList.add("hidden");
  if (userDetailModal) {
    userDetailModal.classList.add("hidden");
  }
  if (lockerDetailModal) {
    lockerDetailModal.classList.add("hidden");
  }
  if (cityDetailModal) {
    cityDetailModal.classList.add("hidden");
  }
  if (rentalDetailModal) {
    rentalDetailModal.classList.add("hidden");
  }
  if (productDetailModal) {
    productDetailModal.classList.remove("hidden");
  }
}

function renderProductDetailModal() {
  if (!productDetailBody || !productDetailModalTitle) {
    return;
  }
  const isNew = state.productDetailIsNew;
  const P = state.productDetail;
  productDetailModalTitle.textContent = isNew ? "Новый товар" : P?.name || "Товар";

  const catOpts = (state.productCategories || [])
    .map(
      (c) =>
        `<option value="${escapeHtml(c.id)}"${
          !isNew && P && String(c.id) === String(P.categoryId) ? " selected" : ""
        }>${escapeHtml(c.name)}</option>`,
    )
    .join("");

  const plansRows =
    !isNew && P && Array.isArray(P.pricePlans)
      ? P.pricePlans
          .map(
            (pl) => `
        <tr>
          <td>${escapeHtml(pl.name)}</td>
          <td>${escapeHtml(pl.durationType)} × ${pl.durationValue}</td>
          <td>${formatNumber(pl.baseAmount)} ${escapeHtml(pl.currency)}</td>
          <td>${pl.isActive ? "да" : "нет"}</td>
        </tr>`,
          )
          .join("")
      : "";

  let specsText = "";
  if (isNew) {
    specsText = "{}";
  } else if (P && P.specsJson != null) {
    try {
      specsText = JSON.stringify(P.specsJson, null, 2);
    } catch {
      specsText = "{}";
    }
  }

  const coverFileId = isNew ? "" : String(P?.coverFileId || "");
  const coverUrl = isNew ? "" : String(P?.coverUrl || "");
  const galleryFileIds = !isNew && P && Array.isArray(P.images)
    ? P.images
        .map((img) => String(img?.fileId || "").trim())
        .filter((id) => UUID_RE.test(id))
    : [];
  const galleryFileIdsText = galleryFileIds.join("\n");
  const galleryPreviewRows = !isNew && P && Array.isArray(P.images)
    ? P.images
        .map((img) => {
          const fileId = String(img?.fileId || "");
          const url = String(img?.url || "");
          const sortOrder = Number.isFinite(Number(img?.sortOrder)) ? Number(img.sortOrder) : "—";
          return `
            <div class="product-image-card">
              ${
                url
                  ? `<a href="${escapeHtml(url)}" target="_blank" rel="noreferrer"><img class="product-image-thumb" src="${escapeHtml(url)}" alt="product image" /></a>`
                  : `<div class="product-image-thumb product-image-thumb-empty">Нет URL</div>`
              }
              <div class="product-image-meta">
                <code>${escapeHtml(fileId || "—")}</code>
                <span class="muted-inline">sort: ${escapeHtml(sortOrder)}</span>
              </div>
            </div>
          `;
        })
        .join("")
    : "";

  productDetailBody.innerHTML = `
    <div class="user-detail-grid">
      <div class="detail-block">
        <h4 class="detail-block-title">${isNew ? "Создание" : "Редактирование"}</h4>
        <form id="product-edit-form" class="locker-edit-form">
          <label class="field"><span>Категория</span>
            <select id="product-edit-category" required>${catOpts || '<option value="">Нет категорий</option>'}</select>
          </label>
          <label class="field"><span>Название</span>
            <input id="product-edit-name" type="text" value="${isNew ? "" : escapeHtml(P.name)}" required />
          </label>
          <label class="field"><span>Slug (латиница)</span>
            <input id="product-edit-slug" type="text" value="${isNew ? "" : escapeHtml(P.slug)}" ${
              isNew ? "" : "required"
            } placeholder="${isNew ? "Необязательно — сгенерируем из названия" : ""}" />
          </label>
          <label class="field"><span>Краткое описание</span>
            <textarea id="product-edit-short" rows="2">${isNew ? "" : escapeForTextareaContent(P.shortDescription || "")}</textarea>
          </label>
          <label class="field"><span>Полное описание</span>
            <textarea id="product-edit-full" rows="4">${isNew ? "" : escapeForTextareaContent(P.fullDescription || "")}</textarea>
          </label>
          <label class="field"><span>Правила</span>
            <textarea id="product-edit-rules" rows="2">${isNew ? "" : escapeForTextareaContent(P.rulesText || "")}</textarea>
          </label>
          <label class="field"><span>Комплект</span>
            <textarea id="product-edit-kit" rows="2">${isNew ? "" : escapeForTextareaContent(P.kitDescription || "")}</textarea>
          </label>
          <label class="field"><span>Бренд</span>
            <input id="product-edit-brand" type="text" value="${isNew ? "" : escapeHtml(P.brand || "")}" />
          </label>
          <label class="field"><span>Обложка (media file ID)</span>
            <input id="product-edit-cover-file-id" type="text" value="${escapeHtml(coverFileId)}" placeholder="UUID из media_files.id" />
          </label>
          <label class="field"><span>Галерея (по одному media file ID на строку)</span>
            <textarea id="product-edit-gallery-file-ids" rows="4" placeholder="uuid-1&#10;uuid-2">${escapeForTextareaContent(galleryFileIdsText)}</textarea>
          </label>
          <div class="product-upload-row">
            <button type="button" class="ghost-button" data-product-action="upload-cover">Загрузить обложку</button>
            <button type="button" class="ghost-button" data-product-action="upload-gallery">Добавить фото в галерею</button>
          </div>
          <p class="muted-inline">Порядок строк = порядок фото в галерее. Пусто — очистить галерею.</p>
          <label class="field"><span>Характеристики (JSON)</span>
            <textarea id="product-edit-specs" rows="4" placeholder="{}">${escapeForTextareaContent(specsText)}</textarea>
          </label>
          <label class="checkbox-field"><input id="product-edit-active" type="checkbox" ${
            isNew || P?.isActive ? " checked" : ""
          } /><span>Активен в каталоге</span></label>
          <label class="checkbox-field"><input id="product-edit-weekday-pricing" type="checkbox" ${
            !isNew && P?.weekdayPricingEnabled ? " checked" : ""
          } /><span>Цена зависит от дня недели (наценки — над таблицей товаров)</span></label>
          ${!isNew ? `
          <label class="field"><span>Базовая цена за сутки, ₽</span>
            <input id="product-edit-daily-price" type="number" min="0.01" step="0.01"
              value="${P?.dailyPriceMinor == null ? "" : P.dailyPriceMinor / 100}"
              aria-describedby="product-daily-price-hint" ${P?.dailyPriceMinor == null ? "" : "required"} />
          </label>
          <p id="product-daily-price-hint" class="muted-inline">Тарифы на несколько суток пересчитаются при сохранении карточки.</p>
          ` : ""}
          <div class="user-detail-action-row">
            <button type="button" class="primary-button" data-product-action="save">${isNew ? "Создать" : "Сохранить"}</button>
          </div>
        </form>
      </div>
      ${
        !isNew && plansRows
          ? `<div class="detail-block">
        <h4 class="detail-block-title">Тарифы</h4>
        <div class="table-scroll">
          <table class="data-table data-table-compact">
            <thead><tr><th>Название</th><th>Период</th><th>Цена</th><th>Активен</th></tr></thead>
            <tbody>${plansRows}</tbody>
          </table>
        </div>
      </div>`
          : ""
      }
      ${
        !isNew
          ? `<div class="detail-block">
        <h4 class="detail-block-title">Картинки (предпросмотр)</h4>
        ${
          coverUrl
            ? `<a href="${escapeHtml(coverUrl)}" target="_blank" rel="noreferrer"><img class="product-cover-preview" src="${escapeHtml(coverUrl)}" alt="product cover" /></a>`
            : `<p class="muted-inline">Обложка не задана.</p>`
        }
        ${
          galleryPreviewRows
            ? `<div class="product-images-grid">${galleryPreviewRows}</div>`
            : `<p class="muted-inline">Галерея пока пустая.</p>`
        }
      </div>`
          : ""
      }
    </div>
  `;
}

async function openProductCreate() {
  await loadProductCategories();
  if (!state.productCategories.length) {
    showToast("error", "Сначала создайте категорию кнопкой «+ Категория».");
    return;
  }
  state.productDetailIsNew = true;
  state.productDetail = null;
  renderProductDetailModal();
  openProductModalShell();
}

async function openProductDetail(productId) {
  const raw = String(productId ?? "").trim();
  if (!raw || !UUID_RE.test(raw)) {
    showToast("error", "Некорректный ID товара.");
    return;
  }
  await loadProductCategories();
  state.productDetailIsNew = false;
  if (productDetailBody) {
    productDetailBody.innerHTML = `<div class="empty-state">Загрузка…</div>`;
  }
  openProductModalShell();
  try {
    const payload = await authorizedRequest(`/api/admin/products/${encodeURIComponent(raw)}`);
    state.productDetail = payload.data.product;
    renderProductDetailModal();
  } catch (error) {
    console.error(error);
    showToast("error", error.message || "Не удалось загрузить товар");
    closeModal();
  }
}

let productDetailBusy = false;

async function handleProductDetailClick(event) {
  const root = clickTargetElement(event);
  if (!root || productDetailBusy) {
    return;
  }
  const btn = root.closest("[data-product-action]");
  if (!btn) {
    return;
  }
  const action = btn.dataset.productAction;

  productDetailBusy = true;
  btn.disabled = true;
  try {
    if (action === "upload-cover") {
      const files = await pickFiles({ multiple: false, accept: "image/jpeg,image/png,image/webp" });
      if (!files.length) {
        return;
      }
      const fileId = await uploadAdminProductImageFile(files[0], "product_cover");
      const coverInput = document.getElementById("product-edit-cover-file-id");
      if (coverInput) {
        coverInput.value = fileId;
      }
      showToast("success", "Обложка загружена. Сохраните карточку товара.");
      return;
    }
    if (action === "upload-gallery") {
      const files = await pickFiles({ multiple: true, accept: "image/jpeg,image/png,image/webp" });
      if (!files.length) {
        return;
      }
      const uploadedIds = [];
      for (const file of files) {
        const fileId = await uploadAdminProductImageFile(file, "product_gallery");
        uploadedIds.push(fileId);
      }
      const galleryInput = document.getElementById("product-edit-gallery-file-ids");
      const existingRaw = String(galleryInput?.value || "");
      const mergedIds = [...parseUuidMultiline(existingRaw), ...uploadedIds];
      const deduped = parseUuidMultiline(mergedIds.join("\n"));
      if (galleryInput) {
        galleryInput.value = deduped.join("\n");
      }
      showToast("success", `Загружено файлов: ${uploadedIds.length}. Сохраните карточку товара.`);
      return;
    }
    if (action !== "save") {
      return;
    }

    const categoryId = document.getElementById("product-edit-category")?.value;
    const name = String(document.getElementById("product-edit-name")?.value || "").trim();
    const slugRaw = String(document.getElementById("product-edit-slug")?.value || "").trim();
    const shortDescription =
      String(document.getElementById("product-edit-short")?.value || "").trim() || null;
    const fullDescription =
      String(document.getElementById("product-edit-full")?.value || "").trim() || null;
    const rulesText = String(document.getElementById("product-edit-rules")?.value || "").trim() || null;
    const kitDescription =
      String(document.getElementById("product-edit-kit")?.value || "").trim() || null;
    const brand = String(document.getElementById("product-edit-brand")?.value || "").trim() || null;
    const coverFileIdRaw = String(document.getElementById("product-edit-cover-file-id")?.value || "").trim();
    const galleryFileIdsRaw = String(
      document.getElementById("product-edit-gallery-file-ids")?.value || "",
    );
    const isActive = Boolean(document.getElementById("product-edit-active")?.checked);
    const weekdayPricingEnabled = Boolean(
      document.getElementById("product-edit-weekday-pricing")?.checked,
    );
    const specsRaw = String(document.getElementById("product-edit-specs")?.value || "").trim();
    let specsJson = null;
    if (specsRaw) {
      try {
        specsJson = JSON.parse(specsRaw);
        if (specsJson !== null && typeof specsJson !== "object") {
          throw new Error("invalid");
        }
      } catch {
        showToast("error", "Некорректный JSON в характеристиках.");
        return;
      }
    }
    let coverFileId = null;
    if (coverFileIdRaw) {
      if (!UUID_RE.test(coverFileIdRaw)) {
        showToast("error", "Некорректный UUID в поле обложки.");
        return;
      }
      coverFileId = coverFileIdRaw;
    }
    let galleryFileIds = [];
    try {
      galleryFileIds = parseUuidMultiline(galleryFileIdsRaw);
    } catch (error) {
      showToast("error", error.message || "Некорректные UUID в галерее.");
      return;
    }

    if (state.productDetailIsNew) {
      await authorizedRequest("/api/admin/products", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          categoryId,
          name,
          slug: slugRaw || null,
          shortDescription,
          fullDescription,
          rulesText,
          kitDescription,
          brand,
          coverFileId,
          galleryFileIds,
          isActive,
          weekdayPricingEnabled,
          specsJson,
        }),
      });
      showToast("success", "Товар создан.");
    } else {
      const id = state.productDetail?.id;
      if (!id) {
        return;
      }
      const patchBody = {
        categoryId,
        name,
        shortDescription,
        fullDescription,
        rulesText,
        kitDescription,
        brand,
        coverFileId,
        galleryFileIds,
        isActive,
        weekdayPricingEnabled,
        specsJson,
      };
      if (slugRaw) {
        patchBody.slug = slugRaw;
      }
      const dailyPrice = document.getElementById("product-edit-daily-price");
      if (dailyPrice) {
        const priceMinor = dailyPrice.value === "" ? null : Math.round(dailyPrice.valueAsNumber * 100);
        if (priceMinor !== state.productDetail.dailyPriceMinor || dailyPrice.validity.badInput) {
          if (!dailyPrice.reportValidity()) {
            return;
          }
          if (priceMinor !== null) {
            patchBody.dailyPriceMinor = priceMinor;
          }
        }
      }
      await authorizedRequest(`/api/admin/products/${encodeURIComponent(id)}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(patchBody),
      });
      showToast("success", "Сохранено.");
      if (patchBody.dailyPriceMinor !== undefined) {
        if (state.productDetail?.id === id) {
          await openProductDetail(id);
        }
        await loadProducts();
        return;
      }
    }
    closeModal();
    await loadProducts();
    await loadWeekdayPricing({ keepInputs: true });
  } catch (error) {
    console.error(error);
    showToast("error", error.message || "Ошибка сохранения");
  } finally {
    productDetailBusy = false;
    btn.disabled = false;
  }
}

function syncProductsFiltersFromDom() {
  if (productsSearchInput) {
    state.productsSearch = String(productsSearchInput.value || "");
  }
  if (productsFilterActive) {
    state.productsFilterActive = String(productsFilterActive.value || "");
  }
}

async function loadAuditPage() {
  if (!auditTableBody) {
    return;
  }
  try {
    const params = new URLSearchParams();
    params.set("page", String(state.auditMeta.page || 1));
    params.set("limit", String(state.auditMeta.limit || 50));
    const payload = await authorizedRequest(`/api/admin/audit?${params.toString()}`);
    state.auditEvents = payload.data.events || [];
    state.auditMeta = payload.meta || state.auditMeta;
    renderAudit();
  } catch (error) {
    console.error(error);
    showToast("error", error.message || "Не удалось загрузить аудит");
  }
}

function renderAudit() {
  if (!auditTableBody || !auditEmpty || !auditTotal) {
    return;
  }
  const list = state.auditEvents || [];
  const total = state.auditMeta.total ?? 0;
  const page = state.auditMeta.page || 1;
  const limit = state.auditMeta.limit || 50;
  auditTotal.textContent = `${formatNumber(total)} записей`;
  if (auditPageLabel) {
    const pages = Math.max(1, Math.ceil(total / limit) || 1);
    auditPageLabel.textContent = `Стр. ${page} из ${pages}`;
  }
  if (auditPrevPage) {
    auditPrevPage.disabled = page <= 1;
  }
  if (auditNextPage) {
    auditNextPage.disabled = page * limit >= total;
  }
  if (!list.length) {
    auditTableBody.innerHTML = "";
    auditEmpty.classList.remove("hidden");
    return;
  }
  auditEmpty.classList.add("hidden");
  auditTableBody.innerHTML = list
    .map((ev) => {
      const adminLine = ev.admin
        ? `${escapeHtml(ev.admin.name)} (${escapeHtml(ev.admin.login)})`
        : "—";
      const res = ev.resourceType
        ? ev.resourceId
          ? `${escapeHtml(ev.resourceType)} · ${escapeHtml(ev.resourceId)}`
          : escapeHtml(ev.resourceType)
        : "—";
      return `
        <tr>
          <td>${formatDateTime(ev.createdAt)}</td>
          <td class="muted-inline">${adminLine}</td>
          <td><code>${escapeHtml(ev.action)}</code></td>
          <td class="muted-inline">${res}</td>
          <td><code class="audit-payload">${escapeHtml(formatJsonSnippet(ev.payload, 120))}</code></td>
        </tr>`;
    })
    .join("");
}

async function loadWeekdayPricing({ keepInputs = false } = {}) {
  if (!weekdayPricingPanel) {
    return;
  }
  try {
    const payload = await authorizedRequest("/api/admin/weekday-pricing");
    state.weekdayPricing = payload.data;
    renderWeekdayPricing({ keepInputs });
  } catch (error) {
    console.error(error);
    showToast("error", error.message || "Не удалось загрузить наценки по дням недели");
  }
}

function renderWeekdayPricing({ keepInputs = false } = {}) {
  const data = state.weekdayPricing;
  if (!data) {
    return;
  }
  for (const input of weekdayPricingInputs) {
    const day = Number(input.dataset.weekday);
    input.min = String(data.minPercent);
    input.max = String(data.maxPercent);
    if (!keepInputs) {
      input.value = String(data.markups?.[day] ?? 0);
    }
  }
  syncWeekdayPricingHighlight();
  if (weekdayPricingCount) {
    const count = Number(data.enabledProductCount || 0);
    weekdayPricingCount.textContent = count
      ? `Сейчас галочка стоит у ${formatNumber(count)} ${
          count % 10 === 1 && count % 100 !== 11 ? "товара" : "товаров"
        }.`
      : "Пока галочка не стоит ни у одного товара.";
  }
}

function syncWeekdayPricingHighlight() {
  for (const input of weekdayPricingInputs) {
    input.classList.toggle("is-markup", Number(input.value || 0) !== 0);
  }
}

async function saveWeekdayPricing() {
  const data = state.weekdayPricing;
  const min = Number(data?.minPercent ?? -50);
  const max = Number(data?.maxPercent ?? 200);
  const markups = [];
  for (const input of weekdayPricingInputs) {
    const raw = String(input.value || "").trim();
    const value = raw === "" ? 0 : Number(raw);
    if (!Number.isInteger(value) || value < min || value > max) {
      const label = input.closest("label")?.querySelector("span")?.textContent || "";
      showToast("error", `${label}: наценка — целое число от ${min} до ${max}%.`);
      input.focus();
      return;
    }
    markups[Number(input.dataset.weekday)] = value;
  }
  if (weekdayPricingSave) {
    weekdayPricingSave.disabled = true;
  }
  try {
    const payload = await authorizedRequest("/api/admin/weekday-pricing", {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ markups }),
    });
    state.weekdayPricing = payload.data;
    renderWeekdayPricing();
    showToast("success", "Наценки по дням недели сохранены.");
  } catch (error) {
    console.error(error);
    showToast("error", error.message || "Не удалось сохранить наценки");
  } finally {
    if (weekdayPricingSave) {
      weekdayPricingSave.disabled = false;
    }
  }
}

async function handleProductsTableChange(event) {
  const input =
    event.target instanceof Element
      ? event.target.closest("[data-weekday-pricing-product]")
      : null;
  if (!input) {
    return;
  }
  const id = input.getAttribute("data-weekday-pricing-product");
  const enabled = Boolean(input.checked);
  input.disabled = true;
  try {
    await authorizedRequest(`/api/admin/products/${encodeURIComponent(id)}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ weekdayPricingEnabled: enabled }),
    });
    const product = (state.products || []).find((item) => String(item.id) === String(id));
    if (product) {
      product.weekdayPricingEnabled = enabled;
    }
    showToast(
      "success",
      enabled
        ? "Цена товара теперь зависит от дня недели."
        : "Цена товара больше не зависит от дня недели.",
    );
    await loadWeekdayPricing({ keepInputs: true });
  } catch (error) {
    console.error(error);
    input.checked = !enabled;
    showToast("error", error.message || "Не удалось сохранить товар");
  } finally {
    input.disabled = false;
  }
}

function handleProductsTableClick(event) {
  const root = clickTargetElement(event);
  if (!root) {
    return;
  }
  const deleteBtn = root.closest("[data-delete-product]");
  if (deleteBtn) {
    const id = deleteBtn.getAttribute("data-delete-product");
    if (
      id &&
      confirm(
        "Удалить товар из базы? Это необратимо. Товар, у которого уже были аренды, удалить нельзя — его можно только выключить.",
      )
    ) {
      authorizedRequest(`/api/admin/products/${id}`, { method: "DELETE" })
        .then(() => {
          showToast("success", "Товар удалён");
          loadProducts();
        })
        .catch((err) => showToast("error", err.message || "Ошибка удаления"));
    }
    return;
  }
  const btn = root.closest("[data-open-product]");
  if (!btn) {
    return;
  }
  const id = btn.getAttribute("data-open-product");
  if (id) {
    openProductDetail(id);
  }
}

function renderApp() {
  renderOverview();
  renderUsers();
  renderVerificationQueue();
  renderCities();
  renderLockers();
  populateLockerCitySelect();
  populateRentalsCityLockerSelects();
  renderRentals();
  adminBadgeName.textContent = state.admin ? state.admin.name : "Admin";
}

async function loadUsersOnly() {
  try {
    syncUsersPageForFilters();
    const usersPayload = await authorizedRequest(buildAdminUsersPath());
    state.users = usersPayload.data.users;
    state.usersMeta = usersPayload.meta || {
      total: state.users.length,
      page: state.usersPage,
      limit: 20,
    };
    if (state.usersMeta.page != null) {
      state.usersPage = state.usersMeta.page;
    }
    renderUsers();
  } catch (error) {
    console.error(error);
    showToast("error", error.message || "Не удалось обновить список пользователей");
  }
}

async function loadAdminData() {
  syncUsersPageForFilters();
  const [overviewPayload, usersPayload, citiesPayload, lockersPayload] = await Promise.all([
    authorizedRequest("/api/admin/dashboard/overview"),
    authorizedRequest(buildAdminUsersPath()),
    authorizedRequest("/api/admin/cities"),
    authorizedRequest("/api/admin/lockers"),
  ]);

  state.overview = overviewPayload.data;
  state.users = usersPayload.data.users;
  state.usersMeta = usersPayload.meta || {
    total: state.users.length,
    page: state.usersPage,
    limit: 20,
  };
  if (state.usersMeta.page != null) {
    state.usersPage = state.usersMeta.page;
  }
  state.cities = citiesPayload.data.cities;
  state.lockers = lockersPayload.data.lockers;
  renderApp();
}

async function restoreSession() {
  const rawSession = localStorage.getItem(STORAGE_KEY);
  if (!rawSession) {
    return false;
  }

  try {
    const payload = JSON.parse(rawSession);
    state.accessToken = payload.accessToken || "";
    state.refreshToken = payload.refreshToken || "";
    state.admin = payload.admin || null;
  } catch (error) {
    console.error(error);
    clearSession();
    return false;
  }

  try {
    if (!state.refreshToken) {
      throw new Error("Сессия отсутствует");
    }

    if (state.accessToken) {
      try {
        state.admin = await fetchCurrentAdmin(state.accessToken);
        saveSession();
        return true;
      } catch (error) {
        console.error(error);
        state.accessToken = "";
      }
    }

    await refreshSession();
    state.admin = await fetchCurrentAdmin(state.accessToken);
    saveSession();
    return true;
  } catch (error) {
    console.error(error);
    clearSession();
    return false;
  }
}

async function bootstrapAuthorizedApp() {
  showAppShell();
  try {
    await loadAdminData();
  } catch (error) {
    console.error(error);
    showToast("error", error.message || "Не удалось загрузить админку");
  }
  startVerificationPolling();
  await applyDeepLinkFromQuery();
}

async function applyDeepLinkFromQuery() {
  // Поддерживаем ?section=<name>&user=<uuid>&rental=<uuid>, чтобы уведомления
  // и панель поддержки вели сразу в нужный раздел и в нужную карточку.
  let params;
  try {
    params = new URLSearchParams(window.location.search);
  } catch (_) {
    return;
  }

  const section = (params.get("section") || "").trim();
  const lockerId = (params.get("locker") || "").trim();
  const cellId = (params.get("cell") || "").trim();
  if (section) {
    setActiveSection(section);
    if (section === "verification") {
      try {
        await loadVerificationQueue();
      } catch (error) {
        console.error(error);
      }
    }
    if (section === "inventory") {
      if (lockerId && UUID_RE.test(lockerId)) {
        state.inventory.selectedLockerId = lockerId;
      }
      state.inventory.focusCellId = cellId && UUID_RE.test(cellId) ? cellId : "";
      try {
        await bootstrapInventorySection();
      } catch (error) {
        console.error(error);
      }
    }
    if (section === "rentals") {
      // Стартовая загрузка аренды не тянет — без этого кнопка «Открыть
      // аренды» из уведомления приводила на пустую таблицу.
      try {
        populateRentalsCityLockerSelects();
        syncRentalsFiltersFromDom();
        await loadRentalsOnly();
      } catch (error) {
        console.error(error);
      }
    }
    if (section === "feedback" && feedbackSection) {
      try {
        await feedbackSection.open((params.get("item") || "").trim());
      } catch (error) {
        console.error(error);
      }
    }
  }

  const userId = (params.get("user") || "").trim();
  if (userId && UUID_RE.test(userId)) {
    try {
      await openUserDetail(userId);
    } catch (error) {
      console.error(error);
      showToast("error", "Не удалось открыть карточку пользователя.");
    }
  }

  // Аренда — самая узкая цель, поэтому открывается последней и перекрывает
  // карточку пользователя, если в ссылке заданы обе.
  const rentalId = (params.get("rental") || "").trim();
  if (rentalId && UUID_RE.test(rentalId)) {
    try {
      await openRentalDetail(rentalId);
    } catch (error) {
      console.error(error);
      showToast("error", "Не удалось открыть аренду.");
    }
  }
}

async function handleLogin(event) {
  event.preventDefault();
  if (state.isSubmitting) {
    return;
  }

  setLoginLoading(true);

  try {
    const payload = await fetchJson("/api/admin/auth/login", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        login: loginInput.value,
        password: passwordInput.value,
      }),
    });

    state.accessToken = payload.data.accessToken;
    state.refreshToken = payload.data.refreshToken;
    state.admin = payload.data.admin;
    saveSession();
    passwordInput.value = "";
    showToast("success", `Вы вошли как ${state.admin.name}.`);
    await bootstrapAuthorizedApp();
  } catch (error) {
    console.error(error);
    showToast("error", error.message || "Неверный логин или пароль");
  } finally {
    setLoginLoading(false);
  }
}

async function handleLogout() {
  try {
    if (state.accessToken) {
      await authorizedRequest("/api/admin/auth/logout", { method: "POST" }, false);
    }
  } catch (error) {
    console.error(error);
  }

  clearSession();
  showAuthScreen();
  setActiveSection("home");
  showToast("success", "Сессия закрыта.");
}

function prepareCityCreateModal() {
  if (!cityForm) return;
  const tzSelect = cityForm.querySelector("#city-create-timezone");
  populateCityTimezoneSelect(tzSelect, DEFAULT_CITY_TIMEZONE);
  const nameInput = cityForm.querySelector("#city-create-name");
  const slugInput = cityForm.querySelector("#city-create-slug");
  const sortInput = cityForm.querySelector("#city-create-sort");
  const activeInput = cityForm.querySelector("#city-create-active");
  if (nameInput) {
    nameInput.value = "";
    nameInput.dataset.userTouchedSlug = "0";
  }
  if (slugInput) {
    slugInput.value = "";
    slugInput.dataset.userEdited = "0";
  }
  if (sortInput) sortInput.value = "0";
  if (activeInput) activeInput.checked = true;
  setTimeout(() => nameInput?.focus(), 50);
}

let cityCreateListenersBound = false;
function bindCityCreateListenersOnce() {
  if (cityCreateListenersBound || !cityForm) return;
  cityCreateListenersBound = true;
  const nameInput = cityForm.querySelector("#city-create-name");
  const slugInput = cityForm.querySelector("#city-create-slug");
  if (nameInput && slugInput) {
    nameInput.addEventListener("input", () => {
      if (slugInput.dataset.userEdited === "1") return;
      slugInput.value = slugifyForCity(nameInput.value);
    });
    slugInput.addEventListener("input", () => {
      slugInput.dataset.userEdited = slugInput.value ? "1" : "0";
    });
  }
}

async function handleCityCreate(event) {
  event.preventDefault();
  if (state.modalSubmitting) {
    return;
  }

  const submitBtn = cityForm.querySelector('button[type="submit"]');
  const formData = new FormData(cityForm);

  const rawName = String(formData.get("name") || "").trim();
  const slugInput = cityForm.querySelector("#city-create-slug");
  let rawSlug = String(formData.get("slug") || "").trim();
  if (!rawSlug && rawName) {
    rawSlug = slugifyForCity(rawName);
    if (slugInput) {
      slugInput.value = rawSlug;
    }
  }

  setModalSubmitting(true, submitBtn);
  try {
    await authorizedRequest("/api/admin/cities", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        name: rawName,
        slug: rawSlug,
        timezone: String(formData.get("timezone") || "").trim(),
        sortOrder: Number(formData.get("sortOrder") || 0),
        isActive: formData.get("isActive") === "on",
      }),
    });

    cityForm.reset();
    if (cityForm.elements.timezone) {
      cityForm.elements.timezone.value = DEFAULT_CITY_TIMEZONE;
    }
    if (cityForm.elements.sortOrder) {
      cityForm.elements.sortOrder.value = "0";
    }
    if (cityForm.elements.isActive) {
      cityForm.elements.isActive.checked = true;
    }
    await loadAdminData();
    closeModal();
    showToast("success", `Город «${rawName}» добавлен.`);
  } catch (error) {
    console.error(error);
    showToast("error", error.message || "Не удалось создать город");
  } finally {
    setModalSubmitting(false, submitBtn);
  }
}

async function handleProductCategoryCreate(event) {
  event.preventDefault();
  if (!productCategoryForm || state.modalSubmitting) {
    return;
  }

  const submitBtn = productCategoryForm.querySelector('button[type="submit"]');
  const formData = new FormData(productCategoryForm);

  setModalSubmitting(true, submitBtn);
  try {
    await authorizedRequest("/api/admin/product-categories", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        name: String(formData.get("name") || ""),
        slug: String(formData.get("slug") || ""),
        sortOrder: Number(formData.get("sortOrder") || 0),
        isActive: formData.get("isActive") === "on",
      }),
    });

    productCategoryForm.reset();
    if (productCategoryForm.elements.sortOrder) {
      productCategoryForm.elements.sortOrder.value = "0";
    }
    if (productCategoryForm.elements.isActive) {
      productCategoryForm.elements.isActive.checked = true;
    }
    await loadProductCategories();
    if (state.activeSection === "catalog") {
      await loadProducts();
    }
    closeModal();
    showToast("success", "Категория создана.");
  } catch (error) {
    console.error(error);
    showToast("error", error.message || "Не удалось создать категорию");
  } finally {
    setModalSubmitting(false, submitBtn);
  }
}

async function handleLockerCreate(event) {
  event.preventDefault();
  if (state.modalSubmitting) {
    return;
  }

  const submitBtn = lockerForm.querySelector('button[type="submit"]');
  const formData = new FormData(lockerForm);

  setModalSubmitting(true, submitBtn);
  try {
    const selectedCandidate = state.selectedExternalLockerCandidate;
    if (!selectedCandidate) {
      showToast("error", "Выберите постамат из списка, который пришёл по API.");
      return;
    }

    await authorizedRequest("/api/admin/lockers", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        cityId: String(formData.get("cityId") || ""),
        name: String(formData.get("name") || ""),
        address: selectedCandidate.address || String(formData.get("address") || ""),
        status: String(formData.get("status") || "online"),
        partnerName: null,
        externalLockerId: selectedCandidate.externalLockerId,
        externalProvider: selectedCandidate.provider || "esi",
        lat: selectedCandidate.lat ?? null,
        lon: selectedCandidate.lon ?? null,
        workingHours: selectedCandidate.workingHours ?? null,
      }),
    });

    resetLockerCreateState();
    await loadAdminData();
    closeModal();
    showToast("success", "Постамат добавлен.");
  } catch (error) {
    console.error(error);
    showToast("error", error.message || "Не удалось создать постамат");
  } finally {
    setModalSubmitting(false, submitBtn);
  }
}

async function handleCityTableClick(event) {
  const root = clickTargetElement(event);
  if (!root) {
    return;
  }
  const openBtn = root.closest("[data-open-city]");
  if (openBtn) {
    const cityId = (openBtn.getAttribute("data-open-city") || "").trim();
    if (cityId) {
      openCityDetail(cityId);
    }
  }
}

loginForm.addEventListener("submit", handleLogin);
cityForm.addEventListener("submit", handleCityCreate);
bindCityCreateListenersOnce();
if (productCategoryForm) {
  productCategoryForm.addEventListener("submit", handleProductCategoryCreate);
}
citiesTableBody.addEventListener("click", handleCityTableClick);
if (cityDetailModal) {
  cityDetailModal.addEventListener("click", handleCityDetailClick);
}
lockerForm.addEventListener("submit", handleLockerCreate);
logoutButton.addEventListener("click", handleLogout);

if (lockerDiscoveryButton) {
  lockerDiscoveryButton.addEventListener("click", () => {
    loadExternalLockerCandidates();
  });
}

if (lockerCitySelect) {
  lockerCitySelect.addEventListener("change", () => {
    resetLockerCreateState({ preserveCity: true });
    loadExternalLockerCandidates();
  });
}

if (lockerCandidatesList) {
  lockerCandidatesList.addEventListener("change", (event) => {
    const root = clickTargetElement(event);
    if (!root) {
      return;
    }
    const input = root.closest('input[name="locker-candidate"]');
    if (!input) {
      return;
    }
    selectExternalLockerCandidate(input.value);
  });
}

let usersSearchDebounceTimer = null;
if (usersSearchInput) {
  usersSearchInput.addEventListener("input", () => {
    state.usersSearchQuery = usersSearchInput.value;
    window.clearTimeout(usersSearchDebounceTimer);
    usersSearchDebounceTimer = window.setTimeout(() => {
      loadUsersOnly();
    }, 320);
  });
  usersSearchInput.addEventListener("keydown", (event) => {
    if (event.key === "Enter") {
      event.preventDefault();
      window.clearTimeout(usersSearchDebounceTimer);
      state.usersSearchQuery = usersSearchInput.value;
      loadUsersOnly();
    }
  });
}

if (usersSearchButton && usersSearchInput) {
  usersSearchButton.addEventListener("click", () => {
    window.clearTimeout(usersSearchDebounceTimer);
    state.usersSearchQuery = usersSearchInput.value;
    loadUsersOnly();
  });
}

[usersFilterVerification, usersFilterBlocked].forEach((el) => {
  if (el) {
    el.addEventListener("change", () => {
      syncUserFiltersFromDom();
      loadUsersOnly();
    });
  }
});

if (usersPrevPage) {
  usersPrevPage.addEventListener("click", () => {
    if (state.usersPage > 1) {
      state.usersPage -= 1;
      loadUsersOnly();
    }
  });
}
if (usersNextPage) {
  usersNextPage.addEventListener("click", () => {
    state.usersPage += 1;
    loadUsersOnly();
  });
}

usersTableBody.addEventListener("click", handleOpenUserFromTable);
if (verificationTableBody) {
  verificationTableBody.addEventListener("click", handleOpenUserFromTable);
}
if (userDetailModal) {
  userDetailModal.addEventListener("click", handleUserDetailClick);
}

if (lockerDetailModal) {
  lockerDetailModal.addEventListener("click", handleLockerDetailClick);
}

lockersTableBody.addEventListener("click", handleOpenLockerFromTable);

if (productsTableBody) {
  productsTableBody.addEventListener("click", handleProductsTableClick);
  productsTableBody.addEventListener("change", handleProductsTableChange);
}

if (weekdayPricingSave) {
  weekdayPricingSave.addEventListener("click", saveWeekdayPricing);
}
for (const input of weekdayPricingInputs) {
  input.addEventListener("input", syncWeekdayPricingHighlight);
}

let productsSearchDebounceTimer = null;
if (productsSearchInput) {
  productsSearchInput.addEventListener("input", () => {
    state.productsSearch = String(productsSearchInput.value || "");
    window.clearTimeout(productsSearchDebounceTimer);
    productsSearchDebounceTimer = window.setTimeout(() => {
      loadProducts();
    }, 400);
  });
}
if (productsFilterActive) {
  productsFilterActive.addEventListener("change", () => {
    syncProductsFiltersFromDom();
    loadProducts();
  });
}

if (productsSearchButton) {
  productsSearchButton.addEventListener("click", () => {
    window.clearTimeout(productsSearchDebounceTimer);
    syncProductsFiltersFromDom();
    state.productsMeta.page = 1;
    loadProducts();
  });
}
if (productsPrevPage) {
  productsPrevPage.addEventListener("click", () => {
    if (state.productsMeta.page > 1) {
      state.productsMeta.page -= 1;
      loadProducts();
    }
  });
}
if (productsNextPage) {
  productsNextPage.addEventListener("click", () => {
    state.productsMeta.page += 1;
    loadProducts();
  });
}
if (productNewButton) {
  productNewButton.addEventListener("click", () => {
    openProductCreate();
  });
}
if (productDetailModal) {
  productDetailModal.addEventListener("click", handleProductDetailClick);
}
if (auditRefreshButton) {
  auditRefreshButton.addEventListener("click", () => {
    loadAuditPage();
  });
}
if (auditPrevPage) {
  auditPrevPage.addEventListener("click", () => {
    if (state.auditMeta.page > 1) {
      state.auditMeta.page -= 1;
      loadAuditPage();
    }
  });
}
if (auditNextPage) {
  auditNextPage.addEventListener("click", () => {
    state.auditMeta.page += 1;
    loadAuditPage();
  });
}

if (rentalsTableBody) {
  rentalsTableBody.addEventListener("click", handleRentalsTableClick);
}
if (pendingReservationsPanel) {
  pendingReservationsBody.addEventListener("click", handleRentalsTableClick);
  pendingReservationsPrev.addEventListener("click", () => loadPendingReservations(pendingReservationsPage - 1));
  pendingReservationsNext.addEventListener("click", () => loadPendingReservations(pendingReservationsPage + 1));
}
if (rentalDetailModal) {
  rentalDetailModal.addEventListener("click", handleRentalDetailClick);
}

[rentalsFilterStatus, rentalsFilterCity, rentalsFilterLocker].forEach((el) => {
  if (el) {
    el.addEventListener("change", () => {
      syncRentalsFiltersFromDom();
      loadRentalsOnly();
    });
  }
});
if (rentalsFilterOverdue) {
  rentalsFilterOverdue.addEventListener("change", () => {
    syncRentalsFiltersFromDom();
    loadRentalsOnly();
  });
}

navLinks.forEach((link) => {
  link.addEventListener("click", () => {
    setActiveSection(link.dataset.section);
    if (link.dataset.section === "verification") {
      loadVerificationQueue();
    }
    if (link.dataset.section === "rentals") {
      populateRentalsCityLockerSelects();
      syncRentalsFiltersFromDom();
      loadRentalsOnly();
    }
    if (link.dataset.section === "catalog") {
      state.productsMeta.page = 1;
      syncProductsFiltersFromDom();
      if (productsSearchInput) {
        productsSearchInput.value = state.productsSearch;
      }
      if (productsFilterActive) {
        productsFilterActive.value = state.productsFilterActive;
      }
      loadProducts();
      loadWeekdayPricing();
    }
    if (link.dataset.section === "audit") {
      state.auditMeta.page = 1;
      loadAuditPage();
    }
    if (link.dataset.section === "notifications") {
      window.loadTelegramSubscribers?.();
      window.loadMaxSubscribers?.();
    }
    if (link.dataset.section === "franchises") {
      window.loadFranchises?.();
    }
    if (link.dataset.section === "inventory") {
      bootstrapInventorySection();
    }
  });
});

modalOpenButtons.forEach((button) => {
  button.addEventListener("click", () => openModal(button.dataset.openModal));
});

modalCloseButtons.forEach((button) => {
  button.addEventListener("click", closeModal);
});

modalBackdrop.addEventListener("click", (event) => {
  if (event.target === modalBackdrop) {
    closeModal();
  }
});

const navToggle = document.getElementById("nav-toggle");
const appNav = document.getElementById("app-nav");
const appTools = document.querySelector(".app-tools");
// Ширина, на которой боковая панель сворачивается в выдвижное меню (см. styles-03.css)
const mobileNavQuery = window.matchMedia("(max-width: 960px)");

function setMobileNavOpen(isOpen) {
  if (!navToggle || !appNav) return;
  navToggle.classList.toggle("is-open", isOpen);
  navToggle.setAttribute("aria-expanded", isOpen ? "true" : "false");
  navToggle.setAttribute("aria-label", isOpen ? "Закрыть меню" : "Открыть меню");
  appNav.classList.toggle("is-open", isOpen);
  if (appTools) {
    appTools.classList.toggle("is-open", isOpen);
  }
}

if (navToggle) {
  navToggle.addEventListener("click", () => {
    const willOpen = !navToggle.classList.contains("is-open");
    setMobileNavOpen(willOpen);
  });
}

navLinks.forEach((link) => {
  link.addEventListener("click", () => {
    if (mobileNavQuery.matches) {
      setMobileNavOpen(false);
    }
  });
});

const handleNavMediaChange = (event) => {
  if (!event.matches) {
    setMobileNavOpen(false);
  }
};
if (typeof mobileNavQuery.addEventListener === "function") {
  mobileNavQuery.addEventListener("change", handleNavMediaChange);
} else if (typeof mobileNavQuery.addListener === "function") {
  mobileNavQuery.addListener(handleNavMediaChange);
}

// =====================
// Раздел «Размещение товаров»
// =====================

const inventoryLockerSelect = document.getElementById("inventory-locker-select");
const inventoryOnlyFreeCheckbox = document.getElementById("inventory-only-free");
const inventoryRefreshButton = document.getElementById("inventory-refresh-button");
const inventoryCellsGrid = document.getElementById("inventory-cells-grid");
const inventoryEmpty = document.getElementById("inventory-empty");
const inventorySummary = document.getElementById("inventory-summary");
const inventoryPlaceModal = document.getElementById("inventory-place-modal");
const inventoryPlaceCellInfo = document.getElementById("inventory-place-cell-info");
const inventoryProductSearchInput = document.getElementById("inventory-product-search");
const inventoryProductOnlyActive = document.getElementById("inventory-product-only-active");
const inventoryProductList = document.getElementById("inventory-product-list");
const inventoryProductEmpty = document.getElementById("inventory-product-empty");
const inventoryPlaceComment = document.getElementById("inventory-place-comment");
const inventoryPlaceSubmit = document.getElementById("inventory-place-submit");
const inventoryPlaceWithoutOpening = document.getElementById("inventory-place-without-opening");
const inventoryServiceModal = document.getElementById("inventory-service-modal");
const inventoryServiceCellInfo = document.getElementById("inventory-service-cell-info");
const inventoryServiceTarget = document.getElementById("inventory-service-target");
const inventoryServiceOpen = document.getElementById("inventory-service-open");
const inventoryServiceOpenHint = document.getElementById("inventory-service-open-hint");
const inventoryServiceReason = document.getElementById("inventory-service-reason");
const inventoryServiceSubmit = document.getElementById("inventory-service-submit");

function inventoryFormatLockerLabel(locker) {
  if (!locker) return "";
  const city = locker.cityName ? `${locker.cityName}, ` : "";
  return `${city}${locker.name} · ${locker.address}`;
}

function renderInventoryLockerOptions() {
  if (!inventoryLockerSelect) return;
  const previous = state.inventory.selectedLockerId;
  const items = state.inventory.lockers || [];
  inventoryLockerSelect.innerHTML = `<option value="">Выберите постамат</option>${items
    .map((locker) => {
      const free = Number(locker.freeCells || 0);
      const total = Number(locker.totalCells || 0);
      const cellsLabel = total ? ` (${free}/${total} свободно)` : "";
      return `<option value="${escapeHtml(locker.id)}">${escapeHtml(
        inventoryFormatLockerLabel(locker),
      )}${escapeHtml(cellsLabel)}</option>`;
    })
    .join("")}`;
  if (previous && items.some((l) => l.id === previous)) {
    inventoryLockerSelect.value = previous;
  } else {
    inventoryLockerSelect.value = "";
    state.inventory.selectedLockerId = "";
  }
}

function renderInventoryCells() {
  if (!inventoryCellsGrid || !inventoryEmpty) return;
  const cells = state.inventory.cells || [];
  const onlyFree = Boolean(state.inventory.onlyFree);
  const filtered = onlyFree
    ? cells.filter((c) => c.status === "vacant" && !c.currentUnit)
    : cells;

  if (!state.inventory.selectedLockerId) {
    inventoryCellsGrid.innerHTML = "";
    inventoryEmpty.textContent = "\u0412\u044b\u0431\u0435\u0440\u0438\u0442\u0435 \u043f\u043e\u0441\u0442\u0430\u043c\u0430\u0442, \u0447\u0442\u043e\u0431\u044b \u0443\u0432\u0438\u0434\u0435\u0442\u044c \u044f\u0447\u0435\u0439\u043a\u0438.";
    inventoryEmpty.classList.remove("hidden");
    return;
  }

  if (!filtered.length) {
    inventoryCellsGrid.innerHTML = "";
    inventoryEmpty.textContent = onlyFree
      ? "\u0421\u0432\u043e\u0431\u043e\u0434\u043d\u044b\u0445 \u044f\u0447\u0435\u0435\u043a \u043d\u0435 \u043d\u0430\u0448\u043b\u043e\u0441\u044c. \u0421\u043d\u0438\u043c\u0438\u0442\u0435 \u0444\u0438\u043b\u044c\u0442\u0440, \u0447\u0442\u043e\u0431\u044b \u0443\u0432\u0438\u0434\u0435\u0442\u044c \u0432\u0441\u0435."
      : "\u0412 \u044d\u0442\u043e\u043c \u043f\u043e\u0441\u0442\u0430\u043c\u0430\u0442\u0435 \u043f\u043e\u043a\u0430 \u043d\u0435\u0442 \u044f\u0447\u0435\u0435\u043a. \u0414\u043e\u0431\u0430\u0432\u044c\u0442\u0435 \u0438\u0445 \u0432 \u0440\u0430\u0437\u0434\u0435\u043b\u0435 \u00ab\u041f\u043e\u0441\u0442\u0430\u043c\u0430\u0442\u044b\u00bb.";
    inventoryEmpty.classList.remove("hidden");
    return;
  }

  inventoryEmpty.classList.add("hidden");
  inventoryCellsGrid.innerHTML = filtered
    .map((cell) => {
      const occupied = Boolean(cell.currentUnit);
      const unitStatus = occupied ? String(cell.currentUnit?.status || "") : "";
      const displayStatus = ["available", "reserved"].includes(unitStatus) && cell.currentUnit?.availableToday != null
        ? (cell.currentUnit.availableToday ? "available" : "reserved")
        : unitStatus;
      const isAwaitingConfirmation = unitStatus === "awaiting_confirmation";
      const cellLabel = cell.label || cell.externalCellId || "\u2014";
      let cover = occupied && cell.currentUnit?.coverUrl
        ? `<img class="cell-card__thumb" src="${escapeHtml(
            cell.currentUnit.coverUrl,
          )}" alt="" loading="lazy" />`
        : `<div class="cell-card__thumb cell-card__thumb--placeholder">${
            occupied ? "\ud83d\udce6" : "\u2014"
          }</div>`;
      // Юнит «На проверке»: вместо обложки товара — первый кадр возврата,
      // по клику крупно. Без фото обложка остаётся, а в строке возврата —
      // «без фото» или срок, до которого клиент ещё может их дослать.
      const lastReturn = isAwaitingConfirmation ? cell.currentUnit?.lastReturn || null : null;
      const returnPhotos = Array.isArray(lastReturn?.photos) ? lastReturn.photos : [];
      const firstReturnSrc = returnPhotos.length ? resolveMediaUrl(returnPhotos[0].url) : "";
      if (firstReturnSrc) {
        const photoCount = Number(lastReturn.photoCount) || returnPhotos.length;
        cover = `<button type="button" class="cell-card__thumb cell-card__return-thumb" data-inventory-action="view-return-photos" data-cell-id="${escapeHtml(
          cell.id,
        )}" aria-label="Фото возврата: ${photoCount}. Открыть" title="Фото возврата"><img src="${escapeHtml(
          firstReturnSrc,
        )}" alt="" loading="lazy" decoding="async" /><span class="cell-card__photo-count" aria-hidden="true">${photoCount}</span></button>`;
      }
      // Отдельной строкой под карточкой: кнопок у ячейки «На проверке» три,
      // и в колонке с названием товару места уже нет.
      const returnMeta = lastReturn
        ? [`Возврат ${formatDateTime(lastReturn.returnedAt)}`, lastReturn.userName]
            .filter(Boolean)
            .join(" · ")
        : "";
      // Пока окно досылки открыто, «без фото» — ещё не окончательно.
      const returnPhotosDeadline = returnPhotos.length ? "" : returnPhotosDeadlineLabel(lastReturn);
      let returnBadge = "";
      if (!returnPhotos.length) {
        returnBadge = returnPhotosDeadline
          ? `<span class="cell-card__badge cell-card__badge--muted" title="Фото пока нет — клиент может дослать до ${escapeHtml(
              returnPhotosDeadline,
            )}">фото до ${escapeHtml(returnPhotosDeadline)}</span>`
          : `<span class="cell-card__badge cell-card__badge--warn" title="Клиент не приложил фото">без фото</span>`;
      }
      const returnRow = lastReturn
        ? `<div class="cell-card__return">
            <span class="cell-card__return-meta" title="${escapeHtml(returnMeta)}">${escapeHtml(returnMeta)}</span>
            ${returnBadge}
            <button type="button" class="link-button cell-card__review" data-inventory-action="review-return" data-cell-id="${escapeHtml(
              cell.id,
            )}" data-rental-id="${escapeHtml(lastReturn.rentalId)}">Проверить</button>
          </div>`
        : "";
      const productName = occupied
        ? `<p class="cell-card__product-name" title="${escapeHtml(
            cell.currentUnit.productName || "",
          )}">${escapeHtml(cell.currentUnit.productName || "\u0411\u0435\u0437 \u043d\u0430\u0437\u0432\u0430\u043d\u0438\u044f")}</p>`
        : `<p class="cell-card__product-name muted-inline">\u0421\u0432\u043e\u0431\u043e\u0434\u043d\u043e</p>`;
      const unitStatusPill = occupied
        ? `<div class="cell-card__status-row">${renderStatusPill(displayStatus)}</div>`
        : "";
      let action = occupied
        ? `<button type="button" class="table-danger-button cell-card__action" data-inventory-action="open-service" data-cell-id="${escapeHtml(
            cell.id,
          )}">\u0417\u0430\u0431\u0440\u0430\u0442\u044c</button>`
        : `<button type="button" class="primary-button cell-card__action" data-inventory-action="open-place" data-cell-id="${escapeHtml(
            cell.id,
          )}">\u041f\u043e\u043b\u043e\u0436\u0438\u0442\u044c</button>`;
      let secondaryAction = "";
      if (occupied && isAwaitingConfirmation) {
        action = `<button type="button" class="primary-button cell-card__action" data-inventory-action="confirm-ready" data-cell-id="${escapeHtml(
          cell.id,
        )}">\u041f\u043e\u0434\u0442\u0432\u0435\u0440\u0434\u0438\u0442\u044c</button>`;
        secondaryAction = `<button type="button" class="table-danger-button cell-card__action" data-inventory-action="open-service" data-cell-id="${escapeHtml(
          cell.id,
        )}">\u0417\u0430\u0431\u0440\u0430\u0442\u044c</button>`;
      }
      const testButton = cell.externalCellId
        ? `<button type="button" class="ghost-button cell-card__test" data-inventory-action="test-open" data-cell-id="${escapeHtml(
            cell.id,
          )}" title="\u041f\u0440\u043e\u0432\u0435\u0440\u0438\u0442\u044c \u044f\u0447\u0435\u0439\u043a\u0443">\u0422\u0435\u0441\u0442</button>`
        : "";
      const statusPill = renderStatusPill(cell.status);
      return `
        <article class="cell-card cell-card--${occupied ? "occupied" : "free"}${state.inventory.focusCellId === cell.id ? " cell-card--focused" : ""}" data-cell-id="${escapeHtml(cell.id)}">
          ${cover}
          <div class="cell-card__info">
            <div class="cell-card__line">
              <span class="cell-card__label">\u2116 ${escapeHtml(cellLabel)}</span>
              ${statusPill}
            </div>
            ${productName}
            ${unitStatusPill}
          </div>
          <div class="cell-card__buttons">
            ${testButton}
            ${action}
            ${secondaryAction}
          </div>
          ${returnRow}
        </article>
      `;
    })
    .join("");
}

function focusInventoryCellIfNeeded() {
  if (!inventoryCellsGrid || !state.inventory.focusCellId) {
    return;
  }
  const target = inventoryCellsGrid.querySelector(
    `[data-cell-id="${state.inventory.focusCellId}"]`,
  );
  if (!(target instanceof HTMLElement)) {
    return;
  }
  window.requestAnimationFrame(() => {
    target.scrollIntoView({ behavior: "smooth", block: "center", inline: "nearest" });
  });
}

function updateInventorySummary() {
  if (!inventorySummary) return;
  const locker = (state.inventory.lockers || []).find(
    (l) => l.id === state.inventory.selectedLockerId,
  );
  if (!locker) {
    inventorySummary.textContent = "Выберите постамат";
    return;
  }
  const free = Number(locker.freeCells || 0);
  const total = Number(locker.totalCells || 0);
  inventorySummary.textContent = `${free}/${total} ячеек свободны`;
}

async function loadInventoryLockers() {
  try {
    const payload = await authorizedRequest("/api/admin/inventory/lockers");
    state.inventory.lockers = payload.data?.lockers || [];
    renderInventoryLockerOptions();
    updateInventorySummary();
  } catch (error) {
    console.error(error);
    showToast("error", error.message || "Не удалось загрузить постаматы");
  }
}

async function loadInventoryCells() {
  if (!state.inventory.selectedLockerId) {
    state.inventory.cells = [];
    state.inventory.cellsLockerId = "";
    renderInventoryCells();
    return;
  }
  state.inventory.isLoading = true;
  const lockerId = state.inventory.selectedLockerId;
  try {
    const payload = await authorizedRequest(
      `/api/admin/inventory/lockers/${encodeURIComponent(lockerId)}/cells`,
    );
    state.inventory.cells = payload.data?.cells || [];
    state.inventory.cellsLockerId = lockerId;
    renderInventoryCells();
    updateInventorySummary();
    focusInventoryCellIfNeeded();
  } catch (error) {
    console.error(error);
    showToast("error", error.message || "Не удалось загрузить ячейки");
  } finally {
    state.inventory.isLoading = false;
  }
}

async function bootstrapInventorySection() {
  if (!state.inventory.lockers.length) {
    await loadInventoryLockers();
  } else {
    renderInventoryLockerOptions();
  }
  if (state.inventory.selectedLockerId) {
    await loadInventoryCells();
  } else {
    renderInventoryCells();
  }
}

async function loadInventoryProducts() {
  try {
    const params = new URLSearchParams();
    if (state.inventory.productSearch) {
      params.set("q", state.inventory.productSearch);
    }
    params.set("onlyActive", state.inventory.productOnlyActive ? "true" : "false");
    params.set("limit", "50");
    const payload = await authorizedRequest(
      `/api/admin/inventory/products?${params.toString()}`,
    );
    state.inventory.products = payload.data?.products || [];
    renderInventoryProductList();
  } catch (error) {
    console.error(error);
    showToast("error", error.message || "Не удалось загрузить товары");
  }
}

function renderInventoryProductList() {
  if (!inventoryProductList || !inventoryProductEmpty) return;
  const products = state.inventory.products || [];
  if (!products.length) {
    inventoryProductList.innerHTML = "";
    inventoryProductEmpty.classList.remove("hidden");
    syncInventoryPlaceButtons();
    return;
  }
  inventoryProductEmpty.classList.add("hidden");
  inventoryProductList.innerHTML = products
    .map((product) => {
      const isSelected = product.id === state.inventory.selectedProductId;
      const cover = product.coverUrl
        ? `<img class="inventory-product-card__cover" src="${escapeHtml(
            product.coverUrl,
          )}" alt="" loading="lazy" />`
        : `<div class="inventory-product-card__cover inventory-product-card__cover--placeholder">Без фото</div>`;
      const free = Number(product.availableUnits || 0);
      const total = Number(product.totalUnits || 0);
      const stockLine =
        free > 0
          ? `Готовых юнитов: ${free}`
          : total > 0
            ? `Все ${total} юнитов уже разложены — создадим новый`
            : "Юнитов ещё нет — создадим новый";
      return `
        <button
          type="button"
          class="inventory-product-card${isSelected ? " is-selected" : ""}"
          data-inventory-product-id="${escapeHtml(product.id)}"
          ${product.isActive ? "" : 'data-inactive="1"'}
        >
          ${cover}
          <div class="inventory-product-card__body">
            <p class="inventory-product-card__name">${escapeHtml(product.name)}</p>
            <p class="muted-inline">${escapeHtml(product.categoryName || "Без категории")}</p>
            <p class="muted-inline">${escapeHtml(stockLine)}</p>
            ${product.isActive ? "" : '<p class="muted-inline">Не активен в каталоге</p>'}
          </div>
        </button>
      `;
    })
    .join("");
  syncInventoryPlaceButtons();
}

function syncInventoryPlaceButtons() {
  if (!inventoryPlaceSubmit) return;
  const selected = (state.inventory.products || []).some(
    (product) => product.id === state.inventory.selectedProductId,
  );
  const disabled = !selected || state.inventory.isPlacing;
  inventoryPlaceSubmit.disabled = disabled;
  if (inventoryPlaceWithoutOpening) {
    inventoryPlaceWithoutOpening.disabled = disabled;
  }
}

function inventoryOpenPlaceModal(cellId) {
  const cell = (state.inventory.cells || []).find((c) => c.id === cellId);
  if (!cell) return;
  state.inventory.activeCellId = cellId;
  state.inventory.selectedProductId = "";
  state.inventory.productSearch = "";
  if (inventoryProductSearchInput) inventoryProductSearchInput.value = "";
  if (inventoryPlaceComment) inventoryPlaceComment.value = "";
  if (inventoryProductOnlyActive) inventoryProductOnlyActive.checked = state.inventory.productOnlyActive;
  if (inventoryPlaceCellInfo) {
    inventoryPlaceCellInfo.textContent = `Ячейка: ${cell.label || cell.externalCellId || "—"}`;
  }
  syncInventoryPlaceButtons();
  modalBackdrop.classList.remove("hidden");
  hideAllModals();
  inventoryPlaceModal.classList.remove("hidden");
  loadInventoryProducts();
}

function inventoryOpenServiceModal(cellId) {
  const cell = (state.inventory.cells || []).find((c) => c.id === cellId);
  if (!cell || !cell.currentUnit) return;
  state.inventory.activeCellId = cellId;
  if (inventoryServiceCellInfo) {
    inventoryServiceCellInfo.textContent = `Ячейка ${cell.label || cell.externalCellId || "—"} · ${
      cell.currentUnit.productName || "Без названия"
    }`;
  }
  if (inventoryServiceTarget) inventoryServiceTarget.value = "maintenance";
  // Дверцу открываем только по явной галочке: в сетку ячеек заходят и
  // удалённо, по ссылке из уведомления, а у постамата может никого не быть.
  if (inventoryServiceOpen) inventoryServiceOpen.checked = false;
  syncInventoryServiceOpenState();
  if (inventoryServiceReason) inventoryServiceReason.value = "";
  modalBackdrop.classList.remove("hidden");
  hideAllModals();
  inventoryServiceModal.classList.remove("hidden");
}

function inventoryEsiNoteText(code) {
  if (code === "ESI_MACHINE_OFFLINE") return "постамат не на связи";
  if (code === "ESI_NOT_CONFIGURED") return "ESI не настроен";
  return "ошибка ESI";
}

function syncInventoryServiceOpenState() {
  const armed = Boolean(inventoryServiceOpen?.checked);
  if (inventoryServiceOpenHint) inventoryServiceOpenHint.classList.toggle("is-armed", armed);
  if (inventoryServiceSubmit) {
    inventoryServiceSubmit.textContent = armed ? "Открыть дверцу и изъять" : "Изъять товар";
  }
}

function hideAllModals() {
  cityModal.classList.add("hidden");
  lockerModal.classList.add("hidden");
  if (userDetailModal) userDetailModal.classList.add("hidden");
  if (lockerDetailModal) lockerDetailModal.classList.add("hidden");
  if (cityDetailModal) cityDetailModal.classList.add("hidden");
  if (rentalDetailModal) rentalDetailModal.classList.add("hidden");
  if (productDetailModal) productDetailModal.classList.add("hidden");
  if (productCategoryModal) productCategoryModal.classList.add("hidden");
  if (inventoryPlaceModal) inventoryPlaceModal.classList.add("hidden");
  if (inventoryServiceModal) inventoryServiceModal.classList.add("hidden");
}

async function inventoryPlaceSelectedProduct(openCell) {
  if (state.inventory.isPlacing) return;
  const cellId = state.inventory.activeCellId;
  const productId = state.inventory.selectedProductId;
  if (!cellId || !productId) {
    showToast("error", "Выберите товар");
    return;
  }
  const selectedProduct = (state.inventory.products || []).find(
    (p) => p.id === productId,
  );
  const productLabel = selectedProduct?.name || "Товар";
  state.inventory.isPlacing = true;
  syncInventoryPlaceButtons();
  try {
    await authorizedRequest(
      `/api/admin/inventory/cells/${encodeURIComponent(cellId)}/place`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          productId,
          comment: (inventoryPlaceComment?.value || "").trim() || null,
          openCell,
        }),
      },
    );
    showToast("success", `«${productLabel}» разложен в ячейку.`);
    closeModal();
    await Promise.all([loadInventoryCells(), loadInventoryLockers()]);
  } catch (error) {
    console.error(error);
    showToast("error", error.message || "Не удалось положить товар");
  } finally {
    state.inventory.isPlacing = false;
    syncInventoryPlaceButtons();
  }
}

async function inventoryTakeForService() {
  if (state.inventory.isServicing) return;
  const cellId = state.inventory.activeCellId;
  if (!cellId) {
    return;
  }
  const openCell = Boolean(inventoryServiceOpen?.checked);
  if (openCell) {
    const cell = (state.inventory.cells || []).find((c) => c.id === cellId);
    const locker = (state.inventory.lockers || []).find(
      (l) => l.id === state.inventory.cellsLockerId,
    );
    const cellLabel = cell?.label || cell?.externalCellId || "—";
    const where = locker?.name ? ` на постамате «${locker.name}»` : "";
    const confirmed = window.confirm(
      `Открыть дверцу ячейки ${cellLabel}${where}?\n\n` +
        "Дверца откроется по-настоящему. Подтверждайте, только если вы стоите у постамата.",
    );
    if (!confirmed) return;
  }
  state.inventory.isServicing = true;
  inventoryServiceSubmit.disabled = true;
  try {
    const body = {
      reason: (inventoryServiceReason?.value || "").trim() || null,
      openCell,
      targetStatus: inventoryServiceTarget?.value === "damaged" ? "damaged" : "maintenance",
    };
    const payload = await authorizedRequest(
      `/api/admin/inventory/cells/${encodeURIComponent(cellId)}/take-for-service`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      },
    );
    const esiNote = payload?.data?.esiNote;
    if (openCell && esiNote) {
      // Товар в системе снят, но постамат команду не выполнил — оператор
      // у ячейки должен знать, что дверца закрыта.
      showToast("error", `Товар снят с ячейки, но дверца не открылась: ${inventoryEsiNoteText(esiNote)}.`);
    } else {
      showToast("success", "Товар изъят на обслуживание.");
    }
    closeModal();
    await Promise.all([loadInventoryCells(), loadInventoryLockers()]);
  } catch (error) {
    console.error(error);
    showToast("error", error.message || "Не удалось изъять товар");
  } finally {
    state.inventory.isServicing = false;
    inventoryServiceSubmit.disabled = false;
  }
}

async function inventoryConfirmReady(cellId) {
  if (!cellId || state.inventory.isConfirming) return;
  state.inventory.isConfirming = true;
  try {
    await authorizedRequest("/api/admin/inventory/confirm-ready", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ cellId }),
    });
    await Promise.all([loadInventoryCells(), loadInventoryLockers()]);
    showToast("success", "Товар подтверждён и снова доступен для аренды.");
  } catch (error) {
    console.error(error);
    showToast("error", error.message || "Не удалось подтвердить готовность");
  } finally {
    state.inventory.isConfirming = false;
  }
}

async function inventoryTestOpenCell(cellId, button) {
  if (!cellId) return;
  const safeId = encodeURIComponent(cellId);
  if (button) {
    button.disabled = true;
    button.dataset.originalText = button.textContent || "";
    button.textContent = "...";
  }
  try {
    const response = await authorizedRequest(
      `/api/admin/inventory/cells/${safeId}/test-open`,
      { method: "POST" },
    );
    const data = response?.data || {};
    if (data.ok) {
      showToast(
        "success",
        data.message ||
          `Ячейка ${data.cellLabel || ""} открылась за ${data.durationMs || 0} мс.`,
      );
    } else {
      showToast(
        "error",
        data.message ||
          "Открытие не подтверждено. Подробности в аудите.",
      );
    }
    await loadInventoryCells();
  } catch (error) {
    console.error(error);
    showToast("error", error.message || "Не удалось протестировать открытие");
  } finally {
    if (button) {
      button.disabled = false;
      button.textContent = button.dataset.originalText || "Тест";
    }
  }
}

function inventoryViewReturnPhotos(cellId, opener) {
  const cell = (state.inventory.cells || []).find((c) => c.id === cellId);
  const lastReturn = cell?.currentUnit?.lastReturn;
  if (!lastReturn) return;
  const meta = [
    `Ячейка ${cell.label || cell.externalCellId || "—"}`,
    lastReturn.userName || "Клиент",
    formatDateTime(lastReturn.returnedAt),
  ].join(" · ");
  openPhotoLightbox(lastReturn.photos, 0, { meta, note: lastReturn.note || "" }, opener);
}

if (inventoryLockerSelect) {
  inventoryLockerSelect.addEventListener("change", () => {
    state.inventory.selectedLockerId = inventoryLockerSelect.value || "";
    loadInventoryCells();
    updateInventorySummary();
  });
}
if (inventoryOnlyFreeCheckbox) {
  inventoryOnlyFreeCheckbox.addEventListener("change", () => {
    state.inventory.onlyFree = Boolean(inventoryOnlyFreeCheckbox.checked);
    renderInventoryCells();
  });
}
if (inventoryRefreshButton) {
  inventoryRefreshButton.addEventListener("click", () => {
    loadInventoryLockers().then(() => loadInventoryCells());
  });
}
if (inventoryCellsGrid) {
  inventoryCellsGrid.addEventListener("click", (event) => {
    const root = clickTargetElement(event);
    if (!root) return;
    const btn = root.closest("[data-inventory-action]");
    if (!btn) return;
    const action = btn.getAttribute("data-inventory-action");
    const cellId = btn.getAttribute("data-cell-id");
    if (!cellId) return;
    if (action === "open-place") {
      inventoryOpenPlaceModal(cellId);
    } else if (action === "open-service") {
      inventoryOpenServiceModal(cellId);
    } else if (action === "confirm-ready") {
      inventoryConfirmReady(cellId);
    } else if (action === "test-open") {
      inventoryTestOpenCell(cellId, btn);
    } else if (action === "view-return-photos") {
      inventoryViewReturnPhotos(cellId, btn);
    } else if (action === "review-return") {
      openRentalDetail(btn.getAttribute("data-rental-id") || "");
    }
  });
}
if (inventoryProductList) {
  inventoryProductList.addEventListener("click", (event) => {
    const root = clickTargetElement(event);
    if (!root) return;
    const card = root.closest("[data-inventory-product-id]");
    if (!card) return;
    state.inventory.selectedProductId = card.getAttribute("data-inventory-product-id") || "";
    renderInventoryProductList();
  });
}
if (inventoryProductSearchInput) {
  inventoryProductSearchInput.addEventListener("input", () => {
    if (state.inventory.productSearchTimer) {
      window.clearTimeout(state.inventory.productSearchTimer);
    }
    state.inventory.productSearchTimer = window.setTimeout(() => {
      state.inventory.productSearch = inventoryProductSearchInput.value.trim();
      loadInventoryProducts();
    }, 250);
  });
}
if (inventoryProductOnlyActive) {
  inventoryProductOnlyActive.addEventListener("change", () => {
    state.inventory.productOnlyActive = Boolean(inventoryProductOnlyActive.checked);
    loadInventoryProducts();
  });
}
if (inventoryPlaceSubmit) {
  inventoryPlaceSubmit.addEventListener("click", () => inventoryPlaceSelectedProduct(true));
}
if (inventoryPlaceWithoutOpening) {
  inventoryPlaceWithoutOpening.addEventListener("click", () => inventoryPlaceSelectedProduct(false));
}
if (inventoryServiceSubmit) {
  inventoryServiceSubmit.addEventListener("click", inventoryTakeForService);
}
if (inventoryServiceOpen) {
  inventoryServiceOpen.addEventListener("change", syncInventoryServiceOpenState);
}

(async function init() {
  const hasSession = await restoreSession();
  if (hasSession) {
    await bootstrapAuthorizedApp();
    return;
  }
  showAuthScreen();
})();


// =====================================================================
// Раздел "Обратная связь" (обращения с публичных форм сайта и приложения)
// =====================================================================
(function initFeedbackSection() {
  const listNode = document.getElementById("feedback-list");
  const emptyNode = document.getElementById("feedback-empty");
  const totalNode = document.getElementById("feedback-total");
  const refreshButton = document.getElementById("feedback-refresh-button");
  const topicFilter = document.getElementById("feedback-filter-topic");
  const sourceFilter = document.getElementById("feedback-filter-source");
  if (!listNode || !emptyNode || !totalNode) {
    return;
  }

  // Обращений немного, поэтому фильтруем уже загруженный список на клиенте:
  // переключение типа не ждёт запрос.
  let items = [];
  let focusId = "";

  function pluralItems(count) {
    const mod10 = count % 10;
    const mod100 = count % 100;
    if (mod10 === 1 && mod100 !== 11) {
      return "обращение";
    }
    if (mod10 >= 2 && mod10 <= 4 && (mod100 < 12 || mod100 > 14)) {
      return "обращения";
    }
    return "обращений";
  }

  function visibleItems() {
    const topic = topicFilter ? topicFilter.value : "";
    const source = sourceFilter ? sourceFilter.value : "";
    return items.filter((item) => {
      if (topic && item.topic !== topic) {
        return false;
      }
      if (source && item.source !== source) {
        return false;
      }
      return true;
    });
  }

  function renderCard(item) {
    const contacts = [];
    if (item.phone) {
      contacts.push(
        `<a href="tel:${escapeHtml(item.phone)}">${escapeHtml(item.phone)}</a>`,
      );
    }
    if (item.email) {
      contacts.push(
        `<a href="mailto:${escapeHtml(item.email)}">${escapeHtml(item.email)}</a>`,
      );
    }
    if (item.city) {
      contacts.push(escapeHtml(item.city));
    }

    const links = [];
    if (item.referenceUrl) {
      links.push(
        `<a href="${escapeHtml(item.referenceUrl)}" target="_blank" rel="noreferrer">Ссылка на вещь</a>`,
      );
    }
    if (item.photoUrl) {
      links.push(
        `<a href="${escapeHtml(item.photoUrl)}" target="_blank" rel="noreferrer">Фото</a>`,
      );
    }

    const sourceClass = `feedback-pill--source-${escapeHtml(item.source || "unknown")}`;
    return `
      <article class="surface feedback-card${item.id === focusId ? " is-focused" : ""}" data-feedback-id="${escapeHtml(item.id)}">
        <header class="feedback-card__top">
          <div class="feedback-card__pills">
            <span class="feedback-pill">${escapeHtml(item.topicLabel || "Обращение")}</span>
            <span class="feedback-pill ${sourceClass}" title="Откуда пришло обращение">
              ${escapeHtml(item.sourceLabel || "Источник не определён")}
            </span>
          </div>
          <time class="feedback-card__date">${formatDateTime(item.createdAt)}</time>
        </header>
        <p class="feedback-card__name">${escapeHtml(item.name)}</p>
        ${contacts.length ? `<p class="feedback-card__contacts">${contacts.join(" · ")}</p>` : ""}
        <p class="feedback-card__message">${escapeHtml(item.message || "")}</p>
        <footer class="feedback-card__bottom">
          <div class="feedback-card__links">${links.join(" · ")}</div>
          <button class="ghost-button" type="button" data-delete-feedback="${escapeHtml(item.id)}">Удалить</button>
        </footer>
      </article>`;
  }

  function renderFeedback() {
    const visible = visibleItems();
    totalNode.textContent = `${formatNumber(visible.length)} ${pluralItems(visible.length)}`;
    if (!visible.length) {
      listNode.innerHTML = "";
      emptyNode.textContent = items.length
        ? "Под фильтр ничего не подошло."
        : "Обращений пока нет.";
      emptyNode.classList.remove("hidden");
      return;
    }
    emptyNode.classList.add("hidden");
    listNode.innerHTML = visible.map(renderCard).join("");
    if (focusId) {
      const card = listNode.querySelector(`[data-feedback-id="${focusId}"]`);
      if (card && card.scrollIntoView) {
        card.scrollIntoView({ block: "center" });
      }
    }
  }

  async function loadFeedback() {
    try {
      const payload = await authorizedRequest("/api/admin/feedback?page=1&limit=200");
      items = (payload && payload.data && payload.data.items) || [];
      renderFeedback();
    } catch (error) {
      console.error(error);
      showToast("error", error.message || "Не удалось загрузить обращения");
    }
  }

  async function deleteFeedback(id) {
    if (!confirm("Удалить обращение?")) {
      return;
    }
    try {
      await authorizedRequest(`/api/admin/feedback/${id}`, { method: "DELETE" });
      items = items.filter((item) => item.id !== id);
      renderFeedback();
      showToast("success", "Обращение удалено");
    } catch (error) {
      console.error(error);
      showToast("error", error.message || "Не удалось удалить обращение");
    }
  }

  listNode.addEventListener("click", (event) => {
    const target = event.target;
    if (!(target instanceof HTMLElement)) {
      return;
    }
    const btn = target.closest("[data-delete-feedback]");
    if (!btn) {
      return;
    }
    const id = btn.getAttribute("data-delete-feedback");
    if (id) {
      deleteFeedback(id);
    }
  });

  if (refreshButton) {
    refreshButton.addEventListener("click", loadFeedback);
  }
  [topicFilter, sourceFilter].forEach((select) => {
    if (select) {
      select.addEventListener("change", renderFeedback);
    }
  });

  // Подключаемся к существующему обработчику навигации: загружаем,
  // когда пользователь переходит на раздел "feedback".
  const navLink = document.querySelector('[data-section="feedback"]');
  if (navLink) {
    navLink.addEventListener("click", loadFeedback);
  }

  // Кнопка «Открыть в админке» из уведомления ведёт на
  // ?section=feedback&item=<uuid> — подсвечиваем нужную карточку.
  feedbackSection = {
    async open(itemId) {
      focusId = itemId && UUID_RE.test(itemId) ? itemId : "";
      await loadFeedback();
    },
  };
})();


// =====================================================================
// Раздел "Уведомления" — подписчики Telegram и MAX
// =====================================================================
(function initSubscribersSections() {
  const ERROR_MESSAGES = {
    USERNAME_REQUIRED: "Юзернейм обязателен.",
    CITY_REQUIRED: "Выберите город подписчика.",
    USERNAME_INVALID: "Юзернейм должен быть 5–32 символа: латиница, цифры, _.",
    SUBSCRIBER_ALREADY_EXISTS: "Подписчик с таким юзернеймом уже есть.",
    SUBSCRIBER_NOT_FOUND: "Подписчик не найден.",
    TELEGRAM_BOT_TOKEN_NOT_CONFIGURED:
      "Не задан TELEGRAM_ADMIN_BOT_TOKEN на бэкенде.",
    TELEGRAM_API_ERROR: "Telegram API вернул ошибку. Попробуйте позже.",
    TELEGRAM_API_NETWORK_ERROR: "Не удалось связаться с Telegram API.",
    TELEGRAM_WEBHOOK_SECRET_NOT_CONFIGURED:
      "Не задан TELEGRAM_WEBHOOK_SECRET на бэкенде.",
    TELEGRAM_WEBHOOK_BASE_URL_REQUIRED:
      "Не задан ADMIN_PANEL_URL — некуда вешать webhook.",
    MAX_BOT_TOKEN_NOT_CONFIGURED: "Не задан MAX_ADMIN_BOT_TOKEN на бэкенде.",
    MAX_API_ERROR: "MAX API вернул ошибку. Попробуйте позже.",
    MAX_API_NETWORK_ERROR: "Не удалось связаться с MAX API.",
    MAX_API_BASE_URL_NOT_CONFIGURED: "Не задан MAX_API_BASE_URL на бэкенде.",
    MAX_WEBHOOK_SECRET_NOT_CONFIGURED:
      "Не задан MAX_WEBHOOK_SECRET на бэкенде.",
    MAX_WEBHOOK_SECRET_INVALID:
      "MAX_WEBHOOK_SECRET: только латиница, цифры и дефис, 5–256 символов.",
    MAX_WEBHOOK_BASE_URL_REQUIRED:
      "Не задан ADMIN_PANEL_URL — некуда вешать webhook.",
  };

  function describeError(error) {
    if (!error) return "Неизвестная ошибка";
    const detail = error.detail || error.message || "";
    if (typeof detail === "string" && ERROR_MESSAGES[detail]) {
      return ERROR_MESSAGES[detail];
    }
    return detail || "Неизвестная ошибка";
  }

  // Один и тот же экран на два канала: разметка отличается только
  // префиксом id-шников, поведение (CRUD, resync, webhook) общее.
  function initSection({ prefix, endpoint, startLabel, webhookSuccess }) {
    const tableBody = document.getElementById(`${prefix}-table-body`);
    const emptyEl = document.getElementById(`${prefix}-empty`);
    const countEl = document.getElementById(`${prefix}-count`);
    const form = document.getElementById(`${prefix}-form`);
    const usernameInput = document.getElementById(`${prefix}-username`);
    const noteInput = document.getElementById(`${prefix}-note`);
    const cityField = document.getElementById(`${prefix}-city-field`);
    const citySelect = document.getElementById(`${prefix}-city`);
    const resyncButton = document.getElementById(`${prefix}-resync`);
    const webhookButton = document.getElementById(`${prefix}-webhook`);

    if (!tableBody || !form) {
      return null;
    }

    function renderRows(items) {
      if (!Array.isArray(items) || items.length === 0) {
        tableBody.innerHTML = "";
        if (emptyEl) emptyEl.classList.remove("hidden");
        if (countEl) countEl.textContent = "0 подписчиков";
        return;
      }
      if (emptyEl) emptyEl.classList.add("hidden");
      if (countEl) {
        countEl.textContent = `${items.length} подписчик${
          items.length === 1 ? "" : items.length < 5 ? "а" : "ов"
        }`;
      }
      tableBody.innerHTML = items
        .map((item) => {
          const linked = item.isLinked
            ? `<span class="status-pill status-online">Связан</span>`
            : `<span class="status-pill status-offline">Ждёт ${escapeHtml(
                startLabel,
              )}</span>`;
          const enabled = item.isEnabled
            ? `<span class="status-pill status-online">Включены</span>`
            : `<span class="status-pill status-offline">Отключены</span>`;
          const toggleLabel = item.isEnabled ? "Отключить" : "Включить";
          const note = item.note ? escapeHtml(item.note) : "—";
          // Подписчик без города получает уведомления по всей сети,
          // с городом — только по нему (франшиза).
          const scope = item.cityName
            ? escapeHtml(item.cityName)
            : "Вся сеть";
          return `
            <tr data-subscriber-id="${escapeHtml(item.id)}">
              <td>
                <strong>@${escapeHtml(item.username)}</strong>
                <div class="section-meta">${scope}</div>
              </td>
              <td>${linked}</td>
              <td>${enabled}</td>
              <td>${note}</td>
              <td class="data-table-col-actions">
                <button type="button" class="ghost-button table-inline-button"
                  data-subscriber-toggle="${escapeHtml(item.id)}"
                  data-subscriber-current="${item.isEnabled ? "1" : "0"}">${toggleLabel}</button>
                <button type="button" class="ghost-button table-inline-button"
                  data-subscriber-delete="${escapeHtml(item.id)}">Удалить</button>
              </td>
            </tr>
          `;
        })
        .join("");
    }

    /** Франшизе с несколькими городами нужно указать, чей это подписчик. */
    function syncCityField() {
      if (!cityField || !citySelect) {
        return;
      }
      const ownCityIds = franchiseCityIds();
      const needsChoice = ownCityIds.length > 1;
      cityField.classList.toggle("hidden", !needsChoice);
      if (!needsChoice) {
        citySelect.innerHTML = "";
        return;
      }
      const previous = citySelect.value;
      citySelect.innerHTML = (state.admin.cities || [])
        .map(
          (city) =>
            `<option value="${escapeHtml(String(city.id))}">${escapeHtml(city.name)}</option>`,
        )
        .join("");
      if (previous && ownCityIds.includes(previous)) {
        citySelect.value = previous;
      }
    }

    async function loadAll() {
      syncCityField();
      try {
        const payload = await authorizedRequest(endpoint);
        renderRows(payload.data?.items || []);
      } catch (error) {
        console.error(error);
        showToast("error", describeError(error));
      }
    }

    form.addEventListener("submit", async (event) => {
      event.preventDefault();
      const username = (usernameInput?.value || "").trim();
      if (!username) {
        showToast("error", ERROR_MESSAGES.USERNAME_REQUIRED);
        return;
      }
      const note = (noteInput?.value || "").trim();
      const cityId =
        cityField && !cityField.classList.contains("hidden") && citySelect
          ? citySelect.value
          : null;
      if (cityField && !cityField.classList.contains("hidden") && !cityId) {
        showToast("error", ERROR_MESSAGES.CITY_REQUIRED);
        return;
      }
      try {
        await authorizedRequest(endpoint, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            username,
            note: note || null,
            isEnabled: true,
            cityId,
          }),
        });
        if (usernameInput) usernameInput.value = "";
        if (noteInput) noteInput.value = "";
        showToast("success", `Добавили @${username}.`);
        await loadAll();
      } catch (error) {
        console.error(error);
        showToast("error", describeError(error));
      }
    });

    tableBody.addEventListener("click", async (event) => {
      const target = event.target;
      if (!(target instanceof HTMLElement)) return;

      const toggleId = target.getAttribute("data-subscriber-toggle");
      if (toggleId) {
        const current = target.getAttribute("data-subscriber-current") === "1";
        try {
          await authorizedRequest(
            `${endpoint}/${encodeURIComponent(toggleId)}`,
            {
              method: "PATCH",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({ isEnabled: !current }),
            },
          );
          showToast("success", current ? "Уведомления отключены." : "Уведомления включены.");
          await loadAll();
        } catch (error) {
          console.error(error);
          showToast("error", describeError(error));
        }
        return;
      }

      const deleteId = target.getAttribute("data-subscriber-delete");
      if (deleteId) {
        if (!window.confirm("Удалить подписчика? Уведомления перестанут приходить.")) {
          return;
        }
        try {
          await authorizedRequest(
            `${endpoint}/${encodeURIComponent(deleteId)}`,
            { method: "DELETE" },
          );
          showToast("success", "Подписчик удалён.");
          await loadAll();
        } catch (error) {
          console.error(error);
          showToast("error", describeError(error));
        }
      }
    });

    if (resyncButton) {
      resyncButton.addEventListener("click", async () => {
        resyncButton.disabled = true;
        try {
          const payload = await authorizedRequest(`${endpoint}/resync`, {
            method: "POST",
          });
          const report = payload.data?.report || {};
          const linked = report.linked ?? 0;
          const missing = Array.isArray(report.missing) ? report.missing : [];
          if (linked > 0) {
            showToast(
              "success",
              `Привязали chat_id для ${linked} подписчика(ов).`,
            );
          } else if (missing.length > 0) {
            showToast(
              "error",
              `Нет ${startLabel} от: ${missing.map((u) => "@" + u).join(", ")}.`,
            );
          } else {
            showToast("success", "Все подписчики уже связаны.");
          }
          renderRows(payload.data?.items || []);
        } catch (error) {
          console.error(error);
          showToast("error", describeError(error));
        } finally {
          resyncButton.disabled = false;
        }
      });
    }

    if (webhookButton) {
      webhookButton.addEventListener("click", async () => {
        webhookButton.disabled = true;
        try {
          await authorizedRequest(`${endpoint}/webhook`, { method: "POST" });
          showToast("success", webhookSuccess);
        } catch (error) {
          console.error(error);
          showToast("error", describeError(error));
        } finally {
          webhookButton.disabled = false;
        }
      });
    }

    return loadAll;
  }

  const noop = () => {};

  // Экспортируем для обработчика навигации.
  window.loadTelegramSubscribers =
    initSection({
      prefix: "telegram-subscribers",
      endpoint: "/api/admin/telegram-subscribers",
      startLabel: "/start",
      webhookSuccess:
        "Webhook включён. Теперь /start будет связывать пользователей автоматически.",
    }) || noop;

  window.loadMaxSubscribers =
    initSection({
      prefix: "max-subscribers",
      endpoint: "/api/admin/max-subscribers",
      startLabel: "/start",
      webhookSuccess:
        "Подписка включена. Теперь запуск бота в MAX будет связывать пользователей автоматически.",
    }) || noop;
})();


// =====================================================================
// Раздел «Франшизы» — выдача и обслуживание партнёрских доступов
// =====================================================================
(function initFranchisesSection() {
  const tableBody = document.getElementById("franchises-table-body");
  const emptyEl = document.getElementById("franchises-empty");
  const totalEl = document.getElementById("franchises-total");
  const refreshButton = document.getElementById("franchises-refresh-button");
  const createModal = document.getElementById("franchise-modal");
  const createForm = document.getElementById("franchise-form");
  const createName = document.getElementById("franchise-create-name");
  const createCities = document.getElementById("franchise-create-cities");
  const citiesModal = document.getElementById("franchise-cities-modal");
  const citiesForm = document.getElementById("franchise-cities-form");
  const citiesTarget = document.getElementById("franchise-cities-target");
  const editCities = document.getElementById("franchise-edit-cities");
  const createLogin = document.getElementById("franchise-create-login");
  const createPassword = document.getElementById("franchise-create-password");
  const generateButton = document.getElementById("franchise-generate-password");
  const passwordModal = document.getElementById("franchise-password-modal");
  const passwordForm = document.getElementById("franchise-password-form");
  const passwordInput = document.getElementById("franchise-password-input");
  const passwordTarget = document.getElementById("franchise-password-target");
  const passwordGenerate = document.getElementById("franchise-password-generate");
  const statsModal = document.getElementById("franchise-stats-modal");
  const statsBody = document.getElementById("franchise-stats-body");
  const statsTitle = document.getElementById("franchise-stats-modal-title");

  if (!tableBody || !createForm) {
    return;
  }

  let franchises = [];
  let passwordTargetId = "";
  let citiesTargetId = "";
  let isSubmitting = false;

  const PASSWORD_ALPHABET = "abcdefghijkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789";

  function generatePassword(length = 14) {
    const bytes = new Uint32Array(length);
    window.crypto.getRandomValues(bytes);
    return Array.from(
      bytes,
      (value) => PASSWORD_ALPHABET[value % PASSWORD_ALPHABET.length],
    ).join("");
  }

  /** Транслитерация названия города в заготовку логина. */
  function suggestLogin(cityName) {
    const map = {
      "а": "a", "б": "b", "в": "v", "г": "g", "д": "d", "е": "e", "ё": "e",
      "ж": "zh", "з": "z", "и": "i", "й": "y", "к": "k", "л": "l", "м": "m",
      "н": "n", "о": "o", "п": "p", "р": "r", "с": "s", "т": "t", "у": "u",
      "ф": "f", "х": "h", "ц": "c", "ч": "ch", "ш": "sh", "щ": "sch",
      "ъ": "", "ы": "y", "ь": "", "э": "e", "ю": "yu", "я": "ya",
    };
    const slug = String(cityName || "")
      .toLowerCase()
      .split("")
      .map((char) => (map[char] !== undefined ? map[char] : char))
      .join("")
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "");
    return slug ? `${slug}-partner` : "";
  }

  /** Рисует чекбоксы городов; selected — какие отметить. */
  function renderCityChecklist(container, selected) {
    if (!container) {
      return;
    }
    const chosen = new Set((selected || []).map((value) => String(value)));
    const cities = state.cities || [];
    if (!cities.length) {
      container.innerHTML = `<p class="muted-inline">Сначала добавьте город.</p>`;
      return;
    }
    container.innerHTML = cities
      .map(
        (city) => `
          <label class="city-checklist-item">
            <input type="checkbox" value="${escapeHtml(String(city.id))}"${
              chosen.has(String(city.id)) ? " checked" : ""
            } />
            <span>${escapeHtml(city.name)}</span>
          </label>`,
      )
      .join("");
  }

  function checkedCityIds(container) {
    if (!container) {
      return [];
    }
    return Array.from(container.querySelectorAll("input[type=checkbox]"))
      .filter((input) => input.checked)
      .map((input) => input.value);
  }

  function cityNameById(cityId) {
    const city = (state.cities || []).find((item) => String(item.id) === String(cityId));
    return city ? city.name : "";
  }

  function cityNamesOf(item) {
    return ((item && item.cities) || []).map((city) => city.name).join(", ");
  }

  function renderFranchises() {
    if (totalEl) {
      totalEl.textContent = `${formatNumber(franchises.length)} франшиз`;
    }
    if (!franchises.length) {
      tableBody.innerHTML = "";
      if (emptyEl) emptyEl.classList.remove("hidden");
      return;
    }
    if (emptyEl) emptyEl.classList.add("hidden");

    tableBody.innerHTML = franchises
      .map((item) => {
        const access = item.isActive
          ? `<span class="status-pill status-online">Включён</span>`
          : `<span class="status-pill status-offline">Выключен</span>`;
        const toggleLabel = item.isActive ? "Выключить" : "Включить";
        return `
          <tr>
            <td>
              <strong>${escapeHtml(item.name)}</strong>
              <div class="section-meta">Выдан ${formatDate(item.createdAt)}</div>
            </td>
            <td><code>${escapeHtml(item.login)}</code></td>
            <td>${escapeHtml(cityNamesOf(item) || "—")}</td>
            <td>${access}</td>
            <td>${item.lastLoginAt ? formatDateTime(item.lastLoginAt) : "—"}</td>
            <td class="data-table-col-actions">
              <button type="button" class="ghost-button table-inline-button"
                data-franchise-cities="${escapeHtml(item.id)}">Города</button>
              <button type="button" class="ghost-button table-inline-button"
                data-franchise-stats="${escapeHtml(item.id)}">Статистика</button>
              <button type="button" class="ghost-button table-inline-button"
                data-franchise-password="${escapeHtml(item.id)}">Пароль</button>
              <button type="button" class="ghost-button table-inline-button"
                data-franchise-toggle="${escapeHtml(item.id)}"
                data-franchise-active="${item.isActive ? "1" : "0"}">${toggleLabel}</button>
              <button type="button" class="ghost-button table-inline-button"
                data-franchise-delete="${escapeHtml(item.id)}">Удалить</button>
            </td>
          </tr>`;
      })
      .join("");
  }

  async function loadFranchises() {
    try {
      const payload = await authorizedRequest("/api/admin/franchises");
      franchises = (payload && payload.data && payload.data.franchises) || [];
      renderFranchises();
    } catch (error) {
      console.error(error);
      showToast("error", error.message || "Не удалось загрузить франшизы");
    }
  }

  function openCreateModal() {
    if (!createModal) {
      return;
    }
    createForm.reset();
    renderCityChecklist(createCities, []);
    if (createPassword) {
      createPassword.value = generatePassword();
    }
    if (createLogin) {
      createLogin.value = "";
      createLogin.dataset.userEdited = "0";
    }
    createModal.classList.remove("hidden");
    window.setTimeout(() => createName && createName.focus(), 50);
  }

  async function submitCreate(event) {
    event.preventDefault();
    if (isSubmitting) {
      return;
    }
    const name = String((createName && createName.value) || "").trim();
    const cityIds = checkedCityIds(createCities);
    const login = String((createLogin && createLogin.value) || "").trim().toLowerCase();
    const password = String((createPassword && createPassword.value) || "");

    if (!name || !cityIds.length || !login) {
      showToast("error", "Заполните название, отметьте города и укажите логин.");
      return;
    }
    if (password.length < 8) {
      showToast("error", "Пароль должен быть не короче 8 символов.");
      return;
    }

    isSubmitting = true;
    const submitButton = createForm.querySelector('button[type="submit"]');
    setModalSubmitting(true, submitButton);
    try {
      await authorizedRequest("/api/admin/franchises", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name, login, password, cityIds }),
      });
      closeModal();
      // Пароль показываем один раз — в базе лежит только его хеш.
      showToast("success", `Доступ выдан. Логин: ${login}, пароль: ${password}`);
      await loadFranchises();
    } catch (error) {
      console.error(error);
      showToast("error", error.message || "Не удалось выдать доступ");
    } finally {
      isSubmitting = false;
      setModalSubmitting(false, submitButton);
    }
  }

  function openCitiesModal(franchiseId) {
    const item = franchises.find((row) => row.id === franchiseId);
    if (!item || !citiesModal) {
      return;
    }
    citiesTargetId = franchiseId;
    if (citiesTarget) {
      citiesTarget.textContent = `${item.name} · ${item.login}`;
    }
    renderCityChecklist(editCities, ((item.cities) || []).map((city) => city.id));
    modalBackdrop.classList.remove("hidden");
    citiesModal.classList.remove("hidden");
  }

  async function submitCities(event) {
    event.preventDefault();
    if (!citiesTargetId || isSubmitting) {
      return;
    }
    const cityIds = checkedCityIds(editCities);
    if (!cityIds.length) {
      showToast("error", "Отметьте хотя бы один город.");
      return;
    }
    const targetId = citiesTargetId;
    isSubmitting = true;
    const submitButton = citiesForm.querySelector('button[type="submit"]');
    setModalSubmitting(true, submitButton);
    try {
      await authorizedRequest(`/api/admin/franchises/${encodeURIComponent(targetId)}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ cityIds }),
      });
      closeModal();
      showToast("success", "Города обновлены, сессии франшизы закрыты.");
      await loadFranchises();
    } catch (error) {
      console.error(error);
      showToast("error", error.message || "Не удалось обновить города");
    } finally {
      isSubmitting = false;
      setModalSubmitting(false, submitButton);
      citiesTargetId = "";
    }
  }

  function openPasswordModal(franchiseId) {
    const item = franchises.find((row) => row.id === franchiseId);
    if (!item || !passwordModal) {
      return;
    }
    passwordTargetId = franchiseId;
    if (passwordTarget) {
      passwordTarget.textContent = `${item.name} · ${item.login}`;
    }
    if (passwordInput) {
      passwordInput.value = generatePassword();
    }
    modalBackdrop.classList.remove("hidden");
    passwordModal.classList.remove("hidden");
    window.setTimeout(() => passwordInput && passwordInput.focus(), 50);
  }

  async function submitPassword(event) {
    event.preventDefault();
    if (!passwordTargetId || isSubmitting) {
      return;
    }
    const password = String((passwordInput && passwordInput.value) || "");
    if (password.length < 8) {
      showToast("error", "Пароль должен быть не короче 8 символов.");
      return;
    }
    const targetId = passwordTargetId;
    isSubmitting = true;
    const submitButton = passwordForm.querySelector('button[type="submit"]');
    setModalSubmitting(true, submitButton);
    try {
      await authorizedRequest(
        `/api/admin/franchises/${encodeURIComponent(targetId)}/password`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ password }),
        },
      );
      closeModal();
      showToast("success", `Новый пароль: ${password}`);
      await loadFranchises();
    } catch (error) {
      console.error(error);
      showToast("error", error.message || "Не удалось сменить пароль");
    } finally {
      isSubmitting = false;
      setModalSubmitting(false, submitButton);
      passwordTargetId = "";
    }
  }

  async function toggleAccess(franchiseId, nextActive) {
    try {
      await authorizedRequest(`/api/admin/franchises/${encodeURIComponent(franchiseId)}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ isActive: nextActive }),
      });
      showToast(
        "success",
        nextActive ? "Доступ включён." : "Доступ выключен, сессии закрыты.",
      );
      await loadFranchises();
    } catch (error) {
      console.error(error);
      showToast("error", error.message || "Не удалось изменить доступ");
    }
  }

  async function deleteFranchise(franchiseId) {
    const item = franchises.find((row) => row.id === franchiseId);
    const label = item ? `${item.name} (${item.login})` : "франшизу";
    if (!window.confirm(`Удалить ${label}? Доступ пропадёт сразу.`)) {
      return;
    }
    try {
      await authorizedRequest(`/api/admin/franchises/${encodeURIComponent(franchiseId)}`, {
        method: "DELETE",
      });
      showToast("success", "Франшиза удалена.");
      await loadFranchises();
    } catch (error) {
      console.error(error);
      showToast("error", error.message || "Не удалось удалить франшизу");
    }
  }

  function statsBlock(title, rows) {
    const items = rows
      .map(
        ([label, value]) =>
          `<li><span>${escapeHtml(label)}</span><strong>${escapeHtml(String(value))}</strong></li>`,
      )
      .join("");
    return `
      <div class="detail-block">
        <h4 class="detail-block-title">${escapeHtml(title)}</h4>
        <ul class="detail-list">${items}</ul>
      </div>`;
  }

  function renderStats(franchise, stats) {
    if (!statsBody) {
      return;
    }
    if (statsTitle) {
      statsTitle.textContent = `${franchise.name} · ${
        cityNamesOf(franchise) || "города не заданы"
      }`;
    }
    const days = stats.windowDays || 30;
    const blocks = [
      statsBlock("Доступ", [
        ["Логин", franchise.login],
        ["Статус", franchise.isActive ? "включён" : "выключен"],
        [
          "Последний вход",
          franchise.lastLoginAt ? formatDateTime(franchise.lastLoginAt) : "—",
        ],
        ["Выдан", formatDate(franchise.createdAt)],
      ]),
      statsBlock("Пользователи города", [
        ["Всего", formatNumber(stats.users.total)],
        ["Верифицированы", formatNumber(stats.users.verified)],
        ["Ждут проверки", formatNumber(stats.users.pendingVerification)],
        ["Заблокированы", formatNumber(stats.users.blocked)],
        [`Новых за ${days} дн.`, formatNumber(stats.users.newInWindow)],
      ]),
      statsBlock("Постаматы", [
        ["Всего", formatNumber(stats.lockers.total)],
        ["Онлайн", formatNumber(stats.lockers.online)],
        ["Ячеек всего", formatNumber(stats.lockers.cellsTotal)],
        ["Свободно", formatNumber(stats.lockers.cellsFree)],
        ["Занято", formatNumber(stats.lockers.cellsOccupied)],
      ]),
      statsBlock("Аренды", [
        ["Всего", formatNumber(stats.rentals.total)],
        ["Активные", formatNumber(stats.rentals.active)],
        ["Просрочены", formatNumber(stats.rentals.overdue)],
        ["Завершены", formatNumber(stats.rentals.completed)],
        ["Отменены", formatNumber(stats.rentals.cancelled)],
        [`Новых за ${days} дн.`, formatNumber(stats.rentals.newInWindow)],
      ]),
      statsBlock("Выручка (проведённые платежи)", [
        ["Всего", formatMoney(stats.revenue.captured, stats.revenue.currency)],
        [
          `За ${days} дн.`,
          formatMoney(stats.revenue.capturedInWindow, stats.revenue.currency),
        ],
      ]),
    ].join("");
    statsBody.innerHTML = `<div class="user-detail-grid">${blocks}</div>`;
  }

  async function openStats(franchiseId) {
    try {
      const payload = await authorizedRequest(
        `/api/admin/franchises/${encodeURIComponent(franchiseId)}/stats`,
      );
      renderStats(payload.data.franchise, payload.data.stats);
      modalBackdrop.classList.remove("hidden");
      statsModal.classList.remove("hidden");
    } catch (error) {
      console.error(error);
      showToast("error", error.message || "Не удалось загрузить статистику");
    }
  }

  function attributeFromClick(target, attribute) {
    const node = target.closest(`[${attribute}]`);
    return node ? node.getAttribute(attribute) : "";
  }

  tableBody.addEventListener("click", (event) => {
    const target = clickTargetElement(event);
    if (!target) {
      return;
    }

    const statsId = attributeFromClick(target, "data-franchise-stats");
    if (statsId) {
      openStats(statsId);
      return;
    }

    const citiesId = attributeFromClick(target, "data-franchise-cities");
    if (citiesId) {
      openCitiesModal(citiesId);
      return;
    }

    const passwordId = attributeFromClick(target, "data-franchise-password");
    if (passwordId) {
      openPasswordModal(passwordId);
      return;
    }

    const toggleButton = target.closest("[data-franchise-toggle]");
    if (toggleButton) {
      const id = toggleButton.getAttribute("data-franchise-toggle");
      const isActive = toggleButton.getAttribute("data-franchise-active") === "1";
      toggleAccess(id, !isActive);
      return;
    }

    const deleteId = attributeFromClick(target, "data-franchise-delete");
    if (deleteId) {
      deleteFranchise(deleteId);
    }
  });

  createForm.addEventListener("submit", submitCreate);
  if (passwordForm) {
    passwordForm.addEventListener("submit", submitPassword);
  }
  if (generateButton) {
    generateButton.addEventListener("click", () => {
      if (createPassword) {
        createPassword.value = generatePassword();
      }
    });
  }
  if (passwordGenerate) {
    passwordGenerate.addEventListener("click", () => {
      if (passwordInput) {
        passwordInput.value = generatePassword();
      }
    });
  }
  if (createCities) {
    // Логин подсказываем по первому отмеченному городу, пока его не
    // правили руками: у мультигородской франшизы всё равно нужен один.
    createCities.addEventListener("change", () => {
      if (!createLogin || createLogin.dataset.userEdited === "1") {
        return;
      }
      const [firstCityId] = checkedCityIds(createCities);
      createLogin.value = firstCityId ? suggestLogin(cityNameById(firstCityId)) : "";
    });
  }
  if (createLogin) {
    createLogin.addEventListener("input", () => {
      createLogin.dataset.userEdited = createLogin.value ? "1" : "0";
    });
  }
  if (citiesForm) {
    citiesForm.addEventListener("submit", submitCities);
  }
  if (refreshButton) {
    refreshButton.addEventListener("click", loadFranchises);
  }

  // Экспортируем для обработчика навигации и общей функции openModal().
  window.loadFranchises = loadFranchises;
  window.openFranchiseCreateModal = openCreateModal;
})();
