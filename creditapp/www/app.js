/* ====== State & Defaults ====== */
const DAY_MS = 24 * 60 * 60 * 1000;

const LOC = {
  orgId: "", // NEW: organization ID for server-side records
  bankName: "Sample Bank",
  openedAt: "2025-01-01",
  maxNegativeP: -10000.0,
  negRateX: 0.12,
  posRateY: 0.02,
  balance: 0.0,
  lastTs: new Date("2025-01-01").getTime(),
  ledger: [] // {ts, kind:'credit'|'debit'|'interest', amount(+), note, balance}
};

let authed = false;
let lastSyncAt = null;

/* ====== Router ====== */
const routes = {
  login: renderLogin,
  account: renderAccount,
  menu: renderMenu,
  edit: renderEdit,
  tx: renderTx,
  graph: renderGraph,
  recs: renderRecs,
  sync: renderSync,
  orgs: renderOrgs
};

window.addEventListener("hashchange", render);
window.addEventListener("DOMContentLoaded", render);

/* ====== Helpers ====== */
const $ = (q, el = document) => el.querySelector(q);
function h(t, a = {}, c = []) {
  const e = document.createElement(t);
  Object.entries(a).forEach(([k, v]) => {
    if (k === "class") e.className = v;
    else if (k.startsWith("on")) e.addEventListener(k.slice(2).toLowerCase(), v);
    else e.setAttribute(k, v);
  });
  // Anything that is not already a Node becomes text. Passing a raw number
  // here used to throw from appendChild and blank the whole view.
  (Array.isArray(c) ? c : [c]).forEach(n =>
    e.appendChild(n instanceof Node ? n : document.createTextNode(String(n)))
  );
  return e;
}
function link(href, txt) {
  return h("a", { href: href }, txt);
}
function flash(msg) {
  const a = h("div", { class: "alert" }, msg);
  $("#app").prepend(a);
  setTimeout(() => a.remove(), 2200);
}
function ensureAuth() {
  if (!authed) location.hash = "#/login";
}
function navBar() {
  const nav = $("#nav");
  nav.innerHTML = "";
  if (authed) {
    nav.append(
      link("#/menu", "Menu"),
      link("#/account", "Account"),
      link("#/edit", "Edit Info"),
      link("#/tx", "Enter Data"),
      link("#/graph", "Graph"),
      link("#/recs", "Recommendations"),
      link("#/sync", "Sync"),
      h("a", { href: "#/login", onClick: logout }, "Logout")
    );
  }
}

/* ====== Interest Accrual ====== */
function accrueInterest(untilTs) {
  const from = LOC.lastTs;
  const days = Math.floor((untilTs - from) / DAY_MS);
  if (days <= 0) return;

  if (LOC.balance !== 0) {
    const rate = LOC.balance < 0 ? LOC.negRateX : LOC.posRateY;
    const interest = LOC.balance * rate * (days / 365);
    if (interest !== 0) {
      LOC.balance += interest;
      LOC.ledger.push({
        ts: from + days * DAY_MS,
        kind: "interest",
        amount: Math.abs(interest),
        note: `Accrued ${days} day(s) @ ${(rate * 100).toFixed(2)}% APR`,
        balance: LOC.balance
      });
    }
  }
  LOC.lastTs = from + days * DAY_MS;
}

/* ====== Server API calls (Node/Express + MySQL) ====== */
const API_BASE = "http://localhost:3000/api";

async function apiCreateOrg(password) {
  const res = await fetch(`${API_BASE}/org`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ password }),
  });
  return await res.json();
}

// The password is checked on the server against a bcrypt hash; it is never
// stored in or compared by this client.
async function apiLogin(orgId, password) {
  const res = await fetch(`${API_BASE}/org/${orgId}/login`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ password }),
  });
  return await res.json();
}

async function apiGetOrg(orgId) {
  const res = await fetch(`${API_BASE}/org/${orgId}`);
  if (!res.ok) return null;
  return await res.json();
}

// Copy an organization saved on the server into local state. MySQL hands back
// DECIMAL/BIGINT columns as strings, so every numeric field is coerced here --
// the views call .toFixed() on them.
function applyOrg(o) {
  if (!o || o.error) return false;
  LOC.bankName = o.bankName ?? LOC.bankName;
  LOC.openedAt =
    typeof o.openedAt === "string"
      ? o.openedAt.slice(0, 10)
      : o.openedAt
      ? new Date(o.openedAt).toISOString().slice(0, 10)
      : LOC.openedAt;
  LOC.maxNegativeP = Number(o.maxNegativeP);
  LOC.negRateX = Number(o.negRateX);
  LOC.posRateY = Number(o.posRateY);
  LOC.balance = Number(o.balance);
  LOC.lastTs = Number(o.lastTs);
  LOC.ledger = (o.ledger || []).map(t => ({
    ts: Number(t.ts),
    kind: t.kind,
    amount: Number(t.amount),
    note: t.note || "",
    balance: Number(t.balance)
  }));
  return true;
}

