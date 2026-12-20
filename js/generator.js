// ============================================================
// GENERATOR RASPOREDA — čista logika (bez DOM/Supabase poziva),
// da bi mogla da se testira nezavisno (node js/generator.js ili require).
// ============================================================

// 8 varijanti — sve kombinacije {2/3, 3/4} za I/II/III smenu (min/max radnika po smeni).
const SHIFT_VARIANTS = [
  { id: 1, mins: { I: 2, II: 2, III: 2 }, maxs: { I: 3, II: 3, III: 3 } },
  { id: 2, mins: { I: 3, II: 2, III: 2 }, maxs: { I: 4, II: 3, III: 3 } },
  { id: 3, mins: { I: 2, II: 3, III: 2 }, maxs: { I: 3, II: 4, III: 3 } },
  { id: 4, mins: { I: 2, II: 2, III: 3 }, maxs: { I: 3, II: 3, III: 4 } },
  { id: 5, mins: { I: 3, II: 3, III: 2 }, maxs: { I: 4, II: 4, III: 3 } },
  { id: 6, mins: { I: 2, II: 3, III: 3 }, maxs: { I: 3, II: 4, III: 4 } },
  { id: 7, mins: { I: 3, II: 3, III: 3 }, maxs: { I: 4, II: 4, III: 4 } },
  { id: 8, mins: { I: 3, II: 2, III: 3 }, maxs: { I: 4, II: 3, III: 4 } },
];

function findVariant(iBand, iiBand, iiiBand) {
  // iBand/iiBand/iiiBand su "2/3" ili "3/4"
  const minOf = (band) => (band === "3/4" ? 3 : 2);
  const i = minOf(iBand), ii = minOf(iiBand), iii = minOf(iiiBand);
  return SHIFT_VARIANTS.find(v => v.mins.I === i && v.mins.II === ii && v.mins.III === iii);
}

function daysInMonth(year, month) {
  return new Date(year, month, 0).getDate();
}

function monthFond(year, month) {
  const days = daysInMonth(year, month);
  if (days === 31) return 21;
  if (days === 30) return 20;
  return 19;
}

