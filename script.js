const money = new Intl.NumberFormat("en-US", {
  style: "currency",
  currency: "USD",
  maximumFractionDigits: 0
});

const percent = new Intl.NumberFormat("en-US", {
  maximumFractionDigits: 1,
  minimumFractionDigits: 1
});

const state = {
  period: "week",
  user: null,
  pendingMfa: null,
  targets: {
    food: 28,
    beverage: 23,
    labor: 34
  },
  totals: {
    week: {
      sales: 18420,
      labor: 6950,
      deliverySales: 4260,
      deliveryFees: 1215
    },
    month: {
      sales: 72900,
      labor: 25800,
      deliverySales: 16940,
      deliveryFees: 4730
    }
  },
  delivery: [
    { name: "DoorDash", sales: 1820, fees: 547 },
    { name: "Uber Eats", sales: 1410, fees: 423 },
    { name: "Grubhub", sales: 760, fees: 190 },
    { name: "Toast Online", sales: 270, fees: 55 }
  ],
  purchases: [
    { date: "2026-05-18", vendor: "Sysco", category: "Food", source: "CSV invoice", amount: 2410 },
    { date: "2026-05-19", vendor: "Southern Produce", category: "Food", source: "Email invoice", amount: 870 },
    { date: "2026-05-20", vendor: "Craft Beverage Co.", category: "Beverage", source: "Manual", amount: 1285 },
    { date: "2026-05-21", vendor: "Restaurant Depot", category: "Food", source: "Receipt photo", amount: 520 },
    { date: "2026-05-22", vendor: "Local Bakery", category: "Food", source: "PDF invoice", amount: 355 }
  ],
  monthlyPurchases: [
    { category: "Food", amount: 20110 },
    { category: "Beverage", amount: 7180 },
    { category: "Paper", amount: 2880 },
    { category: "Cleaning", amount: 940 }
  ]
};

const demoUser = {
  email: "owner@demobistro.com",
  phone: "(555) 214-8900",
  password: "cost1234",
  role: "Owner",
  mfaMethod: "email"
};

const metricConfig = [
  { key: "sales", label: "Sales to date", type: "money" },
  { key: "foodPurchases", label: "Food purchases", type: "money" },
  { key: "beveragePurchases", label: "Beverage purchases", type: "money" },
  { key: "labor", label: "Labor cost", type: "money" },
  { key: "foodPct", label: "Food cost", type: "percent", target: "food" },
  { key: "beveragePct", label: "Beverage cost", type: "percent", target: "beverage" },
  { key: "laborPct", label: "Labor", type: "percent", target: "labor" },
  { key: "primePct", label: "Prime cost", type: "percent", target: "prime" }
];

const integrations = [
  ["Toast", "Connected"],
  ["Square", "Connected"],
  ["Manual sales", "Fallback"],
  ["CSV invoices", "MVP"],
  ["PDF invoices", "MVP"],
  ["Email invoices", "MVP"],
  ["Sysco", "Setup-ready"],
  ["US Foods", "Setup-ready"],
  ["PFG", "Setup-ready"],
  ["KitchenHub", "Next"],
  ["Heartland", "Later"],
  ["DoorDash", "Via hub"],
  ["Uber Eats", "Via hub"]
];