async function apiChangePassword(orgId, currentPassword, newPassword) {
  const res = await fetch(`${API_BASE}/org/${orgId}/password`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ currentPassword, newPassword }),
  });
  return await res.json();
}

async function apiSyncRecords(payload) {
  const res = await fetch(`${API_BASE}/org/${payload.orgId}/records`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
  return await res.json();
}

/* ====== Render Root ====== */
function render() {
  navBar();
  const hash = location.hash.replace("#/", "") || (authed ? "menu" : "login");
  (routes[hash] || renderLogin)();
}

/* ====== Views ====== */
function renderLogin() {
  const app = $("#app");
  app.innerHTML = "";
  app.appendChild(
    h("section", { class: "card" }, [
      h("h2", {}, "Enter Organization & Password"),
      h(
        "form",
        {
          onSubmit: async e => {
            e.preventDefault();
            const org = $("#orgId").value.trim();
            if (!org) return flash("Enter an Organization ID.");
            const pw = $("#pw").value;
            try {
              const res = await apiLogin(org, pw);
              if (res && res.ok) {
                LOC.orgId = org;
                authed = true;
                applyOrg(await apiGetOrg(org));
                location.hash = "#/menu";
              } else {
                flash(res?.error || "Incorrect organization ID or password.");
              }
            } catch (err) {
              console.error(err);
              flash("Login failed (network/server error).");
            }
          }
        },
        [
          h("label", {}, [
            "Organization ID",
            h("input", {
              id: "orgId",
              placeholder: "e.g., org_abc123",
              required: true,
              value: LOC.orgId
            })
          ]),
          h("div", { class: "actions" }, [
            h(
              "button",
              {
                type: "button",
                onClick: async () => {
                  const pw = $("#pw").value;
                  if (!pw) return flash("Choose a password first, then create the ID.");
                  try {
                    const res = await apiCreateOrg(pw);
                    if (!res || !res.orgId) {
                      return flash(res?.error || "Could not create organization.");
                    }
                    LOC.orgId = res.orgId;
                    $("#orgId").value = LOC.orgId;
                    flash("New organization ID created. Press Enter to log in.");
                  } catch (err) {
                    console.error(err);
                    flash("Could not create organization (network/server error).");
                  }
                }
              },
              "Create new ID"
            )
          ]),
          h("label", {}, [
            "Password",
            h("input", { id: "pw", type: "password", required: true })
          ]),
          h("div", { class: "actions" }, [
            h("button", { type: "submit" }, "Enter")
          ])
        ]
      )
    ])
  );
}

function renderAccount() {
  ensureAuth();
  const app = $("#app");
  app.innerHTML = "";
  app.appendChild(
    h("section", { class: "card" }, [
      h("h2", {}, "Account Information"),
      h("ul", {}, [
        h("li", {}, "Organization ID: " + (LOC.orgId || "(none)")),
        h("li", {}, "Bank: " + LOC.bankName),
        h("li", {}, "Opened: " + LOC.openedAt),
        h("li", {}, "Max Negative (p): " + LOC.maxNegativeP),
        h("li", {}, "Negative rate x (APR): " + LOC.negRateX),
        h("li", {}, "Positive rate y (APR): " + LOC.posRateY),
        h("li", {}, "Current Balance: " + LOC.balance.toFixed(2)),
        h(
          "li",
          {},
          "Last Sync: " +
            (lastSyncAt ? new Date(lastSyncAt).toLocaleString() : "never")
        )
      ])
    ])
  );

  // Password change
  app.appendChild(
    h("section", { class: "card" }, [
      h("h3", {}, "Change Password"),
      h(
        "form",
        {
          onSubmit: async e => {
            e.preventDefault();
            if (!LOC.orgId) return flash("No organization selected.");
            try {
              const res = await apiChangePassword(
                LOC.orgId,
                $("#cur").value,
                $("#new").value
              );
              if (res && res.ok) {
                $("#cur").value = "";
                $("#new").value = "";
                flash("Password updated.");
              } else {
                flash(res?.error || "Could not update password.");
              }
            } catch (err) {
              console.error(err);
              flash("Password change failed (network/server error).");
            }
          }
        },
        [
          h("label", {}, ["Current", h("input", { id: "cur", type: "password", required: true })]),
          h("label", {}, ["New", h("input", { id: "new", type: "password", required: true })]),
          h("div", { class: "actions" }, [h("button", { type: "submit" }, "Update")])
        ]
      )
    ])
  );
}

function renderMenu() {
  ensureAuth();
  const app = $("#app");
  app.innerHTML = "";
  app.appendChild(
    h("section", { class: "card" }, [
      h("h2", {}, "Menu"),
      h("ol", {}, [
        h("li", {}, link("#/edit", "(i) Change basic information")),
        h("li", {}, link("#/tx", "(ii) Enter data — credit/debit & history")),
        h("li", {}, link("#/graph", "(iii) Graph balance")),
        h("li", {}, link("#/recs", "(iv) Recommendations")),
        h("li", {}, link("#/sync", "(v) Sync records to server")),
        h("li", {}, link("#/orgs", "(vi) Search organizations (map)")),
        h("li", {}, link("#/orgs", "(vii) Back to Organizations Map"))
      ])
    ])
  );
}

function renderEdit() {
  ensureAuth();
  const app = $("#app");
  app.innerHTML = "";
  app.appendChild(
    h("section", { class: "card" }, [
      h("h2", {}, "Edit Basic Information"),
      renderOrgHeader(),

      h(
        "form",
        {
          onSubmit: e => {
            e.preventDefault();
            LOC.bankName = $("#bankName").value || LOC.bankName;
            LOC.openedAt = $("#opened").value || LOC.openedAt;
            LOC.maxNegativeP = parseFloat($("#p").value);
            LOC.negRateX = parseFloat($("#x").value);
            LOC.posRateY = parseFloat($("#y").value);
            flash("Saved.");
            location.hash = "#/menu";
          }
        },
        [
          labelInput("Bank Name", "bankName", LOC.bankName),
          labelInput("Date of Account Opening", "opened", LOC.openedAt, "date"),
          labelInput("Max Negative (p)", "p", LOC.maxNegativeP, "number", "0.01"),
          labelInput("Negative rate x (APR)", "x", LOC.negRateX, "number", "0.0001"),
          labelInput("Positive rate y (APR)", "y", LOC.posRateY, "number", "0.0001"),
          h("div", { class: "actions" }, [h("button", { type: "submit" }, "Save")])
        ]
      )
    ])
  );
}

function renderTx() {
  ensureAuth();
  const app = $("#app");
  app.innerHTML = "";
  app.appendChild(
    h("section", { class: "card" }, [
      h("h2", {}, "Enter Data — Credit or Debit"),
      renderOrgHeader(),

      h("p", { class: "help" }, "Interest accrues from last action to now before your new entry."),
      h(
        "form",
        {
          onSubmit: e => {
            e.preventDefault();
            const now = Date.now();
            accrueInterest(now);

            const type = $("#ttype").value;
            const amt = parseFloat($("#amt").value);
            const note = $("#note").value || "";
            if (!amt || amt <= 0) return flash("Enter a positive amount.");
            const signed = type === "credit" ? amt : -amt;
            if (LOC.balance + signed < LOC.maxNegativeP)
              return flash("Would exceed negative limit p.");

            LOC.balance += signed;
            LOC.lastTs = now;
            LOC.ledger.push({ ts: now, kind: type, amount: amt, note, balance: LOC.balance });

            $("#amt").value = "";
            $("#note").value = "";
            flash("Saved.");
            renderTx();
          }
        },
        [
          h("label", {}, [
            "Type",
            h("select", { id: "ttype" }, [
              h("option", { value: "credit" }, "Credit (+)"),
              h("option", { value: "debit" }, "Debit (-)")
            ])
          ]),
          labelInput("Amount", "amt", "", "number", "0.01"),
          labelInput("Note", "note", ""),
          h("div", { class: "actions" }, [h("button", { type: "submit" }, "Add")])
        ]
      )
    ])
  );

  const rows = LOC.ledger
    .slice()
    .reverse()
    .map(t =>
      h("tr", {}, [
        h("td", {}, new Date(t.ts).toLocaleString()),
        h("td", {}, t.kind),
        h("td", {}, (t.kind === "debit" ? "-" : "+") + t.amount.toFixed(2)),
        h("td", {}, t.note || ""),
        h("td", {}, t.balance.toFixed(2))
      ])
    );

  app.appendChild(
    h("section", { class: "card" }, [
      h("h3", {}, "History"),
      h("table", {}, [
        h("thead", {}, h("tr", {}, [
          h("th", {}, "Date"),
          h("th", {}, "Type"),
          h("th", {}, "Amount"),
          h("th", {}, "Note"),
          h("th", {}, "Balance After")
        ])),
        h("tbody", {}, rows.length ? rows : h("tr", {}, h("td", { colSpan: "5" }, "No entries yet.")))
      ])
    ])
  );
}

/* ---------- Graph ---------- */
function renderGraph() {
  ensureAuth();
  const app = $("#app");
  app.innerHTML = "";
  app.appendChild(
    h("section", { class: "card" }, [
      h("h2", {}, "Graph Balance"),
      renderOrgHeader(),

      h("canvas", { id: "chart", width: "1000", height: "280" })
    ])
  );

  const cvs = $("#chart"),
    ctx = cvs.getContext("2d");
  if (!LOC.ledger.length) {
    ctx.fillText("No data yet.", 10, 20);
    return;
  }

  const pts = LOC.ledger.map(t => ({ x: t.ts, y: t.balance }));
  const pad = 30;
  const xs = pts.map(p => p.x),
    ys = pts.map(p => p.y);
  const xmin = Math.min(...xs),
    xmax = Math.max(...xs);
  const ymin = Math.min(...ys),
    ymax = Math.max(...ys);
  const xspan = xmax - xmin || 1,
    yspan = ymax - ymin || 1;
  const X = v => pad + ((v - xmin) / xspan) * (cvs.width - 2 * pad);
  const Y = v => (cvs.height - pad) - ((v - ymin) / yspan) * (cvs.height - 2 * pad);

  ctx.beginPath();
  ctx.moveTo(pad, pad);
  ctx.lineTo(pad, cvs.height - pad);
  ctx.lineTo(cvs.width - pad, cvs.height - pad);
  ctx.stroke();

  if (ymin < 0 && ymax > 0) {
    ctx.setLineDash([4, 4]);
    ctx.beginPath();
    ctx.moveTo(pad, Y(0));
    ctx.lineTo(cvs.width - pad, Y(0));
    ctx.stroke();
    ctx.setLineDash([]);
  }

  ctx.beginPath();
  ctx.moveTo(X(pts[0].x), Y(pts[0].y));
  for (let i = 1; i < pts.length; i++) ctx.lineTo(X(pts[i].x), Y(pts[i].y));
  ctx.stroke();
}

/* ---------- Recommendations ---------- */
function renderRecs() {
  ensureAuth();
  const app = $("#app");
  app.innerHTML = "";
  const b = LOC.balance,
    pAbs = Math.abs(LOC.maxNegativeP);
  let cls = "green",
    title = "Positive balance — green",
    tips = ["Positive balance. Consider moving excess to savings/investment (rate y)."];
  if (b < 0) {
    const util = Math.min(1, Math.abs(b) / pAbs);
    if (util < 0.5) {
      cls = "yellow";
      title = "Negative but <50% used — yellow";
      tips = ["Using <50% of the line; monitor and plan payments."];
    } else if (util < 0.8) {
      cls = "amber";
      title = "50–80% used — amber";
      tips = ["Moderate-high utilization; prioritize payments."];
    } else {
      cls = "red";
      title = "≥80% used — red";
      tips = ["High utilization; make an immediate payment if possible."];
    }
  }
  app.appendChild(
    h("section", { class: "card" }, [
      h("h2", {}, "Recommendations"),
      renderOrgHeader(),

      h("p", {}, [
        "Current balance: ",
        h("strong", {}, b.toFixed(2)),
        " • Limit p: ",
        h("strong", {}, LOC.maxNegativeP)
      ]),
      h("p", {}, ["Signal: ", h("span", { class: `signal ${cls}` }, title)])
    ])
  );
  app.appendChild(
    h("section", { class: "card" }, [h("h3", {}, "What to do"), h("ul", {}, tips.map(t => h("li", {}, t)))])
  );
}

/* ---------- (v) Sync records to server ---------- */
function renderSync() {
  ensureAuth();
  const app = $("#app");
  app.innerHTML = "";
  app.appendChild(
    h("section", { class: "card" }, [
      h("h2", {}, "Sync Records to Server"),
      h("p", {}, "This sends your organization’s LOC settings and full ledger to the server."),
      h(
        "form",
        {
          onSubmit: async e => {
            e.preventDefault();
            if (!LOC.orgId) return flash("Organization ID is required.");
            accrueInterest(Date.now()); // settle interest first
            const payload = {
              orgId: LOC.orgId,
              meta: {
                bankName: LOC.bankName,
                openedAt: LOC.openedAt,
                maxNegativeP: LOC.maxNegativeP,
                negRateX: LOC.negRateX,
                posRateY: LOC.posRateY
              },
              state: { balance: LOC.balance, lastTs: LOC.lastTs },
              ledger: LOC.ledger
            };
            try {
              const res = await apiSyncRecords(payload);
              if (res && (res.ok || res.status === 200)) {
                lastSyncAt = Date.now();
                flash("Synced successfully.");
                renderAccount();
              } else flash("Server did not accept the sync.");
            } catch (err) {
              console.error(err);
              flash("Sync failed (network/server error).");
            }
          }
        },
        [
          labelInput("Organization ID", "syncOrg", LOC.orgId),
          h("div", { class: "actions" }, [h("button", { type: "submit" }, "Sync now")])
        ]
      ),
      h("p", { class: "help" }, "Records are sent to the Node/Express server, which stores them in MySQL.")
    ])
  );
}

/* ====== Misc ====== */
function logout(e) {
  e?.preventDefault();
  authed = false;
  flash("Logged out.");
  location.hash = "#/login";
}
function labelInput(lbl, id, val, type = "text", step = null) {
  const a = { id, value: val };
  if (type) a.type = type;
  if (step) a.step = step;
  return h("label", {}, [lbl, h("input", a)]);
}

/* ---------- Organizations Map & Search ---------- */
function renderOrgs() {
  ensureAuth();
  const app = $("#app");
  app.innerHTML = "";
  app.appendChild(
    h("section", { class: "card" }, [
      h("h2", {}, "Organizations Map & Search"),
      h("p", {}, "Select an organization from the list below:"),
      h("div", {
        id: "map",
        style:
          "width:100%; height:400px; margin-bottom:1rem; border:1px solid #ccc; border-radius:8px;"
      }),
      h("ul", { id: "orgList" }, "Loading organizations...")
    ])
  );

  loadOrganizations();
}

async function loadOrganizations() {
  try {
    const res = await fetch("http://localhost:3000/api/orgs");
    const orgs = await res.json();
    const list = $("#orgList");
    list.innerHTML = "";

    // ---------- Initialize map ----------
    const map = L.map("map").setView([27.5, -81.5], 7);
    L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png", {
      maxZoom: 18,
      attribution: "© OpenStreetMap contributors"
    }).addTo(map);

    // Add pins for organizations that have coordinates
    orgs.forEach(o => {
      if (o.latitude && o.longitude) {
        L.marker([o.latitude, o.longitude])
          .addTo(map)
          .bindPopup(
            `<b>${o.bankName}</b><br>${o.orgId}<br>Balance: ${Number(o.balance).toFixed(2)}`
          );
      }
    });

    if (!orgs.length) {
      list.textContent = "No organizations found.";
      return;
    }

    orgs.forEach(o => {
      list.appendChild(
        h("li", {}, [
          h("strong", {}, o.bankName + " "),
          h("span", {}, `Balance: ${Number(o.balance).toFixed(2)} • `),
          h("span", {}, `Location: ${o.latitude || "?"}, ${o.longitude || "?"} `),
          h("button", { onClick: () => selectOrg(o.orgId) }, "Open Organization"),
          h("button", { onClick: () => promptLocation(o.orgId) }, "Set Location")
        ])
      );
    });

  } catch (err) {
    console.error(err);
    flash("Failed to load organizations.");
  }
}