function dateKey(year, month, day) {
  return `${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
}

function isoWeekNumber(dateObj) {
  const d = new Date(Date.UTC(dateObj.getFullYear(), dateObj.getMonth(), dateObj.getDate()));
  const dayNum = (d.getUTCDay() + 6) % 7; // Pon=0..Ned=6
  d.setUTCDate(d.getUTCDate() - dayNum + 3);
  const firstThursday = new Date(Date.UTC(d.getUTCFullYear(), 0, 4));
  const diff = d - firstThursday;
  return 1 + Math.round(diff / (7 * 24 * 3600 * 1000));
}

// Orthodox (srpski) uskrs — Meeus julijanski algoritam, konvertovan u gregorijanski datum.
function orthodoxEasterDate(year) {
  const a = year % 4;
  const b = year % 7;
  const c = year % 19;
  const d = (19 * c + 15) % 30;
  const e = (2 * a + 4 * b - d + 34) % 7;
  const month = Math.floor((d + e + 114) / 31); // 3=mart, 4=april (julijanski)
  const day = ((d + e + 114) % 31) + 1;
  // Julijanski datum -> gregorijanski (dodati 13 dana za 20./21. vek)
  const julianDate = new Date(Date.UTC(year, month - 1, day));
  julianDate.setUTCDate(julianDate.getUTCDate() + 13);
  return julianDate;
}

function isHolidayOrWeekendLike(dateObj) {
  const dow = dateObj.getDay();
  if (dow === 0 || dow === 6) return true;
  const y = dateObj.getFullYear();
  if (dateObj.getMonth() === 11 && dateObj.getDate() === 25) return true; // US Božić
  const easter = orthodoxEasterDate(y);
  if (dateObj.getFullYear() === easter.getUTCFullYear() &&
      dateObj.getMonth() === easter.getUTCMonth() &&
      dateObj.getDate() === easter.getUTCDate()) return true; // Uskrs
  return false;
}

// ------------------------------------------------------------
// Pomoćno: da li je dan u opsegu [start,end] (ISO yyyy-mm-dd stringovi)
// ------------------------------------------------------------
function inRange(dateStr, start, end) {
  return dateStr >= start && dateStr <= end;
}

// ------------------------------------------------------------
// Fiksni raspored za Shift lidere i Monitoring (Pon-Pet, Mon-Čet za Monitoring III)
// ------------------------------------------------------------
function fixedScheduleForWeek(funkcija, monitoringSmena, weekMondayDate) {
  // vraća mapu { 'YYYY-MM-DD': 'I'|'II'|'III'|'OFF' } za tu nedelju (pon-ned)
  const result = {};
  const shift = funkcija === "monitoring" ? (monitoringSmena || "I") : null;
  for (let i = 0; i < 7; i++) {
    const d = new Date(weekMondayDate);
    d.setDate(d.getDate() + i);
    const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
    const isWeekend = i >= 5; // Sub=5, Ned=6 (pošto je 0=Pon)
    if (isWeekend) {
      result[key] = "OFF";
      continue;
    }
    if (funkcija === "monitoring") {
      if (shift === "III" && i === 4) { // Monitoring III ne radi petak
        result[key] = "OFF";
      } else {
        result[key] = shift;
      }
    } else {
      result[key] = null; // popunjava se rotacijom za shift_lider van ove funkcije
    }
  }
  return result;
}

function liderShiftForWeek(liderIndex, weekMondayDate) {
  const wk = isoWeekNumber(weekMondayDate);
  const rotation = ["III", "II", "I"];
  return rotation[(wk + liderIndex) % 3];
}

// ------------------------------------------------------------
// Generiše raspored za Shift lidere i Monitoring zaposlene za ceo mesec.
// liderEmployees, monitoringEmployees: [{id, monitoring_smena}]
// weeklyOverrides: Map employeeId -> { weekNumber: funkcija_for_week }  (iz weekly_plans)
// weeks: [{number, start, end}] iz computeWeeksOfMonth
// forcedOff: Map employeeId -> Set(dateStr) (vacation + days_off)
// Vraća: Map employeeId -> { dateStr: 'I'|'II'|'III'|'OFF' }
// ------------------------------------------------------------
function generateFixedFunctionSchedule(employees, weeks, forcedOff, weeklyOverridesMap, liderIndexOffset) {
  const out = {};
  employees.forEach((emp, idx) => {
    out[emp.id] = {};
    const liderIndex = (liderIndexOffset[emp.id] !== undefined) ? liderIndexOffset[emp.id] : idx;
    weeks.forEach(w => {
      const weekMonday = new Date(w.start + "T00:00:00");
      // ponedeljak te nedelje (w.start može biti bilo koji dan ako je prva nedelja meseca parcijalna)
      const mondayOffset = (weekMonday.getDay() + 6) % 7;
      weekMonday.setDate(weekMonday.getDate() - mondayOffset);

      const override = weeklyOverridesMap[emp.id] && weeklyOverridesMap[emp.id][w.number];
      let funkcijaThisWeek = emp.funkcija;
      if (override === "slobodan" || override === "ne_radi") {
        for (let i = 0; i < 7; i++) {
          const d = new Date(weekMonday); d.setDate(d.getDate() + i);
          const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
          if (inRange(key, w.start, w.end)) out[emp.id][key] = "OFF";
        }
        return;
      }
      if (override === "shift_lider" || override === "monitoring" || override === "radnik") {
        funkcijaThisWeek = override;
      }

      let weekMap;
      if (funkcijaThisWeek === "shift_lider") {
        const shift = liderShiftForWeek(liderIndex, weekMonday);
        weekMap = {};
        for (let i = 0; i < 7; i++) {
          const d = new Date(weekMonday); d.setDate(d.getDate() + i);
          const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
          weekMap[key] = i >= 5 ? "OFF" : shift;
        }
      } else if (funkcijaThisWeek === "monitoring") {
        weekMap = fixedScheduleForWeek("monitoring", emp.monitoring_smena, weekMonday);
      } else {
        // 'radnik' override za lidera/monitoring u toj nedelji — van osnovnog obuhvata,
        // tretiramo kao slobodno (admin može ručno dodati smene te nedelje).
        weekMap = {};
        for (let i = 0; i < 7; i++) {
          const d = new Date(weekMonday); d.setDate(d.getDate() + i);
          const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
          weekMap[key] = "OFF";
        }
      }

      Object.entries(weekMap).forEach(([key, val]) => {
        if (!inRange(key, w.start, w.end)) return;
        const forced = forcedOff[emp.id] && forcedOff[emp.id].has(key);
        out[emp.id][key] = forced ? "OFF" : val;
      });
    });
  });
  return out;
}

// ------------------------------------------------------------
// RADNICI — po šablonu iz doc/RASPORED.xlsx.
//
// Faza 1: osnovni ciklus dužine N (N = broj radnika). Radnik 1 kreće od 1. u mesecu,
//         radnik 2 istim nizom od 2. itd. — pa svaki dan ima tačno minimalan broj
//         ljudi po smeni (npr. 2/2/2), uključujući vikend.
// Faza 2: radnim danima (ne vikend/praznik) dopuna do maksimuma po smeni, dok radnici
//         ne dostignu fond. Prvo se pune smene sa opsegom 2/3 (redom I, III, II),
//         pa tek onda 3/4 — po jedna smena po danu u krugu, da bude ravnomerno.
//         Dodata smena se uvek naslanja na postojeći blok; dozvoljeno je i
//         "prebacivanje" iz Excela (crveno): II blok -> prvi dan postaje I, a II se
//         dodaje posle bloka; ili poslednji II postaje III, a II se dodaje pre bloka.
// Faza 3: vikendom/praznikom dopuna samo radnicima koji i dalje nemaju pun fond.
// Faza 1a: utorkom, sredom i četvrtkom III smena se prvo puni do maksimuma (2/3 -> 3, 3/4 -> 4);
//         taj maksimum za te dane važi kao minimum (ne skida se, a rupe se popunjavaju).
// Faza 1b: sklonosti (Smene I/II/III u "Osobe u sistemu") — radnim danima se prvo dopunjuju
//         oni koji vole III, pa II, pa I. Ostatak (kome je svejedno) ide u fazi 2.
// Rokade: na kraju, isti dan I <-> II između onih koji više vole I a rade II i onih koji
//         više vole II (ili im je svejedno) a rade I — samo kad pravila niza ostaju ispravna.
// Faza 4: ko ima više od fonda — skida se III posle koje slede tačno 2 slobodna dana,
//         samo subotom, nedeljom i ponedeljkom. Ostatak viška admin skida ručno.
//
// Pravila koja važe za svaku izmenu:
//  - posle III (kad se III blok završi) moraju 2 slobodna dana;
//  - posle II ne sme odmah I;
//  - najviše 5 smena u nizu; najviše 2 III, 3 I, 4 II zaredom.
// ------------------------------------------------------------

// Tačni osnovni ciklusi iz Excela (ključ: opsezi I,II,III -> broj radnika).
const XLSX_BASE_CYCLES = {
  "2/3,2/3,2/3": {
    10: "I I III III S S II II S S",
    11: "I I III III S S S II II S S",
    12: "I I III III S S S II II S S S",
  },
  "2/3,3/4,2/3": { 13: "I I III S S S II II II III S S S" },
  "2/3,3/4,3/4": { 14: "I I III III S S S II II II III S S S" },
  "3/4,3/4,3/4": { 15: "I I I III III S S II II II III III S S S" },
};

function variantKey(variant) {
  const band = (code) => (variant.mins[code] === 3 ? "3/4" : "2/3");
  return `${band("I")},${band("II")},${band("III")}`;
}

// Vraća niz dužine n ("I"/"II"/"III"/"OFF") ili null ako je radnika premalo za izabranu kombinaciju.
function buildBaseCycle(variant, n) {
  const fixed = XLSX_BASE_CYCLES[variantKey(variant)] && XLSX_BASE_CYCLES[variantKey(variant)][n];
  if (fixed) return fixed.split(" ").map(x => (x === "S" ? "OFF" : x));

  // Za ostale brojeve radnika: I blok + III, slobodni, II blok (+ ostatak III), slobodni.
  const { I, II, III } = variant.mins;
  const p = Math.min(2, III);
  const q = III - p;
  const blockA = [...Array(I).fill("I"), ...Array(p).fill("III")];
  const blockB = [...Array(II).fill("II"), ...Array(q).fill("III")];
  const free = n - blockA.length - blockB.length;
  // posle III moraju 2 slobodna dana, posle II dovoljan je 1
  if (free < 2 + (q > 0 ? 2 : 1)) return null;
  const gap1 = Math.ceil(free / 2);
  const gap2 = free - gap1;
  return [...blockA, ...Array(gap1).fill("OFF"), ...blockB, ...Array(gap2).fill("OFF")];
}

const SHIFT_CODES = ["I", "II", "III"];

// ------------------------------------------------------------
// SKLONOSTI PREMA SMENAMA (Osobe u sistemu -> Smene I/II/III; employees.pref_i/ii/iii)
// Uključene sve tri (ili nijedna) = svejedno mu je. Isključena smena = manje mu odgovara.
// "Voli" smenu = ta smena je uključena, a nisu uključene sve tri.
// ------------------------------------------------------------
function shiftPrefOf(emp) {
  const p = { I: emp.pref_i !== false, II: emp.pref_ii !== false, III: emp.pref_iii !== false };
  const n = SHIFT_CODES.filter(c => p[c]).length;
  return n === 0 || n === 3 ? { I: true, II: true, III: true, neutral: true } : { ...p, neutral: false };
}
// 0 = voli tu smenu, 1 = svejedno mu je, 2 = manje mu odgovara
function shiftPrefRank(pref, code) {
  if (!pref || pref.neutral) return 1;
  return pref[code] ? 0 : 2;
}
// Ko nema čekiranu III smenu (pref_iii = false) sme najviše 6 III smena u mesecu.
const MAX_III_NO_PREF = 6;
function iiiCapOf(emp) {
  return emp && emp.pref_iii === false ? MAX_III_NO_PREF : Infinity;
}
const MAX_SAME_RUN = { I: 3, II: 4, III: 2 };
const isWorkShift = (v) => v === "I" || v === "II" || v === "III";

// twoOffAfterBlock: za zamene — posle SVAKOG bloka (ne samo posle III) moraju 2 slobodna dana.
function countSeqViolations(st, lo, hi, twoOffAfterBlock) {
  let v = 0;
  for (let x = lo; x <= hi; x++) {
    const a = st(x), b = st(x + 1);
    if (a === "III" && (b === "I" || b === "II")) v++;
    if ((a === "III" || (twoOffAfterBlock && isWorkShift(a))) && b === "OFF" && isWorkShift(st(x + 2))) v++;
    if (a === "II" && b === "I") v++;
  }
  let run = 0, same = 0, prev = null;
  for (let x = lo; x <= hi + 1; x++) {
    const a = x <= hi ? st(x) : "OFF";
    if (isWorkShift(a)) {
      run++;
      same = a === prev ? same + 1 : 1;
      if (same > MAX_SAME_RUN[a]) v++;
    } else {
      if (run > 5) v += run - 5;
      run = 0; same = 0;
    }
    prev = a;
  }
  return v;
}


// Mali deterministički generator slučajnih brojeva (isti seed -> isti raspored).
function seededRandom(seed) {
  let t = seed >>> 0;
  return () => {
    t = (t + 0x6D2B79F5) >>> 0;
    let r = Math.imul(t ^ (t >>> 15), 1 | t);
    r = (r + Math.imul(r ^ (r >>> 7), 61 | r)) ^ r;
    return ((r ^ (r >>> 14)) >>> 0) / 4294967296;
  };
}

// ------------------------------------------------------------
// PRELAZ IZ MESECA U MESEC
// prevTail: employeeId -> { 0: smena poslednjeg dana prošlog meseca, -1: dan pre, ... -6 }
// Pravila na prelazu (st(0) = poslednji dan prošlog meseca, st(1) = 1. u mesecu):
//  - jedan S posle smena -> još jedan S;
//  - jedna III na kraju -> još jedna III (pa S, S); dve III -> S, S (to već važi uvek);
//  - posle II samo II ili III, posle I nastavak niza (I, II ili III) — blok se nastavlja
//    dok ne dostigne 5 dana (to je "meko" pravilo, ostala su obavezna).
// ------------------------------------------------------------
function runEndingAt(st, x) {
  let run = 0;
  for (let k = x; k >= x - 6 && isWorkShift(st(k)); k--) run++;
  return run;
}

function boundaryHardViolations(st) {
  let v = 0;
  if (isWorkShift(st(-1)) && st(0) === "OFF" && isWorkShift(st(1))) v++;
  // jedna III na kraju -> još jedna III, osim ako je već 5 smena zaredom (tada S, S)
  if (st(0) === "III" && st(-1) !== "III" && st(1) !== "III" && runEndingAt(st, 0) < 5) v++;
  // posle I ili II blok se nastavlja (I -> I/II/III, II -> II/III) dok ne dostigne 5 dana
  if ((st(0) === "I" || st(0) === "II") && !isWorkShift(st(1)) && runEndingAt(st, 0) < 5) v++;
  return v;
}

function boundarySoftBreak(st) {
  const last = st(0);
  if (!isWorkShift(last) || isWorkShift(st(1))) return 0;
  if (last === "III" && st(-1) === "III") return 0; // III, III -> S, S je ispravno
  return runEndingAt(st, 0) < 5 ? 1 : 0;
}

// Hungarian (minimalna dodela) — cost[i][j] za radnika i i poziciju u krugu j; vraća assign[i] = j.
function minCostAssignment(cost) {
  const n = cost.length;
  const INF = 1e15;
  const u = new Array(n + 1).fill(0), v = new Array(n + 1).fill(0);
  const p = new Array(n + 1).fill(0), way = new Array(n + 1).fill(0);
  for (let i = 1; i <= n; i++) {
    p[0] = i;
    let j0 = 0;
    const minv = new Array(n + 1).fill(INF);
    const used = new Array(n + 1).fill(false);
    do {
      used[j0] = true;
      const i0 = p[j0];
      let delta = INF, j1 = 0;
      for (let j = 1; j <= n; j++) {
        if (used[j]) continue;
        const cur = cost[i0 - 1][j - 1] - u[i0] - v[j];
        if (cur < minv[j]) { minv[j] = cur; way[j] = j0; }
        if (minv[j] < delta) { delta = minv[j]; j1 = j; }
      }
      for (let j = 0; j <= n; j++) {
        if (used[j]) { u[p[j]] += delta; v[j] -= delta; } else minv[j] -= delta;
      }
      j0 = j1;
    } while (p[j0] !== 0);
    do { const j1 = way[j0]; p[j0] = p[j1]; j0 = j1; } while (j0);
  }
  const assign = new Array(n);
  for (let j = 1; j <= n; j++) if (p[j]) assign[p[j] - 1] = j - 1;
  return assign;
}

// ------------------------------------------------------------
// RAVNOMERNA RASPODELA kroz mesece
// history: employeeId -> { wk, iii } = prosečan broj vikend/praznik smena i III smena mesečno
// u prethodnim mesecima. Ko je imao više od proseka, dobija poziciju u krugu (i dopune) sa manje
// vikenda / III u ovom mesecu — ali pravila niza i nastavak iz prošlog meseca uvek imaju prednost.
// ------------------------------------------------------------
const FAIR_WEIGHT_WK = 3;
const FAIR_WEIGHT_III = 1.5;

function fairnessDeviation(radnici, history) {
  if (!history) return null;
  const withHist = radnici.filter(e => history[e.id]);
  if (withHist.length < 2) return null;
  const avg = (k) => withHist.reduce((a, e) => a + history[e.id][k], 0) / withHist.length;
  const aw = avg("wk"), ai = avg("iii");
  const dev = {};
  radnici.forEach(e => {
    const h = history[e.id];
    dev[e.id] = h ? { wk: h.wk - aw, iii: h.iii - ai } : { wk: 0, iii: 0 };
  });
  return dev;
}

// Za svakog redovnog radnika bira poziciju u krugu za 1. u mesecu (svaka pozicija tačno jednom,
// da svaki dan i dalje ima minimum po smeni) tako da se niz iz prošlog meseca nastavi.
// Bez podataka iz prošlog meseca: radnik 1 kreće od početka kruga 1., radnik 2 od 2. itd.
// fair (opciono): { dev, weekendDays: [d], nDays } — dodaje cenu za neravnomernu raspodelu.
function chooseStartPositions(radnici, cycle, prevTail, fair, nDays) {
  const N = radnici.length;
  const startPos = {};
  // Ko sme najviše 6 III: pozicija u krugu sa više III od dozvoljenog je skupa (ali nastavak niza ima prednost).
  const capCost = (e, pos) => {
    const cap = iiiCapOf(e);
    if (!isFinite(cap) || !nDays) return 0;
    let iii = 0;
    for (let d = 1; d <= nDays; d++) if (cycle[(pos + d - 1) % N] === "III") iii++;
    return 300 * Math.max(0, iii - cap);
  };
  const tailOf = (id) => (prevTail && prevTail[id]) || {};
  const hasPrev = radnici.some(e => Object.values(tailOf(e.id)).some(isWorkShift));
  // Koliko vikend/praznik i III smena bi radnik imao u mesecu kad krene od pozicije pos.
  const fairCost = (id, pos) => {
    if (!fair || !fair.dev[id]) return 0;
    let wk = 0, iii = 0;
    for (let d = 1; d <= fair.nDays; d++) {
      const v = cycle[(pos + d - 1) % N];
      if (isWorkShift(v) && fair.weekendDays.includes(d)) wk++;
      if (v === "III") iii++;
    }
    return FAIR_WEIGHT_WK * wk * fair.dev[id].wk + FAIR_WEIGHT_III * iii * fair.dev[id].iii;
  };
  if (!hasPrev) {
    const defaultPos = (idx) => ((-idx % N) + N) % N;
    if (!fair && !radnici.some(e => isFinite(iiiCapOf(e)))) {
      radnici.forEach((e, idx) => { startPos[e.id] = defaultPos(idx); });
      return startPos;
    }
    const cost = radnici.map((e, idx) => cycle.map((_, pos) => fairCost(e.id, pos) + capCost(e, pos) + (pos === defaultPos(idx) ? 0 : 0.01)));
    const assign = minCostAssignment(cost);
    radnici.forEach((e, i) => { startPos[e.id] = assign[i]; });
    return startPos;
  }
  const cost = radnici.map(e => {
    const tail = tailOf(e.id);
    const tailHasWork = Object.values(tail).some(isWorkShift);
    return cycle.map((_, pos) => {
      const st = (x) => (x <= 0 ? (tail[x] || "OFF") : cycle[(pos + x - 1) % N]);
      let c = 0;
      c += 1000 * countSeqViolations(st, -6, 8, false);
      c += 1000 * boundaryHardViolations(st);
      c += 50 * boundarySoftBreak(st);
      // prirodni nastavak: krug "unazad" od ove pozicije liči na ono što je radnik stvarno radio
      if (tailHasWork) {
        for (let k = 0; k >= -6; k--) {
          if (cycle[(((pos + k - 1) % N) + N) % N] !== (tail[k] || "OFF")) c += 1;
        }
      }
      return c + fairCost(e.id, pos) + capCost(e, pos);
    });
  });
  const assign = minCostAssignment(cost);
  radnici.forEach((e, i) => { startPos[e.id] = assign[i]; });
  return startPos;
}

// Pravi više pokušaja (različit redosled kad su radnici/dani "izjednačeni") i bira
// raspored gde najviše radnika ima pun fond; zatim najmanje viška i najmanje vikend-dopune.
const GENERATOR_ATTEMPTS = 300;

// opts (zamene):
//   zamene:       [{id}] — zamenski radnici ovog meseca; NE ulaze u osnovni ciklus (N = samo redovni radnici)
//   replacements: [{replacerId, vacationerId, dates: [dateStr]}] — dani odmora koje zamena preuzima
//   fixedNoVac:   employeeId -> {dateStr: smena} — raspored lidera/monitoringa kao da nisu na odmoru
//                 (kad zamena menja lidera ili monitoring)
//   fondReduce:   employeeId -> broj smena manje od fonda meseca (npr. slava u ovom mesecu -> 1)
//   history:      employeeId -> {wk, iii} prosek po mesecu iz ranijih meseci (ravnomerna raspodela)
//   novogodisnji: true (samo januar) — 1. i 7. januara radi tačno minimum po smeni, a ko je radio za
//                 Novu godinu (1. januar, pa III smena 31. decembra) po mogućstvu je slobodan za Božić 7. januara
//   ngExtra:      { dan: { smena: n } } — 1./7. januara n radnika više u smeni (monitoring je tog dana slobodan)
function generateRadniciSchedule(radnici, variant, year, month, weeks, weeklyOverridesMap, forcedOff, monitoringFixedForOverrides, opts) {
  opts = { ...(opts || {}) };
  const nDays = daysInMonth(year, month);
  const weekendDays = [];
  for (let d = 1; d <= nDays; d++) if (isHolidayOrWeekendLike(new Date(year, month - 1, d))) weekendDays.push(d);
  opts.fairDev = fairnessDeviation(radnici, opts.history);
  const baseCycle = buildBaseCycle(variant, radnici.length);
  if (baseCycle) {
    opts.startPos = chooseStartPositions(radnici, baseCycle, opts.prevTail,
      opts.fairDev ? { dev: opts.fairDev, weekendDays, nDays } : null, nDays);
  }
  // Među podjednako dobrim pokušajima bira onaj gde vikende i III više dobijaju oni koji su ih ranije imali manje.
  const fairScore = (res) => {
    if (!opts.fairDev) return 0;
    let f = 0;
    radnici.forEach(e => {
      const dev = opts.fairDev[e.id];
      for (let d = 1; d <= nDays; d++) {
        const v = res.scheduleMap[e.id][dateKey(year, month, d)];
        if (isWorkShift(v) && weekendDays.includes(d)) f += FAIR_WEIGHT_WK * dev.wk;
        if (v === "III") f += FAIR_WEIGHT_III * dev.iii;
      }
    });
    return f;
  };
  // Sklonosti: među podjednako dobrim pokušajima bira onaj sa najmanje smena koje radnicima manje odgovaraju
  // (i najviše onih koje vole).
  const prefs = {};
  [...radnici, ...(opts.zamene || [])].forEach(e => { prefs[e.id] = shiftPrefOf(e); });
  const hasPrefs = Object.values(prefs).some(p => !p.neutral);
  const prefScore = (res) => {
    if (!hasPrefs) return 0;
    let f = 0;
    Object.keys(prefs).forEach(id => {
      const m = res.scheduleMap[id] || {};
      Object.values(m).forEach(v => { if (isWorkShift(v)) f += shiftPrefRank(prefs[id], v) - 1; });
    });
    return f;
  };
  let best = null;
  let bestScore = Infinity, bestPref = Infinity, bestFair = Infinity;
  // Sa sklonostima: svaki pokušaj se radi dvaput — sa sklonostima i bez njih (kao ranije, samo rokade
  // I <-> II na kraju). Ako sklonosti nekome uzmu mogućnost za pun fond, pobediće pokušaj bez njih.
  const attempts = hasPrefs ? GENERATOR_ATTEMPTS * 2 : GENERATOR_ATTEMPTS;
  for (let attempt = 0; attempt < attempts; attempt++) {
    const seed = hasPrefs ? Math.floor(attempt / 2) : attempt;
    const rng = seed === 0 ? null : seededRandom(seed);
    const res = generateRadniciAttempt(radnici, variant, year, month, weeks, weeklyOverridesMap, forcedOff, monitoringFixedForOverrides, rng,
      // Svaki treći pokušaj puni starim redosledom (I pa III pa II) — ako novi redosled nekome uzme
      // pun fond, pobeđuje taj; inače pobeđuje raspored sa I na minimumu i punim II/III.
      { ...opts, plainFill: hasPrefs && attempt % 2 === 1, legacyOrder: seed % 3 === 2 });
    const score = (res.iiiOver || 0) * 10000000 + res.deficit * 100000 + res.overfond.length * 10000 + (res.midweekShort || 0) * 1000 + res.weekendExtra * 2 + res.shapeCost +
      (res.holidayShort || 0) * 20000 + (res.otherShort || 0) * 1000 + (res.ngClash || 0) * 300;
    const pref = prefScore(res);
    const fair = fairScore(res);
    if (score < bestScore || (score === bestScore && (pref < bestPref || (pref === bestPref && fair < bestFair)))) {
      best = res; bestScore = score; bestPref = pref; bestFair = fair;
    }
    if (!opts.fairDev && !hasPrefs && !res.iiiOver && res.deficit === 0 && res.overfond.length === 0 && res.weekendExtra === 0 && res.shapeCost === 0 && !res.midweekShort && !res.ngClash && !res.holidayShort && !res.otherShort) break;
  }
  return best;
}

function generateRadniciAttempt(radnici, variant, year, month, weeks, weeklyOverridesMap, forcedOff, monitoringFixedForOverrides, rng, opts) {
  const nDays = daysInMonth(year, month);
  const fondTarget = monthFond(year, month);
  // Lični fond: fond meseca umanjen za slavu (opts.fondReduce).
  const fondOf = (id) => fondTarget - ((opts.fondReduce && opts.fondReduce[id]) || 0);
  const N = radnici.length;
  const zamene = opts.zamene || [];
  const everyone = [...radnici, ...zamene];
  const zameneIds = new Set(zamene.map(e => e.id));
  const prefs = {};
  everyone.forEach(e => { prefs[e.id] = shiftPrefOf(e); });
  const prefRank = (id, code) => shiftPrefRank(prefs[id], code);
  const fillRank = (id, code) => (opts.plainFill ? 0 : prefRank(id, code)); // blaga prednost pri dopuni

  const scheduleMap = {};
  const protectedOff = {}; // employeeId -> Set(dateStr) dana koji se NE diraju (odmor/slobodan/druga funkcija)
  const notCounted = {};   // employeeId -> Set(dateStr) smene lidera/monitoringa — ne ulaze u broj radnika po smeni
  const handoverFor = {};  // zamenaId -> {dateStr: vacationerId} — smene preuzete od osobe na odmoru
  if (!N) return { scheduleMap, fondByEmployee: {}, fondTarget, overfond: [], deficit: 0, weekendExtra: 0, shapeCost: 0, handoverFor };

  const cycle = buildBaseCycle(variant, N);
  if (!cycle) {
    throw new Error(`Premalo radnika (${N}) za izabranu kombinaciju smena. Izaberi manju kombinaciju ili klikni "Primeni predlog".`);
  }

  // ---------- Faza 1 — osnovni ciklus (samo redovni radnici) ----------
  const cycleIndex = {}; // employeeId -> pozicija u krugu na dan 1.
  everyone.forEach(emp => { notCounted[emp.id] = new Set(); });
  radnici.forEach((emp, idx) => {
    scheduleMap[emp.id] = {};
    protectedOff[emp.id] = new Set();
    cycleIndex[emp.id] = opts.startPos && opts.startPos[emp.id] !== undefined ? opts.startPos[emp.id] : ((-idx % N) + N) % N;

    for (let d = 1; d <= nDays; d++) {
      const key = dateKey(year, month, d);
      const weekEntry = weeks.find(w => inRange(key, w.start, w.end));
      const override = weekEntry && weeklyOverridesMap[emp.id] && weeklyOverridesMap[emp.id][weekEntry.number];

      if ((forcedOff[emp.id] && forcedOff[emp.id].has(key)) || override === "slobodan" || override === "ne_radi") {
        scheduleMap[emp.id][key] = "OFF";
        protectedOff[emp.id].add(key);
        continue;
      }

      if (override === "monitoring" || override === "shift_lider") {
        const fixedVal = monitoringFixedForOverrides && monitoringFixedForOverrides[emp.id] && monitoringFixedForOverrides[emp.id][key];
        scheduleMap[emp.id][key] = fixedVal || "OFF";
        protectedOff[emp.id].add(key); // nije deo radničkog ciklusa
        notCounted[emp.id].add(key);
        continue;
      }

      scheduleMap[emp.id][key] = cycle[(cycleIndex[emp.id] + d - 1) % N];
    }
  });

  // Zamenski radnici kreću od praznog meseca (osim sopstvenog odmora / druge funkcije).
  zamene.forEach(emp => {
    scheduleMap[emp.id] = {};
    protectedOff[emp.id] = new Set();
    handoverFor[emp.id] = {};
    for (let d = 1; d <= nDays; d++) {
      const key = dateKey(year, month, d);
      const weekEntry = weeks.find(w => inRange(key, w.start, w.end));
      const override = weekEntry && weeklyOverridesMap[emp.id] && weeklyOverridesMap[emp.id][weekEntry.number];
      scheduleMap[emp.id][key] = "OFF";
      if ((forcedOff[emp.id] && forcedOff[emp.id].has(key)) || override === "slobodan" || override === "ne_radi") {
        protectedOff[emp.id].add(key);
      } else if (override === "monitoring" || override === "shift_lider") {
        const fixedVal = monitoringFixedForOverrides && monitoringFixedForOverrides[emp.id] && monitoringFixedForOverrides[emp.id][key];
        scheduleMap[emp.id][key] = fixedVal || "OFF";
        protectedOff[emp.id].add(key);
        notCounted[emp.id].add(key);
      }
    }
  });

  // Zamena preuzima smene koje bi osoba na odmoru imala tih dana — redom po danima, i samo ako
  // time ne krši pravila niza (npr. kraj jedne zamene III, a sledeći dan početak druge zamene I).
  // Takav dan zamena preskače; tu smenu kasnije popunjava neko drugi (korak "rupa ispod minimuma").
  const handoverItems = [];
  (opts.replacements || []).forEach(({ replacerId, vacationerId, dates }) => {
    if (!scheduleMap[replacerId] || !handoverFor[replacerId]) return;
    dates.forEach(key => handoverItems.push({ replacerId, vacationerId, key }));
  });
  handoverItems.sort((x, y) => x.replacerId.localeCompare(y.replacerId) || x.key.localeCompare(y.key));
  const handoverState = (id) => (x) => {
    if (x < 1) return (opts.prevTail && opts.prevTail[id] && opts.prevTail[id][x]) || "OFF";
    if (x > nDays) return "OFF";
    return scheduleMap[id][dateKey(year, month, x)];
  };
  handoverItems.forEach(({ replacerId, vacationerId, key }) => {
    if (protectedOff[replacerId].has(key)) return; // zamena je i sama slobodna/na odmoru
    const d = Number(key.slice(8, 10));
    let value;
    let counted = true;
    if (cycleIndex[vacationerId] !== undefined) {
      value = cycle[(cycleIndex[vacationerId] + d - 1) % N];
    } else {
      value = opts.fixedNoVac && opts.fixedNoVac[vacationerId] && opts.fixedNoVac[vacationerId][key];
      counted = false; // menja lidera/monitoring — ne računa se u radnike po smeni
    }
    if (!isWorkShift(value)) return;
    const st = handoverState(replacerId);
    const violations = () => countSeqViolations(st, d - 7, d + 7, false);
    const before = violations();
    const fits = () => countSeqViolations(x => (x === d ? value : st(x)), d - 7, d + 7, false) <= before;
    // Zamena za lidera preuzima njegovu nedelju kakva jeste (pon–pet ista smena) — pravila za radnike ne važe.
    if (counted && !fits()) {
      // Sudar dve zamene (prethodni dan III, ovaj dan I/II): bolje je pustiti jednu III juče
      // (1 dan za drugog radnika) nego preskočiti dva dana danas i sutra (2 slobodna posle III).
      const prevKey = d > 1 ? dateKey(year, month, d - 1) : null;
      const prevIsHandover = prevKey && handoverFor[replacerId][prevKey] && st(d - 1) === "III";
      if (!prevIsHandover) return;
      const saved = { v: scheduleMap[replacerId][prevKey], nc: notCounted[replacerId].has(prevKey), vac: handoverFor[replacerId][prevKey] };
      scheduleMap[replacerId][prevKey] = "OFF";
      protectedOff[replacerId].delete(prevKey);
      notCounted[replacerId].delete(prevKey);
      delete handoverFor[replacerId][prevKey];
      if (countSeqViolations(x => (x === d ? value : st(x)), d - 7, d + 7, false) > violations()) {
        scheduleMap[replacerId][prevKey] = saved.v; // ni to ne pomaže — vrati kako je bilo
        protectedOff[replacerId].add(prevKey);
        if (saved.nc) notCounted[replacerId].add(prevKey);
        handoverFor[replacerId][prevKey] = saved.vac;
        return;
      }
    }
    scheduleMap[replacerId][key] = value;
    protectedOff[replacerId].add(key);
    if (!counted) notCounted[replacerId].add(key);
    handoverFor[replacerId][key] = vacationerId;
  });

  // ---------- pomoćne strukture ----------
  const keys = [];
  const weekendLike = [];
  const dow = [];
  for (let d = 1; d <= nDays; d++) {
    keys[d] = dateKey(year, month, d);
    const dt = new Date(year, month - 1, d);
    weekendLike[d] = isHolidayOrWeekendLike(dt);
    dow[d] = dt.getDay();
  }
  // Novogodišnji filter: 1. i 7. januar se vode kao praznik, sa tačno minimalnim brojem radnika po smeni.
  const holidayFilter = !!opts.novogodisnji && month === 1;
  const isNgDay = (d) => holidayFilter && (d === 1 || d === 7);
  if (holidayFilter) { weekendLike[1] = true; weekendLike[7] = true; }
  // Tačan broj radnika 1./7. januara: minimum + po jedan za svakog slobodnog monitoringa te smene (do maksimuma).
  const ngNeed = (d, code) => Math.min(variant.maxs[code], variant.mins[code] + ((opts.ngExtra && opts.ngExtra[d] && opts.ngExtra[d][code]) || 0));
  const maxOf = (d, code) => (isNgDay(d) ? ngNeed(d, code) : variant.maxs[code]);

  const prevTail = opts.prevTail || {};
  const get = (id, d) => {
    if (d < 1) return (prevTail[id] && prevTail[id][d]) || "OFF"; // prethodni mesec
    if (d > nDays) return "OFF";
    return scheduleMap[id][keys[d]];
  };
  const isProtected = (id, d) => protectedOff[id].has(keys[d]);
  // Utorak, sreda, četvrtak (radni dan, ne praznik): III smena uvek ima maksimalan broj
  // (2/3 -> 3, 3/4 -> 4). Za te dane maksimum III važi kao minimum.
  const midweekIII = (d) => !weekendLike[d] && (dow[d] === 2 || dow[d] === 3 || dow[d] === 4);
  const minOf = (d, code) => (isNgDay(d) ? ngNeed(d, code) : code === "III" && midweekIII(d) ? variant.maxs.III : variant.mins[code]);

  const counts = [];
  for (let d = 1; d <= nDays; d++) {
    counts[d] = { I: 0, II: 0, III: 0 };
    everyone.forEach(e => {
      const v = get(e.id, d);
      if (isWorkShift(v) && !notCounted[e.id].has(keys[d])) counts[d][v]++;
    });
  }
  const total = {};
  const iiiN = {}; // broj III smena u mesecu
  const iiiCap = {};
  everyone.forEach(e => {
    total[e.id] = 0;
    iiiN[e.id] = 0;
    iiiCap[e.id] = iiiCapOf(e);
    for (let d = 1; d <= nDays; d++) {
      const v = get(e.id, d);
      if (isWorkShift(v)) total[e.id]++;
      if (v === "III") iiiN[e.id]++;
    }
  });

  // Koliko "smeta" da neko radi 7. januara: 2 = radio 1. januara, 1 = radio III smenu 31. decembra, 0 = nije.
  const ngWeight = (st) => (isWorkShift(st(1)) ? 2 : st(0) === "III" ? 1 : 0);
  const ngClashOf = (st) => (holidayFilter && isWorkShift(st(7)) ? ngWeight(st) : 0);
  // Koliko bi se sukob povećao kad bi radnik dobio smenu dana d (za redosled pri dopuni).
  const ngCost = (id, d) => (isNgDay(d) ? ngClashOf(x => (x === d ? "I" : get(id, x))) : 0);

  function countViolations(st, lo, hi, twoOffAfterBlock) {
    let v = countSeqViolations(st, lo, hi, twoOffAfterBlock);
    if (lo <= 1 && hi >= 0) v += boundaryHardViolations(st);
    return v;
  }

  // edits: { dan: novaSmena }. Proverava zaštićene dane, min/max po smeni i pravila niza.
  // endBlock: blok iz prošlog meseca sme da se završi ranije (skidanje viška 1. januara).
  function editAllowed(id, edits, allowWeekend, endBlock = false) {
    const days = Object.keys(edits).map(Number);
    for (const d of days) {
      if (d < 1 || d > nDays || isProtected(id, d)) return false;
      if (!allowWeekend && weekendLike[d]) return false;
      const oldV = get(id, d), newV = edits[d];
      if (isWorkShift(newV) && counts[d][newV] + 1 > maxOf(d, newV)) return false;
      if (isWorkShift(oldV) && counts[d][oldV] - 1 < minOf(d, oldV)) return false;
    }
    // Ko nema čekiranu III: ne sme preko 6 III u mesecu.
    if (isFinite(iiiCap[id])) {
      const delta = days.reduce((a, d) => a + (edits[d] === "III") - (get(id, d) === "III"), 0);
      if (delta > 0 && iiiN[id] + delta > iiiCap[id]) return false;
    }
    const lo = Math.min(...days) - 7, hi = Math.max(...days) + 7;
    const strict = zameneIds.has(id);
    const count = endBlock ? countSeqViolations : countViolations;
    const before = count(x => get(id, x), lo, hi, strict);
    const after = count(x => (x in edits ? edits[x] : get(id, x)), lo, hi, strict);
    return after <= before;
  }

  function applyEdits(id, edits) {
    Object.entries(edits).forEach(([dStr, newV]) => {
      const d = Number(dStr);
      const oldV = get(id, d);
      if (isWorkShift(oldV)) { counts[d][oldV]--; total[id]--; }
      if (isWorkShift(newV)) { counts[d][newV]++; total[id]++; }
      if (oldV === "III") iiiN[id]--;
      if (newV === "III") iiiN[id]++;
      scheduleMap[id][keys[d]] = newV;
    });
  }

  function freeRunLen(id, d) {
    let a = d, b = d;
    while (a - 1 >= 1 && get(id, a - 1) === "OFF") a--;
    while (b + 1 <= nDays && get(id, b + 1) === "OFF") b++;
    return b - a + 1;
  }

  // Moguće izmene za radnika da bi dobio smenu `code` na dan d.
  function candidateEdits(id, d, code, requireAttach) {
    const out = [];
    const cur = get(id, d);
    if (cur === "OFF") {
      if (!requireAttach || isWorkShift(get(id, d - 1)) || isWorkShift(get(id, d + 1))) {
        out.push({ edits: { [d]: code }, pref: freeRunLen(id, d) >= 3 ? 0 : 1 });
      }
    } else if (cur === "II" && code === "I" && get(id, d - 1) !== "II") {
      let b = d; while (get(id, b + 1) === "II") b++;
      if (get(id, b + 1) === "OFF") out.push({ edits: { [d]: "I", [b + 1]: "II" }, pref: 2 });
    } else if (cur === "II" && code === "III" && get(id, d + 1) !== "II") {
      let a = d; while (get(id, a - 1) === "II") a--;
      if (get(id, a - 1) === "OFF") out.push({ edits: { [a - 1]: "II", [d]: "III" }, pref: 2 });
    }
    return out;
  }

  function tryFill(d, code, allowWeekend, requireAttach, pool = radnici) {
    const options = [];
    pool.forEach(emp => {
      if (total[emp.id] >= fondOf(emp.id)) return;
      candidateEdits(emp.id, d, code, requireAttach).forEach(c => options.push({ id: emp.id, ...c }));
    });
    options.forEach(o => { o.tie = rng ? rng() : 0; });
    const fairOf = (id) => (opts.fairDev && opts.fairDev[id]) ? (weekendLike[d] ? opts.fairDev[id].wk : 0) + (code === "III" ? opts.fairDev[id].iii : 0) : 0;
    options.sort((a, b) => ngCost(a.id, d) - ngCost(b.id, d) ||
      total[a.id] - total[b.id] || fillRank(a.id, code) - fillRank(b.id, code) ||
      a.pref - b.pref || fairOf(a.id) - fairOf(b.id) || a.tie - b.tie);
    for (const o of options) {
      if (editAllowed(o.id, o.edits, allowWeekend)) {
        applyEdits(o.id, o.edits);
        return true;
      }
    }
    return false;
  }

  const ORDER = ["I", "III", "II"];
  // Redosled popunjavanja. Svaka grupa se puni do kraja pre sledeće.
  // II i III se pune do maksimuma, a I ostaje na minimumu koliko god je moguće —
  // I dobija dodatnog radnika tek kad II i III ne mogu više da prime (ili pravila niza ne daju).
  const phases = (opts.legacyOrder ? [
    ORDER.filter(c => variant.mins[c] === 2),
    ORDER.filter(c => variant.mins[c] === 3),
  ] : [
    ["III", "II"].filter(c => variant.mins[c] === 2),
    ["III", "II"].filter(c => variant.mins[c] === 3),
    ["I"],
  ]).filter(p => p.length);
  const capIatMin = opts.legacyOrder ? variant.maxs : { ...variant.maxs, I: variant.mins.I };

  function fillRounds(codes, dayFilter, allowWeekend, requireAttach = true, pool = radnici, limit = variant.maxs, shuffle = true) {
    let changed = true;
    while (changed) {
      changed = false;
      const dayOrder = [];
      for (let d = 1; d <= nDays; d++) if (dayFilter(d)) dayOrder.push(d);
      if (rng && shuffle) {
        for (let i = dayOrder.length - 1; i > 0; i--) {
          const j = Math.floor(rng() * (i + 1));
          [dayOrder[i], dayOrder[j]] = [dayOrder[j], dayOrder[i]];
        }
      }
      for (const d of dayOrder) {
        for (const code of codes) {
          if (counts[d][code] < limit[code] && tryFill(d, code, allowWeekend, requireAttach, pool)) changed = true;
        }
      }
    }
  }

  // ---------- Prelaz iz prošlog meseca — popravka prvih dana ----------
  // Ako krug na početku meseca ne nastavlja ispravno niz iz prošlog meseca (npr. jedna III
  // na kraju -> treba još jedna III), menja se 1.–3. dan dok prelaz ne bude ispravan.
  // Minimum po smeni se ovde privremeno ne gleda — rupe popunjava kasniji korak.
  function boundaryScore(id, edits) {
    const st = (x) => (x in edits ? edits[x] : get(id, x));
    return 1000 * (countSeqViolations(st, -6, 9, zameneIds.has(id)) + boundaryHardViolations(st)) + boundarySoftBreak(st);
  }
  if (Object.keys(prevTail).length) {
    everyone.forEach(emp => {
      for (let iter = 0; iter < 3; iter++) {
        const base = boundaryScore(emp.id, {});
        if (base === 0) break;
        let best = null, bestScore = base;
        for (let d = 1; d <= Math.min(3, nDays); d++) {
          if (isProtected(emp.id, d)) continue;
          for (const val of ["OFF", "III", "II", "I"]) {
            if (val === get(emp.id, d)) continue;
            const sc = boundaryScore(emp.id, { [d]: val });
            if (sc >= bestScore) continue;
            if (isWorkShift(val) && counts[d][val] + 1 > maxOf(d, val)) {
              // Smena je puna — preuzmi je od nekog kome to ne kvari niz.
              const donor = everyone.find(o =>
                o.id !== emp.id && get(o.id, d) === val && !isProtected(o.id, d) &&
                Math.floor(boundaryScore(o.id, { [d]: "OFF" }) / 1000) <= Math.floor(boundaryScore(o.id, {}) / 1000)
              );
              if (!donor) continue;
              bestScore = sc; best = { [d]: val }; best.__donor = donor.id;
              continue;
            }
            bestScore = sc; best = { [d]: val };
          }
        }
        // i dva susedna dana odjednom (npr. III, III na kraju prošlog meseca -> S, S)
        const VALS = ["OFF", "III", "II", "I"];
        for (let d = 1; d + 1 <= Math.min(3, nDays); d++) {
          if (isProtected(emp.id, d) || isProtected(emp.id, d + 1)) continue;
          for (const v1 of VALS) for (const v2 of VALS) {
            const edits = { [d]: v1, [d + 1]: v2 };
            if (v1 === get(emp.id, d) || v2 === get(emp.id, d + 1)) continue;
            if (Object.entries(edits).some(([dd, val]) => isWorkShift(val) && counts[dd][val] + 1 > maxOf(dd, val))) continue;
            const sc = boundaryScore(emp.id, edits);
            if (sc < bestScore) { bestScore = sc; best = edits; }
          }
        }
        if (!best) break;
        const donorId = best.__donor;
        delete best.__donor;
        if (donorId) applyEdits(donorId, Object.fromEntries(Object.keys(best).map(d => [d, "OFF"])));
        applyEdits(emp.id, best);
      }
    });
  }

  // ---------- Najviše 6 III za one koji nemaju čekiranu III ----------
  // Ako osnovni krug (ili nastavak iz prošlog meseca) nekome da više III od dozvoljenog, njegov
  // deo rasporeda (1–5 uzastopnih dana sa tom III) menja se sa nekim kome je III dozvoljena —
  // isti dani, ceo niz: broj ljudi po smeni ostaje isti, a pravila niza ne smeju da se pokvare.
  function reduceIII(id) {
    const free = (who, x) => x >= 1 && x <= nDays && !isProtected(who, x) && !notCounted[who].has(keys[x]);
    for (let d = 1; d <= nDays && iiiN[id] > iiiCap[id]; d++) {
      if (get(id, d) !== "III" || !free(id, d)) continue;
      let best = null;
      for (let L = 1; L <= 5; L++) {
        for (let s = d - L + 1; s <= d; s++) {
          const range = []; for (let x = s; x < s + L; x++) range.push(x);
          if (!range.every(x => free(id, x))) continue;
          const lo = s - 7, hi = s + L + 7;
          for (const o of everyone) {
            if (o.id === id || !range.every(x => free(o.id, x))) continue;
            const ea = {}, eb = {};
            let dA = 0, dB = 0, tA = 0, tB = 0, same = true;
            range.forEach(x => {
              const va = get(id, x), vb = get(o.id, x);
              if (va !== vb) same = false;
              ea[x] = vb; eb[x] = va;
              dA += (vb === "III") - (va === "III"); dB += (va === "III") - (vb === "III");
              tA += isWorkShift(vb) - isWorkShift(va); tB += isWorkShift(va) - isWorkShift(vb);
            });
            if (same || dA >= 0 || iiiN[o.id] + dB > iiiCap[o.id]) continue;
            const strictA = zameneIds.has(id), strictB = zameneIds.has(o.id);
            const ok = (who, e, strict) => countViolations(x => (x in e ? e[x] : get(who, x)), lo, hi, strict) <=
              countViolations(x => get(who, x), lo, hi, strict);
            if (!ok(id, ea, strictA) || !ok(o.id, eb, strictB)) continue;
            // prednost: fond obojici ostaje isti, pa kraći niz
            const cost = (tA !== 0 || tB !== 0 ? 100 : 0) + L + (rng ? rng() * 0.5 : 0);
            if (!best || cost < best.cost) best = { cost, o: o.id, ea, eb };
          }
        }
        if (best && best.cost < 100) break;
      }
      if (!best) continue;
      Object.entries(best.ea).forEach(([x, v]) => {
        const xd = Number(x), va = get(id, xd), vb = v;
        if (va === "III") iiiN[id]--; if (vb === "III") iiiN[id]++;
        if (isWorkShift(va)) total[id]--; if (isWorkShift(vb)) total[id]++;
        if (vb === "III") iiiN[best.o]--; if (va === "III") iiiN[best.o]++;
        if (isWorkShift(vb)) total[best.o]--; if (isWorkShift(va)) total[best.o]++;
        scheduleMap[id][keys[xd]] = vb;
        scheduleMap[best.o][keys[xd]] = va;
      });
      d = 0; // od početka — raspored se promenio
    }
  }
  everyone.forEach(e => { if (iiiN[e.id] > iiiCap[e.id]) reduceIII(e.id); });

  // ---------- Nova godina / Božić ----------
  // Ko radi i za Novu godinu i 7. januara menja deo rasporeda (niz uzastopnih dana) sa nekim kome to
  // ne pravi isti problem. Broj ljudi po smeni ostaje isti, a pravila niza ne smeju da se pokvare.
  // keepTotals: samo zamene koje nikom ne menjaju broj smena (posle dopune do fonda).
  function reduceNgClash(keepTotals) {
    if (!holidayFilter) return;
    const free = (who, x) => !isProtected(who, x) && !notCounted[who].has(keys[x]);
    const clash = (id) => ngClashOf(x => get(id, x));
    const bestSwapFor = (id) => {
      let best = null;
      for (const o of everyone) {
        if (o.id === id) continue;
        const before = clash(id) + clash(o.id);
        for (let s = 1; s <= 7; s++) {
          // Brza provera: da li zamena koja obuhvata 7. (i eventualno 1.) januar uopšte pomaže.
          const swapped = (who, other) => ngClashOf(x => get((x === 7 || (x === 1 && s === 1)) ? other : who, x));
          const maybe = before - swapped(id, o.id) - swapped(o.id, id) > 0;
          if (!maybe && s > 1) continue;
          const ea = {}, eb = {};
          let tA = 0, dIII = 0;
          for (let e = s; e <= nDays && free(id, e) && free(o.id, e); e++) {
            const va = get(id, e), vb = get(o.id, e);
            ea[e] = vb; eb[e] = va;
            tA += isWorkShift(vb) - isWorkShift(va);
            dIII += (vb === "III") - (va === "III");
            if (s > 1 && e < 7) continue; // niz mora da obuhvati 1. ili 7. januar
            if (keepTotals && tA !== 0) continue;
            const sa = (x) => (x in ea ? ea[x] : get(id, x)), sb = (x) => (x in eb ? eb[x] : get(o.id, x));
            const gain = before - ngClashOf(sa) - ngClashOf(sb);
            if (gain <= 0) continue;
            if (dIII > 0 && iiiN[id] + dIII > iiiCap[id]) continue;
            if (dIII < 0 && iiiN[o.id] - dIII > iiiCap[o.id]) continue;
            const cost = -100 * gain + 5 * Math.abs(tA) + (e - s) * 0.1 + (rng ? rng() : 0);
            if (best && cost >= best.cost) continue;
            // Brzo odbacivanje: II -> I ili III -> I/II na spoju zamenjenog niza.
            const badJoin = (a, b) => isWorkShift(b) && ((a === "II" && b === "I") || (a === "III" && b !== "III"));
            if ([sa, sb].some(st => badJoin(st(s - 1), st(s)) || badJoin(st(e), st(e + 1)))) continue;
            const ok = (who, st) => countViolations(st, s - 7, e + 7, zameneIds.has(who)) <=
              countViolations(x => get(who, x), s - 7, e + 7, zameneIds.has(who));
            if (!ok(id, sa) || !ok(o.id, sb)) continue;
            best = { cost, o: o.id, ea: { ...ea }, eb: { ...eb } };
          }
        }
      }
      return best;
    };
    let changed = true;
    while (changed) { // svaka zamena smanjuje ukupan sukob, pa se petlja sigurno završava
      changed = false;
      for (const emp of everyone) {
        if (!clash(emp.id)) continue;
        const best = bestSwapFor(emp.id);
        if (!best) continue;
        applyEdits(emp.id, best.ea);
        applyEdits(best.o, best.eb);
        changed = true;
      }
    }
  }
  // Višak iznad minimuma 1. i 7. januara (osnovni krug iz Excela ponekad ima jednog više) — skida se
  // onima kojima to ne kvari niz, prvo onima koji rade oba praznika.
  function trimNgDays() {
    if (!holidayFilter) return;
    [1, 7].forEach(d => SHIFT_CODES.forEach(code => {
      while (counts[d][code] > maxOf(d, code)) {
        const options = [];
        everyone.forEach(e => {
          if (get(e.id, d) !== code || notCounted[e.id].has(keys[d])) return;
          const tie = rng ? rng() : 0;
          [[d], [d, d + 1], [d - 1, d]].forEach(days => {
            if (days[0] < 1 || days.some(x => !isWorkShift(get(e.id, x)))) return;
            options.push({ id: e.id, edits: Object.fromEntries(days.map(x => [x, "OFF"])), cost: days.length * 10 - ngClashOf(x => get(e.id, x)) + tie });
          });
        });
        options.sort((a, b) => a.cost - b.cost);
        const pick = options.find(o => editAllowed(o.id, o.edits, true)) ||
          (d === 1 && options.find(o => editAllowed(o.id, o.edits, true, true)));
        if (!pick) break;
        applyEdits(pick.id, pick.edits);
      }
    }));
  }
  trimNgDays();
  reduceNgClash(false);
  trimNgDays();
  // Pojačana smena (monitoring slobodan) popunjava se odmah, dok radnici još imaju mesta do fonda.
  if (holidayFilter) [1, 7].forEach(d => SHIFT_CODES.forEach(code => {
    while (counts[d][code] < minOf(d, code) && tryFill(d, code, true, false, everyone)) { /* puni do potrebnog broja */ }
  }));

  // ---------- Zamene — pun fond, PRE dopune redovnih radnika ----------
  // Pored preuzetih smena (odmor), zamena radi u blokovima: najviše 5 dana rada,
  // pa 2 slobodna. Dani se idu redom da bi se blokovi nizali; smena se bira tamo
  // gde ima mesta do maksimuma (redosled smena isti kao za redovne radnike).
  // Smena za dan: prvo ista kao juče (blok se nastavlja), pa ona koju je zamena najmanje radila
  // (da ne dobije npr. samo III kad je III prva u redosledu popunjavanja), pa gde ima više mesta.
  if (zamene.length) {
    const allCodes = phases.flat();
    zamene.forEach(emp => {
      const mine = (code) => { let n = 0; for (let x = 1; x <= nDays; x++) if (get(emp.id, x) === code) n++; return n; };
      let changed = true;
      while (changed) {
        changed = false;
        for (let d = 1; d <= nDays; d++) {
          if (total[emp.id] >= fondOf(emp.id)) return;
          if (get(emp.id, d) !== "OFF" || isProtected(emp.id, d)) continue;
          if (ngCost(emp.id, d) > 0) continue; // radi za Novu godinu -> slobodan za Božić (i obrnuto)
          const prev = get(emp.id, d - 1);
          // Razlika od 1 smene se ne računa — tu pokušaji (rng) biraju različito, pa pobedi najbolji raspored.
          const tie = {};
          allCodes.forEach(c => { tie[c] = rng ? rng() : 0; });
          const usedLess = (a, b) => (Math.abs(mine(a) - mine(b)) >= 2 ? mine(a) - mine(b) : 0);
          const order = allCodes.slice().sort((a, b) =>
            (b === prev) - (a === prev) || usedLess(a, b) || tie[a] - tie[b] ||
            (variant.maxs[b] - counts[d][b]) - (variant.maxs[a] - counts[d][a]));
          // I preko minimuma samo ako ni II ni III ne mogu.
          const code = order.find(c => counts[d][c] < capIatMin[c] && editAllowed(emp.id, { [d]: c }, true)) ||
            order.find(c => counts[d][c] < variant.maxs[c] && editAllowed(emp.id, { [d]: c }, true));
          if (code) { applyEdits(emp.id, { [d]: code }); changed = true; }
        }
      }
    });
  }

  // ---------- Faza 1a — III utorkom, sredom i četvrtkom do maksimuma (pre svega ostalog) ----------
  fillRounds(["III"], midweekIII, false);

  // ---------- Faza 1b — sklonosti: radnim danima prvo oni koji vole III, pa II, pa I ----------
  // Popunjava se do maksimuma po smeni i do fonda, uz ista pravila niza. Kome su sve tri
  // uključene (svejedno mu je) dopunjuje se posle, u fazi 2, kao i do sada.
  if (!opts.plainFill) ["III", "II", "I"].forEach(code => {
    const lovers = radnici.filter(e => prefRank(e.id, code) === 0);
    if (lovers.length) fillRounds([code], d => !weekendLike[d], false, true, lovers, capIatMin);
  });

  // ---------- Faza 2 — radni dani do maksimuma ----------
  phases.forEach(codes => fillRounds(codes, d => !weekendLike[d], false));

  // ---------- Faza 3 — vikend/praznik samo za one bez punog fonda ----------
  phases.forEach(codes => fillRounds(codes, d => weekendLike[d], true));

  // Poslednja mogućnost za one bez punog fonda: smena ne mora da se naslanja na blok
  // (npr. početak meseca kad su blokovi već po 5), ali sva pravila niza i dalje važe.
  phases.forEach(codes => fillRounds(codes, d => !weekendLike[d], false, false));
  phases.forEach(codes => fillRounds(codes, d => weekendLike[d], true, false));

  // Rupa ispod minimuma (npr. zbog odmora) — popuni bilo kim ko sme da radi taj dan.
  for (let d = 1; d <= nDays; d++) {
    for (const code of ORDER) {
      while (counts[d][code] < minOf(d, code)) {
        const options = everyone
          .filter(e => get(e.id, d) === "OFF")
          .sort((a, b) => ngCost(a.id, d) - ngCost(b.id, d) || total[a.id] - total[b.id] || fillRank(a.id, code) - fillRank(b.id, code));
        const pick = options.find(e => editAllowed(e.id, { [d]: code }, true));
        if (pick) { applyEdits(pick.id, { [d]: code }); continue; }
        // Niko slobodan ne može — neko iz smene sa viškom tog dana prelazi u ovu (ako pravila dozvoljavaju).
        const mover = everyone.find(e => {
          const cur = get(e.id, d);
          return isWorkShift(cur) && cur !== code && !notCounted[e.id].has(keys[d]) &&
            counts[d][cur] > minOf(d, cur) && editAllowed(e.id, { [d]: code }, true);
        });
        if (!mover) break;
        applyEdits(mover.id, { [d]: code });
      }
    }
  }

  // ---------- Rokade I <-> II po sklonostima ----------
  // Isti dan (ili niz istih dana): osoba u II koja više voli I menja se sa osobom u I koja više voli II
  // (ili joj je svejedno između I i II) — i obrnuto. Broj ljudi po smeni i fond se ne menjaju.
  // Rokada samo ako ni jednom od njih dvoje ne kvari pravila niza (npr. posle II ne sme I).
  const iiOverI = (id) => (prefRank(id, "I") - prefRank(id, "II")); // > 0: više voli II, < 0: više voli I
  const swappable = (id, d, code) => get(id, d) === code && !isProtected(id, d) && !notCounted[id].has(keys[d]);
  for (let round = 0; round < 10; round++) {
    let swapped = false;
    for (let d = 1; d <= nDays; d++) {
      // a = radi II a više voli I
      for (const a of everyone) {
        if (iiOverI(a.id) >= 0 || !swappable(a.id, d, "II")) continue;
        let maxL = 1;
        while (maxL < 4 && d + maxL <= nDays && swappable(a.id, d + maxL, "II")) maxL++;
        let done = false;
        for (let L = maxL; L >= 1 && !done; L--) {
          const range = []; for (let x = d; x < d + L; x++) range.push(x);
          const partners = everyone
            .filter(b => b.id !== a.id && iiOverI(b.id) >= 0 && range.every(x => swappable(b.id, x, "I")))
            .map(b => ({ b, tie: rng ? rng() : 0 }))
            .sort((x, y) => iiOverI(y.b.id) - iiOverI(x.b.id) || x.tie - y.tie);
          for (const { b } of partners) {
            const ea = {}, eb = {};
            range.forEach(x => { ea[x] = "I"; eb[x] = "II"; });
            const lo = d - 7, hi = d + L + 7;
            const ok = (id, e) => countViolations(x => (x in e ? e[x] : get(id, x)), lo, hi, zameneIds.has(id)) <=
              countViolations(x => get(id, x), lo, hi, zameneIds.has(id));
            if (!ok(a.id, ea) || !ok(b.id, eb)) continue;
            range.forEach(x => { scheduleMap[a.id][keys[x]] = "I"; scheduleMap[b.id][keys[x]] = "II"; });
            swapped = done = true;
            break;
          }
        }
      }
      // b = radi I a više voli II, a u II je neko kome je svejedno (prvi krug već je pokrio "voli I")
      for (const b of everyone) {
        if (iiOverI(b.id) <= 0 || !swappable(b.id, d, "I")) continue;
        const partners = everyone
          .filter(a => a.id !== b.id && iiOverI(a.id) === 0 && swappable(a.id, d, "II"))
          .map(a => ({ a, tie: rng ? rng() : 0 }))
          .sort((x, y) => x.tie - y.tie);
        for (const { a } of partners) {
          const lo = d - 7, hi = d + 7;
          const ok = (id, v) => countViolations(x => (x === d ? v : get(id, x)), lo, hi, zameneIds.has(id)) <=
            countViolations(x => get(id, x), lo, hi, zameneIds.has(id));
          if (!ok(a.id, "I") || !ok(b.id, "II")) continue;
          scheduleMap[a.id][keys[d]] = "I"; scheduleMap[b.id][keys[d]] = "II";
          swapped = true;
          break;
        }
      }
    }
    if (!swapped) break;
  }

  reduceNgClash(true);
  trimNgDays();

  // ---------- Faza 4 — višak smena ----------
  everyone.forEach(emp => {
    for (let d = 1; d <= nDays && total[emp.id] > fondOf(emp.id); d++) {
      const satSunMon = dow[d] === 6 || dow[d] === 0 || dow[d] === 1;
      if (!satSunMon || get(emp.id, d) !== "III" || isProtected(emp.id, d)) continue;
      const exactlyTwoFree = d + 3 <= nDays && get(emp.id, d + 1) === "OFF" && get(emp.id, d + 2) === "OFF" && isWorkShift(get(emp.id, d + 3));
      if (!exactlyTwoFree || counts[d].III - 1 < minOf(d, "III")) continue;
      applyEdits(emp.id, { [d]: "OFF" });
    }
  });

  const fondByEmployee = {};
  everyone.forEach(emp => {
    const vals = Object.values(scheduleMap[emp.id]);
    fondByEmployee[emp.id] = {
      I: vals.filter(v => v === "I").length,
      II: vals.filter(v => v === "II").length,
      III: vals.filter(v => v === "III").length,
      total: total[emp.id],
      target: fondOf(emp.id),
    };
  });
  const overfond = everyone.filter(e => total[e.id] > fondOf(e.id)).map(e => e.id);
  let iiiOver = 0; // III preko dozvoljenih 6 (ko nema čekiranu III)
  everyone.forEach(e => { iiiOver += Math.max(0, iiiN[e.id] - iiiCap[e.id]); });

  let deficit = 0;
  everyone.forEach(e => { deficit += Math.max(0, fondOf(e.id) - total[e.id]); }); // i zamene imaju pun fond
  let weekendExtra = 0;
  for (let d = 1; d <= nDays; d++) {
    if (!weekendLike[d]) continue;
    SHIFT_CODES.forEach(c => { weekendExtra += Math.max(0, counts[d][c] - variant.mins[c]); });
  }

  // Oblik rasporeda: I iznad minimuma i (radnim danima) II/III ispod maksimuma — što manje, to bolje.
  let shapeCost = 0;
  let midweekShort = 0; // III utorak/sreda/četvrtak ispod maksimuma
  for (let d = 1; d <= nDays; d++) if (midweekIII(d)) midweekShort += Math.max(0, variant.maxs.III - counts[d].III);
  for (let d = 1; d <= nDays; d++) {
    shapeCost += Math.max(0, counts[d].I - variant.mins.I);
    if (!weekendLike[d]) ["II", "III"].forEach(c => { shapeCost += Math.max(0, variant.maxs[c] - counts[d][c]); });
  }

  // Novogodišnji filter: odstupanje od minimuma i preostali sukobi Nova godina / Božić.
  let holidayShort = 0, otherShort = 0, ngClash = 0;
  if (holidayFilter) {
    for (let d = 1; d <= nDays; d++) {
      if (midweekIII(d)) {
        ["I", "II"].forEach(c => { otherShort += Math.max(0, minOf(d, c) - counts[d][c]); }); // III je u midweekShort
        continue;
      }
      SHIFT_CODES.forEach(c => {
        const gap = Math.max(0, minOf(d, c) - counts[d][c]);
        if (isNgDay(d)) holidayShort += gap + Math.max(0, counts[d][c] - maxOf(d, c)); else otherShort += gap;
      });
    }
    everyone.forEach(e => { ngClash += ngClashOf(x => get(e.id, x)); });
  }

  return { scheduleMap, fondByEmployee, fondTarget, overfond, deficit, weekendExtra, shapeCost, midweekShort, iiiOver, handoverFor, holidayShort, otherShort, ngClash };
}

// ------------------------------------------------------------
// Vikend lideri: subotom, nedeljom i praznikom svaka smena bez shift lidera dobija lidera.
// Prvo među čekiranim "Vikend lider" radnicima u toj smeni (ko je najmanje puta bio lider),
// a ako u smeni nema nijednog čekiranog — nasumično neki radnik iz te smene.
// combined: employeeId -> {dateStr: "I"|"II"|"III"|...}
// Vraća Set ključeva "employeeId|dateStr".
// ------------------------------------------------------------
// presetLeaders: ključevi "employeeId|dateStr" koji su već lideri (zamena za shift lidera) — ta smena se preskače.
function assignWeekendLeaders(combined, employees, vikendLiderIds, random = Math.random, presetLeaders = new Set()) {
  const funkcijaById = {};
  employees.forEach(e => { funkcijaById[e.id] = e.funkcija; });
  const byDayShift = {}; // "date|smena" -> [employeeId]
  Object.entries(combined).forEach(([empId, dayMap]) => {
    Object.entries(dayMap).forEach(([date, state]) => {
      if (state !== "I" && state !== "II" && state !== "III") return;
      (byDayShift[`${date}|${state}`] = byDayShift[`${date}|${state}`] || []).push(empId);
    });
  });

  const leaders = new Set();
  const timesLeader = {};
  const pick = arr => arr[Math.floor(random() * arr.length)];
  Object.keys(byDayShift).sort().forEach(key => {
    const [date] = key.split("|");
    if (!isHolidayOrWeekendLike(new Date(date + "T00:00:00"))) return;
    const people = byDayShift[key];
    if (people.some(id => funkcijaById[id] === "shift_lider" || presetLeaders.has(`${id}|${date}`))) return;
    const radnici = people.filter(id => funkcijaById[id] === "radnik");
    if (!radnici.length) return;
    const checked = radnici.filter(id => vikendLiderIds.has(id));
    let chosen;
    if (checked.length) {
      const least = Math.min(...checked.map(id => timesLeader[id] || 0));
      chosen = pick(checked.filter(id => (timesLeader[id] || 0) === least));
    } else {
      chosen = pick(radnici);
    }
    timesLeader[chosen] = (timesLeader[chosen] || 0) + 1;
    leaders.add(`${chosen}|${date}`);
  });
  return leaders;
}

// Shift lider ima slavu (obavezno slobodan) radnim danom -> u smeni koju bi radio liderstvo preuzima
// radnik iz te smene: prvo čekirani "Vikend lider" (onaj ko je najmanje puta bio lider), inače bilo koji radnik.
// gaps: [{date, shift}]; leaders: Set "employeeId|dateStr" (dopunjuje se).
function assignSlavaLeaders(combined, employees, vikendLiderIds, gaps, leaders, random = Math.random) {
  const funkcijaById = {};
  employees.forEach(e => { funkcijaById[e.id] = e.funkcija; });
  const timesLeader = {};
  leaders.forEach(k => { const id = k.split("|")[0]; timesLeader[id] = (timesLeader[id] || 0) + 1; });
  const pick = arr => arr[Math.floor(random() * arr.length)];
  gaps.forEach(({ date, shift }) => {
    const people = Object.keys(combined).filter(id => combined[id][date] === shift);
    if (people.some(id => funkcijaById[id] === "shift_lider" || leaders.has(`${id}|${date}`))) return;
    const radnici = people.filter(id => funkcijaById[id] === "radnik");
    if (!radnici.length) return;
    const checked = radnici.filter(id => vikendLiderIds.has(id));
    let chosen;
    if (checked.length) {
      const least = Math.min(...checked.map(id => timesLeader[id] || 0));
      chosen = pick(checked.filter(id => (timesLeader[id] || 0) === least));
    } else {
      chosen = pick(radnici);
    }
    timesLeader[chosen] = (timesLeader[chosen] || 0) + 1;
    leaders.add(`${chosen}|${date}`);
  });
  return leaders;
}

if (typeof module !== "undefined") {
  module.exports = {
    buildBaseCycle, SHIFT_VARIANTS, findVariant, daysInMonth, monthFond, dateKey,
    isoWeekNumber, orthodoxEasterDate, isHolidayOrWeekendLike,
    generateFixedFunctionSchedule, generateRadniciSchedule, liderShiftForWeek,
    fixedScheduleForWeek, assignWeekendLeaders, assignSlavaLeaders, shiftPrefOf, iiiCapOf, MAX_III_NO_PREF,
  };
}
