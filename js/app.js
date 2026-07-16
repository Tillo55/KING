/**
 * Chocolate market — POS (коробки, бренды, сомони TJS)
 * Продажи · Товары · Закупки · Долги · Отчёты · Печать · Пользователи
 */

const STORAGE_KEY = "magazin_v4";
const SESSION_KEY = "magazin_session";
const CURRENCY = "смн"; // сомони (TJS) — только эта валюта
/** Имя владельца рядом с логотипом */
const OWNER_DISPLAY_NAME = "Фаррухжон";

const DEFAULT_USERS = [
  { id: "u1", name: "Владелец", login: "admin", password: "admin", role: "owner" },
  { id: "u2", name: "Продавец", login: "seller", password: "seller", role: "seller" },
];

/** Фирменные стили и логотипы компаний (круглый SVG-знак) */
const BRAND_THEMES = {
  roshen: {
    key: "roshen",
    name: "Roshen",
    bg: "#C8102E",
    text: "#FFD100",
    sub: "rgba(255,209,0,0.85)",
    border: "#9B0C22",
    logo: "R",
  },
  konti: {
    key: "konti",
    name: "Konti",
    bg: "#FFFFFF",
    text: "#0033A0",
    sub: "rgba(0,51,160,0.75)",
    border: "#0033A0",
    logo: "K",
  },
  amiri: {
    key: "amiri",
    name: "Amiri",
    bg: "#C8102E",
    text: "#FFD100",
    sub: "rgba(255,209,0,0.85)",
    border: "#9B0C22",
    logo: "A",
  },
  shirin: {
    key: "shirin",
    name: "Shirin",
    bg: "#FFFFFF",
    text: "#111111",
    sub: "rgba(0,0,0,0.65)",
    border: "#222222",
    logo: "S",
  },
};

const DEFAULT_STATE = {
  settings: {
    storeName: "Chocolate market",
    currency: CURRENCY,
    address: "",
    phone: "",
    lowStock: 5,
  },
  users: structuredClone(DEFAULT_USERS),
  products: [],
  sales: [],
  purchases: [],
  orders: [], // заказчики: отложили товар, придут забрать позже
  suppliers: [],
  customers: [],
  debtPayments: [], // оплаты долгов клиентами (для кассы)
  nextProductId: 1,
  nextSaleId: 1,
  nextPurchaseId: 1,
  nextOrderId: 1,
  nextSupplierId: 1,
  nextCustomerId: 1,
  nextUserId: 3,
};

let state = loadState();
let currentUser = null;
/** Строки новой продажи: { rowId, productId, name, company, boxes, boxWeight, price, cost, sku } */
let saleLines = [];
let cart = []; // совместимость: краткое добавление из «Товары»
let viewingSaleId = null;
let viewingPurchaseId = null;
let viewingOrderId = null;
let viewingCustomerId = null;
let selectedProductIds = new Set();
let selectedCompany = null; // filter on products page
let activeSearchRowId = null;

// ===================== Brands =====================
function brandKey(name) {
  return String(name || "")
    .trim()
    .toLowerCase()
    .replace(/ё/g, "е");
}

function getBrandTheme(companyName) {
  const k = brandKey(companyName);
  if (BRAND_THEMES[k]) return BRAND_THEMES[k];
  // fuzzy
  if (k.includes("roshen") || k.includes("рошен")) return BRAND_THEMES.roshen;
  if (k.includes("konti") || k.includes("конти")) return BRAND_THEMES.konti;
  if (k.includes("amiri") || k.includes("амири")) return BRAND_THEMES.amiri;
  if (k.includes("shirin") || k.includes("ширин")) return BRAND_THEMES.shirin;
  // default neutral chocolate card
  return {
    key: "default",
    name: companyName || "—",
    bg: "#3E2414",
    text: "#F0C48A",
    sub: "rgba(240,196,138,0.8)",
    border: "#D4A84B",
    logo: (companyName || "?").charAt(0).toUpperCase(),
  };
}

function brandLogoHtml(theme, size = 56) {
  const isLight = theme.bg.toLowerCase() === "#ffffff" || theme.bg.toLowerCase() === "#fff";
  const ring = isLight ? theme.text : theme.text;
  return `
    <div class="brand-logo" style="width:${size}px;height:${size}px;border-color:${ring};color:${theme.text};background:${isLight ? "#f5f5f5" : "rgba(0,0,0,0.18)"}">
      <span class="brand-logo-letter">${escapeHtml(theme.logo)}</span>
    </div>`;
}

// ===================== Storage =====================
function normalizeProduct(p) {
  return {
    ...p,
    company: p.company || p.category || "—",
    category: p.category || "",
    boxWeight: Number(p.boxWeight) > 0 ? Number(p.boxWeight) : 5,
    cost: Number(p.cost) || 0,
    price: Number(p.price) || 0,
    stock: Number(p.stock) || 0,
  };
}

function applySettings(settings) {
  const s = { ...DEFAULT_STATE.settings, ...(settings || {}) };
  if (!s.storeName || s.storeName === "Мой магазин") {
    s.storeName = "Chocolate market";
  }
  // всегда только сомони (TJS)
  s.currency = CURRENCY;
  return s;
}

function migrateSales(list) {
  return (list || []).map((s) => ({
    ...s,
    discount: s.discount || 0,
    customerId: s.customerId || null,
    paid: s.paid != null ? s.paid : s.onCredit ? 0 : s.total,
    remainder: s.remainder != null ? s.remainder : s.onCredit ? s.total : 0,
    onCredit: !!(s.onCredit || (s.remainder && s.remainder > 0)),
    sellerId: s.sellerId || null,
    sellerName: s.sellerName || "",
  }));
}

function loadState() {
  try {
    let raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) {
      raw =
        localStorage.getItem("magazin_v3") ||
        localStorage.getItem("magazin_v2") ||
        localStorage.getItem("magazin_v1");
      if (raw) {
        const old = JSON.parse(raw);
        const migrated = {
          ...structuredClone(DEFAULT_STATE),
          settings: applySettings(old.settings),
          users: old.users?.length ? old.users : structuredClone(DEFAULT_USERS),
          products: (old.products || []).map(normalizeProduct),
          sales: migrateSales(old.sales),
          purchases: old.purchases || [],
          orders: old.orders || [],
          suppliers: old.suppliers || [],
          customers: old.customers || [],
          debtPayments: old.debtPayments || [],
          nextProductId: old.nextProductId || 1,
          nextSaleId: old.nextSaleId || 1,
          nextPurchaseId: old.nextPurchaseId || 1,
          nextOrderId: old.nextOrderId || 1,
          nextSupplierId: old.nextSupplierId || 1,
          nextCustomerId: old.nextCustomerId || 1,
          nextUserId: old.nextUserId || 3,
        };
        localStorage.setItem(STORAGE_KEY, JSON.stringify(migrated));
        return migrated;
      }
      return structuredClone(DEFAULT_STATE);
    }
    const parsed = JSON.parse(raw);
    return {
      ...structuredClone(DEFAULT_STATE),
      ...parsed,
      settings: applySettings(parsed.settings),
      users: parsed.users?.length ? parsed.users : structuredClone(DEFAULT_USERS),
      products: (parsed.products || []).map(normalizeProduct),
      sales: parsed.sales || [],
      purchases: parsed.purchases || [],
      orders: parsed.orders || [],
      suppliers: parsed.suppliers || [],
      customers: parsed.customers || [],
      debtPayments: parsed.debtPayments || [],
      nextOrderId: parsed.nextOrderId || 1,
    };
  } catch {
    return structuredClone(DEFAULT_STATE);
  }
}

function saveState() {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
}

// ===================== Utils =====================
function money(n) {
  const val = Number(n) || 0;
  return (
    val.toLocaleString("ru-RU", { minimumFractionDigits: 0, maximumFractionDigits: 2 }) +
    " " +
    CURRENCY
  );
}

function weightLabel(kg) {
  const w = Number(kg) || 0;
  return w.toLocaleString("ru-RU", { maximumFractionDigits: 1 }) + " кг";
}

function uid() {
  return Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
}