const suppliers = [
  {
    name: "Sysco",
    status: "Setup-ready",
    strength: "Large broadline supplier with digital ordering and a developer portal signal.",
    viableMethods: ["Direct API or partner API", "EDI invoice feed", "CSV/portal export", "Email invoice forwarding", "PDF invoice parsing"],
    notes: "Treat direct API access as approval-based. MVP should support invoice forwarding and portal exports immediately."
  },
  {
    name: "US Foods",
    status: "Setup-ready",
    strength: "Broadline supplier with customer tools and supplier portal workflows.",
    viableMethods: ["EDI invoice feed", "CSV/portal export", "Email invoice forwarding", "PDF invoice parsing", "Partner integration"],
    notes: "Most reliable MVP path is CSV/PDF/email intake, with EDI or partner connections for larger customers."
  },
  {
    name: "Performance Food Group",
    status: "Setup-ready",
    strength: "Broadline supplier where invoice feeds are commonly handled through account-specific or platform-specific workflows.",
    viableMethods: ["EDI invoice feed", "CSV/portal export", "Email invoice forwarding", "PDF invoice parsing"],
    notes: "Build as an assisted setup: account number, operating company, invoice feed request, and fallback uploads."
  },
  {
    name: "Gordon Food Service",
    status: "Upload-first",
    strength: "Important broadline supplier for regional operators.",
    viableMethods: ["CSV/portal export", "Email invoice forwarding", "PDF invoice parsing", "Manual entry"],
    notes: "Add direct integration after confirming customer demand and export availability."
  },
  {
    name: "Restaurant Depot",
    status: "Receipt-first",
    strength: "Common emergency and wholesale purchase source.",
    viableMethods: ["Receipt photo", "Manual entry", "CSV upload"],
    notes: "Prioritize fast mobile receipt capture and category presets."
  },
  {
    name: "Local Produce Vendor",
    status: "Universal",
    strength: "High-frequency invoices with inconsistent formats.",
    viableMethods: ["Email invoice forwarding", "PDF invoice parsing", "Manual entry", "Photo receipt"],
    notes: "Vendor templates and recurring category rules matter more than direct API access."
  },
  {
    name: "Bakery, Meat, Seafood",
    status: "Universal",
    strength: "Specialty vendors are critical for true food cost.",
    viableMethods: ["Email invoice forwarding", "PDF invoice parsing", "CSV upload", "Manual entry"],
    notes: "Map recurring items once, then auto-categorize future invoices."
  },
  {
    name: "Beverage Distributor",
    status: "Universal",
    strength: "Needed for separate beverage cost and prime-cost reporting.",
    viableMethods: ["Email invoice forwarding", "CSV/portal export", "PDF invoice parsing", "Manual entry"],
    notes: "Keep beverage, NA beverage, deposits, and delivery fees distinct."
  }
];

function totalsForPeriod() {
  const base = state.totals[state.period];
  const multiplier = state.period === "week" ? 1 : 1;
  const foodPurchases = state.period === "week"
    ? sumCategory("Food", state.purchases)
    : sumMonthlyCategory("Food");
  const beveragePurchases = state.period === "week"
    ? sumCategory("Beverage", state.purchases)
    : sumMonthlyCategory("Beverage");

  return {
    ...base,
    foodPurchases: foodPurchases * multiplier,
    beveragePurchases: beveragePurchases * multiplier,
    foodPct: safePct(foodPurchases, base.sales),
    beveragePct: safePct(beveragePurchases, base.sales),
    laborPct: safePct(base.labor, base.sales),
    primePct: safePct(foodPurchases + beveragePurchases + base.labor, base.sales)
  };
}

function sumCategory(category, rows) {
  return rows
    .filter((row) => row.category.toLowerCase() === category.toLowerCase())
    .reduce((sum, row) => sum + Number(row.amount || 0), 0);
}

function sumMonthlyCategory(category) {
  return state.monthlyPurchases
    .filter((row) => row.category.toLowerCase() === category.toLowerCase())
    .reduce((sum, row) => sum + row.amount, 0);
}

function safePct(part, whole) {
  return whole > 0 ? (part / whole) * 100 : 0;
}

function formatMetric(value, type) {
  return type === "money" ? money.format(value) : `${percent.format(value)}%`;
}

function render() {
  const totals = totalsForPeriod();
  renderAuthState();
  renderMetrics(totals);
  renderAlerts(totals);
  renderBars(totals);
  renderDelivery();
  renderPurchases();
  renderSupplierCards();
  renderIntegrations();
}

function renderMetrics(totals) {
  const grid = document.querySelector("#dashboard");
  grid.innerHTML = metricConfig.map((metric) => {
    const value = totals[metric.key];
    const target = targetFor(metric.target);
    const className = metric.type === "percent"
      ? value > target ? "over" : "good"
      : "";
    const sub = metric.type === "percent"
      ? `Target ${percent.format(target)}%`
      : state.period === "week" ? "This week" : "This month";

    return `
      <article class="metric-card ${className}">
        <div class="metric-label">${metric.label}</div>
        <div class="metric-value">${formatMetric(value, metric.type)}</div>
        <div class="metric-sub">${sub}</div>
      </article>
    `;
  }).join("");
}

