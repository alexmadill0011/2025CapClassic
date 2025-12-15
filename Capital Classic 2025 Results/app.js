// app.js
// Loads nav.html + computes dashboard metrics from a Google Sheet tab (CSV export).
// Dashboard metrics (index.html):
//   Box 1: Unique swimmers (Col B)
//   Box 2: Total swims (total data rows)
//   Box 3: Unique "drops" where Col H < Col I (deduped by Name + Race)
//   Box 4/5: Static text per your spec
//
// Improvement page (improvement.html):
//   Shows columns B, F, H, I
//   Hides any entry where Event (Col F) includes "Relay"
//   Adds 7 filter buttons that filter rows where Col E matches selection (All = no filter)
//
// NOTE: This requires the sheet/tab to be accessible publicly, otherwise fetch will fail.

const SHEET_ID = "1Ts6xS_VtBMLJQaWc2dNZB2sYcht00qGTQQpuG5rCT-U";
const GID = "219823223";
const CSV_URL = `https://docs.google.com/spreadsheets/d/${SHEET_ID}/export?format=csv&gid=${GID}`;

// Improvement page state
let improvementRows = [];
let activeGroupFilter = "ALL";

document.addEventListener("DOMContentLoaded", async () => {
  await injectNav();
  wireUI();
  highlightActiveNav();

  // Dashboard metrics only if the tiles exist (index.html)
  if (document.getElementById("metricSwimmers")) {
    await refreshMetrics();
  }

  // Improvement table only if table exists (improvement.html)
  if (document.getElementById("improvementTable")) {
    wireImprovementFilters();
    await loadImprovementTable();
  }
});

async function injectNav() {
  const slot = document.getElementById("nav-slot");
  if (!slot) return;

  try {
    const res = await fetch("nav.html", { cache: "no-store" });
    slot.innerHTML = await res.text();
  } catch (err) {
    slot.innerHTML = `
      <div style="padding:12px 20px; color: rgba(255,255,255,.7); font-size:13px;">
        Nav failed to load. If you opened this as file://, use Live Server in VS Code.
      </div>`;
    console.error(err);
  }
}

function wireUI() {
  const btn = document.getElementById("refreshBtn");
  if (btn) btn.addEventListener("click", refreshMetrics);
}

function highlightActiveNav() {
  const page = location.pathname.split("/").pop() || "index.html";
  document.querySelectorAll(".nav-link").forEach((link) => {
    if (link.getAttribute("href") === page) link.classList.add("active");
  });
}

async function refreshMetrics() {
  // Box 4 & 5: keep only the main text
  setMetric("Cuts", "1 Futures, 23 Short Course YNATS", "");
  setMetric("Records", "9 New Records (Team and State)", "");

  try {
    const { swimmers, swims, drops } = await computeFromSheetCSV(CSV_URL);

    // Boxes 1–3: no subtext line at all
    setMetric("Swimmers", swimmers.toLocaleString(), "");
    setMetric("Swims", swims.toLocaleString(), "");
    setMetric("Drops", drops.toLocaleString(), "");

    const lastUpdated = document.getElementById("lastUpdated");
    if (lastUpdated)
      lastUpdated.textContent = `Last updated: ${new Date().toLocaleString()}`;
  } catch (err) {
    console.error(err);
    setMetric("Swimmers", "—", "");
    setMetric("Swims", "—", "");
    setMetric("Drops", "—", "");

    const lastUpdated = document.getElementById("lastUpdated");
    if (lastUpdated) lastUpdated.textContent = `Last updated: failed to fetch`;
  }
}

async function computeFromSheetCSV(url) {
  const res = await fetch(url, { cache: "no-store" });
  if (!res.ok)
    throw new Error(`CSV fetch failed: ${res.status} ${res.statusText}`);

  const text = await res.text();
  const rows = parseCSV(text);
  if (!rows.length) return { swimmers: 0, swims: 0, drops: 0 };

  const dataRows = rows
    .slice(1)
    .filter((r) => r && r.some((cell) => String(cell || "").trim() !== ""));

  // Column indices (0-based):
  // B = 1, F = 5, G = 6, H = 7, I = 8
  const IDX_NAME = 1;
  const IDX_RACE_F = 5;
  const IDX_RACE_G = 6;
  const IDX_H = 7;
  const IDX_I = 8;

  // Box 2: total swims = total data rows
  const swims = dataRows.length;

  // Box 1: unique swimmers by Name in Col B (ignore blanks)
  const swimmerSet = new Set();
  for (const r of dataRows) {
    const name = (r[IDX_NAME] || "").toString().trim();
    if (name) swimmerSet.add(name);
  }

  // Box 3: unique "drop entries" where H < I
  // Deduping key = Name + Race (prefer F; fallback G; then empty)
  const dropSet = new Set();
  for (const r of dataRows) {
    const name = (r[IDX_NAME] || "").toString().trim();
    if (!name) continue;

    const race =
      (r[IDX_RACE_F] || "").toString().trim() ||
      (r[IDX_RACE_G] || "").toString().trim() ||
      "";

    const h = parseTimeToSeconds(r[IDX_H]);
    const i = parseTimeToSeconds(r[IDX_I]);

    if (Number.isFinite(h) && Number.isFinite(i) && h < i) {
      dropSet.add(`${name}|||${race}`); // unique per swimmer + race
    }
  }

  return {
    swimmers: swimmerSet.size,
    swims,
    drops: dropSet.size,
  };
}

