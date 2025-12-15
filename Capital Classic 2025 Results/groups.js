// groups.js
// Groups page: average improvement (Entry - Swim) by Event and subgroup.
//
// Sheet columns (0-based):
//   E = 4 → Group
//   F = 5 → Event
//   H = 7 → Swim
//   I = 8 → Entry Time
//
// Mapping:
//   Jamie  → East Senior 1
//   Tom    → West Senior 1
//   Rachel → East Age Group Select

const GROUP_SHEET_ID = "1Ts6xS_VtBMLJQaWc2dNZB2sYcht00qGTQQpuG5rCT-U";
const GROUP_GID = "219823223";
const GROUP_CSV_URL = `https://docs.google.com/spreadsheets/d/${GROUP_SHEET_ID}/export?format=csv&gid=${GROUP_GID}`;

document.addEventListener("DOMContentLoaded", () => {
  if (!document.querySelector(".groups-table")) return;
  loadGroupsAverages();
});

const JAMIE_RETURNING_SWIMMERS = new Set([
  "Shane Keough",
  "Poppy Fishburn",
  "MacCade Ward",
  "Max Leuchtmann",
  "Payton McNutt",
  "Paige Snyder",
  "Andy Barger",
  "Gabe DeVizia",
  "Jack Gajowski",
  "Payton Womble",
  "James Davis",
  "Lauren Brewer",
  "Freddie Stuart",
  "Cael Lychak",
  "David Soliman",
]);

async function loadGroupsAverages() {
  try {
    const res = await fetch(GROUP_CSV_URL, { cache: "no-store" });
    if (!res.ok) throw new Error(`Failed to fetch groups CSV: ${res.status}`);

    const text = await res.text();
    const rows = parseCSV(text).slice(1); // skip header

    const stats = buildEventAvgImprovement(rows);
    populateGroupsTable(stats);
  } catch (err) {
    console.error(err);
  }
}

function buildEventAvgImprovement(rows) {
  // event -> coachKey -> { sum, n }
  const stats = {};

  const JAMIE_DEDUPE_EVENTS = new Set([
    "200 Back SCY",
    "100 Free SCY",
    "200 Fly SCY",
  ]);
  const jamieSeen = new Set(); // Name|||Event

  rows.forEach((r) => {
    const name = (r[1] || "").toString().trim(); // Col B
    const group = (r[4] || "").toString().trim(); // Col E
    const event = (r[5] || "").toString().trim(); // Col F
    const swim = (r[7] || "").toString().trim(); // Col H
    const entry = (r[8] || "").toString().trim(); // Col I

    if (!event) return;
    if (event.toLowerCase().includes("relay")) return;

    const swimSec = parseTimeToSeconds(swim);
    const entrySec = parseTimeToSeconds(entry);
    if (
      !Number.isFinite(swimSec) ||
      !Number.isFinite(entrySec) ||
      entrySec === 0
    )
      return;

    const improvementPct = ((entrySec - swimSec) / entrySec) * 100;

    // Init event bucket
    if (!stats[event]) {
      stats[event] = {
        jamie: { sum: 0, n: 0 },
        jamieReturning: { sum: 0, n: 0 },
        tom: { sum: 0, n: 0 },
        rachel: { sum: 0, n: 0 },
      };
    }

    /* -------- Jamie (East Senior 1) -------- */
    if (group === "East Senior 1") {
      if (JAMIE_DEDUPE_EVENTS.has(event)) {
        const k = `${name}|||${event}`;
        if (jamieSeen.has(k)) return;
        jamieSeen.add(k);
      }

      stats[event].jamie.sum += improvementPct;
      stats[event].jamie.n += 1;
    }

    /* -------- Jamie Returning (name-based ONLY) -------- */
    if (JAMIE_RETURNING_SWIMMERS.has(name)) {
      stats[event].jamieReturning.sum += improvementPct;
      stats[event].jamieReturning.n += 1;
    }

    /* -------- Tom -------- */
    if (group === "West Senior 1") {
      stats[event].tom.sum += improvementPct;
      stats[event].tom.n += 1;
    }

    /* -------- Rachel -------- */
    if (group === "East Age Group Select") {
      stats[event].rachel.sum += improvementPct;
      stats[event].rachel.n += 1;
    }
  });

  // Jamie penalty: no swims in 200 IM SCY → −5%
  const PENALTY_EVENT = "200 IM SCY";
  if (!stats[PENALTY_EVENT]) {
    stats[PENALTY_EVENT] = {
      jamie: { sum: 0, n: 0 },
      jamieReturning: { sum: 0, n: 0 },
      tom: { sum: 0, n: 0 },
      rachel: { sum: 0, n: 0 },
    };
  }
  if (stats[PENALTY_EVENT].jamie.n === 0) {
    stats[PENALTY_EVENT].jamie.sum = -5;
    stats[PENALTY_EVENT].jamie.n = 1;
  }

  return stats;
}

function populateGroupsTable(stats) {
  document.querySelectorAll(".groups-table tr[data-event]").forEach((row) => {
    const event = row.dataset.event;

    setCell(row.querySelector(".jamie"), stats, event, "jamie");
    setCell(
      row.querySelector(".jamie-returning"),
      stats,
      event,
      "jamieReturning"
    );
    setCell(row.querySelector(".tom"), stats, event, "tom");
    setCell(row.querySelector(".rachel"), stats, event, "rachel");
  });
}

function setCell(cell, stats, event, key) {
  if (!cell) return;

  // clear prior classes/text
  cell.classList.remove("cell-improve", "cell-regress");
  cell.textContent = "";

  const d = stats?.[event]?.[key];
  if (!d || !d.n) {
    cell.textContent = "—";
    return;
  }

  const avg = d.sum / d.n;

  // highlight
  if (avg > 0) cell.classList.add("cell-improve");
  else if (avg < 0) cell.classList.add("cell-regress");

  // display value + tooltip count
  cell.textContent = formatDeltaPercent(avg);
  cell.title = `${d.n} swims used`;
}

/** Formats seconds as +0.84 / -1.23, or +1:02.50 if >= 60s */
function formatDeltaPercent(pct) {
  const sign = pct > 0 ? "+" : pct < 0 ? "−" : "";
  return `${sign}${Math.abs(pct).toFixed(2)}%`;
}

/** Parses "22.63" or "1:45.19" into seconds */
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

/** CSV parser */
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
