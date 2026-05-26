const backendMoney = new Intl.NumberFormat("en-US", {
  style: "currency",
  currency: "USD",
  maximumFractionDigits: 0
});

let backendChallengeId = null;

async function api(path, options = {}) {
  let response;
  try {
    response = await fetch(path, {
      credentials: "include",
      headers: {
        "Content-Type": "application/json",
        ...(options.headers || {})
      },
      ...options
    });
  } catch {
    throw new Error("Backend is not running. Start it with python3 app.py, then refresh this page.");
  }
  const payload = await response.json().catch(() => ({}));
  if (!response.ok && response.status !== 202) {
    throw new Error(payload.error || "Request failed");
  }
  return payload;
}

function showAuthError(message) {
  const authError = document.querySelector("#authError");
  const mfaError = document.querySelector("#mfaError");
  if (authError) authError.textContent = message || "";
  if (mfaError) mfaError.textContent = message || "";
}

function showAuthStep(step) {
  document.querySelector("#authForm").classList.toggle("active", step === "password");
  document.querySelector("#mfaForm").classList.toggle("active", step === "mfa");
}

function storeBackendUser(user) {
  const mfaLabel = user.mfa_method === "sms" ? "SMS" : "Email";
  const stored = {
    email: user.email,
    phone: user.phone,
    role: user.role,
    mfaMethod: user.mfa_method,
    mfaLabel
  };
  window.localStorage.setItem("costCommandUser", JSON.stringify(stored));
  document.body.classList.remove("locked");
  document.querySelector("#userPill").textContent = `${stored.role}: ${stored.email}`;
  document.querySelector("#accountEmail").textContent = stored.email;
  document.querySelector("#accountRole").textContent = `${stored.role} access`;
  document.querySelector("#accountMfa").textContent = `${mfaLabel} verification enabled.`;
}

async function refreshBackendData() {
  await Promise.all([refreshBackendPurchases(), refreshBackendDashboard(), refreshBackendIntegrations()]);
}

async function refreshBackendPurchases() {
  const payload = await api("/api/purchases");
  const table = document.querySelector("#purchaseTable");
  table.innerHTML = payload.purchases.map((row) => `
    <tr>
      <td>${escapeHtml(row.date)}</td>
      <td>${escapeHtml(row.vendor)}</td>
      <td><span class="category-pill">${escapeHtml(row.category)}</span></td>
      <td>${escapeHtml(row.source)}</td>
      <td class="numeric">${backendMoney.format(Number(row.amount || 0))}</td>
    </tr>
  `).join("");
}

async function refreshBackendDashboard() {
  const activePeriod = document.querySelector(".segmented button.active")?.dataset.period || "week";
  const totals = await api(`/api/dashboard?period=${encodeURIComponent(activePeriod)}`);
  const metrics = [
    ["Sales to date", totals.sales, "money", activePeriod === "week" ? "This week" : "This month"],
    ["Food purchases", totals.foodPurchases, "money", activePeriod === "week" ? "This week" : "This month"],
    ["Beverage purchases", totals.beveragePurchases, "money", activePeriod === "week" ? "This week" : "This month"],
    ["Labor cost", totals.labor, "money", activePeriod === "week" ? "This week" : "This month"],
    ["Food cost", totals.foodPct, "percent", `Target ${Number(totals.targets.food).toFixed(1)}%`],
    ["Beverage cost", totals.beveragePct, "percent", `Target ${Number(totals.targets.beverage).toFixed(1)}%`],
    ["Labor", totals.laborPct, "percent", `Target ${Number(totals.targets.labor).toFixed(1)}%`],
    ["Prime cost", totals.primePct, "percent", `Target ${(Number(totals.targets.food) + Number(totals.targets.labor)).toFixed(1)}%`]
  ];

  document.querySelector("#dashboard").innerHTML = metrics.map(([label, value, type, sub]) => `
    <article class="metric-card">
      <div class="metric-label">${label}</div>
      <div class="metric-value">${type === "money" ? backendMoney.format(value) : `${Number(value).toFixed(1)}%`}</div>
      <div class="metric-sub">${sub}</div>
    </article>
  `).join("");
}

async function refreshBackendIntegrations() {
  const payload = await api("/api/integrations");
  const grid = document.querySelector("#integrationGrid");
  grid.innerHTML = payload.integrations.map((row) => `
    <div class="integration-item">
      <strong>${escapeHtml(row.provider)}</strong>
      <span>${escapeHtml(row.status.replaceAll("_", " "))}</span>
    </div>
  `).join("");
}