function todayStrFromDate(d) {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

function todayStr() {
  // локальная дата (не UTC), чтобы «выручка сегодня» считалась верно
  return todayStrFromDate(new Date());
}

/** Дата продажи в локальном календаре YYYY-MM-DD */
function saleDay(iso) {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return String(iso || "").slice(0, 10);
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

function formatDate(iso) {
  return new Date(iso).toLocaleString("ru-RU", {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

function escapeHtml(str) {
  return String(str ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

/** Обновить «Chocolate market + Фаррухжон» у логотипа */
function setStoreNameDisplays(storeName) {
  const name = (storeName || state?.settings?.storeName || "Chocolate market").trim() || "Chocolate market";
  const html = `${escapeHtml(name)} <span class="brand-owner">${escapeHtml(OWNER_DISPLAY_NAME)}</span>`;
  const storeEl = document.getElementById("storeName");
  if (storeEl) storeEl.innerHTML = html;
  const headerEl = document.getElementById("headerStoreName");
  if (headerEl) headerEl.innerHTML = html;
  const loginEl = document.getElementById("loginStoreName");
  if (loginEl) loginEl.textContent = name;
  const loginOwner = document.querySelector(".brand-owner--login");
  if (loginOwner) loginOwner.textContent = OWNER_DISPLAY_NAME;
}

function escapeXml(str) {
  return String(str ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function dateForFilename() {
  return todayStr();
}

/**
 * Скачать таблицу как Excel (.xls, SpreadsheetML).
 * rows: массив строк, каждая строка — массив ячеек (string|number).
 * Работает офлайн, открывается в Microsoft Excel / LibreOffice.
 */
function downloadExcel(filenameBase, sheetName, rows) {
  if (!rows || !rows.length) {
    toast("Нет данных для отчёта", true);
    return;
  }
  const safeSheet = String(sheetName || "Отчёт")
    .replace(/[\\/*?:\[\]]/g, " ")
    .slice(0, 31);
  const xmlRows = rows
    .map((row) => {
      const cells = (row || [])
        .map((cell) => {
          if (cell === null || cell === undefined || cell === "") {
            return `<Cell><Data ss:Type="String"></Data></Cell>`;
          }
          if (typeof cell === "number" && Number.isFinite(cell)) {
            return `<Cell><Data ss:Type="Number">${cell}</Data></Cell>`;
          }
          return `<Cell><Data ss:Type="String">${escapeXml(cell)}</Data></Cell>`;
        })
        .join("");
      return `<Row>${cells}</Row>`;
    })
    .join("\n");

  const xml =
    `<?xml version="1.0" encoding="UTF-8"?>\r\n` +
    `<?mso-application progid="Excel.Sheet"?>\r\n` +
    `<Workbook xmlns="urn:schemas-microsoft-com:office:spreadsheet" ` +
    `xmlns:o="urn:schemas-microsoft-com:office:office" ` +
    `xmlns:x="urn:schemas-microsoft-com:office:excel" ` +
    `xmlns:ss="urn:schemas-microsoft-com:office:spreadsheet" ` +
    `xmlns:html="http://www.w3.org/TR/REC-html40">\r\n` +
    `<Styles>` +
    `<Style ss:ID="Default" ss:Name="Normal"><Font ss:FontName="Arial" ss:Size="11"/></Style>` +
    `<Style ss:ID="Header"><Font ss:FontName="Arial" ss:Size="11" ss:Bold="1"/>` +
    `<Interior ss:Color="#FFF2CC" ss:Pattern="Solid"/></Style>` +
    `</Styles>\r\n` +
    `<Worksheet ss:Name="${escapeXml(safeSheet)}">\r\n` +
    `<Table>\r\n` +
    xmlRows.replace(
      /^<Row>/,
      `<Row ss:StyleID="Header">`
    ) +
    `\r\n</Table>\r\n</Worksheet>\r\n</Workbook>`;

  const blob = new Blob([xml], {
    type: "application/vnd.ms-excel;charset=utf-8",
  });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  const name = `${filenameBase}_${dateForFilename()}.xls`;
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
  toast(`Скачан отчёт: ${name}`);
}

function itemsToText(items) {
  return (items || [])
    .map((i) => {
      const w = i.boxWeight ? ` × ${i.boxWeight} кг` : "";
      const pk = i.pricePerKg != null ? ` × ${i.pricePerKg} смн/кг` : "";
      return `${i.name || "—"} (${i.qty || 0} кор.${w}${pk})`;
    })
    .join("; ");
}

function exportSalesExcel() {
  const list = getFilteredSales();
  if (!list.length) {
    toast("Нет продаж для отчёта (проверьте фильтры)", true);
    return;
  }
  const header = [
    "№",
    "Дата",
    "Клиент",
    "Продавец",
    "Товары",
    "Коробок",
    "Сумма (смн)",
    "Оплачено (смн)",
    "Долг (смн)",
    "Статус",
  ];
  if (isOwner()) header.push("Прибыль (смн)");

  const rows = [header];
  let sumTotal = 0;
  let sumPaid = 0;
  let sumDebt = 0;
  let sumBoxes = 0;
  let sumProfit = 0;

  for (const s of list) {
    const cust = s.customerId ? customerById(s.customerId) : null;
    const client = s.customerName || cust?.name || "—";
    const boxes = (s.items || []).reduce((a, i) => a + (Number(i.qty) || 0), 0);
    const paid = salePaidAmount(s);
    const rem = s.voided ? 0 : saleRemainderAmount(s);
    const total = Number(s.total) || 0;
    const profit = Number(s.profit) || 0;
    if (!s.voided) {
      sumTotal += total;
      sumPaid += paid;
      sumDebt += rem;
      sumBoxes += boxes;
      sumProfit += profit;
    }
    const row = [
      s.number,
      formatDate(s.date),
      client,
      s.sellerName || "—",
      itemsToText(s.items),
      boxes,
      total,
      paid,
      rem,
      s.voided ? "Отменён" : rem > 0 ? "С долгом" : "Оплачено",
    ];
    if (isOwner()) row.push(profit);
    rows.push(row);
  }

  const totalRow = [
    "",
    "",
    "ИТОГО",
    "",
    "",
    sumBoxes,
    Math.round(sumTotal * 100) / 100,
    Math.round(sumPaid * 100) / 100,
    Math.round(sumDebt * 100) / 100,
    "",
  ];
  if (isOwner()) totalRow.push(Math.round(sumProfit * 100) / 100);
  rows.push(totalRow);

  downloadExcel("prodazhi", "Продажи", rows);
}

function exportPurchasesExcel() {
  const list = (state.purchases || [])
    .slice()
    .sort((a, b) => (b.date || "").localeCompare(a.date || ""));
  if (!list.length) {
    toast("Нет закупок для отчёта", true);
    return;
  }
  const rows = [
    ["№", "Дата", "Фирма", "Товары", "Позиций", "Коробок", "Сумма (смн)"],
  ];
  let sumBoxes = 0;
  let sumMoney = 0;
  for (const p of list) {
    const firm = p.firmName || p.company || "—";
    const boxes = (p.items || []).reduce((s, i) => s + (Number(i.qty) || 0), 0);
    const total = Number(p.total) || 0;
    sumBoxes += boxes;
    sumMoney += total;
    rows.push([
      p.number,
      (p.date || "").slice(0, 10).split("-").reverse().join("."),
      firm,
      itemsToText(p.items),
      (p.items || []).length,
      boxes,
      total,
    ]);
  }
  rows.push(["", "", "ИТОГО", "", "", sumBoxes, Math.round(sumMoney * 100) / 100]);
  downloadExcel("zakupki", "Закупки", rows);
}

function exportOrdersExcel() {
  const q = (document.getElementById("ordersSearch")?.value || "").trim().toLowerCase();
  const statusFilter = document.getElementById("ordersStatusFilter")?.value || "all";
  let list = (state.orders || []).slice();

  // для отчёта: если фильтр «ждут» — оставляем, иначе все (или текущий фильтр)
  if (statusFilter && statusFilter !== "all") {
    list = list.filter((o) => o.status === statusFilter);
  }
  if (ordersOnlyTodayPickup) {
    const today = todayStr();
    list = list.filter((o) => o.pickupDate === today);
  }
  if (q) {
    list = list.filter((o) => {
      const names = (o.items || []).map((i) => i.name).join(" ");
      const hay = `${o.number} ${o.customerName || ""} ${o.phone || ""} ${names} ${o.note || ""}`.toLowerCase();
      return hay.includes(q);
    });
  }
  list.sort((a, b) => (b.date || "").localeCompare(a.date || "") || (b.number || 0) - (a.number || 0));

  if (!list.length) {
    toast("Нет заказов для отчёта (проверьте фильтры)", true);
    return;
  }

  const rows = [
    [
      "№",
      "Заказчик",
      "Телефон",
      "Дата заказа",
      "Когда заберёт",
      "Товары",
      "Сумма (смн)",
      "Оплатил (смн)",
      "Долг (смн)",
      "Статус",
      "Примечание",
    ],
  ];
  let sumTotal = 0;
  let sumPaid = 0;
  let sumDebt = 0;
  for (const o of list) {
    const paid = Number(o.paid) || 0;
    const rem =
      o.status === "cancelled" || o.debtReleased
        ? 0
        : o.remainder != null
          ? Math.max(0, Number(o.remainder) || 0)
          : Math.max(0, (Number(o.total) || 0) - paid);
    const total = Number(o.total) || 0;
    if (o.status !== "cancelled") {
      sumTotal += total;
      sumPaid += paid;
      sumDebt += rem;
    }
    rows.push([
      o.number,
      o.customerName || "—",
      o.phone || "",
      (o.date || "").slice(0, 10).split("-").reverse().join("."),
      (o.pickupDate || "").split("-").reverse().join(".") || "—",
      itemsToText(o.items),
      total,
      paid,
      rem,
      orderStatusLabel(o.status),
      o.note || "",
    ]);
  }
  rows.push([
    "",
    "ИТОГО",
    "",
    "",
    "",
    "",
    Math.round(sumTotal * 100) / 100,
    Math.round(sumPaid * 100) / 100,
    Math.round(sumDebt * 100) / 100,
    "",
    "",
  ]);
  downloadExcel("zakazchiki", "Заказчики", rows);
}

function exportCustomersExcel() {
  const q = (document.getElementById("customerSearch")?.value || "").trim().toLowerCase();
  let list = (state.customers || []).slice();
  if (q) {
    list = list.filter(
      (c) =>
        (c.name || "").toLowerCase().includes(q) ||
        (c.phone || "").toLowerCase().includes(q)
    );
  }
  list.sort((a, b) => (a.name || "").localeCompare(b.name || "", "ru"));

  if (!list.length) {
    toast("Нет клиентов для отчёта", true);
    return;
  }

  const rows = [
    [
      "ФИО клиента",
      "Телефон",
      "Общая сумма (смн)",
      "Оплачено (смн)",
      "Остаток долга (смн)",
      "Покупок/заказов",
      "Примечание",
    ],
  ];
  let sumPurchase = 0;
  let sumPaid = 0;
  let sumDebt = 0;
  for (const c of list) {
    const fin = customerFinance(c);
    sumPurchase += fin.totalPurchase;
    sumPaid += fin.paid;
    sumDebt += fin.debt;
    rows.push([
      c.name || "—",
      c.phone || "",
      fin.totalPurchase,
      fin.paid,
      fin.debt,
      c.purchaseCount || 0,
      c.notes || "",
    ]);
  }
  rows.push([
    "ИТОГО",
    "",
    Math.round(sumPurchase * 100) / 100,
    Math.round(sumPaid * 100) / 100,
    Math.round(sumDebt * 100) / 100,
    "",
    "",
  ]);
  downloadExcel("dolgi_klientov", "Долги клиентов", rows);
}

function toast(msg, isError = false) {
  const el = document.getElementById("toast");
  el.textContent = msg;
  el.classList.toggle("error", isError);
  el.hidden = false;
  clearTimeout(toast._t);
  toast._t = setTimeout(() => (el.hidden = true), 2800);
}

function isOwner() {
  return currentUser?.role === "owner";
}

function productById(id) {
  return state.products.find((p) => p.id === id);
}

function customerById(id) {
  return state.customers.find((c) => c.id === id);
}

function supplierById(id) {
  return state.suppliers.find((s) => s.id === id);
}

function stockClass(stock) {
  const low = state.settings.lowStock ?? 5;
  if (stock <= 0) return "stock-out";
  if (stock <= low) return "stock-low";
  return "stock-ok";
}

function openModal(id) {
  document.getElementById(id).hidden = false;
}

function closeModal(id) {
  document.getElementById(id).hidden = true;
}

// ===================== Auth =====================
function fillLoginUsers() {
  const sel = document.getElementById("loginUser");
  if (!sel) return;
  sel.innerHTML = (state.users || [])
    .map(
      (u) =>
        `<option value="${escapeHtml(u.id)}">${escapeHtml(u.name)} (${u.role === "owner" ? "владелец" : "продавец"})</option>`
    )
    .join("");
}

function tryRestoreSession() {
  try {
    const id = sessionStorage.getItem(SESSION_KEY);
    if (!id) return false;
    const user = state.users.find((u) => u.id === id);
    if (!user) return false;
    loginAs(user);
    return true;
  } catch {
    return false;
  }
}

function loginAs(user) {
  currentUser = user;
  sessionStorage.setItem(SESSION_KEY, user.id);
  const loginScreen = document.getElementById("loginScreen");
  const appShell = document.getElementById("appShell");
  if (loginScreen) loginScreen.hidden = true;
  if (appShell) appShell.hidden = false;
  document.body.classList.toggle("role-seller", user.role === "seller");
  const roleLabel = user.role === "owner" ? "владелец" : "продавец";
  const badge = user.name + " · " + roleLabel;
  const userBadge = document.getElementById("userBadge");
  if (userBadge) userBadge.textContent = badge;
  setStoreNameDisplays(state.settings.storeName);
  const headerUser = document.getElementById("headerUserBadge");
  if (headerUser) headerUser.textContent = badge;
  applyRoleNav();
  showPage("dashboard");
}

function logout() {
  currentUser = null;
  sessionStorage.removeItem(SESSION_KEY);
  cart = [];
  saleLines = [];
  salesFormOpen = false;
  const app = document.getElementById("appShell");
  const login = document.getElementById("loginScreen");
  if (app) app.hidden = true;
  if (login) login.hidden = false;
  document.body.classList.remove("role-seller");
  const pass = document.getElementById("loginPass");
  if (pass) pass.value = "";
  fillLoginUsers();
  setStoreNameDisplays(state.settings.storeName);
}

function applyRoleNav() {
  document.querySelectorAll(".nav-btn").forEach((btn) => {
    const roles = (btn.dataset.roles || "owner,seller").split(",");
    btn.hidden = !roles.includes(currentUser.role);
  });
}

// ===================== Navigation =====================
function showPage(name) {
  if (!currentUser) return;

  const btn = document.querySelector(`.nav-btn[data-page="${name}"]`);
  if (btn?.hidden) {
    name = "dashboard";
  }

  // сброс формы закупки при уходе со страницы
  if (name !== "purchases" && purchaseFormOpen) {
    purchaseFormOpen = false;
    purchaseLines = [];
  }
  if (name !== "sales" && salesFormOpen) {
    salesFormOpen = false;
  }
  if (name !== "orders" && orderFormOpen) {
    orderFormOpen = false;
    orderLines = [];
  }

  document.querySelectorAll(".page").forEach((p) => p.classList.remove("active"));
  document.querySelectorAll(".nav-btn").forEach((b) => b.classList.remove("active"));
  const page = document.getElementById("page-" + name);
  if (page) page.classList.add("active");
  const activeBtn = document.querySelector(`.nav-btn[data-page="${name}"]`);
  if (activeBtn) activeBtn.classList.add("active");

  const renderers = {
    dashboard: renderDashboard,
    products: renderProducts,
    sales: renderSalesPage,
    orders: renderOrdersPage,
    purchases: renderPurchasesPage,
    suppliers: renderSuppliers,
    customers: renderCustomers,
    reports: renderReports,
    print: renderPrintPage,
    users: renderUsers,
    settings: renderSettings,
  };
  renderers[name]?.();
  updateProductsCartBar();
}

let salesFormOpen = false;

function renderSalesPage() {
  const home = document.getElementById("salesHomeView");
  const form = document.getElementById("salesFormView");
  if (salesFormOpen) {
    if (home) home.hidden = true;
    if (form) form.hidden = false;
    renderSaleForm();
  } else {
    if (home) home.hidden = false;
    if (form) form.hidden = true;
    renderSalesHistory();
  }
}

function openNewSaleForm() {
  salesFormOpen = true;
  saleLines = [emptySaleLine()];
  const dateEl = document.getElementById("saleFormDate");
  if (dateEl) dateEl.value = todayStr();
  const nameEl = document.getElementById("posCustomerName");
  if (nameEl) nameEl.value = "";
  const paid = document.getElementById("posPaidAmount");
  if (paid) paid.value = 0;
  hideClientNameDropdown();
  fillCustomerNameSuggestions();
  renderSalesPage();
  setTimeout(() => {
    document.querySelector(".sale-name-input")?.focus();
  }, 50);
}

function closeSaleForm() {
  salesFormOpen = false;
  renderSalesPage();
}

// ===================== Dashboard =====================
function salePaidAmount(s) {
  if (s.paid != null) return Number(s.paid) || 0;
  if (s.onCredit) return 0;
  return Number(s.total) || 0;
}

function saleRemainderAmount(s) {
  if (s.remainder != null) return Number(s.remainder) || 0;
  if (s.onCredit) return Number(s.total) || 0;
  return 0;
}

/** Финансы клиента: общая покупка (продажи + заказы), оплачено, долг */
function customerFinance(c) {
  const sales = state.sales.filter((s) => s.customerId === c.id && !s.voided);
  const orders = (state.orders || []).filter(
    (o) => o.customerId === c.id && o.status !== "cancelled"
  );
  const salesTotal = sales.reduce((a, s) => a + (Number(s.total) || 0), 0);
  const ordersTotal = orders.reduce((a, o) => a + (Number(o.total) || 0), 0);
  const totalPurchase = Math.round((salesTotal + ordersTotal) * 100) / 100;
  const debt = Math.max(0, Number(c.debt) || 0);
  // оплачено = сумма покупок/заказов − остаток долга
  const paid = Math.max(0, Math.round((totalPurchase - debt) * 100) / 100);
  return { totalPurchase, paid, debt, salesTotal, ordersTotal };
}

/** Компания бренда из закупки */
function purchaseCompanies(p) {
  if (p.company) return p.company;
  const set = new Set();
  for (const i of p.items || []) {
    const prod = productById(i.productId);
    if (prod) set.add(productCompany(prod));
    else if (i.company) set.add(i.company);
  }
  return set.size ? [...set].join(", ") : "—";
}

function renderDashboard() {
  const today = todayStr();
  const activeSales = state.sales.filter((s) => !s.voided);
  const todaySales = activeSales.filter((s) => saleDay(s.date) === today);

  // --- Сводка ---
  const revenueToday = todaySales.reduce((a, s) => a + (Number(s.total) || 0), 0);
  const totalSalesSum = activeSales.reduce((a, s) => a + (Number(s.total) || 0), 0);
  const paidToSuppliers = state.purchases.reduce((a, p) => a + (Number(p.total) || 0), 0);
  const cashFromSales = activeSales.reduce((a, s) => a + salePaidAmount(s), 0);
  const cashFromDebts = (state.debtPayments || []).reduce((a, p) => a + (Number(p.amount) || 0), 0);
  // предоплата по заказам (не отменённым) тоже в кассе
  const cashFromOrders = (state.orders || [])
    .filter((o) => o.status !== "cancelled")
    .reduce((a, o) => a + (Number(o.paid) || 0), 0);
  const cashBalance = Math.round((cashFromSales + cashFromDebts + cashFromOrders - paidToSuppliers) * 100) / 100;
  const totalBoxes = state.products.reduce((a, p) => a + (p.stock || 0), 0);
  const stockValue = state.products.reduce((a, p) => a + (p.stock || 0) * (p.price || 0), 0);
  const low = state.settings.lowStock ?? 5;
  const lowItems = state.products.filter((p) => p.stock <= low);

  const setText = (id, val) => {
    const el = document.getElementById(id);
    if (el) el.textContent = val;
  };
  setText("statTodayRevenue", money(revenueToday));
  setText("statTodaySales", String(todaySales.length));
  setText("statTotalSales", money(totalSalesSum));
  setText("statPaidSuppliers", money(paidToSuppliers));
  setText("statCashBalance", money(cashBalance));
  setText("statStockBoxes", totalBoxes + " кор.");
  setText("statStockValue", "на сумму " + money(stockValue));

  setStoreNameDisplays(state.settings.storeName);

  // --- Закупки / расходы (без привязки к поставщику) ---
  const supBody = document.querySelector("#dashSuppliersTable tbody");
  if (supBody) {
    const list = [...state.purchases].sort((a, b) => b.date.localeCompare(a.date));
    if (!list.length) {
      supBody.innerHTML =
        '<tr><td colspan="4" class="empty">Закупок пока нет. Оформите в разделе «Закупки».</td></tr>';
    } else {
      supBody.innerHTML = list
        .map((p) => {
          const firm = p.firmName || p.company || "—";
          const names = (p.items || []).map((i) => i.name).filter(Boolean).join(", ") || "—";
          const boxes = (p.items || []).reduce((s, i) => s + (Number(i.qty) || 0), 0);
          const dateStr = (p.date || "").slice(0, 10).split("-").reverse().join(".");
          return `
          <tr>
            <td><strong>${escapeHtml(firm)}</strong><div class="muted small">${escapeHtml(names.slice(0, 36))}</div></td>
            <td>${dateStr || "—"}</td>
            <td><strong>${boxes} кор.</strong></td>
            <td></td>
          </tr>`;
        })
        .join("");
    }
  }

  // --- Заказчики (ждут забора) ---
  const ordBody = document.querySelector("#dashOrdersTable tbody");
  if (ordBody) {
    const waiting = (state.orders || [])
      .filter((o) => o.status === "waiting")
      .sort((a, b) => (a.pickupDate || "").localeCompare(b.pickupDate || ""));
    if (!waiting.length) {
      ordBody.innerHTML =
        '<tr><td colspan="4" class="empty">Нет ожидающих заказов. Оформите в «Заказчики».</td></tr>';
    } else {
      ordBody.innerHTML = waiting
        .slice(0, 8)
        .map((o) => {
          const names = (o.items || []).map((i) => i.name).filter(Boolean).join(", ") || "—";
          const pickup = (o.pickupDate || "").split("-").reverse().join(".") || "—";
          const isToday = o.pickupDate === today;
          return `
          <tr>
            <td><strong>${escapeHtml(o.customerName || "—")}</strong>${o.phone ? `<div class="muted small">${escapeHtml(o.phone)}</div>` : ""}</td>
            <td class="${isToday ? "stock-low" : ""}"><strong>${pickup}</strong>${isToday ? " · сегодня" : ""}</td>
            <td class="muted small">${escapeHtml(names.slice(0, 40))}${names.length > 40 ? "…" : ""}</td>
            <td><strong>${money(o.total)}</strong></td>
          </tr>`;
        })
        .join("");
    }
  }

  // --- Долги клиентов ---
  const debtBody = document.querySelector("#dashDebtsTable tbody");
  if (debtBody) {
    const rows = state.customers
      .map((c) => ({ c, fin: customerFinance(c) }))
      .filter((r) => r.fin.totalPurchase > 0 || r.fin.debt > 0)
      .sort((a, b) => b.fin.debt - a.fin.debt);

    if (!rows.length) {
      debtBody.innerHTML =
        '<tr><td colspan="4" class="empty">Долгов нет. При неполной оплате на кассе долг появится здесь.</td></tr>';
    } else {
      debtBody.innerHTML = rows
        .map(({ c, fin }) => {
          const debtClass = fin.debt > 0 ? "stock-low" : "stock-ok";
          return `
          <tr>
            <td><strong>${escapeHtml(c.name)}</strong></td>
            <td>${money(fin.totalPurchase)}</td>
            <td>${money(fin.paid)}</td>
            <td class="${debtClass}"><strong>${money(fin.debt)}</strong></td>
          </tr>`;
        })
        .join("");
    }
  }

  // --- Последние продажи ---
  const recent = [...activeSales].sort((a, b) => b.date.localeCompare(a.date)).slice(0, 8);
  const recentEl = document.getElementById("recentSales");
  if (recentEl) {
    if (!recent.length) {
      recentEl.innerHTML = '<div class="empty">Продаж пока нет — откройте «Продажи»</div>';
    } else {
      recentEl.innerHTML = recent
        .map((s) => {
          const cust = s.customerId ? customerById(s.customerId) : null;
          const rem = saleRemainderAmount(s);
          return `
          <div class="list-item">
            <div>
              <div class="title">Чек #${s.number}${rem > 0 ? " · долг" : ""}</div>
              <div class="meta">${formatDate(s.date)}${cust ? " · " + escapeHtml(cust.name) : ""}</div>
            </div>
            <strong>${money(s.total)}</strong>
          </div>`;
        })
        .join("");
    }
  }

  // --- Мало на складе ---
  const lowEl = document.getElementById("lowStockList");
  if (lowEl) {
    if (!lowItems.length) {
      lowEl.innerHTML = '<div class="empty">Все товары в норме ✓</div>';
    } else {
      lowEl.innerHTML = lowItems
        .slice(0, 10)
        .map(
          (p) => `
        <div class="list-item">
          <div>
            <div class="title">${escapeHtml(p.name)}</div>
            <div class="meta">${escapeHtml(productCompany(p))} · ${weightLabel(p.boxWeight)}</div>
          </div>
          <span class="${stockClass(p.stock)}">${p.stock} кор.</span>
        </div>`
        )
        .join("");
    }
  }
}

// ===================== POS / Продажи =====================
function productCompany(p) {
  return (p?.company || p?.category || "—").trim() || "—";
}

function companiesList() {
  return [
    ...new Set(state.products.map((p) => productCompany(p)).filter((c) => c && c !== "—")),
  ].sort((a, b) => a.localeCompare(b, "ru"));
}

function fillCustomerNameSuggestions() {
  const list = document.getElementById("customerNameList");
  if (!list) return;
  list.innerHTML = state.customers
    .slice()
    .sort((a, b) => a.name.localeCompare(b.name, "ru"))
    .map((c) => `<option value="${escapeHtml(c.name)}">`)
    .join("");
}

function getCustomerNameInput() {
  return (document.getElementById("posCustomerName")?.value || "").trim();
}

function searchCustomersByName(query) {
  const q = (query || "").trim().toLowerCase();
  if (!q) return [];
  return state.customers
    .filter((c) => (c.name || "").toLowerCase().includes(q))
    .sort((a, b) => {
      const an = a.name.toLowerCase();
      const bn = b.name.toLowerCase();
      const aS = an.startsWith(q) ? 0 : 1;
      const bS = bn.startsWith(q) ? 0 : 1;
      if (aS !== bS) return aS - bS;
      return an.localeCompare(bn, "ru");
    })
    .slice(0, 10);
}

function showClientNameDropdown(query) {
  const drop = document.getElementById("clientNameDropdown");
  if (!drop) return;
  const list = searchCustomersByName(query);
  if (!list.length) {
    drop.hidden = true;
    drop.innerHTML = "";
    return;
  }
  drop.innerHTML = list
    .map((c) => {
      const debt = Number(c.debt) || 0;
      return `
      <button type="button" class="smart-search-item" data-pick-client-id="${c.id}">
        <span class="smart-search-name">${escapeHtml(c.name)}</span>
        <span class="smart-search-meta">${debt > 0 ? "долг " + money(debt) : "без долга"}</span>
      </button>`;
    })
    .join("");
  drop.hidden = false;
}

function hideClientNameDropdown() {
  const drop = document.getElementById("clientNameDropdown");
  if (drop) {
    drop.hidden = true;
    drop.innerHTML = "";
  }
}

/**
 * Найти клиента по имени или создать нового.
 * Возвращает { id, name, isNew }
 */
function resolveOrCreateCustomer(nameRaw, phoneRaw = "") {
  const name = (nameRaw || "").trim().replace(/\s+/g, " ");
  if (!name) return null;
  const phone = (phoneRaw || "").trim();
  const found = state.customers.find(
    (c) => (c.name || "").trim().toLowerCase() === name.toLowerCase()
  );
  if (found) {
    if (phone && !(found.phone || "").trim()) found.phone = phone;
    return { id: found.id, name: found.name, isNew: false };
  }
  const customer = {
    id: "c" + state.nextCustomerId++,
    name,
    phone: phone || "",
    notes: "",
    debt: 0,
    purchaseCount: 0,
  };
  state.customers.push(customer);
  return { id: customer.id, name: customer.name, isNew: true };
}

/** Снять с клиента долг, который был добавлен из заказа */
function releaseOrderDebt(order) {
  if (!order || !order.debtLinked || order.debtReleased) return;
  const rem = Math.max(0, Number(order.remainder) || 0);
  if (rem > 0 && order.customerId) {
    const c = customerById(order.customerId);
    if (c) {
      c.debt = Math.max(0, Math.round(((Number(c.debt) || 0) - rem) * 100) / 100);
    }
  }
  order.debtReleased = true;
}

function weightOptionsHtml(selected) {
  const sel = Math.min(30, Math.max(1, Math.round(Number(selected) || 5)));
  let html = "";
  for (let i = 1; i <= 30; i++) {
    html += `<option value="${i}" ${i === sel ? "selected" : ""}>${i} кг</option>`;
  }
  return html;
}

/**
 * Итого по товару = коробки × вес одной коробки (кг) × цена за 1 кг
 * Пример: 3 × 6 × 25 = 450
 */
function calcLineTotal(boxes, boxWeightKg, pricePerKg) {
  const b = Math.max(0, Number(boxes) || 0);
  const w = Math.max(0, Number(boxWeightKg) || 0);
  const p = Math.max(0, Number(pricePerKg) || 0);
  return Math.round(b * w * p * 100) / 100;
}

/** Цена 1 коробки = вес × цена за кг */
function calcBoxPrice(boxWeightKg, pricePerKg) {
  const w = Math.max(0, Number(boxWeightKg) || 0);
  const p = Math.max(0, Number(pricePerKg) || 0);
  return Math.round(w * p * 100) / 100;
}

/** Из цены за коробку (в каталоге) → цена за 1 кг */
function pricePerKgFromProduct(p) {
  const w = Number(p?.boxWeight) || 0;
  const boxPrice = Number(p?.price) || 0;
  if (w > 0) return Math.round((boxPrice / w) * 100) / 100;
  return boxPrice;
}

function renderSaleForm() {
  fillCustomerNameSuggestions();
  if (!saleLines.length) addSaleLineRow(false);
  renderSaleLines();
  updateSaleTotals();
}

function emptySaleLine() {
  return {
    rowId: uid(),
    name: "",
    boxes: 1,
    boxWeight: 5,
    price: 0,
  };
}

function addSaleLineRow(render = true) {
  syncSaleLinesFromDom();
  saleLines.push(emptySaleLine());
  if (render) {
    renderSaleLines();
    updateSaleTotals();
    setTimeout(() => {
      const last = saleLines[saleLines.length - 1];
      document.querySelector(`.sale-name-input[data-row="${last.rowId}"]`)?.focus();
    }, 30);
  }
}

function removeSaleLine(rowId) {
  syncSaleLinesFromDom();
  saleLines = saleLines.filter((l) => l.rowId !== rowId);
  if (!saleLines.length) saleLines.push(emptySaleLine());
  renderSaleLines();
  updateSaleTotals();
}

function getSaleLine(rowId) {
  return saleLines.find((l) => l.rowId === rowId);
}

/** Свободный ввод — без каталога и без productId */
function renderSaleLines() {
  const tbody = document.getElementById("saleLinesBody");
  if (!tbody) return;

  tbody.innerHTML = saleLines
    .map((line, index) => {
      const boxes = Math.max(0, parseInt(line.boxes, 10) || 0);
      const weight = Math.max(0, Number(line.boxWeight) || 0);
      const priceKg = Math.max(0, parseFloat(line.price) || 0);
      const lineSum = calcLineTotal(boxes, weight, priceKg);
      const filled = !!(line.name && String(line.name).trim());

      return `
      <tr data-sale-row="${line.rowId}" class="${filled ? "sale-row-filled" : "sale-row-empty"}">
        <td>
          <input
            type="text"
            class="sale-name-input"
            data-row="${line.rowId}"
            placeholder="Что продали? (напр. Coffee Like)"
            value="${escapeHtml(line.name || "")}"
            autocomplete="off"
          />
          <div class="muted small">Строка ${index + 1}</div>
        </td>
        <td>
          <input type="number" class="sale-boxes" data-row="${line.rowId}" min="1" step="1" value="${boxes || 1}" />
        </td>
        <td>
          <select class="sale-weight" data-row="${line.rowId}">
            ${weightOptionsHtml(line.boxWeight)}
          </select>
        </td>
        <td>
          <input type="number" class="sale-price" data-row="${line.rowId}" min="0" step="0.01" value="${priceKg}" title="Цена за 1 кг" />
        </td>
        <td>
          <strong class="sale-line-sum" data-sum="${line.rowId}">${money(lineSum)}</strong>
          <div class="muted small" data-box-price="${line.rowId}">${boxes} × ${weight} × ${priceKg} = ${lineSum}</div>
        </td>
        <td class="actions">
          <button type="button" class="btn btn-danger btn-sm" data-remove-line="${line.rowId}" title="Удалить строку">✕</button>
        </td>
      </tr>`;
    })
    .join("");
}

function calcSaleTotals() {
  syncSaleLinesFromDom();

  let productCount = 0;
  let boxes = 0;
  let total = 0;
  for (const line of saleLines) {
    const name = (line.name || "").trim();
    if (!name) continue;
    const b = Math.max(0, parseInt(line.boxes, 10) || 0);
    const w = Math.max(0, Number(line.boxWeight) || 0);
    const priceKg = Math.max(0, parseFloat(line.price) || 0);
    if (b > 0) productCount += 1;
    boxes += b;
    total += calcLineTotal(b, w, priceKg);
  }
  total = Math.round(total * 100) / 100;
  const received = getPaidAmount();
  const change = Math.max(0, Math.round((received - total) * 100) / 100);
  const debt = Math.max(0, Math.round((total - received) * 100) / 100);
  const appliedPaid = Math.min(received, total);
  return { productCount, boxes, total, received, change, debt, appliedPaid };
}

function updateSaleTotals() {
  const t = calcSaleTotals();

  const set = (id, val) => {
    const el = document.getElementById(id);
    if (el) el.textContent = val;
  };

  // главный итог — в двух местах (крупно + в сетке)
  set("cartTotalProducts", String(t.productCount));
  set("cartTotalQty", t.boxes + " кор.");
  set("cartTotal", money(t.total));
  set("cartTotalCopy", money(t.total));
  set("cartChange", money(t.change));
  set("cartRemainder", money(t.debt));

  const panel = document.getElementById("itogoPanel");
  if (panel) {
    panel.classList.toggle("itogo-has-items", t.productCount > 0);
    panel.classList.toggle("itogo-has-debt", t.debt > 0);
  }

  const changeEl = document.getElementById("cartChange");
  const remEl = document.getElementById("cartRemainder");
  if (changeEl) {
    changeEl.classList.toggle("remainder-ok", true);
    changeEl.classList.toggle("remainder-debt", false);
  }
  if (remEl) {
    remEl.classList.toggle("remainder-debt", t.debt > 0);
    remEl.classList.toggle("remainder-ok", t.debt <= 0);
  }

  const hint = document.getElementById("cartClientHint");
  if (hint) {
    if (t.debt > 0) {
      hint.textContent =
        "Остаток долга " + money(t.debt) + " — введите «Имя клиента», иначе продажу не оформить.";
      hint.classList.add("hint-warn");
    } else if (t.change > 0) {
      hint.textContent = `Сдача клиенту: ${money(t.change)}. Имя по желанию.`;
      hint.classList.remove("hint-warn");
    } else if (t.total > 0) {
      hint.textContent = "Оплата полная. Можно оформить продажу.";
      hint.classList.remove("hint-warn");
    } else {
      hint.textContent = "Добавьте товары — сумма заказа появится здесь автоматически.";
      hint.classList.remove("hint-warn");
    }
  }

  // суммы строк: коробки × вес × цена/кг
  for (const line of saleLines) {
    const el = document.querySelector(`[data-sum="${line.rowId}"]`);
    const formulaEl = document.querySelector(`[data-box-price="${line.rowId}"]`);
    const b = Number(line.boxes) || 0;
    const w = Number(line.boxWeight) || 0;
    const p = Number(line.price) || 0;
    const s = calcLineTotal(b, w, p);
    if (el) el.textContent = money(s);
    if (formulaEl) formulaEl.textContent = `${b} × ${w} × ${p} = ${s}`;
  }
}

function getPaidAmount() {
  const el = document.getElementById("posPaidAmount");
  return Math.max(0, parseFloat(el?.value) || 0);
}

function cartSubtotal() {
  return calcSaleTotals().total;
}

function cartTotalQty() {
  return calcSaleTotals().boxes;
}

/** Совместимость: больше не используется (продажи без каталога) */
function addToCart() {
  return false;
}

function clearCart() {
  saleLines = [];
  cart = [];
  const paid = document.getElementById("posPaidAmount");
  if (paid) paid.value = 0;
  const nameEl = document.getElementById("posCustomerName");
  if (nameEl) nameEl.value = "";
  hideClientNameDropdown();
  if (salesFormOpen) {
    addSaleLineRow(true);
  }
  updateSaleTotals();
}

function renderCart() {
  // совместимость: итоги новой формы
  updateSaleTotals();
}

let checkoutBusy = false;
let lastCheckoutSaleId = null;

/**
 * Оформить продажу — свободный ввод, без каталога и склада
 */
function checkout() {
  if (checkoutBusy) return;
  const btn = document.getElementById("btnCheckout");

  syncSaleLinesFromDom();

  const filled = saleLines.filter(
    (l) => (l.name || "").trim() && (parseInt(l.boxes, 10) || 0) > 0
  );
  if (!filled.length) {
    toast("Впишите хотя бы один товар (название и коробки)", true);
    return;
  }

  const snapshot = [];
  for (const line of filled) {
    const name = (line.name || "").trim();
    const qty = Math.max(0, parseInt(line.boxes, 10) || 0);
    const pricePerKg = Math.max(0, parseFloat(line.price) || 0);
    const boxWeight = Math.min(30, Math.max(1, parseInt(line.boxWeight, 10) || 5));
    if (!name) {
      toast("Укажите название товара", true);
      return;
    }
    if (qty <= 0) {
      toast(`Укажите коробки для «${name}»`, true);
      return;
    }
    if (pricePerKg < 0) {
      toast("Цена за 1 кг не может быть отрицательной", true);
      return;
    }
    const lineTotal = calcLineTotal(qty, boxWeight, pricePerKg);
    const pricePerBox = calcBoxPrice(boxWeight, pricePerKg);
    snapshot.push({ name, qty, pricePerKg, boxWeight, lineTotal, pricePerBox });
  }

  let total = snapshot.reduce((a, s) => a + s.lineTotal, 0);
  total = Math.round(total * 100) / 100;

  let received = getPaidAmount();
  if (received < 0) received = 0;
  received = Math.round(received * 100) / 100;
  const change = Math.max(0, Math.round((received - total) * 100) / 100);
  const remainder = Math.max(0, Math.round((total - received) * 100) / 100);
  const paid = Math.min(received, total);
  const customerNameRaw = getCustomerNameInput();

  if (remainder > 0 && !customerNameRaw) {
    toast("Клиент оплатил не полностью — введите «Имя клиента»", true);
    document.getElementById("posCustomerName")?.focus();
    return;
  }

  checkoutBusy = true;
  if (btn) {
    btn.disabled = true;
    btn.textContent = "Оформление…";
  }

  try {
    // только то, что вписали вручную — без productId и без склада
    const items = snapshot.map(({ name, qty, pricePerKg, boxWeight, lineTotal, pricePerBox }) => ({
      productId: null,
      name,
      sku: "",
      company: "",
      boxWeight,
      pricePerKg,
      price: pricePerBox,
      cost: 0,
      qty,
      lineTotal,
    }));

    const profit = Math.round(total * 100) / 100;
    const boxes = items.reduce((a, i) => a + i.qty, 0);

    const dateInput = document.getElementById("saleFormDate")?.value || todayStr();
    const now = new Date();
    const [yy, mm, dd] = dateInput.split("-").map(Number);
    const saleDate = new Date(
      yy || now.getFullYear(),
      (mm || 1) - 1,
      dd || now.getDate(),
      now.getHours(),
      now.getMinutes(),
      now.getSeconds()
    );

    // клиент: найти или создать по имени
    let customerId = null;
    let customerName = "";
    let newDebt = 0;
    if (customerNameRaw) {
      const resolved = resolveOrCreateCustomer(customerNameRaw);
      if (resolved) {
        customerId = resolved.id;
        customerName = resolved.name;
        const c = customerById(customerId);
        if (c) {
          if (remainder > 0) {
            c.debt = Math.round(((Number(c.debt) || 0) + remainder) * 100) / 100;
            newDebt = c.debt;
          }
          c.purchaseCount = (c.purchaseCount || 0) + 1;
        }
      }
    }

    const sale = {
      id: uid(),
      number: state.nextSaleId++,
      date: saleDate.toISOString(),
      items,
      subtotal: total,
      discount: 0,
      total,
      paid,
      received,
      change,
      remainder,
      profit,
      customerId: customerId || null,
      customerName: customerName || customerNameRaw || "",
      onCredit: remainder > 0,
      sellerId: currentUser.id,
      sellerName: currentUser.name,
    };
    state.sales.push(sale);
    lastCheckoutSaleId = sale.id;

    saveState();
    saleLines = [];
    clearCart();
    salesFormOpen = false;
    renderSalesPage();

    showCheckoutSuccess({
      sale,
      boxes,
      total,
      paid: received,
      remainder,
      change,
      customerName: customerName || customerNameRaw,
      newDebt,
    });
    toast(`Чек #${sale.number} · ${money(total)}${change > 0 ? " · сдача " + money(change) : ""}${remainder > 0 ? " · долг " + money(remainder) : ""}`);
  } catch (err) {
    console.error(err);
    toast("Ошибка оформления. Попробуйте ещё раз.", true);
  } finally {
    checkoutBusy = false;
    if (btn) {
      btn.disabled = false;
      btn.textContent = "Оформить продажу";
    }
  }
}

function syncSaleLinesFromDom() {
  for (const line of saleLines) {
    const nameInp = document.querySelector(`.sale-name-input[data-row="${line.rowId}"]`);
    const boxes = document.querySelector(`.sale-boxes[data-row="${line.rowId}"]`);
    const weight = document.querySelector(`.sale-weight[data-row="${line.rowId}"]`);
    const price = document.querySelector(`.sale-price[data-row="${line.rowId}"]`);
    if (nameInp) line.name = nameInp.value.trim();
    if (boxes) {
      const b = parseInt(boxes.value, 10);
      line.boxes = Number.isFinite(b) && b > 0 ? b : 1;
    }
    if (weight) line.boxWeight = Math.min(30, Math.max(1, parseInt(weight.value, 10) || 5));
    if (price) {
      const pr = parseFloat(price.value);
      line.price = Number.isFinite(pr) && pr >= 0 ? pr : 0;
    }
  }
}

function hideSmartDropdowns() {
  /* продажи без каталога — подсказки товаров не используются */
}

function showCheckoutSuccess({ sale, boxes, total, paid, remainder, change = 0, customerName, newDebt }) {
  const body = document.getElementById("checkoutSuccessBody");
  if (!body) return;
  const ch = change != null ? change : sale.change || 0;
  const productCount = (sale.items || []).length;

  const lines = (sale.items || [])
    .map(
      (i) =>
        `<div class="sale-line"><span>${escapeHtml(i.company || "")} · ${escapeHtml(i.name)} × ${i.qty} кор.${i.boxWeight ? " × " + i.boxWeight + " кг" : ""}${i.pricePerKg != null ? " × " + i.pricePerKg + " смн/кг" : ""}</span><span>${money(i.lineTotal != null ? i.lineTotal : calcLineTotal(i.qty, i.boxWeight, i.pricePerKg != null ? i.pricePerKg : i.price))}</span></div>`
    )
    .join("");

  body.innerHTML = `
    <div class="checkout-success-meta">
      <div><span class="muted">Чек</span> <strong>#${sale.number}</strong></div>
      <div><span class="muted">Дата</span> ${formatDate(sale.date)}</div>
      ${customerName ? `<div><span class="muted">Клиент</span> ${escapeHtml(customerName)}</div>` : ""}
      <div><span class="muted">Продавец</span> ${escapeHtml(sale.sellerName || "")}</div>
    </div>
    <div class="sale-lines">${lines}</div>
    <div class="checkout-success-totals">
      <div class="sum-row"><span>Товаров / коробок</span><strong>${productCount} / ${boxes}</strong></div>
      <div class="sum-row"><span>Сумма заказа</span><strong>${money(total)}</strong></div>
      <div class="sum-row"><span>Получено от клиента</span><strong>${money(paid)}</strong></div>
      <div class="sum-row"><span>Сдача</span><strong class="remainder-ok">${money(ch)}</strong></div>
      <div class="sum-row"><span>Остаток долга</span><strong class="${remainder > 0 ? "remainder-debt" : "remainder-ok"}">${money(remainder)}</strong></div>
      ${
        remainder > 0
          ? `<p class="void-note" style="margin-top:10px">Долг ${money(remainder)} → «Долги клиентов»${customerName ? " («" + escapeHtml(customerName) + "»)" : ""}. Итого долг: ${money(newDebt)}.</p>`
          : `<p class="muted small" style="margin-top:10px">Выручка и чеки за сегодня обновлены автоматически.</p>`
      }
    </div>
    <ul class="checkout-checklist">
      <li>✓ Чек создан</li>
      <li>✓ Выручка за сегодня +${money(total)}</li>
      <li>✓ Чеков за сегодня +1</li>
      <li>${remainder > 0 ? "✓ Долг в «Долги клиентов»" : ch > 0 ? "✓ Сдача " + money(ch) : "✓ Оплата полная"}</li>
    </ul>
  `;
  openModal("checkoutSuccessModal");
}

// ===================== Products =====================
function showCompaniesView() {
  selectedCompany = null;
  const v1 = document.getElementById("productsCompaniesView");
  const v2 = document.getElementById("productsCompanyView");
  if (v1) v1.hidden = false;
  if (v2) v2.hidden = true;
  renderCompanyCards();
}

function showCompanyProducts(company) {
  selectedCompany = company;
  const v1 = document.getElementById("productsCompaniesView");
  const v2 = document.getElementById("productsCompanyView");
  if (v1) v1.hidden = true;
  if (v2) v2.hidden = false;
  const theme = getBrandTheme(company);
  const title = document.getElementById("companyViewTitle");
  const sub = document.getElementById("companyViewSub");
  if (title) title.textContent = company;
  if (sub) {
    const n = state.products.filter((p) => productCompany(p) === company).length;
    sub.textContent = `${n} товар(ов) · цена в сомони (смн) · вес коробки`;
  }
  renderProductList();
}

function renderCompanyCards() {
  const grid = document.getElementById("companiesGrid");
  if (!grid) return;

  const q = (document.getElementById("companySearch")?.value || "").trim().toLowerCase();
  const map = new Map();

  // known brands always shown (even if empty) for nice first run
  for (const b of Object.values(BRAND_THEMES)) {
    map.set(b.name, { name: b.name, count: 0, boxes: 0, value: 0 });
  }

  for (const p of state.products) {
    const c = productCompany(p);
    if (!map.has(c)) map.set(c, { name: c, count: 0, boxes: 0, value: 0 });
    const row = map.get(c);
    row.count += 1;
    row.boxes += p.stock || 0;
    row.value += (p.price || 0) * (p.stock || 0);
  }

  let list = [...map.values()].sort((a, b) => a.name.localeCompare(b.name, "ru"));
  if (q) list = list.filter((c) => c.name.toLowerCase().includes(q));

  if (!list.length) {
    grid.innerHTML =
      '<div class="empty" style="grid-column:1/-1">Компаний нет. Добавьте товар или загрузите демо-данные.</div>';
    return;
  }

  grid.innerHTML = list
    .map((c) => {
      const theme = getBrandTheme(c.name);
      const style = `background:${theme.bg};color:${theme.text};border-color:${theme.border}`;
      return `
      <button type="button" class="company-card" data-open-company="${escapeHtml(c.name)}" style="${style}">
        <div class="company-card-top">
          ${brandLogoHtml(theme, 64)}
          <div class="company-card-titles">
            <div class="company-card-name" style="color:${theme.text}">${escapeHtml(c.name)}</div>
            <div class="company-card-sub" style="color:${theme.sub}">${c.count} товар(ов)</div>
          </div>
        </div>
        <div class="company-card-stats" style="color:${theme.sub}">
          <span>На складе: <strong style="color:${theme.text}">${c.boxes} кор.</strong></span>
          <span>Сумма: <strong style="color:${theme.text}">${money(c.value)}</strong></span>
        </div>
        <div class="company-card-cta" style="color:${theme.text}">Открыть каталог →</div>
      </button>`;
    })
    .join("");
}

function renderProducts() {
  if (selectedCompany) showCompanyProducts(selectedCompany);
  else showCompaniesView();

  const cos = companiesList();
  // ensure known brands in datalist
  for (const b of Object.values(BRAND_THEMES)) {
    if (!cos.includes(b.name)) cos.push(b.name);
  }
  cos.sort((a, b) => a.localeCompare(b, "ru"));
  const cl = document.getElementById("companyList");
  if (cl) cl.innerHTML = cos.map((c) => `<option value="${escapeHtml(c)}">`).join("");
}

function renderProductList(query) {
  const company = selectedCompany;
  const q = (query ?? document.getElementById("productSearch")?.value ?? "").trim().toLowerCase();
  let list = state.products.filter((p) => productCompany(p) === company);
  if (q) {
    list = list.filter(
      (p) => p.name.toLowerCase().includes(q) || (p.sku || "").toLowerCase().includes(q)
    );
  }
  list.sort((a, b) => a.name.localeCompare(b.name, "ru"));

  const tbody = document.querySelector("#productsTable tbody");
  if (!tbody) return;

  if (!list.length) {
    tbody.innerHTML =
      '<tr><td colspan="6" class="empty">У этой компании пока нет товаров. Нажмите «+ Добавить товар».</td></tr>';
    return;
  }

  tbody.innerHTML = list
    .map((p) => {
      const checked = selectedProductIds.has(p.id) ? "checked" : "";
      const out = p.stock <= 0;
      return `
    <tr class="${out ? "row-voided" : ""}">
      <td class="owner-only"><input type="checkbox" class="prod-check" data-id="${p.id}" ${checked} /></td>
      <td>
        <strong>${escapeHtml(p.name)}</strong>
        <div class="muted small"><code>${escapeHtml(p.sku)}</code></div>
      </td>
      <td class="${stockClass(p.stock)}"><strong>${p.stock}</strong> кор.</td>
      <td>${weightLabel(p.boxWeight)}</td>
      <td><strong>${money(p.price)}</strong></td>
      <td class="actions product-actions">
        <button class="btn btn-ghost btn-sm" data-edit-prod="${p.id}" type="button">Изменить товар</button>
        <button class="btn btn-danger btn-sm" data-del-prod="${p.id}" type="button">Удалить товар</button>
      </td>
    </tr>`;
    })
    .join("");
}

function updateProductsCartBar() {
  // раздел «Товары» не связан с продажами
}

function openProductModal(product = null, presetCompany = null) {
  const setVal = (id, v) => {
    const el = document.getElementById(id);
    if (el) el.value = v;
  };
  const title = document.getElementById("productModalTitle");
  if (title) title.textContent = product ? "Изменить товар" : "Добавить товар";
  setVal("productId", product ? product.id : "");
  setVal("productSku", product ? product.sku : "");
  setVal("productCompany", product ? productCompany(product) : presetCompany || selectedCompany || "");
  setVal("productName", product ? product.name : "");
  setVal("productBoxWeight", product ? product.boxWeight || 5 : 5);
  setVal("productCost", product ? product.cost || 0 : 0);
  setVal("productPrice", product ? product.price : 0);
  setVal("productStock", product ? product.stock : 0);
  const costLabel = document.getElementById("productCost")?.closest("label");
  if (costLabel) costLabel.style.display = isOwner() ? "" : "none";
  // datalist компаний
  const cl = document.getElementById("companyList");
  if (cl) {
    const cos = companiesList();
    for (const b of Object.values(BRAND_THEMES)) {
      if (!cos.includes(b.name)) cos.push(b.name);
    }
    cl.innerHTML = cos.map((c) => `<option value="${escapeHtml(c)}">`).join("");
  }
  openModal("productModal");
  document.getElementById("productName")?.focus();
}

function saveProduct(e) {
  e.preventDefault();
  const id = document.getElementById("productId")?.value || "";
  const sku = (document.getElementById("productSku")?.value || "").trim();
  const company = (document.getElementById("productCompany")?.value || "").trim();
  const name = (document.getElementById("productName")?.value || "").trim();
  const boxWeight = parseFloat(document.getElementById("productBoxWeight")?.value) || 5;
  const cost = isOwner()
    ? parseFloat(document.getElementById("productCost")?.value) || 0
    : productById(id)?.cost || 0;
  const price = parseFloat(document.getElementById("productPrice")?.value) || 0;
  const stock = parseInt(document.getElementById("productStock")?.value, 10);
  const stockVal = Number.isFinite(stock) && stock >= 0 ? stock : 0;

  if (!sku || !name || !company) {
    toast("Заполните артикул, компанию и название", true);
    return;
  }
  if (boxWeight <= 0) {
    toast("Укажите вес коробки (кг)", true);
    return;
  }
  if (price < 0) {
    toast("Цена не может быть отрицательной", true);
    return;
  }

  const dup = state.products.find(
    (p) => p.sku.toLowerCase() === sku.toLowerCase() && p.id !== id
  );
  if (dup) {
    toast("Такой артикул уже есть", true);
    return;
  }

  if (id) {
    const p = productById(id);
    if (p) {
      Object.assign(p, {
        sku,
        company,
        name,
        boxWeight,
        cost,
        price,
        stock: stockVal,
      });
    }
  } else {
    state.products.push({
      id: "p" + state.nextProductId++,
      sku,
      company,
      name,
      boxWeight,
      cost,
      price,
      stock: stockVal,
    });
  }

  // автосохранение в localStorage (база программы)
  saveState();
  closeModal("productModal");
  if (selectedCompany) showCompanyProducts(company);
  else showCompaniesView();
  toast(id ? "Изменения сохранены в базе" : "Товар добавлен и сохранён");
}

function deleteProduct(id) {
  const p = productById(id);
  if (!p) return;
  if (
    !confirm(
      `Удалить товар «${p.name}» полностью из системы?\n\nКомпания: ${productCompany(p)}\nОстаток: ${p.stock} кор.\n\nЭто действие нельзя отменить.`
    )
  ) {
    return;
  }
  state.products = state.products.filter((x) => x.id !== id);
  cart = cart.filter((c) => c.productId !== id);
  selectedProductIds.delete(id);
  saveState();
  if (selectedCompany) showCompanyProducts(selectedCompany);
  else showCompaniesView();
  toast("Товар удалён из базы");
}

/** Тестовые товары для каждой компании (при пустом каталоге) */
function getDemoProducts() {
  return [
    { sku: "R-001", company: "Roshen", name: "Coffee Like", boxWeight: 5, cost: 320, price: 420, stock: 48 },
    { sku: "R-002", company: "Roshen", name: "Молочная Капля", boxWeight: 5, cost: 300, price: 390, stock: 40 },
    { sku: "R-003", company: "Roshen", name: "Chupa Chups", boxWeight: 6, cost: 410, price: 520, stock: 30 },
    { sku: "R-004", company: "Roshen", name: "Красный мак", boxWeight: 5, cost: 280, price: 360, stock: 36 },
    { sku: "K-001", company: "Konti", name: "Bonjour", boxWeight: 5, cost: 310, price: 400, stock: 40 },
    { sku: "K-002", company: "Konti", name: "Timi", boxWeight: 6, cost: 220, price: 290, stock: 50 },
    { sku: "K-003", company: "Konti", name: "Супер-Контик", boxWeight: 5, cost: 240, price: 310, stock: 44 },
    { sku: "A-001", company: "Amiri", name: "Amiri Milk", boxWeight: 5, cost: 260, price: 340, stock: 32 },
    { sku: "A-002", company: "Amiri", name: "Amiri Nuts", boxWeight: 6, cost: 300, price: 390, stock: 28 },
    { sku: "A-003", company: "Amiri", name: "Amiri Caramel", boxWeight: 5, cost: 250, price: 330, stock: 26 },
    { sku: "S-001", company: "Shirin", name: "Shirin Classic", boxWeight: 5, cost: 200, price: 270, stock: 45 },
    { sku: "S-002", company: "Shirin", name: "Shirin Gold", boxWeight: 5, cost: 230, price: 300, stock: 38 },
    { sku: "S-003", company: "Shirin", name: "Shirin Mix", boxWeight: 6, cost: 210, price: 280, stock: 42 },
  ];
}

/** При первом запуске — заполнить каталог, чтобы список не был пустым */
function ensureSeedProducts() {
  if (state.products.length > 0) return false;
  for (const d of getDemoProducts()) {
    state.products.push({ id: "p" + state.nextProductId++, ...d });
  }
  if (!state.customers.some((c) => c.name === "Каримов Али")) {
    state.customers.push({
      id: "c" + state.nextCustomerId++,
      name: "Каримов Али",
      phone: "+992 90 555-44-33",
      notes: "Постоянный оптовик",
      debt: 0,
      purchaseCount: 0,
    });
  }
  if (!state.suppliers.some((s) => s.name === "ООО Сладкий опт")) {
    state.suppliers.push({
      id: "s" + state.nextSupplierId++,
      name: "ООО Сладкий опт",
      phone: "+992 90 111-22-33",
      contact: "Иван",
      notes: "Roshen, Konti, Amiri, Shirin",
    });
  }
  state.settings.currency = CURRENCY;
  saveState();
  return true;
}

// ===================== Sales history =====================
function renderSalesHistory() {
  try {
    renderSales();
  } catch (err) {
    console.error("renderSales", err);
  }
}

function getFilteredSales() {
  const from = document.getElementById("salesDateFrom")?.value || "";
  const to = document.getElementById("salesDateTo")?.value || "";
  const q = (document.getElementById("salesSearch")?.value || "").trim().toLowerCase();
  const type = document.getElementById("salesTypeFilter")?.value || "all";

  let list = (state.sales || []).slice().sort((a, b) => (b.date || "").localeCompare(a.date || ""));

  if (from) list = list.filter((s) => saleDay(s.date) >= from);
  if (to) list = list.filter((s) => saleDay(s.date) <= to);

  if (type === "cash") list = list.filter((s) => !s.voided && !(s.remainder > 0 || s.onCredit));
  else if (type === "credit") list = list.filter((s) => !s.voided && (s.remainder > 0 || s.onCredit));
  else if (type === "voided") list = list.filter((s) => s.voided);
  if (type === "all") list = list.filter((s) => !s.voided);

  if (q) {
    list = list.filter((s) => {
      const cust = s.customerId ? customerById(s.customerId) : null;
      const hay = [
        String(s.number),
        s.sellerName || "",
        s.customerName || "",
        cust?.name || "",
        cust?.phone || "",
        ...(s.items || []).map((i) => i.name + " " + (i.sku || "")),
      ]
        .join(" ")
        .toLowerCase();
      return hay.includes(q);
    });
  }

  return list;
}

function renderSales() {
  const list = getFilteredSales();
  const active = list.filter((s) => !s.voided);
  const revenue = active.reduce((a, s) => a + (Number(s.total) || 0), 0);
  const profit = active.reduce((a, s) => a + (Number(s.profit) || 0), 0);
  const credit = active.reduce((a, s) => {
    const rem = s.remainder != null ? s.remainder : s.onCredit ? s.total : 0;
    return a + (Number(rem) || 0);
  }, 0);
  const count = active.length;
  const avg = count ? revenue / count : 0;

  const set = (id, val) => {
    const el = document.getElementById(id);
    if (el) el.textContent = val;
  };
  set("salesStatRevenue", money(revenue));
  set("salesStatCount", String(count));
  set("salesStatAvg", money(avg));
  set("salesStatCredit", money(credit));
  set("salesStatProfit", money(profit));

  const tbody = document.querySelector("#salesTable tbody");
  if (!tbody) return;
  if (!list.length) {
    tbody.innerHTML =
      '<tr><td colspan="10" class="empty">Продаж нет — нажмите «+ Новая продажа» или измените фильтр</td></tr>';
    return;
  }

  tbody.innerHTML = list
    .map((s) => {
      const names = (s.items || [])
        .map((i) => `${i.company ? i.company + ": " : ""}${i.name || "?"} ×${i.qty || 0}`)
        .join(", ");
      const cust = s.customerId ? customerById(s.customerId) : null;
      const clientLabel = cust?.name || s.customerName || "—";
      const rem = s.remainder != null ? s.remainder : s.onCredit ? s.total : 0;
      const paid = s.paid != null ? s.paid : s.onCredit ? 0 : s.total;
      const payBadge = s.voided
        ? '<span class="badge badge-void">Отменён</span>'
        : rem > 0
          ? '<span class="badge badge-credit">С долгом</span>'
          : '<span class="badge badge-cash">Оплачено</span>';
      const rowClass = s.voided ? "row-voided" : "";
      return `
      <tr class="${rowClass}">
        <td><strong>#${s.number}</strong></td>
        <td>${formatDate(s.date)}</td>
        <td>${escapeHtml(clientLabel)}</td>
        <td>${escapeHtml(s.sellerName || "—")}</td>
        <td title="${escapeHtml(names)}">${escapeHtml(names.slice(0, 42))}${names.length > 42 ? "…" : ""}</td>
        <td>${payBadge}</td>
        <td>${money(paid)}${rem > 0 ? `<div class="muted small">долг ${money(rem)}</div>` : ""}</td>
        <td><strong>${money(s.total)}</strong></td>
        <td class="owner-only ${s.voided ? "" : "stock-ok"}">${s.voided ? "—" : money(s.profit || 0)}</td>
        <td class="actions">
          <button class="btn btn-ghost btn-sm" data-sale="${s.id}">Открыть</button>
          ${!s.voided ? `<button class="btn btn-ghost btn-sm" data-print-sale="${s.id}">Печать</button>` : ""}
        </td>
      </tr>`;
    })
    .join("");
}

function openSale(id) {
  const s = state.sales.find((x) => x.id === id);
  if (!s) return;
  viewingSaleId = id;
  const cust = s.customerId ? customerById(s.customerId) : null;
  const titleEl = document.getElementById("saleModalTitle");
  if (titleEl) titleEl.textContent = s.voided ? `Чек #${s.number} (отменён)` : `Чек #${s.number}`;

  const voidBtn = document.getElementById("btnVoidSale");
  if (voidBtn) voidBtn.hidden = !!s.voided;

  const printBtn = document.getElementById("btnPrintThisSale");
  if (printBtn) printBtn.hidden = !!s.voided;

  const rem = s.remainder != null ? s.remainder : s.onCredit ? s.total : 0;
  const paid = s.paid != null ? s.paid : s.onCredit ? 0 : s.total;
  const items = s.items || [];
  const qtySum = items.reduce((a, i) => a + (i.qty || 0), 0);
  const clientLabel = cust?.name || s.customerName || "";
  const detailEl = document.getElementById("saleDetail");
  if (!detailEl) return;

  detailEl.innerHTML = `
    <p class="muted" style="margin-bottom:12px">
      ${formatDate(s.date)}
      ${s.sellerName ? " · " + escapeHtml(s.sellerName) : ""}
      ${clientLabel ? " · имя клиента: " + escapeHtml(clientLabel) : ""}
      ${rem > 0 ? ' · <span class="badge badge-credit">с долгом</span>' : ' · <span class="badge badge-cash">оплачено</span>'}
      ${s.voided ? ' · <span class="badge badge-void">отменён</span>' : ""}
    </p>
    ${
      s.voided
        ? `<p class="void-note">Отменён ${s.voidedAt ? formatDate(s.voidedAt) : ""}${s.voidedBy ? " · " + escapeHtml(s.voidedBy) : ""}. Товар возвращён на склад.</p>`
        : ""
    }
    <div class="sale-lines">
      ${items
        .map((i) => {
          const pk = i.pricePerKg;
          const lt =
            i.lineTotal != null
              ? i.lineTotal
              : pk != null
                ? calcLineTotal(i.qty, i.boxWeight, pk)
                : (i.price || 0) * (i.qty || 0);
          const detail =
            pk != null
              ? `${i.qty} кор. × ${i.boxWeight || "?"} кг × ${pk} смн/кг`
              : `${i.qty} кор. @ ${money(i.price)}`;
          return `
        <div class="sale-line">
          <span>
            ${i.company ? `<span class="company-chip">${escapeHtml(i.company)}</span> ` : ""}
            ${escapeHtml(i.name || "—")}
            <span class="muted"> · ${detail}</span>
          </span>
          <span>${money(lt)}</span>
        </div>`;
        })
        .join("")}
    </div>
    <div class="sale-total-row" style="font-size:14px;font-weight:500;color:var(--muted)"><span>Коробок</span><span>${qtySum}</span></div>
    <div class="sale-total-row"><span>Итого</span><span>${money(s.total)}</span></div>
    <div class="sale-total-row" style="font-size:14px;font-weight:500;color:var(--muted)"><span>Оплачено</span><span>${money(paid)}</span></div>
    ${rem > 0 ? `<div class="sale-total-row" style="font-size:14px;font-weight:600;color:var(--warn)"><span>Долг</span><span>${money(rem)}</span></div>` : ""}
    ${
      isOwner() && !s.voided
        ? `<div class="sale-total-row" style="font-size:14px;font-weight:500;color:var(--muted)"><span>Прибыль</span><span>${money(s.profit || 0)}</span></div>`
        : ""
    }
  `;
  openModal("saleModal");
}

/** Отмена чека: товар обратно на склад, долг клиента уменьшается */
function voidSale() {
  const s = state.sales.find((x) => x.id === viewingSaleId);
  if (!s || s.voided) return;

  if (
    !confirm(
      `Отменить чек #${s.number} на ${money(s.total)}?\n\n` +
        "• Товары вернутся на склад\n" +
        (s.onCredit ? "• Долг клиента уменьшится\n" : "") +
        "• Чек останется в истории как «отменён»"
    )
  ) {
    return;
  }

  for (const item of s.items) {
    const p = productById(item.productId);
    if (p) p.stock += item.qty;
  }

  if (s.customerId) {
    const c = customerById(s.customerId);
    if (c) {
      const rem = s.remainder != null ? s.remainder : s.onCredit ? s.total : 0;
      if (rem > 0) {
        c.debt = Math.max(0, Math.round(((c.debt || 0) - rem) * 100) / 100);
      }
      c.purchaseCount = Math.max(0, (c.purchaseCount || 1) - 1);
    }
  }

  s.voided = true;
  s.voidedAt = new Date().toISOString();
  s.voidedBy = currentUser?.name || "";
  s.profit = 0;

  saveState();
  closeModal("saleModal");
  if (typeof renderSales === "function") renderSales();
  toast(`Чек #${s.number} отменён`);
}

function setSalesPeriod(days) {
  const fromEl = document.getElementById("salesDateFrom");
  const toEl = document.getElementById("salesDateTo");
  if (!fromEl || !toEl) return;
  if (days == null) {
    fromEl.value = "";
    toEl.value = "";
  } else {
    const to = todayStr();
    const d = new Date();
    d.setDate(d.getDate() - (days - 1));
    fromEl.value = todayStrFromDate(d);
    toEl.value = to;
  }
  renderSales();
}

// ===================== Suppliers =====================
function renderSuppliers() {
  const tbody = document.querySelector("#suppliersTable tbody");
  const list = state.suppliers.slice().sort((a, b) => a.name.localeCompare(b.name, "ru"));
  if (!list.length) {
    tbody.innerHTML = '<tr><td colspan="5" class="empty">Нет поставщиков</td></tr>';
    return;
  }
  tbody.innerHTML = list
    .map(
      (s) => `
    <tr>
      <td><strong>${escapeHtml(s.name)}</strong></td>
      <td>${escapeHtml(s.phone || "—")}</td>
      <td>${escapeHtml(s.contact || "—")}</td>
      <td>${escapeHtml(s.notes || "—")}</td>
      <td class="actions">
        <button class="btn btn-ghost btn-sm" data-edit-sup="${s.id}">Изм.</button>
        <button class="btn btn-danger btn-sm" data-del-sup="${s.id}">Удал.</button>
      </td>
    </tr>`
    )
    .join("");
}

function openSupplierModal(sup = null) {
  document.getElementById("supplierModalTitle").textContent = sup ? "Поставщик" : "Новый поставщик";
  document.getElementById("supplierId").value = sup ? sup.id : "";
  document.getElementById("supplierName").value = sup ? sup.name : "";
  document.getElementById("supplierPhone").value = sup ? sup.phone || "" : "";
  document.getElementById("supplierContact").value = sup ? sup.contact || "" : "";
  document.getElementById("supplierNotes").value = sup ? sup.notes || "" : "";
  openModal("supplierModal");
}

function saveSupplier(e) {
  e.preventDefault();
  const id = document.getElementById("supplierId").value;
  const data = {
    name: document.getElementById("supplierName").value.trim(),
    phone: document.getElementById("supplierPhone").value.trim(),
    contact: document.getElementById("supplierContact").value.trim(),
    notes: document.getElementById("supplierNotes").value.trim(),
  };
  if (!data.name) return;
  if (id) {
    const s = supplierById(id);
    if (s) Object.assign(s, data);
  } else {
    state.suppliers.push({ id: "s" + state.nextSupplierId++, ...data });
  }
  saveState();
  closeModal("supplierModal");
  renderSuppliers();
  toast("Сохранено");
}

function deleteSupplier(id) {
  if (!confirm("Удалить поставщика?")) return;
  state.suppliers = state.suppliers.filter((s) => s.id !== id);
  saveState();
  renderSuppliers();
  toast("Удалено");
}

// ===================== Purchases: дата · фирма · товар · коробки · вес · цена =====================
let purchaseFormOpen = false;
/** { rowId, name, qty (коробки), boxWeight (кг), price (смн/кг) } */
let purchaseLines = [];

function emptyPurchaseLine() {
  return { rowId: uid(), name: "", qty: "", boxWeight: "", price: "" };
}

/** Сумма строки закупки: коробки × кг × цена/кг */
function calcPurchaseLineTotal(qty, boxWeightKg, pricePerKg) {
  return calcLineTotal(qty, boxWeightKg, pricePerKg);
}

function renderPurchasesPage() {
  const home = document.getElementById("purchasesHomeView");
  const form = document.getElementById("purchasesFormView");
  if (purchaseFormOpen) {
    if (home) home.hidden = true;
    if (form) form.hidden = false;
    renderPurchaseForm();
  } else {
    if (home) home.hidden = false;
    if (form) form.hidden = true;
    renderPurchasesList();
  }
}

function renderPurchases() {
  renderPurchasesPage();
}

function renderPurchasesList() {
  const tbody = document.querySelector("#purchasesTable tbody");
  if (!tbody) return;

  const list = (state.purchases || []).slice().sort((a, b) => (b.date || "").localeCompare(a.date || ""));
  const moneyAll = list.reduce((a, p) => a + (Number(p.total) || 0), 0);
  const monthStart = todayStr().slice(0, 7);
  const moneyMonth = list
    .filter((p) => (p.date || "").slice(0, 7) === monthStart)
    .reduce((a, p) => a + (Number(p.total) || 0), 0);

  const set = (id, v) => {
    const el = document.getElementById(id);
    if (el) el.textContent = v;
  };
  set("purStatCount", String(list.length));
  set("purStatTotal", money(moneyAll));
  set("purStatMonth", money(moneyMonth));

  if (!list.length) {
    tbody.innerHTML =
      '<tr><td colspan="7" class="empty">Закупок пока нет. Нажмите «+ Новая закупка».</td></tr>';
    return;
  }

  tbody.innerHTML = list
    .map((p) => {
      const firm = p.firmName || p.company || "—";
      const names = (p.items || [])
        .map((i) => {
          const w = i.boxWeight ? ` ${i.boxWeight} кг` : "";
          return `${i.name} (${i.qty} кор.${w})`;
        })
        .join(", ") || "—";
      const boxes = (p.items || []).reduce((s, i) => s + (Number(i.qty) || 0), 0);
      const total = Number(p.total) || 0;
      return `
      <tr>
        <td><strong>#${p.number}</strong></td>
        <td>${(p.date || "").slice(0, 10).split("-").reverse().join(".")}</td>
        <td>
          <strong>${escapeHtml(firm)}</strong>
          <div class="muted small" title="${escapeHtml(names)}">${escapeHtml(names.slice(0, 80))}${names.length > 80 ? "…" : ""}</div>
        </td>
        <td>${(p.items || []).length}</td>
        <td><strong>${boxes} кор.</strong></td>
        <td><strong>${money(total)}</strong></td>
        <td class="actions">
          <button class="btn btn-ghost btn-sm" data-view-pur="${p.id}" type="button">Открыть</button>
          <button class="btn btn-danger btn-sm" data-del-pur="${p.id}" type="button">Удал.</button>
        </td>
      </tr>`;
    })
    .join("");
}

function openPurchaseModal() {
  purchaseFormOpen = true;
  purchaseLines = [emptyPurchaseLine()];
  const dateEl = document.getElementById("purchaseDate");
  if (dateEl) dateEl.value = todayStr();
  const firm = document.getElementById("purchaseFirmName");
  if (firm) firm.value = "";
  renderPurchasesPage();
  setTimeout(() => document.getElementById("purchaseFirmName")?.focus(), 40);
}

function closePurchaseForm() {
  purchaseFormOpen = false;
  purchaseLines = [];
  renderPurchasesPage();
}

function renderPurchaseForm() {
  if (!purchaseLines.length) purchaseLines = [emptyPurchaseLine()];
  renderPurchaseLines();
  updatePurchaseTotal();
}

function addPurchaseLine() {
  syncPurchaseLinesFromDom();
  purchaseLines.push(emptyPurchaseLine());
  renderPurchaseLines();
  updatePurchaseTotal();
  setTimeout(() => {
    const last = purchaseLines[purchaseLines.length - 1];
    document.querySelector(`.pur-name[data-row="${last.rowId}"]`)?.focus();
  }, 30);
}

function removePurchaseLine(rowId) {
  syncPurchaseLinesFromDom();
  purchaseLines = purchaseLines.filter((l) => l.rowId !== rowId);
  if (!purchaseLines.length) purchaseLines = [emptyPurchaseLine()];
  renderPurchaseLines();
  updatePurchaseTotal();
}

function getPurchaseLine(rowId) {
  return purchaseLines.find((l) => l.rowId === rowId);
}

function renderPurchaseLines() {
  const tbody = document.getElementById("purchaseLines");
  if (!tbody) return;
  tbody.innerHTML = purchaseLines
    .map((line, index) => {
      const qtyVal = line.qty === "" || line.qty == null ? "" : line.qty;
      const wVal = line.boxWeight === "" || line.boxWeight == null ? "" : line.boxWeight;
      const priceVal = line.price === "" || line.price == null ? "" : line.price;
      const qty = Math.max(0, parseInt(line.qty, 10) || 0);
      const w = Math.max(0, parseFloat(line.boxWeight) || 0);
      const priceKg = Math.max(0, parseFloat(line.price) || 0);
      const lineSum = calcPurchaseLineTotal(qty, w, priceKg);
      return `
      <tr data-pur-row="${line.rowId}">
        <td>
          <input type="text" class="pur-name sale-name-input" data-row="${line.rowId}"
            placeholder="Имя товара"
            value="${escapeHtml(line.name || "")}" autocomplete="off" />
          <div class="muted small">Строка ${index + 1}</div>
        </td>
        <td>
          <input type="number" class="pur-qty sale-boxes" data-row="${line.rowId}"
            min="1" step="1" placeholder="0" value="${qtyVal}"
            title="Сколько коробок пришло" />
        </td>
        <td>
          <input type="number" class="pur-weight sale-weight" data-row="${line.rowId}"
            min="0.1" step="0.1" placeholder="кг" value="${wVal}"
            title="Товар сколько весит (кг)" />
        </td>
        <td>
          <input type="number" class="pur-price sale-price" data-row="${line.rowId}"
            min="0" step="0.01" placeholder="смн/кг" value="${priceVal}"
            title="Сколько стоит (смн за 1 кг)" />
        </td>
        <td>
          <strong class="pur-line-sum" data-pur-sum="${line.rowId}">${money(lineSum)}</strong>
          <div class="muted small">${qty || 0} × ${w || 0} × ${priceKg || 0}</div>
        </td>
        <td class="actions">
          <button type="button" class="btn btn-danger btn-sm" data-remove-pur="${line.rowId}" title="Удалить">✕</button>
        </td>
      </tr>`;
    })
    .join("");
}

function syncPurchaseLinesFromDom() {
  for (const line of purchaseLines) {
    const name = document.querySelector(`.pur-name[data-row="${line.rowId}"]`);
    const qty = document.querySelector(`.pur-qty[data-row="${line.rowId}"]`);
    const weight = document.querySelector(`.pur-weight[data-row="${line.rowId}"]`);
    const price = document.querySelector(`.pur-price[data-row="${line.rowId}"]`);
    if (name) line.name = name.value.trim();
    if (qty) {
      const raw = (qty.value || "").trim();
      if (raw === "") {
        line.qty = "";
      } else {
        const q = parseInt(raw, 10);
        line.qty = Number.isFinite(q) && q > 0 ? q : "";
      }
    }
    if (weight) {
      const raw = (weight.value || "").trim();
      if (raw === "") {
        line.boxWeight = "";
      } else {
        const w = parseFloat(raw);
        line.boxWeight = Number.isFinite(w) && w > 0 ? w : "";
      }
    }
    if (price) {
      const raw = (price.value || "").trim();
      if (raw === "") {
        line.price = "";
      } else {
        const p = parseFloat(raw);
        line.price = Number.isFinite(p) && p >= 0 ? p : "";
      }
    }
  }
}

function getPurchaseLines() {
  syncPurchaseLinesFromDom();
  return purchaseLines
    .map((l) => {
      const qty = Math.max(0, parseInt(l.qty, 10) || 0);
      const boxWeight = Math.max(0, parseFloat(l.boxWeight) || 0);
      const price = Math.max(0, parseFloat(l.price) || 0);
      const lineTotal = calcPurchaseLineTotal(qty, boxWeight, price);
      return {
        name: (l.name || "").trim(),
        qty,
        boxWeight,
        price,
        lineTotal,
      };
    })
    .filter((l) => l.name && l.qty > 0);
}

function updatePurchaseTotal() {
  syncPurchaseLinesFromDom();
  let lines = 0;
  let qtySum = 0;
  let moneySum = 0;
  for (const l of purchaseLines) {
    const name = (l.name || "").trim();
    if (!name) continue;
    const qty = Math.max(0, parseInt(l.qty, 10) || 0);
    const w = Math.max(0, parseFloat(l.boxWeight) || 0);
    const price = Math.max(0, parseFloat(l.price) || 0);
    const lineSum = calcPurchaseLineTotal(qty, w, price);
    lines += 1;
    qtySum += qty;
    moneySum += lineSum;
    const sumEl = document.querySelector(`.pur-line-sum[data-pur-sum="${l.rowId}"]`);
    if (sumEl) sumEl.textContent = money(lineSum);
    const hint = sumEl?.parentElement?.querySelector(".muted.small");
    if (hint) hint.textContent = `${qty || 0} × ${w || 0} × ${price || 0}`;
  }
  moneySum = Math.round(moneySum * 100) / 100;
  const firm = (document.getElementById("purchaseFirmName")?.value || "").trim() || "—";
  const set = (id, v) => {
    const el = document.getElementById(id);
    if (el) el.textContent = v;
  };
  set("purchaseTotal", money(moneySum));
  set("purchaseStatMoney", money(moneySum));
  set("purchaseStatLines", String(lines));
  set("purchaseStatQty", String(qtySum));
  set("purchaseStatFirm", firm);
  const panel = document.getElementById("purchaseItogoPanel");
  if (panel) panel.classList.toggle("itogo-has-items", lines > 0);
}

function savePurchase(e) {
  if (e && e.preventDefault) e.preventDefault();
  const date = document.getElementById("purchaseDate")?.value || todayStr();
  const firmName = (document.getElementById("purchaseFirmName")?.value || "").trim();
  const lines = getPurchaseLines();

  if (!firmName) {
    toast("Впишите имя фирмы", true);
    document.getElementById("purchaseFirmName")?.focus();
    return;
  }
  if (!lines.length) {
    toast("Добавьте товар: имя и сколько коробок пришло", true);
    return;
  }
  if (lines.some((l) => !l.boxWeight || l.boxWeight <= 0)) {
    toast("Укажите вес товара в кг", true);
    return;
  }
  if (lines.some((l) => !l.price || l.price <= 0)) {
    toast("Укажите сколько стоит (смн/кг)", true);
    return;
  }

  const items = lines.map((l) => ({
    productId: null,
    name: l.name,
    sku: "",
    company: firmName,
    qty: l.qty,
    boxWeight: l.boxWeight,
    pricePerKg: l.price,
    cost: l.lineTotal,
    lineTotal: l.lineTotal,
  }));

  const boxes = items.reduce((a, i) => a + i.qty, 0);
  const total = Math.round(items.reduce((a, i) => a + (Number(i.lineTotal) || 0), 0) * 100) / 100;

  const purchase = {
    id: uid(),
    number: state.nextPurchaseId++,
    date: date + "T12:00:00.000Z",
    supplierId: null,
    firmName,
    company: firmName,
    note: "",
    items,
    total,
    totalBoxes: boxes,
    userId: currentUser?.id,
    userName: currentUser?.name || "",
  };

  state.purchases.push(purchase);
  saveState();
  purchaseLines = [];
  purchaseFormOpen = false;
  renderPurchasesPage();
  toast(`Закупка #${purchase.number} · ${firmName} · ${money(total)}`);
}

function clearPurchaseForm() {
  if (!confirm("Очистить форму?")) return;
  purchaseLines = [emptyPurchaseLine()];
  const firm = document.getElementById("purchaseFirmName");
  if (firm) firm.value = "";
  const dateEl = document.getElementById("purchaseDate");
  if (dateEl) dateEl.value = todayStr();
  renderPurchaseLines();
  updatePurchaseTotal();
}

function deletePurchase(id) {
  const p = state.purchases.find((x) => x.id === id);
  if (!p) return;
  if (!confirm(`Удалить закупку #${p.number}?`)) return;
  state.purchases = state.purchases.filter((x) => x.id !== id);
  saveState();
  renderPurchasesList();
  toast("Закупка удалена");
}

function openPurchase(id) {
  const p = state.purchases.find((x) => x.id === id);
  if (!p) return;
  viewingPurchaseId = id;
  const detail = document.getElementById("purchaseDetail");
  if (!detail) return;
  const firm = p.firmName || p.company || "—";
  const boxes = (p.items || []).reduce((s, i) => s + (Number(i.qty) || 0), 0);
  const total = Number(p.total) || 0;
  detail.innerHTML = `
    <p class="muted" style="margin-bottom:12px">
      Закупка #${p.number} · ${(p.date || "").slice(0, 10).split("-").reverse().join(".")}<br>
      <strong>Фирма:</strong> ${escapeHtml(firm)}
    </p>
    <div class="sale-lines">
      ${(p.items || [])
        .map((i) => {
          const pk = i.pricePerKg != null ? i.pricePerKg : i.price;
          const lineSum =
            i.lineTotal != null
              ? i.lineTotal
              : calcPurchaseLineTotal(i.qty, i.boxWeight, pk != null ? pk : 0);
          return `
        <div class="sale-line">
          <span>${escapeHtml(i.name)} · ${i.qty} кор.${i.boxWeight ? " × " + i.boxWeight + " кг" : ""}${pk != null ? " × " + pk + " смн/кг" : ""}</span>
          <span>${money(lineSum)}</span>
        </div>`;
        })
        .join("")}
    </div>
    <div class="sale-total-row"><span>Коробок всего</span><span>${boxes}</span></div>
    <div class="sale-total-row"><span>Итого</span><span><strong>${money(total)}</strong></span></div>
  `;
  openModal("purchaseDetailModal");
}

// ===================== Заказчики (отложенный забор) =====================
let orderFormOpen = false;
/** { rowId, name, qty, boxWeight, price } */
let orderLines = [];
let ordersOnlyTodayPickup = false;

function emptyOrderLine() {
  return { rowId: uid(), name: "", qty: "", boxWeight: 5, price: "" };
}

function orderStatusLabel(status) {
  if (status === "done") return "Забрали";
  if (status === "cancelled") return "Отменён";
  return "Ждёт забора";
}

function orderStatusClass(status) {
  if (status === "done") return "stock-ok";
  if (status === "cancelled") return "muted";
  return "stock-low";
}

function renderOrdersPage() {
  const home = document.getElementById("ordersHomeView");
  const form = document.getElementById("ordersFormView");
  if (orderFormOpen) {
    if (home) home.hidden = true;
    if (form) form.hidden = false;
    renderOrderForm();
  } else {
    if (home) home.hidden = false;
    if (form) form.hidden = true;
    renderOrdersList();
  }
}

function renderOrdersList() {
  const tbody = document.querySelector("#ordersTable tbody");
  if (!tbody) return;

  const list = state.orders || [];
  const waiting = list.filter((o) => o.status === "waiting");
  const done = list.filter((o) => o.status === "done");
  const today = todayStr();
  const todayPickup = waiting.filter((o) => o.pickupDate === today);
  const waitingMoney = waiting.reduce((a, o) => a + (Number(o.total) || 0), 0);

  const set = (id, v) => {
    const el = document.getElementById(id);
    if (el) el.textContent = v;
  };
  set("ordStatWaiting", String(waiting.length));
  set("ordStatToday", String(todayPickup.length));
  set("ordStatDone", String(done.length));
  set("ordStatMoney", money(waitingMoney));

  const q = (document.getElementById("ordersSearch")?.value || "").trim().toLowerCase();
  const statusFilter = document.getElementById("ordersStatusFilter")?.value || "waiting";

  let filtered = list.slice();
  if (statusFilter !== "all") {
    filtered = filtered.filter((o) => o.status === statusFilter);
  }
  if (ordersOnlyTodayPickup) {
    filtered = filtered.filter((o) => o.pickupDate === today);
  }
  if (q) {
    filtered = filtered.filter((o) => {
      const names = (o.items || []).map((i) => i.name).join(" ");
      const hay = `${o.number} ${o.customerName || ""} ${o.phone || ""} ${names} ${o.note || ""}`.toLowerCase();
      return hay.includes(q);
    });
  }

  filtered.sort((a, b) => {
    if (a.status === "waiting" && b.status !== "waiting") return -1;
    if (b.status === "waiting" && a.status !== "waiting") return 1;
    return (b.pickupDate || "").localeCompare(a.pickupDate || "") || (b.number || 0) - (a.number || 0);
  });

  if (!filtered.length) {
    tbody.innerHTML =
      '<tr><td colspan="10" class="empty">Заказов нет. Нажмите «+ Новый заказ» — если клиент скажет «завтра приду заберу».</td></tr>';
    return;
  }

  tbody.innerHTML = filtered
    .map((o) => {
      const names =
        (o.items || [])
          .map((i) => `${i.name} (${i.qty} кор.)`)
          .join(", ") || "—";
      const pickup = (o.pickupDate || "").split("-").reverse().join(".") || "—";
      const isToday = o.status === "waiting" && o.pickupDate === today;
      const paid = Number(o.paid) || 0;
      const rem =
        o.remainder != null
          ? Math.max(0, Number(o.remainder) || 0)
          : Math.max(0, (Number(o.total) || 0) - paid);
      const showDebt = rem > 0 && o.status !== "cancelled" && !o.debtReleased;
      return `
      <tr>
        <td><strong>#${o.number}</strong></td>
        <td>
          <strong>${escapeHtml(o.customerName || "—")}</strong>
          ${o.note ? `<div class="muted small">${escapeHtml(o.note)}</div>` : ""}
        </td>
        <td>${escapeHtml(o.phone || "—")}</td>
        <td class="${isToday ? "stock-low" : ""}">
          <strong>${pickup}</strong>${isToday ? '<div class="muted small">сегодня</div>' : ""}
        </td>
        <td class="muted small" title="${escapeHtml(names)}">${escapeHtml(names.slice(0, 48))}${names.length > 48 ? "…" : ""}</td>
        <td><strong>${money(o.total)}</strong></td>
        <td>${money(paid)}</td>
        <td class="${showDebt ? "stock-low" : "stock-ok"}"><strong>${money(showDebt ? rem : 0)}</strong></td>
        <td class="${orderStatusClass(o.status)}">${orderStatusLabel(o.status)}</td>
        <td class="actions">
          <button class="btn btn-ghost btn-sm" data-view-ord="${o.id}" type="button">Открыть</button>
          ${
            o.status === "waiting"
              ? `<button class="btn btn-primary btn-sm" data-pickup-ord="${o.id}" type="button">Забрали</button>`
              : ""
          }
          <button class="btn btn-danger btn-sm" data-del-ord="${o.id}" type="button">Удал.</button>
        </td>
      </tr>`;
    })
    .join("");
}

function openOrderForm() {
  orderFormOpen = true;
  orderLines = [emptyOrderLine()];
  const dateEl = document.getElementById("orderDate");
  if (dateEl) dateEl.value = todayStr();
  const pickup = document.getElementById("orderPickupDate");
  if (pickup) {
    // по умолчанию — завтра
    const d = new Date();
    d.setDate(d.getDate() + 1);
    pickup.value = todayStrFromDate(d);
  }
  const name = document.getElementById("orderCustomerName");
  if (name) name.value = "";
  const phone = document.getElementById("orderPhone");
  if (phone) phone.value = "";
  const note = document.getElementById("orderNote");
  if (note) note.value = "";
  const paid = document.getElementById("orderPaid");
  if (paid) paid.value = "";
  renderOrdersPage();
  setTimeout(() => document.getElementById("orderCustomerName")?.focus(), 40);
}

function closeOrderForm() {
  orderFormOpen = false;
  orderLines = [];
  renderOrdersPage();
}

function renderOrderForm() {
  if (!orderLines.length) orderLines = [emptyOrderLine()];
  renderOrderLines();
  updateOrderTotal();
}

function addOrderLine() {
  syncOrderLinesFromDom();
  orderLines.push(emptyOrderLine());
  renderOrderLines();
  updateOrderTotal();
  setTimeout(() => {
    const last = orderLines[orderLines.length - 1];
    document.querySelector(`.ord-name[data-row="${last.rowId}"]`)?.focus();
  }, 30);
}

function removeOrderLine(rowId) {
  syncOrderLinesFromDom();
  orderLines = orderLines.filter((l) => l.rowId !== rowId);
  if (!orderLines.length) orderLines = [emptyOrderLine()];
  renderOrderLines();
  updateOrderTotal();
}

function getOrderLine(rowId) {
  return orderLines.find((l) => l.rowId === rowId);
}

function renderOrderLines() {
  const tbody = document.getElementById("orderLinesBody");
  if (!tbody) return;
  tbody.innerHTML = orderLines
    .map((line, index) => {
      const qtyVal = line.qty === "" || line.qty == null ? "" : line.qty;
      const priceVal = line.price === "" || line.price == null ? "" : line.price;
      const qty = Math.max(0, parseInt(line.qty, 10) || 0);
      const w = Math.min(30, Math.max(1, parseInt(line.boxWeight, 10) || 5));
      const priceKg = Math.max(0, parseFloat(line.price) || 0);
      const lineSum = calcLineTotal(qty, w, priceKg);
      return `
      <tr data-ord-row="${line.rowId}">
        <td>
          <input type="text" class="ord-name sale-name-input" data-row="${line.rowId}"
            placeholder="Имя товара" value="${escapeHtml(line.name || "")}" autocomplete="off" />
          <div class="muted small">Строка ${index + 1}</div>
        </td>
        <td>
          <input type="number" class="ord-qty sale-boxes" data-row="${line.rowId}"
            min="1" step="1" placeholder="0" value="${qtyVal}" title="Сколько коробок" />
        </td>
        <td>
          <select class="ord-weight sale-weight" data-row="${line.rowId}" title="Вес одной коробки (1–30 кг)">
            ${weightOptionsHtml(w)}
          </select>
        </td>
        <td>
          <input type="number" class="ord-price sale-price" data-row="${line.rowId}"
            min="0" step="0.01" placeholder="смн/кг" value="${priceVal}" />
        </td>
        <td>
          <strong class="ord-line-sum" data-ord-sum="${line.rowId}">${money(lineSum)}</strong>
          <div class="muted small">${qty || 0} × ${w || 0} × ${priceKg || 0}</div>
        </td>
        <td class="actions">
          <button type="button" class="btn btn-danger btn-sm" data-remove-ord="${line.rowId}">✕</button>
        </td>
      </tr>`;
    })
    .join("");
}

function syncOrderLinesFromDom() {
  for (const line of orderLines) {
    const name = document.querySelector(`.ord-name[data-row="${line.rowId}"]`);
    const qty = document.querySelector(`.ord-qty[data-row="${line.rowId}"]`);
    const weight = document.querySelector(`.ord-weight[data-row="${line.rowId}"]`);
    const price = document.querySelector(`.ord-price[data-row="${line.rowId}"]`);
    if (name) line.name = name.value.trim();
    if (qty) {
      const raw = (qty.value || "").trim();
      if (raw === "") line.qty = "";
      else {
        const q = parseInt(raw, 10);
        line.qty = Number.isFinite(q) && q > 0 ? q : "";
      }
    }
    if (weight) {
      line.boxWeight = Math.min(30, Math.max(1, parseInt(weight.value, 10) || 5));
    }
    if (price) {
      const raw = (price.value || "").trim();
      if (raw === "") line.price = "";
      else {
        const p = parseFloat(raw);
        line.price = Number.isFinite(p) && p >= 0 ? p : "";
      }
    }
  }
}

function getOrderLines() {
  syncOrderLinesFromDom();
  return orderLines
    .map((l) => {
      const qty = Math.max(0, parseInt(l.qty, 10) || 0);
      const boxWeight = Math.max(0, parseFloat(l.boxWeight) || 0);
      const price = Math.max(0, parseFloat(l.price) || 0);
      return {
        name: (l.name || "").trim(),
        qty,
        boxWeight,
        price,
        lineTotal: calcLineTotal(qty, boxWeight, price),
      };
    })
    .filter((l) => l.name && l.qty > 0);
}

function updateOrderTotal() {
  syncOrderLinesFromDom();
  let lines = 0;
  let qtySum = 0;
  let moneySum = 0;
  for (const l of orderLines) {
    const name = (l.name || "").trim();
    if (!name) continue;
    const qty = Math.max(0, parseInt(l.qty, 10) || 0);
    const w = Math.max(0, parseFloat(l.boxWeight) || 0);
    const price = Math.max(0, parseFloat(l.price) || 0);
    const lineSum = calcLineTotal(qty, w, price);
    lines += 1;
    qtySum += qty;
    moneySum += lineSum;
    const sumEl = document.querySelector(`.ord-line-sum[data-ord-sum="${l.rowId}"]`);
    if (sumEl) sumEl.textContent = money(lineSum);
    const hint = sumEl?.parentElement?.querySelector(".muted.small");
    if (hint) hint.textContent = `${qty || 0} × ${w || 0} × ${price || 0}`;
  }
  moneySum = Math.round(moneySum * 100) / 100;
  const paidRaw = parseFloat(document.getElementById("orderPaid")?.value);
  const paid = Math.max(0, Number.isFinite(paidRaw) ? paidRaw : 0);
  const appliedPaid = Math.min(paid, moneySum);
  const remainder = Math.max(0, Math.round((moneySum - appliedPaid) * 100) / 100);
  const cust = (document.getElementById("orderCustomerName")?.value || "").trim() || "—";
  const pickupRaw = document.getElementById("orderPickupDate")?.value || "";
  const pickup = pickupRaw ? pickupRaw.split("-").reverse().join(".") : "—";
  const set = (id, v) => {
    const el = document.getElementById(id);
    if (el) el.textContent = v;
  };
  set("orderTotal", money(moneySum));
  set("orderStatName", cust);
  set("orderStatPickup", pickup);
  set("orderStatLines", String(lines));
  set("orderStatQty", String(qtySum));
  set("orderStatPaid", money(appliedPaid));
  set("orderStatDebt", money(remainder));
  const debtEl = document.getElementById("orderStatDebt");
  if (debtEl) {
    debtEl.classList.toggle("remainder-debt", remainder > 0);
    debtEl.classList.toggle("remainder-ok", remainder <= 0);
  }
  const debtHint = document.getElementById("orderDebtHint");
  if (debtHint) {
    if (remainder > 0) {
      debtHint.hidden = false;
      debtHint.textContent =
        "Остаток " +
        money(remainder) +
        " пойдёт в «Долги клиентов» на имя «" +
        (cust !== "—" ? cust : "заказчика") +
        "».";
    } else {
      debtHint.hidden = true;
      debtHint.textContent = "";
    }
  }
  const panel = document.getElementById("orderItogoPanel");
  if (panel) {
    panel.classList.toggle("itogo-has-items", lines > 0);
    panel.classList.toggle("itogo-has-debt", remainder > 0);
  }
}

function saveOrder(e) {
  if (e && e.preventDefault) e.preventDefault();
  const customerName = (document.getElementById("orderCustomerName")?.value || "").trim();
  const phone = (document.getElementById("orderPhone")?.value || "").trim();
  const pickupDate = document.getElementById("orderPickupDate")?.value || "";
  const date = document.getElementById("orderDate")?.value || todayStr();
  const note = (document.getElementById("orderNote")?.value || "").trim();
  const paid = Math.max(0, parseFloat(document.getElementById("orderPaid")?.value) || 0);
  const lines = getOrderLines();

  if (!customerName) {
    toast("Впишите имя заказчика", true);
    document.getElementById("orderCustomerName")?.focus();
    return;
  }
  if (!pickupDate) {
    toast("Укажите, когда заберёт товар", true);
    document.getElementById("orderPickupDate")?.focus();
    return;
  }
  if (!lines.length) {
    toast("Добавьте хотя бы один товар", true);
    return;
  }
  if (lines.some((l) => !l.boxWeight || l.boxWeight <= 0)) {
    toast("Укажите вес товара в кг", true);
    return;
  }
  if (lines.some((l) => !l.price || l.price <= 0)) {
    toast("Укажите цену (смн/кг)", true);
    return;
  }

  const items = lines.map((l) => ({
    name: l.name,
    qty: l.qty,
    boxWeight: l.boxWeight,
    pricePerKg: l.price,
    lineTotal: l.lineTotal,
  }));
  const total = Math.round(items.reduce((a, i) => a + (Number(i.lineTotal) || 0), 0) * 100) / 100;
  const appliedPaid = Math.min(Math.max(0, paid), total);
  const remainder = Math.max(0, Math.round((total - appliedPaid) * 100) / 100);

  // привязка к «Долги клиентов»: найти или создать клиента
  const resolved = resolveOrCreateCustomer(customerName, phone);
  let customerId = resolved?.id || null;
  let newDebt = 0;
  if (customerId) {
    const c = customerById(customerId);
    if (c) {
      if (phone) c.phone = phone;
      if (remainder > 0) {
        c.debt = Math.round(((Number(c.debt) || 0) + remainder) * 100) / 100;
        newDebt = c.debt;
      }
      c.purchaseCount = (c.purchaseCount || 0) + 1;
    }
  }

  if (!state.nextOrderId) state.nextOrderId = 1;
  if (!Array.isArray(state.orders)) state.orders = [];

  const order = {
    id: uid(),
    number: state.nextOrderId++,
    date: date + "T12:00:00.000Z",
    pickupDate,
    customerId,
    customerName: resolved?.name || customerName,
    phone,
    note,
    items,
    total,
    paid: appliedPaid,
    remainder,
    debtLinked: remainder > 0,
    debtReleased: false,
    status: "waiting",
    userId: currentUser?.id,
    userName: currentUser?.name || "",
    completedAt: null,
  };

  state.orders.push(order);
  saveState();
  orderLines = [];
  orderFormOpen = false;
  renderOrdersPage();
  const pickupStr = pickupDate.split("-").reverse().join(".");
  if (remainder > 0) {
    toast(
      `Заказ #${order.number} · ${order.customerName} · долг ${money(remainder)} → «Долги клиентов» (всего ${money(newDebt)})`
    );
  } else {
    toast(`Заказ #${order.number} · ${order.customerName} · оплачен · заберёт ${pickupStr}`);
  }
}

function clearOrderForm() {
  if (!confirm("Очистить форму?")) return;
  orderLines = [emptyOrderLine()];
  const name = document.getElementById("orderCustomerName");
  if (name) name.value = "";
  const phone = document.getElementById("orderPhone");
  if (phone) phone.value = "";
  const note = document.getElementById("orderNote");
  if (note) note.value = "";
  const paid = document.getElementById("orderPaid");
  if (paid) paid.value = "";
  const dateEl = document.getElementById("orderDate");
  if (dateEl) dateEl.value = todayStr();
  const pickup = document.getElementById("orderPickupDate");
  if (pickup) {
    const d = new Date();
    d.setDate(d.getDate() + 1);
    pickup.value = todayStrFromDate(d);
  }
  renderOrderLines();
  updateOrderTotal();
}

function markOrderPickedUp(id) {
  const o = (state.orders || []).find((x) => x.id === id);
  if (!o || o.status !== "waiting") return;
  const rem = Math.max(0, Number(o.remainder) || 0);
  const debtNote =
    rem > 0 && o.debtLinked && !o.debtReleased
      ? `\n\nПо заказу ещё долг ${money(rem)} — он останется в «Долги клиентов».`
      : "";
  if (!confirm(`Заказчик «${o.customerName}» забрал товар?${debtNote}`)) return;
  o.status = "done";
  o.completedAt = new Date().toISOString();
  saveState();
  closeModal("orderDetailModal");
  renderOrdersList();
  toast(
    rem > 0 && o.debtLinked && !o.debtReleased
      ? `Заказ #${o.number} · забрали · долг ${money(rem)} в «Долги клиентов»`
      : `Заказ #${o.number} · забрали`
  );
}

function cancelOrder(id) {
  const o = (state.orders || []).find((x) => x.id === id);
  if (!o || o.status !== "waiting") return;
  const rem = Math.max(0, Number(o.remainder) || 0);
  const debtNote =
    rem > 0 && o.debtLinked && !o.debtReleased
      ? `\n\nДолг ${money(rem)} снимется с «Долги клиентов».`
      : "";
  if (!confirm(`Отменить заказ #${o.number} (${o.customerName})?${debtNote}`)) return;
  releaseOrderDebt(o);
  o.status = "cancelled";
  o.completedAt = new Date().toISOString();
  // откат счётчика покупок
  if (o.customerId) {
    const c = customerById(o.customerId);
    if (c) c.purchaseCount = Math.max(0, (c.purchaseCount || 1) - 1);
  }
  saveState();
  closeModal("orderDetailModal");
  renderOrdersList();
  toast(rem > 0 ? `Заказ отменён · долг ${money(rem)} снят` : "Заказ отменён");
}

function deleteOrder(id) {
  const o = (state.orders || []).find((x) => x.id === id);
  if (!o) return;
  const rem = Math.max(0, Number(o.remainder) || 0);
  const debtNote =
    rem > 0 && o.debtLinked && !o.debtReleased
      ? `\n\nДолг ${money(rem)} снимется с «Долги клиентов».`
      : "";
  if (!confirm(`Удалить заказ #${o.number} навсегда?${debtNote}`)) return;
  if (o.status !== "cancelled") {
    releaseOrderDebt(o);
    if (o.customerId) {
      const c = customerById(o.customerId);
      if (c) c.purchaseCount = Math.max(0, (c.purchaseCount || 1) - 1);
    }
  } else {
    releaseOrderDebt(o); // на всякий случай, если флаг не снят
  }
  state.orders = state.orders.filter((x) => x.id !== id);
  saveState();
  closeModal("orderDetailModal");
  renderOrdersList();
  toast("Заказ удалён");
}

function openOrder(id) {
  const o = (state.orders || []).find((x) => x.id === id);
  if (!o) return;
  viewingOrderId = id;
  const detail = document.getElementById("orderDetail");
  const title = document.getElementById("orderDetailTitle");
  if (title) title.textContent = `Заказ #${o.number}`;
  if (!detail) return;

  const pickup = (o.pickupDate || "").split("-").reverse().join(".") || "—";
  const created = (o.date || "").slice(0, 10).split("-").reverse().join(".") || "—";
  const boxes = (o.items || []).reduce((s, i) => s + (Number(i.qty) || 0), 0);
  const paid = Number(o.paid) || 0;
  const rest =
    o.remainder != null
      ? Math.max(0, Number(o.remainder) || 0)
      : Math.max(0, (Number(o.total) || 0) - paid);
  const debtStillOn =
    rest > 0 && o.debtLinked && !o.debtReleased && o.status !== "cancelled";
  const c = o.customerId ? customerById(o.customerId) : null;
  const clientDebt = c ? Math.max(0, Number(c.debt) || 0) : 0;

  detail.innerHTML = `
    <p class="muted" style="margin-bottom:12px">
      <strong>Заказчик:</strong> ${escapeHtml(o.customerName || "—")}
      ${o.customerId ? ` <span class="muted small">(в «Долги клиентов»)</span>` : ""}<br>
      ${o.phone ? `<strong>Телефон:</strong> ${escapeHtml(o.phone)}<br>` : ""}
      <strong>Дата заказа:</strong> ${created}<br>
      <strong>Когда заберёт:</strong> <span class="${o.status === "waiting" ? "stock-low" : ""}">${pickup}</span><br>
      <strong>Статус:</strong> ${orderStatusLabel(o.status)}
      ${o.note ? `<br><strong>Примечание:</strong> ${escapeHtml(o.note)}` : ""}
      ${o.userName ? `<br><span class="muted small">Оформил: ${escapeHtml(o.userName)}</span>` : ""}
    </p>
    <div class="sale-lines">
      ${(o.items || [])
        .map((i) => {
          const pk = i.pricePerKg != null ? i.pricePerKg : i.price;
          const lineSum =
            i.lineTotal != null
              ? i.lineTotal
              : calcLineTotal(i.qty, i.boxWeight, pk != null ? pk : 0);
          return `
        <div class="sale-line">
          <span>${escapeHtml(i.name)} · ${i.qty} кор.${i.boxWeight ? " × " + i.boxWeight + " кг" : ""}${pk != null ? " × " + pk + " смн/кг" : ""}</span>
          <span>${money(lineSum)}</span>
        </div>`;
        })
        .join("")}
    </div>
    <div class="sale-total-row"><span>Коробок</span><span>${boxes}</span></div>
    <div class="sale-total-row"><span>Сумма заказа</span><span><strong>${money(o.total)}</strong></span></div>
    <div class="sale-total-row"><span>Оплатил сейчас</span><span>${money(paid)}</span></div>
    <div class="sale-total-row">
      <span>Долг по заказу</span>
      <span class="${rest > 0 ? "stock-low" : "stock-ok"}"><strong>${money(rest)}</strong></span>
    </div>
    ${
      debtStillOn
        ? `<p class="void-note" style="margin-top:10px">Долг ${money(rest)} учтён в «Долги клиентов»${c ? " («" + escapeHtml(c.name) + "»)" : ""}. Общий долг клиента: ${money(clientDebt)}.</p>`
        : ""
    }
    ${
      o.customerId
        ? `<div class="modal-actions" style="margin-top:12px;padding:0;justify-content:flex-start">
            <button type="button" class="btn btn-ghost btn-sm" id="btnOrderOpenCustomer">→ Карточка в «Долги клиентов»</button>
          </div>`
        : ""
    }
  `;

  const btnPick = document.getElementById("btnOrderPickedUp");
  const btnCancel = document.getElementById("btnOrderCancel");
  if (btnPick) btnPick.hidden = o.status !== "waiting";
  if (btnCancel) btnCancel.hidden = o.status !== "waiting";
  openModal("orderDetailModal");

  document.getElementById("btnOrderOpenCustomer")?.addEventListener("click", () => {
    if (!o.customerId) return;
    closeModal("orderDetailModal");
    showPage("customers");
    openCustomerDetail(o.customerId);
  });
}

// ===================== Customers =====================
function renderCustomers(query) {
  const q = (query ?? document.getElementById("customerSearch").value ?? "").trim().toLowerCase();
  let list = state.customers.slice();
  if (q) {
    list = list.filter(
      (c) =>
        c.name.toLowerCase().includes(q) || (c.phone || "").toLowerCase().includes(q)
    );
  }
  list.sort((a, b) => a.name.localeCompare(b.name, "ru"));

  const tbody = document.querySelector("#customersTable tbody");
  if (!list.length) {
    tbody.innerHTML = '<tr><td colspan="6" class="empty">Нет клиентов</td></tr>';
    return;
  }
  tbody.innerHTML = list
    .map((c) => {
      const fin = customerFinance(c);
      return `
    <tr>
      <td><strong>${escapeHtml(c.name)}</strong></td>
      <td>${escapeHtml(c.phone || "—")}</td>
      <td>${money(fin.totalPurchase)}</td>
      <td>${money(fin.paid)}</td>
      <td class="${fin.debt > 0 ? "stock-low" : "stock-ok"}"><strong>${money(fin.debt)}</strong></td>
      <td class="actions">
        <button class="btn btn-ghost btn-sm" data-view-cust="${c.id}">Карточка</button>
        <button class="btn btn-ghost btn-sm" data-edit-cust="${c.id}">Изм.</button>
        ${isOwner() ? `<button class="btn btn-danger btn-sm" data-del-cust="${c.id}">Удал.</button>` : ""}
      </td>
    </tr>`;
    })
    .join("");
}

function openCustomerModal(c = null) {
  document.getElementById("customerModalTitle").textContent = c ? "Клиент" : "Новый клиент";
  document.getElementById("customerId").value = c ? c.id : "";
  document.getElementById("customerName").value = c ? c.name : "";
  document.getElementById("customerPhone").value = c ? c.phone || "" : "";
  document.getElementById("customerNotes").value = c ? c.notes || "" : "";
  openModal("customerModal");
}

function saveCustomer(e) {
  e.preventDefault();
  const id = document.getElementById("customerId").value;
  const data = {
    name: document.getElementById("customerName").value.trim(),
    phone: document.getElementById("customerPhone").value.trim(),
    notes: document.getElementById("customerNotes").value.trim(),
  };
  if (!data.name) return;
  if (id) {
    const c = customerById(id);
    if (c) Object.assign(c, data);
  } else {
    state.customers.push({
      id: "c" + state.nextCustomerId++,
      ...data,
      debt: 0,
      purchaseCount: 0,
    });
  }
  saveState();
  closeModal("customerModal");
  renderCustomers();
  toast("Сохранено");
}

function deleteCustomer(id) {
  if (!isOwner()) return;
  const c = customerById(id);
  if (!c) return;
  if (c.debt > 0 && !confirm(`У клиента долг ${money(c.debt)}. Всё равно удалить?`)) return;
  if (!confirm(`Удалить «${c.name}»?`)) return;
  state.customers = state.customers.filter((x) => x.id !== id);
  saveState();
  renderCustomers();
  toast("Удалено");
}

function openCustomerDetail(id) {
  const c = customerById(id);
  if (!c) return;
  viewingCustomerId = id;
  const fin = customerFinance(c);
  document.getElementById("customerDetailTitle").textContent = c.name;
  document.getElementById("custDetailDebt").textContent = money(fin.debt);
  document.getElementById("custDetailCount").textContent = c.purchaseCount || 0;
  // extra finance lines if container exists
  let finBox = document.getElementById("custDetailFinance");
  if (!finBox) {
    const stats = document.querySelector("#customerDetailModal .stats-grid");
    if (stats) {
      finBox = document.createElement("div");
      finBox.id = "custDetailFinance";
      finBox.className = "cust-finance-box";
      stats.insertAdjacentElement("afterend", finBox);
    }
  }
  if (finBox) {
    finBox.innerHTML = `
      <div class="sum-row"><span>Общая сумма покупки</span><strong>${money(fin.totalPurchase)}</strong></div>
      <div class="sum-row"><span>Оплаченная сумма</span><strong>${money(fin.paid)}</strong></div>
      <div class="sum-row"><span>Осталось оплатить</span><strong class="${fin.debt > 0 ? "remainder-debt" : "remainder-ok"}">${money(fin.debt)}</strong></div>
    `;
  }
  document.getElementById("payDebtAmount").value = fin.debt > 0 ? fin.debt : "";
  document.getElementById("payDebtBox").style.display = fin.debt > 0 ? "flex" : "none";

  const salesHist = state.sales
    .filter((s) => s.customerId === id && !s.voided)
    .map((s) => ({
      kind: "sale",
      date: s.date || "",
      title: `Чек #${s.number}${s.onCredit || (s.remainder || 0) > 0 ? " · долг" : ""}`,
      meta: `${formatDate(s.date)} · ${(s.items || []).length} поз.`,
      total: s.total,
      rem: saleRemainderAmount(s),
    }));
  const ordersHist = (state.orders || [])
    .filter((o) => o.customerId === id && o.status !== "cancelled")
    .map((o) => {
      const rem =
        o.remainder != null
          ? Math.max(0, Number(o.remainder) || 0)
          : Math.max(0, (Number(o.total) || 0) - (Number(o.paid) || 0));
      return {
        kind: "order",
        date: o.date || "",
        title: `Заказ #${o.number} · ${orderStatusLabel(o.status)}${rem > 0 ? " · долг" : ""}`,
        meta: `Заберёт: ${(o.pickupDate || "").split("-").reverse().join(".") || "—"} · ${(o.items || []).length} поз. · оплатил ${money(o.paid || 0)}`,
        total: o.total,
        rem,
      };
    });
  const history = [...salesHist, ...ordersHist].sort((a, b) =>
    (b.date || "").localeCompare(a.date || "")
  );

  const histEl = document.getElementById("customerHistory");
  if (!history.length) {
    histEl.innerHTML = '<div class="empty">Покупок и заказов нет</div>';
  } else {
    histEl.innerHTML = history
      .map(
        (h) => `
      <div class="list-item">
        <div>
          <div class="title">${escapeHtml(h.title)}</div>
          <div class="meta">${escapeHtml(h.meta)}${h.rem > 0 ? ` · долг ${money(h.rem)}` : ""}</div>
        </div>
        <strong>${money(h.total)}</strong>
      </div>`
      )
      .join("");
  }
  openModal("customerDetailModal");
}

function payDebt() {
  const c = customerById(viewingCustomerId);
  if (!c || !c.debt) return;
  let amount = parseFloat(document.getElementById("payDebtAmount").value) || 0;
  if (amount <= 0) {
    toast("Введите сумму", true);
    return;
  }
  if (amount > c.debt) amount = c.debt;
  c.debt = Math.round((c.debt - amount) * 100) / 100;
  if (!state.debtPayments) state.debtPayments = [];
  state.debtPayments.push({
    id: uid(),
    customerId: c.id,
    customerName: c.name,
    amount,
    date: new Date().toISOString(),
    userId: currentUser?.id,
    userName: currentUser?.name,
  });
  saveState();
  toast(`Принято ${money(amount)}. Остаток долга: ${money(c.debt)}`);
  openCustomerDetail(c.id);
  renderCustomers();
}

// ===================== Reports =====================
function getPeriodSales() {
  const period = document.getElementById("reportPeriod").value;
  const now = new Date();
  let from = null;
  const active = state.sales.filter((s) => !s.voided);
  if (period === "today") {
    from = todayStr();
    return active.filter((s) => saleDay(s.date) >= from);
  }
  if (period === "week") {
    const d = new Date(now);
    d.setDate(d.getDate() - 7);
    from = todayStrFromDate(d);
  } else if (period === "month") {
    const d = new Date(now);
    d.setDate(d.getDate() - 30);
    from = todayStrFromDate(d);
  }
  if (!from) return active.slice();
  return active.filter((s) => saleDay(s.date) >= from);
}

function getPeriodPurchases() {
  const period = document.getElementById("reportPeriod").value;
  const now = new Date();
  let from = null;
  if (period === "today") from = todayStr();
  else if (period === "week") {
    const d = new Date(now);
    d.setDate(d.getDate() - 7);
    from = todayStrFromDate(d);
  } else if (period === "month") {
    const d = new Date(now);
    d.setDate(d.getDate() - 30);
    from = todayStrFromDate(d);
  }
  if (!from) return state.purchases.slice();
  return state.purchases.filter((p) => (p.date || "").slice(0, 10) >= from);
}

function renderReports() {
  if (!isOwner()) return;
  const list = getPeriodSales();
  const purchases = getPeriodPurchases();
  const revenue = list.reduce((a, s) => a + s.total, 0);
  const profit = list.reduce((a, s) => a + (s.profit || 0), 0);
  const count = list.length;
  const avg = count ? revenue / count : 0;
  const purTotal = purchases.reduce((a, p) => a + p.total, 0);
  const debts = state.customers.reduce((a, c) => a + (c.debt || 0), 0);

  document.getElementById("repRevenue").textContent = money(revenue);
  document.getElementById("repProfit").textContent = money(profit);
  document.getElementById("repCount").textContent = count;
  document.getElementById("repAvg").textContent = money(avg);
  document.getElementById("repPurchases").textContent = money(purTotal);
  document.getElementById("repDebts").textContent = money(debts);

  const map = new Map();
  for (const s of list) {
    for (const i of s.items) {
      const key = i.productId || i.name;
      const prev = map.get(key) || { name: i.name, qty: 0, revenue: 0 };
      prev.qty += i.qty;
      prev.revenue += i.price * i.qty;
      map.set(key, prev);
    }
  }
  const top = [...map.values()].sort((a, b) => b.qty - a.qty).slice(0, 15);
  const tbody = document.querySelector("#topProductsTable tbody");
  if (!top.length) {
    tbody.innerHTML = '<tr><td colspan="4" class="empty">Нет данных за период</td></tr>';
    return;
  }
  tbody.innerHTML = top
    .map(
      (t, i) => `
    <tr>
      <td>${i + 1}</td>
      <td>${escapeHtml(t.name)}</td>
      <td>${t.qty}</td>
      <td>${money(t.revenue)}</td>
    </tr>`
    )
    .join("");
}

// ===================== Print =====================
function renderPrintPage() {
  const saleSel = document.getElementById("printSaleSelect");
  if (saleSel) {
    const sales = [...state.sales]
      .filter((s) => !s.voided)
      .sort((a, b) => b.number - a.number)
      .slice(0, 50);
    saleSel.innerHTML =
      '<option value="">— Чек —</option>' +
      sales
        .map(
          (s) =>
            `<option value="${s.id}">#${s.number} · ${money(s.total)} · ${formatDate(s.date)}</option>`
        )
        .join("");
  }

  const purSel = document.getElementById("printPurchaseSelect");
  if (purSel) {
    const purs = [...state.purchases].sort((a, b) => b.number - a.number).slice(0, 50);
    purSel.innerHTML =
      '<option value="">— Закупка —</option>' +
      purs
        .map((p) => {
          const names = (p.items || []).map((i) => i.name).filter(Boolean).join(", ");
          return `<option value="${p.id}">#${p.number} · ${escapeHtml(names.slice(0, 30))} · ${money(p.total)}</option>`;
        })
        .join("");
  }
}

function storeHeaderHtml() {
  const s = state.settings;
  return `
    <div class="center">
      <h1>${escapeHtml(s.storeName)}</h1>
      <div class="meta"><strong>${escapeHtml(OWNER_DISPLAY_NAME)}</strong></div>
      <div class="meta">
        ${s.address ? escapeHtml(s.address) + "<br>" : ""}
        ${s.phone ? "тел. " + escapeHtml(s.phone) + "<br>" : ""}
      </div>
    </div>`;
}

function printHtml(html) {
  const area = document.getElementById("printArea");
  if (!area) {
    toast("Область печати не найдена", true);
    return;
  }
  area.innerHTML = html;
  area.style.display = "block";
  window.print();
  setTimeout(() => {
    area.style.display = "none";
    area.innerHTML = "";
  }, 500);
}

function printReceipt(saleId) {
  const s = state.sales.find((x) => x.id === saleId);
  if (!s) {
    toast("Чек не найден", true);
    return;
  }
  if (s.voided) {
    toast("Нельзя печатать отменённый чек", true);
    return;
  }
  const cust = s.customerId ? customerById(s.customerId) : null;
  const rem = s.remainder != null ? s.remainder : s.onCredit ? s.total : 0;
  const paid = s.paid != null ? s.paid : s.onCredit ? 0 : s.total;
  const qtySum = s.items.reduce((a, i) => a + i.qty, 0);
  const html = `
    <div class="print-doc">
      ${storeHeaderHtml()}
      <div class="center"><strong>ТОВАРНЫЙ ЧЕК №${s.number}</strong></div>
      <div class="meta center">${formatDate(s.date)}${s.sellerName ? " · " + escapeHtml(s.sellerName) : ""}</div>
      ${cust || s.customerName ? `<div class="meta">Имя клиента: ${escapeHtml(cust?.name || s.customerName)}</div>` : ""}
      <table>
        <thead>
          <tr><th>Компания</th><th>Товар</th><th>Кор.</th><th>Вес/кор.</th><th>Цена/кг</th><th>Итого</th></tr>
        </thead>
        <tbody>
          ${s.items
            .map((i) => {
              const pk = i.pricePerKg != null ? i.pricePerKg : null;
              const lt =
                i.lineTotal != null
                  ? i.lineTotal
                  : pk != null
                    ? calcLineTotal(i.qty, i.boxWeight, pk)
                    : i.price * i.qty;
              return `
            <tr>
              <td>${escapeHtml(i.company || "—")}</td>
              <td>${escapeHtml(i.name)}</td>
              <td>${i.qty}</td>
              <td>${i.boxWeight ? weightLabel(i.boxWeight) : "—"}</td>
              <td>${pk != null ? money(pk) : money(i.price)}</td>
              <td>${money(lt)}</td>
            </tr>`;
            })
            .join("")}
        </tbody>
      </table>
      <div class="totals">
        <div>Товаров: ${s.items.length} · Коробок: ${qtySum}</div>
        <div><strong>ИТОГО: ${money(s.total)}</strong></div>
        <div>Получено: ${money(s.received != null ? s.received : paid)}</div>
        ${s.change > 0 ? `<div>Сдача: ${money(s.change)}</div>` : ""}
        ${rem > 0 ? `<div><strong>Долг: ${money(rem)}</strong></div>` : ""}
      </div>
      <div class="footer center">Спасибо за покупку!</div>
    </div>`;
  printHtml(html);
}

function printPriceTags(productIds) {
  let products = state.products;
  if (productIds?.length) {
    products = state.products.filter((p) => productIds.includes(p.id));
  }
  if (!products.length) {
    toast("Нет товаров для ценников", true);
    return;
  }
  const tags = products
    .map(
      (p) => `
    <div class="price-tag">
      <div class="tag-name">${escapeHtml(p.name)}</div>
      <div class="tag-sku">${escapeHtml(p.sku)}</div>
      <div class="tag-price">${money(p.price)}</div>
      <div class="tag-store">${escapeHtml(state.settings.storeName)}</div>
    </div>`
    )
    .join("");
  printHtml(`<div class="print-doc"><div class="price-tags">${tags}</div></div>`);
}

function printInvoice(purchaseId) {
  const p = state.purchases.find((x) => x.id === purchaseId);
  if (!p) {
    toast("Закупка не найдена", true);
    return;
  }
  const firm = p.firmName || p.company || "—";
  const boxes = (p.items || []).reduce((s, i) => s + (Number(i.qty) || 0), 0);
  const total = Number(p.total) || 0;
  const html = `
    <div class="print-doc">
      ${storeHeaderHtml()}
      <div class="center"><strong>ЗАКУПКА №${p.number}</strong></div>
      <div class="meta">
        Дата: ${(p.date || "").slice(0, 10).split("-").reverse().join(".")}<br>
        Фирма: ${escapeHtml(firm)}<br>
      </div>
      <table>
        <thead>
          <tr><th>№</th><th>Товар</th><th>Коробок</th><th>Вес (кг)</th><th>Цена/кг</th><th>Сумма</th></tr>
        </thead>
        <tbody>
          ${(p.items || [])
            .map((i, idx) => {
              const pk = i.pricePerKg != null ? i.pricePerKg : i.price;
              const lineSum =
                i.lineTotal != null
                  ? i.lineTotal
                  : calcPurchaseLineTotal(i.qty, i.boxWeight, pk != null ? pk : 0);
              return `
            <tr>
              <td>${idx + 1}</td>
              <td>${escapeHtml(i.name)}</td>
              <td>${i.qty}</td>
              <td>${i.boxWeight != null ? i.boxWeight : "—"}</td>
              <td>${pk != null ? money(pk) : "—"}</td>
              <td>${money(lineSum)}</td>
            </tr>`;
            })
            .join("")}
        </tbody>
      </table>
      <div class="totals">
        <div>Коробок всего: ${boxes}</div>
        <div><strong>ИТОГО: ${money(total)}</strong></div>
      </div>
    </div>`;
  printHtml(html);
}

// ===================== Users =====================
function renderUsers() {
  if (!isOwner()) return;
  const tbody = document.querySelector("#usersTable tbody");
  tbody.innerHTML = state.users
    .map(
      (u) => `
    <tr>
      <td><strong>${escapeHtml(u.name)}</strong></td>
      <td><code>${escapeHtml(u.login)}</code></td>
      <td>${u.role === "owner" ? "Владелец" : "Продавец"}</td>
      <td class="actions">
        <button class="btn btn-ghost btn-sm" data-edit-user="${u.id}">Изм.</button>
        ${
          u.id !== currentUser.id
            ? `<button class="btn btn-danger btn-sm" data-del-user="${u.id}">Удал.</button>`
            : ""
        }
      </td>
    </tr>`
    )
    .join("");
}

function openUserModal(u = null) {
  document.getElementById("userModalTitle").textContent = u ? "Пользователь" : "Новый пользователь";
  document.getElementById("userId").value = u ? u.id : "";
  document.getElementById("userName").value = u ? u.name : "";
  document.getElementById("userLogin").value = u ? u.login : "";
  document.getElementById("userPassword").value = "";
  document.getElementById("userPassword").placeholder = u
    ? "Оставьте пустым, чтобы не менять"
    : "Пароль";
  document.getElementById("userPassword").required = !u;
  document.getElementById("userRole").value = u ? u.role : "seller";
  openModal("userModal");
}

function saveUser(e) {
  e.preventDefault();
  const id = document.getElementById("userId").value;
  const name = document.getElementById("userName").value.trim();
  const login = document.getElementById("userLogin").value.trim();
  const password = document.getElementById("userPassword").value;
  const role = document.getElementById("userRole").value;

  if (!name || !login) {
    toast("Заполните имя и логин", true);
    return;
  }

  const dup = state.users.find((u) => u.login.toLowerCase() === login.toLowerCase() && u.id !== id);
  if (dup) {
    toast("Логин уже занят", true);
    return;
  }

  if (id) {
    const u = state.users.find((x) => x.id === id);
    if (u) {
      u.name = name;
      u.login = login;
      u.role = role;
      if (password) u.password = password;
    }
  } else {
    if (!password) {
      toast("Укажите пароль", true);
      return;
    }
    state.users.push({
      id: "u" + state.nextUserId++,
      name,
      login,
      password,
      role,
    });
  }
  saveState();
  closeModal("userModal");
  renderUsers();
  toast("Сохранено");
}

function deleteUser(id) {
  if (id === currentUser.id) {
    toast("Нельзя удалить себя", true);
    return;
  }
  if (state.users.filter((u) => u.role === "owner").length <= 1) {
    const u = state.users.find((x) => x.id === id);
    if (u?.role === "owner") {
      toast("Нужен хотя бы один владелец", true);
      return;
    }
  }
  if (!confirm("Удалить пользователя?")) return;
  state.users = state.users.filter((u) => u.id !== id);
  saveState();
  renderUsers();
  toast("Удалено");
}

// ===================== Settings =====================
function renderSettings() {
  document.getElementById("settingStoreName").value = state.settings.storeName || "";
  document.getElementById("settingCurrency").value = CURRENCY;
  document.getElementById("settingAddress").value = state.settings.address || "";
  document.getElementById("settingPhone").value = state.settings.phone || "";
  document.getElementById("settingLowStock").value = state.settings.lowStock ?? 5;
}

function saveSettings() {
  state.settings.storeName =
    document.getElementById("settingStoreName").value.trim() || "Chocolate market";
  state.settings.currency = CURRENCY;
  state.settings.address = document.getElementById("settingAddress").value.trim();
  state.settings.phone = document.getElementById("settingPhone").value.trim();
  state.settings.lowStock = parseInt(document.getElementById("settingLowStock").value, 10) || 0;
  saveState();
  setStoreNameDisplays(state.settings.storeName);
  toast("Настройки сохранены");
}

function exportData() {
  const blob = new Blob([JSON.stringify(state, null, 2)], { type: "application/json" });
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = `magazin-backup-${todayStr()}.json`;
  a.click();
  URL.revokeObjectURL(a.href);
  toast("Файл сохранён");
}

function importData(file) {
  const reader = new FileReader();
  reader.onload = () => {
    try {
      const data = JSON.parse(reader.result);
      if (!Array.isArray(data.products)) throw new Error("bad");
      if (!confirm("Заменить все текущие данные импортом?")) return;
      state = {
        ...structuredClone(DEFAULT_STATE),
        ...data,
        settings: { ...DEFAULT_STATE.settings, ...(data.settings || {}) },
        users: data.users?.length ? data.users : structuredClone(DEFAULT_USERS),
      };
      saveState();
      cart = [];
      saleLines = [];
      salesFormOpen = false;
      showPage("dashboard");
      toast("Данные загружены");
    } catch {
      toast("Не удалось прочитать файл", true);
    }
  };
  reader.readAsText(file);
}

function loadDemo() {
  if (!confirm("Добавить тестовые товары (Roshen, Konti, Amiri, Shirin)?")) return;

  if (!state.suppliers.some((s) => s.name === "ООО Сладкий опт")) {
    state.suppliers.push({
      id: "s" + state.nextSupplierId++,
      name: "ООО Сладкий опт",
      phone: "+992 90 111-22-33",
      contact: "Иван",
      notes: "Roshen, Konti, Amiri, Shirin",
    });
  }

  if (!state.customers.some((c) => c.name === "Каримов Али")) {
    state.customers.push({
      id: "c" + state.nextCustomerId++,
      name: "Каримов Али",
      phone: "+992 90 555-44-33",
      notes: "Постоянный оптовик",
      debt: 0,
      purchaseCount: 0,
    });
  }

  let added = 0;
  for (const d of getDemoProducts()) {
    if (state.products.some((p) => p.sku === d.sku)) continue;
    state.products.push({ id: "p" + state.nextProductId++, ...d });
    added++;
  }
  state.settings.currency = CURRENCY;
  saveState();
  toast(added ? `Добавлено товаров: ${added}` : "Все тестовые товары уже есть");
  selectedCompany = null;
  salesFormOpen = false;
  showPage("products");
}

function resetAll() {
  if (!confirm("Удалить ВСЕ данные? Это нельзя отменить.")) return;
  if (!confirm("Точно очистить всё?")) return;
  state = structuredClone(DEFAULT_STATE);
  cart = [];
  saleLines = [];
  salesFormOpen = false;
  selectedProductIds.clear();
  selectedCompany = null;
  ensureSeedProducts(); // снова загрузить тестовые товары
  saveState();
  showPage("dashboard");
  toast("Данные очищены · тестовые товары загружены");
}

// ===================== Clock =====================
function tickClock() {
  const el = document.getElementById("clock");
  if (!el) return;
  el.textContent = new Date().toLocaleString("ru-RU", {
    weekday: "short",
    day: "numeric",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
  });
}

// ===================== Events =====================
function init() {
  try {
    if (!state || typeof state !== "object") {
      state = structuredClone(DEFAULT_STATE);
    }
    if (!Array.isArray(state.sales)) state.sales = [];
    if (!Array.isArray(state.products)) state.products = [];
    if (!Array.isArray(state.purchases)) state.purchases = [];
    if (!Array.isArray(state.orders)) state.orders = [];
    if (!state.nextOrderId) state.nextOrderId = 1;
    if (!Array.isArray(state.customers)) state.customers = [];
    if (!Array.isArray(state.debtPayments)) state.debtPayments = [];

    // если каталог пуст — тестовые товары
    if (ensureSeedProducts()) {
      console.info("Chocolate market: загружены тестовые товары");
    }
    setStoreNameDisplays(state.settings?.storeName || "Chocolate market");
    fillLoginUsers();

    document.getElementById("loginForm")?.addEventListener("submit", (e) => {
      e.preventDefault();
      const id = document.getElementById("loginUser")?.value;
      const pass = document.getElementById("loginPass")?.value;
      const user = state.users.find((u) => u.id === id);
      if (!user || user.password !== pass) {
        toast("Неверный пароль", true);
        return;
      }
      loginAs(user);
    });

    document.getElementById("btnLogout")?.addEventListener("click", logout);

  document.querySelectorAll(".nav-btn").forEach((btn) => {
    btn.addEventListener("click", () => showPage(btn.dataset.page));
  });

  document.querySelectorAll("[data-close]").forEach((btn) => {
    btn.addEventListener("click", () => closeModal(btn.dataset.close));
  });

  document.querySelectorAll(".modal-backdrop").forEach((bd) => {
    bd.addEventListener("click", (e) => {
      if (e.target === bd) bd.hidden = true;
    });
  });

  // Продажи: новая форма
  document.getElementById("btnNewSale")?.addEventListener("click", () => openNewSaleForm());
  document.getElementById("btnExportSalesExcel")?.addEventListener("click", exportSalesExcel);
  document.getElementById("btnBackSalesHome")?.addEventListener("click", () => {
    const hasData = saleLines.some((l) => (l.name || "").trim());
    if (hasData && !confirm("Закрыть форму? Несохранённые позиции будут сброшены.")) {
      return;
    }
    saleLines = [];
    closeSaleForm();
  });
  document.getElementById("btnAddSaleLine")?.addEventListener("click", () => addSaleLineRow(true));
  document.getElementById("btnClearCart")?.addEventListener("click", () => {
    if (confirm("Очистить все позиции?")) clearCart();
  });
  document.getElementById("btnCheckout")?.addEventListener("click", checkout);
  document.getElementById("posPaidAmount")?.addEventListener("input", updateSaleTotals);

  // Имя клиента — автоподсказки
  const clientNameInput = document.getElementById("posCustomerName");
  clientNameInput?.addEventListener("input", () => {
    showClientNameDropdown(clientNameInput.value);
    updateSaleTotals();
  });
  clientNameInput?.addEventListener("focus", () => {
    if (clientNameInput.value.trim()) showClientNameDropdown(clientNameInput.value);
  });
  clientNameInput?.addEventListener("keydown", (e) => {
    if (e.key === "Escape") hideClientNameDropdown();
  });
  document.getElementById("clientNameDropdown")?.addEventListener("click", (e) => {
    const btn = e.target.closest("[data-pick-client-id]");
    if (!btn) return;
    const c = customerById(btn.getAttribute("data-pick-client-id"));
    if (clientNameInput && c) clientNameInput.value = c.name;
    hideClientNameDropdown();
    updateSaleTotals();
  });
  document.addEventListener("click", (e) => {
    if (!e.target.closest(".client-name-wrap")) hideClientNameDropdown();
  });
  document.getElementById("btnPayFull")?.addEventListener("click", () => {
    const el = document.getElementById("posPaidAmount");
    if (el) {
      el.value = String(Math.round(calcSaleTotals().total * 100) / 100);
      updateSaleTotals();
    }
  });
  document.getElementById("btnSuccessPrint")?.addEventListener("click", () => {
    if (lastCheckoutSaleId) printReceipt(lastCheckoutSaleId);
  });
  document.getElementById("btnSuccessHistory")?.addEventListener("click", () => {
    closeModal("checkoutSuccessModal");
    salesFormOpen = false;
    showPage("sales");
  });
  document.getElementById("btnSuccessClose")?.addEventListener("click", () => {
    closeModal("checkoutSuccessModal");
  });

  // Свободные строки продажи (без каталога)
  const saleLinesBody = document.getElementById("saleLinesBody");
  const refreshLineSum = (line) => {
    if (!line) return;
    const s = calcLineTotal(line.boxes, line.boxWeight, line.price);
    const sumEl = document.querySelector(`[data-sum="${line.rowId}"]`);
    const formulaEl = document.querySelector(`[data-box-price="${line.rowId}"]`);
    if (sumEl) sumEl.textContent = money(s);
    if (formulaEl) {
      formulaEl.textContent = `${line.boxes || 0} × ${line.boxWeight || 0} × ${line.price || 0} = ${s}`;
    }
  };
  saleLinesBody?.addEventListener("input", (e) => {
    const nameInp = e.target.closest(".sale-name-input");
    if (nameInp) {
      const line = getSaleLine(nameInp.dataset.row);
      if (line) line.name = nameInp.value;
      updateSaleTotals();
      return;
    }
    const boxes = e.target.closest(".sale-boxes");
    const price = e.target.closest(".sale-price");
    if (boxes) {
      const line = getSaleLine(boxes.dataset.row);
      if (line) {
        const b = parseInt(boxes.value, 10);
        line.boxes = Number.isFinite(b) && b > 0 ? b : 0;
        refreshLineSum(line);
      }
      updateSaleTotals();
    }
    if (price) {
      const line = getSaleLine(price.dataset.row);
      if (line) {
        const pr = parseFloat(price.value);
        line.price = Number.isFinite(pr) && pr >= 0 ? pr : 0;
        refreshLineSum(line);
      }
      updateSaleTotals();
    }
  });
  saleLinesBody?.addEventListener("change", (e) => {
    const weight = e.target.closest(".sale-weight");
    if (weight) {
      const line = getSaleLine(weight.dataset.row);
      if (line) {
        line.boxWeight = Math.min(30, Math.max(1, parseInt(weight.value, 10) || 5));
        refreshLineSum(line);
      }
      updateSaleTotals();
    }
  });
  saleLinesBody?.addEventListener("click", (e) => {
    const rem = e.target.closest("[data-remove-line]");
    if (rem) removeSaleLine(rem.dataset.removeLine);
  });

  // Dashboard quick actions
  document.getElementById("btnDashSales")?.addEventListener("click", () => {
    salesFormOpen = false;
    showPage("sales");
  });
  document.getElementById("btnDashProducts")?.addEventListener("click", () => {
    selectedCompany = null;
    showPage("products");
  });
  document.getElementById("btnDashAddProduct")?.addEventListener("click", () => {
    selectedCompany = null;
    showPage("products");
    openProductModal();
  });
  document.getElementById("btnDashPurchases")?.addEventListener("click", () => showPage("purchases"));
  document.getElementById("btnDashOrders")?.addEventListener("click", () => showPage("orders"));
  document.getElementById("btnDashCustomers")?.addEventListener("click", () => showPage("customers"));
  document.getElementById("dashCompanies")?.addEventListener("click", (e) => {
    const btn = e.target.closest("[data-dash-company]");
    if (!btn) return;
    showPage("products");
    showCompanyProducts(btn.dataset.dashCompany);
  });

  // Products
  document.getElementById("btnAddProduct")?.addEventListener("click", () => openProductModal());
  document.getElementById("btnAddProductInCompany")?.addEventListener("click", () =>
    openProductModal(null, selectedCompany)
  );
  document.getElementById("btnBackCompanies")?.addEventListener("click", () => showCompaniesView());
  document.getElementById("productForm")?.addEventListener("submit", saveProduct);
  document.getElementById("companySearch")?.addEventListener("input", () => renderCompanyCards());
  document.getElementById("productSearch")?.addEventListener("input", (e) =>
    renderProductList(e.target.value)
  );
  document.getElementById("companiesGrid")?.addEventListener("click", (e) => {
    const btn = e.target.closest("[data-open-company]");
    if (btn) showCompanyProducts(btn.dataset.openCompany);
  });
  document.querySelector("#productsTable")?.addEventListener("click", (e) => {
    const edit = e.target.closest("[data-edit-prod]");
    const del = e.target.closest("[data-del-prod]");
    if (edit) openProductModal(productById(edit.dataset.editProd));
    if (del) deleteProduct(del.dataset.delProd);
  });
  document.querySelector("#productsTable")?.addEventListener("change", (e) => {
    if (e.target.classList.contains("prod-check")) {
      if (e.target.checked) selectedProductIds.add(e.target.dataset.id);
      else selectedProductIds.delete(e.target.dataset.id);
    }
  });
  document.getElementById("checkAllProducts")?.addEventListener("change", (e) => {
    document.querySelectorAll(".prod-check").forEach((cb) => {
      cb.checked = e.target.checked;
      if (e.target.checked) selectedProductIds.add(cb.dataset.id);
      else selectedProductIds.delete(cb.dataset.id);
    });
  });
  document.getElementById("btnPrintSelectedTags")?.addEventListener("click", () => {
    const ids = [...selectedProductIds];
    printPriceTags(ids.length ? ids : null);
  });

  // Sales history
  document.getElementById("btnFilterSales")?.addEventListener("click", renderSales);
  document.getElementById("salesSearch")?.addEventListener("input", () => renderSales());
  document.getElementById("salesTypeFilter")?.addEventListener("change", renderSales);
  document.getElementById("salesDateFrom")?.addEventListener("change", renderSales);
  document.getElementById("salesDateTo")?.addEventListener("change", renderSales);
  document.getElementById("btnSalesToday")?.addEventListener("click", () => setSalesPeriod(1));
  document.getElementById("btnSalesWeek")?.addEventListener("click", () => setSalesPeriod(7));
  document.getElementById("btnSalesAll")?.addEventListener("click", () => setSalesPeriod(null));
  document.querySelector("#salesTable")?.addEventListener("click", (e) => {
    const open = e.target.closest("[data-sale]");
    const print = e.target.closest("[data-print-sale]");
    if (open) openSale(open.dataset.sale);
    if (print) printReceipt(print.dataset.printSale);
  });
  document.getElementById("btnPrintThisSale")?.addEventListener("click", () => {
    if (viewingSaleId) printReceipt(viewingSaleId);
  });
  document.getElementById("btnVoidSale")?.addEventListener("click", voidSale);

  // Suppliers
  document.getElementById("btnAddSupplier")?.addEventListener("click", () => openSupplierModal());
  document.getElementById("supplierForm")?.addEventListener("submit", saveSupplier);
  document.querySelector("#suppliersTable")?.addEventListener("click", (e) => {
    const edit = e.target.closest("[data-edit-sup]");
    const del = e.target.closest("[data-del-sup]");
    if (edit) openSupplierModal(supplierById(edit.dataset.editSup));
    if (del) deleteSupplier(del.dataset.delSup);
  });

  // Purchases — дата · фирма · товар · коробки · вес
  document.getElementById("btnAddPurchase")?.addEventListener("click", openPurchaseModal);
  document.getElementById("btnExportPurchasesExcel")?.addEventListener("click", exportPurchasesExcel);
  document.getElementById("btnBackPurchasesHome")?.addEventListener("click", () => {
    const has =
      purchaseLines.some((l) => (l.name || "").trim()) ||
      (document.getElementById("purchaseFirmName")?.value || "").trim();
    if (has && !confirm("Закрыть? Несохранённые данные пропадут.")) return;
    closePurchaseForm();
  });
  document.getElementById("btnAddPurchaseLine")?.addEventListener("click", () => addPurchaseLine());
  document.getElementById("btnSavePurchase")?.addEventListener("click", () => savePurchase());
  document.getElementById("btnClearPurchase")?.addEventListener("click", clearPurchaseForm);
  document.getElementById("purchaseFirmName")?.addEventListener("input", updatePurchaseTotal);

  const purBody = document.getElementById("purchaseLines");
  purBody?.addEventListener("input", (e) => {
    const name = e.target.closest(".pur-name");
    const qty = e.target.closest(".pur-qty");
    const weight = e.target.closest(".pur-weight");
    const price = e.target.closest(".pur-price");
    if (name) {
      const line = getPurchaseLine(name.dataset.row);
      if (line) line.name = name.value;
      updatePurchaseTotal();
    }
    if (qty) {
      const line = getPurchaseLine(qty.dataset.row);
      if (line) {
        const raw = (qty.value || "").trim();
        if (raw === "") line.qty = "";
        else {
          const q = parseInt(raw, 10);
          line.qty = Number.isFinite(q) && q > 0 ? q : "";
        }
      }
      updatePurchaseTotal();
    }
    if (weight) {
      const line = getPurchaseLine(weight.dataset.row);
      if (line) {
        const raw = (weight.value || "").trim();
        if (raw === "") line.boxWeight = "";
        else {
          const w = parseFloat(raw);
          line.boxWeight = Number.isFinite(w) && w > 0 ? w : "";
        }
      }
      updatePurchaseTotal();
    }
    if (price) {
      const line = getPurchaseLine(price.dataset.row);
      if (line) {
        const raw = (price.value || "").trim();
        if (raw === "") line.price = "";
        else {
          const p = parseFloat(raw);
          line.price = Number.isFinite(p) && p >= 0 ? p : "";
        }
      }
      updatePurchaseTotal();
    }
  });
  purBody?.addEventListener("click", (e) => {
    const rem = e.target.closest("[data-remove-pur]");
    if (rem) removePurchaseLine(rem.dataset.removePur);
  });

  document.querySelector("#purchasesTable")?.addEventListener("click", (e) => {
    const view = e.target.closest("[data-view-pur]");
    const del = e.target.closest("[data-del-pur]");
    if (view) openPurchase(view.dataset.viewPur);
    if (del) deletePurchase(del.dataset.delPur);
  });
  document.getElementById("btnPrintThisPurchase")?.addEventListener("click", () => {
    if (viewingPurchaseId) printInvoice(viewingPurchaseId);
  });

  // Заказчики
  document.getElementById("btnNewOrder")?.addEventListener("click", openOrderForm);
  document.getElementById("btnExportOrdersExcel")?.addEventListener("click", exportOrdersExcel);
  document.getElementById("btnBackOrdersHome")?.addEventListener("click", () => {
    const has =
      orderLines.some((l) => (l.name || "").trim()) ||
      (document.getElementById("orderCustomerName")?.value || "").trim();
    if (has && !confirm("Закрыть? Несохранённые данные пропадут.")) return;
    closeOrderForm();
  });
  document.getElementById("btnAddOrderLine")?.addEventListener("click", () => addOrderLine());
  document.getElementById("btnSaveOrder")?.addEventListener("click", () => saveOrder());
  document.getElementById("btnClearOrder")?.addEventListener("click", clearOrderForm);
  document.getElementById("orderCustomerName")?.addEventListener("input", updateOrderTotal);
  document.getElementById("orderPickupDate")?.addEventListener("change", updateOrderTotal);
  document.getElementById("orderPaid")?.addEventListener("input", updateOrderTotal);
  document.getElementById("ordersSearch")?.addEventListener("input", () => renderOrdersList());
  document.getElementById("ordersStatusFilter")?.addEventListener("change", () => {
    ordersOnlyTodayPickup = false;
    renderOrdersList();
  });
  document.getElementById("btnFilterOrders")?.addEventListener("click", () => renderOrdersList());
  document.getElementById("btnOrdersTodayPickup")?.addEventListener("click", () => {
    ordersOnlyTodayPickup = true;
    const sel = document.getElementById("ordersStatusFilter");
    if (sel) sel.value = "waiting";
    renderOrdersList();
  });
  document.getElementById("btnOrderPickedUp")?.addEventListener("click", () => {
    if (viewingOrderId) markOrderPickedUp(viewingOrderId);
  });
  document.getElementById("btnOrderCancel")?.addEventListener("click", () => {
    if (viewingOrderId) cancelOrder(viewingOrderId);
  });

  const ordBody = document.getElementById("orderLinesBody");
  ordBody?.addEventListener("input", (e) => {
    const name = e.target.closest(".ord-name");
    const qty = e.target.closest(".ord-qty");
    const price = e.target.closest(".ord-price");
    if (name) {
      const line = getOrderLine(name.dataset.row);
      if (line) line.name = name.value;
      updateOrderTotal();
    }
    if (qty) {
      const line = getOrderLine(qty.dataset.row);
      if (line) {
        const raw = (qty.value || "").trim();
        if (raw === "") line.qty = "";
        else {
          const q = parseInt(raw, 10);
          line.qty = Number.isFinite(q) && q > 0 ? q : "";
        }
      }
      updateOrderTotal();
    }
    if (price) {
      const line = getOrderLine(price.dataset.row);
      if (line) {
        const raw = (price.value || "").trim();
        if (raw === "") line.price = "";
        else {
          const p = parseFloat(raw);
          line.price = Number.isFinite(p) && p >= 0 ? p : "";
        }
      }
      updateOrderTotal();
    }
  });
  ordBody?.addEventListener("change", (e) => {
    const weight = e.target.closest(".ord-weight");
    if (weight) {
      const line = getOrderLine(weight.dataset.row);
      if (line) {
        line.boxWeight = Math.min(30, Math.max(1, parseInt(weight.value, 10) || 5));
      }
      updateOrderTotal();
    }
  });
  ordBody?.addEventListener("click", (e) => {
    const rem = e.target.closest("[data-remove-ord]");
    if (rem) removeOrderLine(rem.dataset.removeOrd);
  });

  document.querySelector("#ordersTable")?.addEventListener("click", (e) => {
    const view = e.target.closest("[data-view-ord]");
    const pickup = e.target.closest("[data-pickup-ord]");
    const del = e.target.closest("[data-del-ord]");
    if (view) openOrder(view.dataset.viewOrd);
    if (pickup) markOrderPickedUp(pickup.dataset.pickupOrd);
    if (del) deleteOrder(del.dataset.delOrd);
  });

  // Customers
  document.getElementById("btnAddCustomer")?.addEventListener("click", () => openCustomerModal());
  document.getElementById("btnExportCustomersExcel")?.addEventListener("click", exportCustomersExcel);
  document.getElementById("customerForm")?.addEventListener("submit", saveCustomer);
  document.getElementById("customerSearch")?.addEventListener("input", (e) =>
    renderCustomers(e.target.value)
  );
  document.querySelector("#customersTable")?.addEventListener("click", (e) => {
    const view = e.target.closest("[data-view-cust]");
    const edit = e.target.closest("[data-edit-cust]");
    const del = e.target.closest("[data-del-cust]");
    if (view) openCustomerDetail(view.dataset.viewCust);
    if (edit) openCustomerModal(customerById(edit.dataset.editCust));
    if (del) deleteCustomer(del.dataset.delCust);
  });
  document.getElementById("btnPayDebt")?.addEventListener("click", payDebt);

  // Reports
  document.getElementById("reportPeriod")?.addEventListener("change", renderReports);

  // Print
  document.getElementById("btnPrintReceipt")?.addEventListener("click", () => {
    const id = document.getElementById("printSaleSelect")?.value;
    if (!id) return toast("Выберите чек", true);
    printReceipt(id);
  });
  document.getElementById("btnPrintTags")?.addEventListener("click", () => {
    const ids = [...selectedProductIds];
    printPriceTags(ids.length ? ids : null);
  });
  document.getElementById("btnPrintInvoice")?.addEventListener("click", () => {
    const id = document.getElementById("printPurchaseSelect")?.value;
    if (!id) return toast("Выберите закупку", true);
    printInvoice(id);
  });

  // Users
  document.getElementById("btnAddUser")?.addEventListener("click", () => openUserModal());
  document.getElementById("userForm")?.addEventListener("submit", saveUser);
  document.querySelector("#usersTable")?.addEventListener("click", (e) => {
    const edit = e.target.closest("[data-edit-user]");
    const del = e.target.closest("[data-del-user]");
    if (edit) openUserModal(state.users.find((u) => u.id === edit.dataset.editUser));
    if (del) deleteUser(del.dataset.delUser);
  });

  // Settings
  document.getElementById("btnSaveSettings")?.addEventListener("click", saveSettings);
  document.getElementById("btnExport")?.addEventListener("click", exportData);
  document.getElementById("btnImport")?.addEventListener("click", () =>
    document.getElementById("importFile")?.click()
  );
  document.getElementById("importFile")?.addEventListener("change", (e) => {
    const f = e.target.files?.[0];
    if (f) importData(f);
    e.target.value = "";
  });
  document.getElementById("btnDemo")?.addEventListener("click", loadDemo);
  document.getElementById("btnReset")?.addEventListener("click", resetAll);

  const salesTo = document.getElementById("salesDateTo");
  const salesFrom = document.getElementById("salesDateFrom");
  if (salesTo) salesTo.value = todayStr();
  if (salesFrom) salesFrom.value = todayStr();
  tickClock();
  setInterval(tickClock, 30000);

  if (!tryRestoreSession()) {
    const ls = document.getElementById("loginScreen");
    const ap = document.getElementById("appShell");
    if (ls) ls.hidden = false;
    if (ap) ap.hidden = true;
  }
  } catch (err) {
    console.error("init failed", err);
    alert("Ошибка запуска: " + (err?.message || err));
  }
}

document.addEventListener("DOMContentLoaded", init);