function targetFor(key) {
  if (key === "prime") return state.targets.food + state.targets.labor;
  return state.targets[key] || 100;
}

function renderAlerts(totals) {
  const alerts = [];
  if (totals.foodPct > state.targets.food) {
    alerts.push(["danger", "Food cost over target", `${percent.format(totals.foodPct)}% vs ${state.targets.food}% target`]);
  }
  if (totals.laborPct > state.targets.labor) {
    alerts.push(["danger", "Labor needs attention", `${percent.format(totals.laborPct)}% vs ${state.targets.labor}% target`]);
  }
  if (totals.primePct > targetFor("prime")) {
    alerts.push(["warning", "Prime cost pressure", `${percent.format(totals.primePct)}% combined food, beverage, and labor`]);
  }
  if (alerts.length === 0) {
    alerts.push(["good", "Costs inside target", "Food, beverage, labor, and prime cost are tracking cleanly"]);
  }

  document.querySelector("#alerts").innerHTML = alerts.slice(0, 3).map(([tone, title, body]) => `
    <article class="alert ${tone}">
      <strong>${title}</strong>
      <span>${body}</span>
    </article>
  `).join("");
}

function renderBars(totals) {
  const rows = [
    ["Food", totals.foodPct, state.targets.food, "food"],
    ["Beverage", totals.beveragePct, state.targets.beverage, "beverage"],
    ["Labor", totals.laborPct, state.targets.labor, "labor"],
    ["Prime", totals.primePct, targetFor("prime"), "prime"]
  ];

  document.querySelector("#costBars").innerHTML = rows.map(([label, value, target, className]) => `
    <div class="bar-line">
      <header>
        <span>${label}</span>
        <span>${percent.format(value)}% / ${percent.format(target)}%</span>
      </header>
      <div class="bar-track" aria-hidden="true">
        <div class="bar-fill ${className}" style="width:${Math.min(value, 100)}%"></div>
      </div>
    </div>
  `).join("");

  const primeOver = totals.primePct > targetFor("prime");
  document.querySelector("#primeStatus").textContent = primeOver ? "Watch" : "On target";
  document.querySelector("#primeStatus").className = `status-pill ${primeOver ? "warning" : ""}`;
}

function renderDelivery() {
  const totalSales = state.delivery.reduce((sum, row) => sum + row.sales, 0);
  const totalFees = state.delivery.reduce((sum, row) => sum + row.fees, 0);
  document.querySelector("#deliveryNet").textContent = `Net ${money.format(totalSales - totalFees)}`;
  document.querySelector("#deliveryList").innerHTML = state.delivery.map((row) => `
    <div class="delivery-item">
      <strong>${row.name}</strong>
      <strong>${money.format(row.sales - row.fees)}</strong>
      <span>${money.format(row.sales)} sales</span>
      <span>${money.format(row.fees)} fees</span>
    </div>
  `).join("");
}

function renderPurchases() {
  const rows = [...state.purchases].sort((a, b) => b.date.localeCompare(a.date));
  document.querySelector("#purchaseTable").innerHTML = rows.map((row) => `
    <tr>
      <td>${row.date}</td>
      <td>${escapeHtml(row.vendor)}</td>
      <td><span class="category-pill">${escapeHtml(row.category)}</span></td>
      <td>${escapeHtml(row.source)}</td>
      <td class="numeric">${money.format(Number(row.amount || 0))}</td>
    </tr>
  `).join("");
}

function renderIntegrations() {
  document.querySelector("#integrationGrid").innerHTML = integrations.map(([name, status]) => `
    <div class="integration-item">
      <strong>${name}</strong>
      <span>${status}</span>
    </div>
  `).join("");
}