function escapeHtml(value) {
  return String(value ?? "").replace(/[&<>"']/g, (character) => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#039;"
  }[character]));
}

function formPayload(form) {
  return Object.fromEntries(new FormData(form).entries());
}

function bindBackendEvents() {
  document.querySelector("#authForm").addEventListener("submit", async (event) => {
    event.preventDefault();
    event.stopImmediatePropagation();
    showAuthError("");
    try {
      const data = formPayload(event.currentTarget);
      const payload = await api("/api/auth/login", {
        method: "POST",
        body: JSON.stringify(data)
      });
      backendChallengeId = payload.challengeId;
      document.querySelector("#mfaDestination").textContent = `${payload.method === "sms" ? "SMS" : "Email"} code sent to ${payload.destination}`;
      document.querySelector("#mfaDemoCode").textContent = payload.devCode ? `Demo code: ${payload.devCode}` : payload.message;
      if (payload.devCode) {
        document.querySelector("#mfaForm input[name='code']").value = payload.devCode;
      }
      showAuthStep("mfa");
    } catch (error) {
      showAuthError(error.message);
    }
  }, true);

  document.querySelector("#mfaForm").addEventListener("submit", async (event) => {
    event.preventDefault();
    event.stopImmediatePropagation();
    showAuthError("");
    try {
      const data = formPayload(event.currentTarget);
      const payload = await api("/api/auth/verify", {
        method: "POST",
        body: JSON.stringify({ challengeId: backendChallengeId, code: data.code })
      });
      storeBackendUser(payload.user);
      showAuthStep("password");
      await refreshBackendData();
    } catch (error) {
      showAuthError(error.message);
    }
  }, true);

  document.querySelector("#createDemoUser").addEventListener("click", async (event) => {
    event.preventDefault();
    event.stopImmediatePropagation();
    showAuthError("");
    try {
      const payload = await api("/api/auth/login", {
        method: "POST",
        body: JSON.stringify({
          email: "owner@demobistro.com",
          password: "cost1234",
          mfaMethod: "email"
        })
      });
      backendChallengeId = payload.challengeId;
      document.querySelector("#mfaDestination").textContent = `Email code sent to ${payload.destination}`;
      document.querySelector("#mfaDemoCode").textContent = payload.devCode ? `Demo code: ${payload.devCode}` : payload.message;
      if (payload.devCode) {
        document.querySelector("#mfaForm input[name='code']").value = payload.devCode;
      }
      showAuthStep("mfa");
    } catch (error) {
      showAuthError(error.message);
    }
  }, true);

  document.querySelector("#signOutButton").addEventListener("click", async (event) => {
    event.preventDefault();
    event.stopImmediatePropagation();
    await api("/api/auth/logout", { method: "POST", body: "{}" });
    window.localStorage.removeItem("costCommandUser");
    document.body.classList.add("locked");
  }, true);

  document.querySelector("#purchaseForm").addEventListener("submit", async (event) => {
    event.preventDefault();
    event.stopImmediatePropagation();
    await api("/api/purchases", {
      method: "POST",
      body: JSON.stringify(formPayload(event.currentTarget))
    });
    event.currentTarget.reset();
    document.querySelector("#purchaseForm input[name='date']").value = "2026-05-23";
    await refreshBackendData();
  }, true);

  document.querySelector("#supplierForm").addEventListener("submit", async (event) => {
    event.preventDefault();
    event.stopImmediatePropagation();
    const data = formPayload(event.currentTarget);
    const result = await api("/api/integrations/setup", {
      method: "POST",
      body: JSON.stringify({
        provider: data.supplier,
        method: data.method,
        account: data.account,
        contact: data.contact,
        notes: data.notes
      })
    });
    document.querySelector("#connectionStatus").textContent = `${result.provider}: ${result.status.replaceAll("_", " ")}`;
    event.currentTarget.reset();
    await refreshBackendIntegrations();
  }, true);

  document.querySelector("#saveSupplierSetup").addEventListener("click", () => {
    document.querySelector("#supplierForm").requestSubmit();
  }, true);

  document.querySelectorAll(".segmented button").forEach((button) => {
    button.addEventListener("click", () => {
      window.setTimeout(refreshBackendDashboard, 50);
    });
  });
}

async function initBackendClient() {
  bindBackendEvents();
  try {
    const payload = await api("/api/session");
    if (payload.user) {
      storeBackendUser(payload.user);
      await refreshBackendData();
    }
  } catch {
    window.localStorage.removeItem("costCommandUser");
    document.body.classList.add("locked");
    showAuthStep("password");
  }
}

initBackendClient();