async function selectOrg(id) {
  LOC.orgId = id;
  applyOrg(await apiGetOrg(id));
  flash(`Loaded organization ${id}`);
  location.hash = "#/menu";
}

// ---------- Set organization coordinates ----------
async function promptLocation(orgId) {
  const lat = parseFloat(prompt("Enter latitude (e.g., 27.6648):"));
  const lon = parseFloat(prompt("Enter longitude (e.g., -81.5158):"));

  if (isNaN(lat) || isNaN(lon)) {
    flash("Invalid coordinates.");
    return;
  }

  try {
    const res = await fetch(`http://localhost:3000/api/org/${orgId}/location`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ latitude: lat, longitude: lon })
    });
    const data = await res.json();
    if (data.ok) {
      flash("Location updated!");
      loadOrganizations(); // refresh list and map
    } else {
      flash("Failed to update location.");
    }
  } catch (err) {
    console.error(err);
    flash("Server error updating location.");
  }
}

// ---------- Small header that shows current org and balance ----------
function renderOrgHeader() {
  const name = LOC.bankName || "(no org selected)";
  const bal = typeof LOC.balance === "number" ? LOC.balance.toFixed(2) : LOC.balance;
  // show orgId too if the name is missing
  const idPart = LOC.orgId ? ` • ${LOC.orgId}` : "";
  return h("p", { class: "muted" }, `Organization: ${name}${idPart} • Balance: ${bal}`);
}