function renderSupplierCards() {
  const grid = document.querySelector("#supplierGrid");
  grid.innerHTML = suppliers.map((supplier) => `
    <article class="supplier-card">
      <header>
        <strong>${escapeHtml(supplier.name)}</strong>
        <span>${escapeHtml(supplier.status)}</span>
      </header>
      <p>${escapeHtml(supplier.strength)}</p>
      <div class="method-list">
        ${supplier.viableMethods.map((method) => `<span>${escapeHtml(method)}</span>`).join("")}
      </div>
      <small>${escapeHtml(supplier.notes)}</small>
    </article>
  `).join("");

  const select = document.querySelector("#supplierSelect");
  select.innerHTML = suppliers.map((supplier) => `<option>${escapeHtml(supplier.name)}</option>`).join("");
}

function renderAuthState() {
  const storedUser = readUser();
  state.user = storedUser;
  document.body.classList.toggle("locked", !storedUser);
  if (!storedUser) {
    setAuthStep(state.pendingMfa ? "mfa" : "password");
    return;
  }

  document.querySelector("#userPill").textContent = `${storedUser.role}: ${storedUser.email}`;
  document.querySelector("#accountEmail").textContent = storedUser.email;
  document.querySelector("#accountRole").textContent = `${storedUser.role} access`;
  document.querySelector("#accountMfa").textContent = `${storedUser.mfaLabel || "Two-factor"} verification enabled.`;
}

function readUser() {
  const raw = window.localStorage.getItem("costCommandUser");
  if (!raw) return null;

  try {
    return JSON.parse(raw);
  } catch {
    window.localStorage.removeItem("costCommandUser");
    return null;
  }
}

function saveUser(user) {
  window.localStorage.setItem("costCommandUser", JSON.stringify(user));
}

function setAuthStep(step) {
  document.querySelector("#authForm").classList.toggle("active", step === "password");
  document.querySelector("#mfaForm").classList.toggle("active", step === "mfa");
}

function startMfaChallenge(user) {
  const code = String(Math.floor(100000 + Math.random() * 900000));
  const mfaLabel = user.mfaMethod === "sms" ? "SMS" : "Email";
  const destination = user.mfaMethod === "sms" ? user.phone : user.email;

  state.pendingMfa = {
    ...user,
    code,
    mfaLabel,
    expiresAt: Date.now() + 5 * 60 * 1000
  };

  document.querySelector("#mfaDestination").textContent = `${mfaLabel} code sent to ${destination}`;
  document.querySelector("#mfaDemoCode").textContent = `Demo code: ${code}`;
  document.querySelector("#mfaForm input[name='code']").value = code;
  setAuthStep("mfa");
}

function completeMfaChallenge(code) {
  if (!state.pendingMfa) return false;
  if (Date.now() > state.pendingMfa.expiresAt) {
    state.pendingMfa = null;
    alert("That code expired. Please sign in again.");
    setAuthStep("password");
    return false;
  }
  if (String(code).trim() !== state.pendingMfa.code) {
    alert("That code does not match.");
    return false;
  }

  const { email, phone, role, mfaMethod, mfaLabel } = state.pendingMfa;
  saveUser({ email, phone, role, mfaMethod, mfaLabel });
  state.pendingMfa = null;
  setAuthStep("password");
  return true;
}

function escapeHtml(value) {
  return String(value).replace(/[&<>"']/g, (character) => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#039;"
  }[character]));
}