/**
 * Parses a CSV string into rows/columns.
 * Handles quoted fields + commas inside quotes.
 */
function parseCSV(csvText) {
  const rows = [];
  let row = [];
  let cur = "";
  let inQuotes = false;

  for (let i = 0; i < csvText.length; i++) {
    const ch = csvText[i];
    const next = csvText[i + 1];

    if (ch === '"' && inQuotes && next === '"') {
      cur += '"';
      i++;
      continue;
    }

    if (ch === '"') {
      inQuotes = !inQuotes;
      continue;
    }

    if (ch === "," && !inQuotes) {
      row.push(cur);
      cur = "";
      continue;
    }

    if ((ch === "\n" || ch === "\r") && !inQuotes) {
      if (ch === "\r" && next === "\n") i++;
      row.push(cur);
      rows.push(row);
      row = [];
      cur = "";
      continue;
    }

    cur += ch;
  }

  row.push(cur);
  rows.push(row);

  return rows;
}

/**
 * Parses common swim time formats to seconds:
 * - "22.63"
 * - "1:45.19"
 * - "0:59.07"
 * Returns NaN if blank/invalid.
 */
function parseTimeToSeconds(v) {
  const s = (v ?? "").toString().trim();
  if (!s) return NaN;

  if (s.includes(":")) {
    const [mStr, secStr] = s.split(":");
    const m = Number(mStr);
    const sec = Number(secStr);
    if (!Number.isFinite(m) || !Number.isFinite(sec)) return NaN;
    return m * 60 + sec;
  }

  const n = Number(s);
  return Number.isFinite(n) ? n : NaN;
}

function setMetric(key, value, subtext) {
  const map = {
    Swimmers: ["metricSwimmers", "metricSwimmersSub"],
    Swims: ["metricSwims", "metricSwimsSub"],
    Drops: ["metricDrops", "metricDropsSub"],
    Cuts: ["metricCuts", "metricCutsSub"],
    Records: ["metricRecords", "metricRecordsSub"],
  };

  const [valId, subId] = map[key] || [];
  const valEl = document.getElementById(valId);
  const subEl = document.getElementById(subId);

  if (valEl) valEl.textContent = value ?? "—";

  if (subEl) {
    const s = (subtext || "").trim();
    subEl.textContent = s;
    subEl.style.display = s ? "block" : "none";
  }
}

// ===== Improvement Page =====

function wireImprovementFilters() {
  // Event delegation so it works even if DOM changes
  document.addEventListener("click", (e) => {
    const btn = e.target.closest(".filter-btn");
    if (!btn) return;

    document
      .querySelectorAll(".filter-btn")
      .forEach((b) => b.classList.remove("active"));
    btn.classList.add("active");

    activeGroupFilter = btn.dataset.filter || "ALL";
    renderImprovementTable();
  });
}

async function loadImprovementTable() {
  const tbody = document.querySelector("#improvementTable tbody");
  if (!tbody) return;

  tbody.innerHTML = `<tr><td colspan="4" class="table-loading">Loading data…</td></tr>`;

  try {
    const res = await fetch(CSV_URL, { cache: "no-store" });
    if (!res.ok)
      throw new Error(`CSV fetch failed: ${res.status} ${res.statusText}`);

    const text = await res.text();
    improvementRows = parseCSV(text).slice(1); // skip header
    renderImprovementTable();
  } catch (err) {
    console.error(err);
    tbody.innerHTML = `
      <tr>
        <td colspan="4" class="table-loading">
          Failed to load sheet data
        </td>
      </tr>
    `;
  }
}

function renderImprovementTable() {
  const tbody = document.querySelector("#improvementTable tbody");
  if (!tbody) return;

  tbody.innerHTML = "";

  // Column indices (0-based):
  // B = 1, E = 4, F = 5, H = 7, I = 8
  improvementRows.forEach((r) => {
    const name = (r[1] ?? "").toString().trim(); // Col B
    const group = (r[4] ?? "").toString().trim(); // Col E
    const event = (r[5] ?? "").toString().trim(); // Col F
    const swim = (r[7] ?? "").toString().trim(); // Col H (Swim)
    const entryTime = (r[8] ?? "").toString().trim(); // Col I (Entry Time)

    if (!name) return;

    // Hide relays
    if (event && event.toLowerCase().includes("relay")) return;

    // Apply group filter
    if (activeGroupFilter !== "ALL" && group !== activeGroupFilter) return;

    const swimSec = parseTimeToSeconds(swim);
    const entrySec = parseTimeToSeconds(entryTime);

    const tr = document.createElement("tr");

    // Highlight rules (Swim vs Entry Time)
    if (Number.isFinite(swimSec) && Number.isFinite(entrySec)) {
      if (swimSec < entrySec) {
        tr.classList.add("row-improve"); // green (faster)
      } else if (swimSec > entrySec) {
        tr.classList.add("row-regress"); // red (slower)
      }
      // equal -> no highlight
    }

    tr.innerHTML = `
        <td>${escapeHTML(name)}</td>
        <td>${escapeHTML(event || "—")}</td>
        <td>${escapeHTML(swim || "—")}</td>
        <td>${escapeHTML(entryTime || "—")}</td>
      `;

    tbody.appendChild(tr);
  });

  if (!tbody.children.length) {
    tbody.innerHTML = `
        <tr>
          <td colspan="4" class="table-loading">
            No matching entries
          </td>
        </tr>
      `;
  }
}

function escapeHTML(str) {
  return String(str)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#039;");
}