function bindEvents() {
  document.querySelector("#authForm").addEventListener("submit", (event) => {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    const email = String(data.get("email") || "").trim();
    const phone = String(data.get("phone") || "").trim();
    const password = String(data.get("password") || "");
    const role = String(data.get("role") || "Owner");
    const mfaMethod = String(data.get("mfaMethod") || "email");

    if (password.length < 6) {
      alert("Use at least 6 characters for this demo password.");
      return;
    }

    startMfaChallenge({ email, phone, role, mfaMethod });
  });

  document.querySelector("#createDemoUser").addEventListener("click", () => {
    startMfaChallenge({
      email: demoUser.email,
      phone: demoUser.phone,
      role: demoUser.role,
      mfaMethod: demoUser.mfaMethod
    });
  });

  document.querySelector("#mfaForm").addEventListener("submit", (event) => {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    if (completeMfaChallenge(data.get("code"))) {
      event.currentTarget.reset();
      render();
    }
  });

  document.querySelector("#backToPassword").addEventListener("click", () => {
    state.pendingMfa = null;
    setAuthStep("password");
  });

  document.querySelector("#signOutButton").addEventListener("click", () => {
    window.localStorage.removeItem("costCommandUser");
    state.pendingMfa = null;
    render();
  });

  document.querySelector("#supplierForm").addEventListener("submit", (event) => {
    event.preventDefault();
    saveSupplierSetup();
  });

  document.querySelectorAll(".segmented button").forEach((button) => {
    button.addEventListener("click", () => {
      state.period = button.dataset.period;
      document.querySelectorAll(".segmented button").forEach((item) => item.classList.remove("active"));
      button.classList.add("active");
      render();
    });
  });

  document.querySelector("#purchaseForm").addEventListener("submit", (event) => {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    state.purchases.push({
      date: data.get("date"),
      vendor: data.get("vendor"),
      category: data.get("category"),
      source: "Manual",
      amount: Number(data.get("amount") || 0) + Number(data.get("tax") || 0)
    });
    event.currentTarget.reset();
    setToday();
    render();
  });

  document.querySelector("#openPurchaseForm").addEventListener("click", () => {
    document.querySelector("#purchaseForm input[name='vendor']").focus();
  });

  document.querySelector("#samplePurchase").addEventListener("click", () => {
    state.purchases.push({
      date: "2026-05-22",
      vendor: "Saturday Farmers Market",
      category: "Food",
      source: "Manual",
      amount: 315
    });
    render();
  });

  document.querySelector("#refreshButton").addEventListener("click", () => {
    document.querySelector("#lastSync").textContent = "Just now";
    state.totals.week.sales += 180;
    state.totals.week.deliverySales += 42;
    render();
  });

  ["food", "bev", "labor"].forEach((prefix) => {
    const input = document.querySelector(`#${prefix}Target`);
    input.addEventListener("input", () => {
      const key = prefix === "bev" ? "beverage" : prefix;
      state.targets[key] = Number(input.value);
      document.querySelector(`#${prefix}TargetValue`).textContent = input.value;
      render();
    });
  });

  document.querySelector("#csvInput").addEventListener("change", handleCsvUpload);
}

function saveSupplierSetup() {
  const form = document.querySelector("#supplierForm");
  const data = new FormData(form);
  const supplierName = String(data.get("supplier"));
  const method = String(data.get("method"));
  const supplier = suppliers.find((item) => item.name === supplierName);

  if (supplier) {
    supplier.status = method.includes("API") || method.includes("EDI") ? "Pending approval" : "Connected";
    supplier.notes = `${method} saved. Account ${data.get("account") || "not provided"}. ${data.get("notes") || "Ready for import rules."}`;
  }

  document.querySelector("#connectionStatus").textContent = `${supplierName}: ${supplier ? supplier.status : "Saved"}`;
  form.reset();
  render();
}

window.saveSupplierSetup = saveSupplierSetup;

function handleCsvUpload(event) {
  const file = event.target.files[0];
  if (!file) return;

  const reader = new FileReader();
  reader.onload = () => {
    const rows = parseCsv(String(reader.result || ""));
    const validRows = rows.filter((row) => row.date && row.vendor && row.category && row.amount);
    state.purchases.push(...validRows.map((row) => ({
      date: row.date,
      vendor: row.vendor,
      category: titleCase(row.category),
      source: "CSV invoice",
      amount: Number(row.amount)
    })));
    document.querySelector("#uploadStatus").textContent = `${validRows.length} imported`;
    render();
  };
  reader.readAsText(file);
}

function parseCsv(text) {
  const lines = text.trim().split(/\r?\n/);
  if (lines.length < 2) return [];

  const headers = lines[0].split(",").map((header) => header.trim().toLowerCase());
  return lines.slice(1).map((line) => {
    const cells = line.split(",").map((cell) => cell.trim());
    return headers.reduce((row, header, index) => {
      row[header] = cells[index];
      return row;
    }, {});
  });
}

function titleCase(value) {
  return String(value)
    .trim()
    .toLowerCase()
    .replace(/\b\w/g, (letter) => letter.toUpperCase());
}

function setToday() {
  document.querySelector("#purchaseForm input[name='date']").value = "2026-05-22";
}

setToday();
bindEvents();
render();
