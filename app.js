/* =========================================================
   إعدادات الموقع الجغرافي: ببا، بني سويف، مصر
   طريقة الحساب: الهيئة المصرية العامة للمساحة
   Fajr: 19.5° | Isha: 17.5° | Asr: Shafi'i (factor = 1)
   ========================================================= */
const LAT = 28.923;
const LNG = 30.985;
const PRAYER_KEYS = ["fajr", "dhuhr", "asr", "maghrib", "isha"];
const PRAYER_NAMES = {
  fajr: "الفجر",
  dhuhr: "الظهر",
  asr: "العصر",
  maghrib: "المغرب",
  isha: "العشاء"
};

const DHIKR_LIST = [
  "أستغفر الله العظيم وأتوب إليه",
  "سبحان الله وبحمده، سبحان الله العظيم",
  "لا إله إلا الله وحده لا شريك له",
  "اللهم صل وسلم على نبينا محمد",
  "الحمد لله حمداً كثيراً طيباً مباركاً فيه"
];

const OATH_TEMPLATES = [
  (name) => `أقسم بالله العظيم أنني أديت صلاة ${name} كاملة`,
  (name) => `أشهد بالله أنني صليت ${name} بخشوع وإتمام`,
  (name) => `والله العظيم لقد أديت فريضة ${name} في ذمتي`
];

const STORAGE_KEY = "my_prayer_garden_v1";

/* دوال فلكية لحساب مواقيت الصلاة أوفلاين 100% */
const dtr = (d) => (d * Math.PI) / 180;
const rtd = (r) => (r * 180) / Math.PI;
const fixAngle = (a) => a - 360 * Math.floor(a / 360);
const fixHour = (a) => a - 24 * Math.floor(a / 24);

function julianDate(year, month, day) {
  if (month <= 2) { year -= 1; month += 12; }
  const A = Math.floor(year / 100);
  const B = 2 - A + Math.floor(A / 4);
  return Math.floor(365.25 * (year + 4716)) + Math.floor(30.6001 * (month + 1)) + day + B - 1524.5;
}

function sunPosition(jd) {
  const D = jd - 2451545.0;
  const g = fixAngle(357.529 + 0.98560028 * D);
  const q = fixAngle(280.459 + 0.98564736 * D);
  const L = fixAngle(q + 1.915 * Math.sin(dtr(g)) + 0.020 * Math.sin(dtr(2 * g)));
  const e = 23.439 - 0.00000036 * D;
  const RA = rtd(Math.atan2(Math.cos(dtr(e)) * Math.sin(dtr(L)), Math.cos(dtr(L)))) / 15;
  const decl = rtd(Math.asin(Math.sin(dtr(e)) * Math.sin(dtr(L))));
  const eqt = q / 15 - fixHour(RA);
  return { decl, eqt };
}

function calculatePrayerTimes(dateObj) {
  const year = dateObj.getFullYear();
  const month = dateObj.getMonth() + 1;
  const day = dateObj.getDate();
  const tz = -dateObj.getTimezoneOffset() / 60;
  const jd = julianDate(year, month, day) - LNG / (15 * 24);
  const sun = sunPosition(jd + 0.5);

  const midDay = fixHour(12 - sun.eqt);
  const sunAngleTime = (angle, dir) => {
    const num = -Math.sin(dtr(angle)) - Math.sin(dtr(LAT)) * Math.sin(dtr(sun.decl));
    const den = Math.cos(dtr(LAT)) * Math.cos(dtr(sun.decl));
    const t = rtd(Math.acos(Math.max(-1, Math.min(1, num / den)))) / 15;
    return midDay + (dir === "ccw" ? -t : t);
  };

  const asrAngle = -rtd(Math.atan(1 / (1 + Math.tan(dtr(Math.abs(LAT - sun.decl))))));

  const timesHours = {
    fajr: sunAngleTime(19.5, "ccw"),
    dhuhr: midDay + 1 / 60,
    asr: sunAngleTime(asrAngle, "cw"),
    maghrib: sunAngleTime(0.833, "cw"),
    isha: sunAngleTime(17.5, "cw")
  };

  const result = {};
  for (const key of PRAYER_KEYS) {
    const hVal = fixHour(timesHours[key] + tz - LNG / 15);
    const hrs = Math.floor(hVal);
    const mins = Math.floor((hVal - hrs) * 60 + 0.5);
    const d = new Date(year, month - 1, day, hrs, mins, 0, 0);
    result[key] = d;
  }
  return result;
}

function formatTime12(dateObj) {
  let h = dateObj.getHours();
  const m = String(dateObj.getMinutes()).padStart(2, "0");
  const suffix = h >= 12 ? "م" : "ص";
  h = h % 12 || 12;
  return `${h}:${m} ${suffix}`;
}

function getTodayKey(dateObj = new Date()) {
  const y = dateObj.getFullYear();
  const m = String(dateObj.getMonth() + 1).padStart(2, "0");
  const d = String(dateObj.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

/* إدارة الحالة والـ LocalStorage */
function defaultState() {
  return {
    isPeriodMode: false,
    tasbeehCount: 0,
    dhikrIndex: 0,
    currentGarden: {
      startDate: getTodayKey(),
      totalPrayers: 0,
      completedDays: 0,
      flowers: [],
      dailyLog: {} // { "YYYY-MM-DD": ["fajr", ...] }
    },
    archive: []
  };
}

let state = loadState();
let currentPrayerKey = "fajr";
let requiredPhrase = "";

function loadState() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    return raw ? { ...defaultState(), ...JSON.parse(raw) } : defaultState();
  } catch {
    return defaultState();
  }
}

function saveState() {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
}

/* حساب الصلاة الحالية والقادمة */
function getPrayerStatus(now = new Date()) {
  const times = calculatePrayerTimes(now);
  let active = "isha";
  let nextDate = null;
  let nextLabel = "المتبقي للصلاة القادمة";

  for (let i = 0; i < PRAYER_KEYS.length; i++) {
    const k = PRAYER_KEYS[i];
    if (now >= times[k]) {
      active = k;
    } else if (!nextDate) {
      nextDate = times[k];
    }
  }

  if (!nextDate) {
    const tomorrow = new Date(now);
    tomorrow.setDate(tomorrow.getDate() + 1);
    nextDate = calculatePrayerTimes(tomorrow).fajr;
  }

  // قبل الفجر يكون الوقت لصلاة العشاء
  if (now < times.fajr) {
    active = "isha";
  }

  return { times, active, nextDate, nextLabel };
}

/* رسم حديقة اليقين (SVG) */
const FLOWER_COLORS = ["#e07a5f", "#f2cc8f", "#81b29a", "#c995b3", "#6d9dc5", "#e8a598"];

function buildGardenPlantsHTML(flowers, completedDays) {
  let plantsHTML = "";
  flowers.forEach((f, idx) => {
    const sway = f.sway || 0;
    const x = f.x;
    const y = f.y;
    const h = f.height;
    const topX = x + sway;
    const topY = y - h;
    const color = f.color;
    const isLatest = idx === flowers.length - 1;
    const cls = isLatest ? "bloom-anim" : "";

    plantsHTML += `
      <g class="${cls}">
        <path d="M${x},${y} Q${x + sway * 0.5},${y - h * 0.5} ${topX},${topY}"
              stroke="#5e7866" stroke-width="2.5" fill="none" stroke-linecap="round"/>
        <ellipse cx="${x + sway * 0.35 - 6}" cy="${y - h * 0.45}" rx="7" ry="3.5"
                 fill="#7c9885" transform="rotate(-25 ${x + sway * 0.35 - 6} ${y - h * 0.45})"/>
        <circle cx="${topX}" cy="${topY - 6}" r="5.5" fill="${color}"/>
        <circle cx="${topX + 6}" cy="${topY}" r="5.5" fill="${color}"/>
        <circle cx="${topX}" cy="${topY + 6}" r="5.5" fill="${color}"/>
        <circle cx="${topX - 6}" cy="${topY}" r="5.5" fill="${color}"/>
        <circle cx="${topX}" cy="${topY}" r="4.2" fill="#f7e2a0"/>
      </g>`;
  });

  let extrasHTML = "";
  for (let i = 0; i < Math.min(completedDays, 12); i++) {
    const bx = 42 + ((i * 57) % 270);
    const by = 40 + ((i * 39) % 85);
    const bColor = FLOWER_COLORS[i % FLOWER_COLORS.length];
    extrasHTML += `
      <g transform="translate(${bx}, ${by}) scale(0.85)" opacity="0.85">
        <ellipse cx="-5" cy="-2" rx="6" ry="4" fill="${bColor}" transform="rotate(-25 -5 -2)"/>
        <ellipse cx="5" cy="-2" rx="6" ry="4" fill="${bColor}" transform="rotate(25 5 -2)"/>
        <circle cx="0" cy="0" r="2" fill="#4a403a"/>
      </g>`;
  }

  return { plantsHTML, extrasHTML };
}

function renderGarden() {
  const g = state.currentGarden;
  document.getElementById("garden-stats").textContent =
    `${g.totalPrayers} صلاة • ${g.completedDays} يوم مكتمل`;
  document.getElementById("garden-start-date").textContent =
    `بدأت ${g.startDate}`;

  const { plantsHTML, extrasHTML } = buildGardenPlantsHTML(g.flowers, g.completedDays);
  document.getElementById("garden-plants").innerHTML = plantsHTML;
  document.getElementById("garden-extras").innerHTML = extrasHTML;

  const sunOpacity = Math.min(1, 0.3 + g.completedDays * 0.08);
  document.getElementById("garden-sun").setAttribute("opacity", sunOpacity.toFixed(2));
}

function addFlowerToGarden() {
  const g = state.currentGarden;
  const idx = g.flowers.length;
  const x = 108 + ((idx * 37) % 144);
  const y = 200 + ((idx % 3) * 2);
  const height = 42 + ((idx * 19) % 68);
  const sway = (idx % 2 === 0 ? 1 : -1) * (6 + (idx % 12));
  const color = FLOWER_COLORS[idx % FLOWER_COLORS.length];

  g.flowers.push({ x, y, height, sway, color });
}

/* تحديث الواجهة */
function renderArchive() {
  const list = document.getElementById("archive-list");
  if (!state.archive.length) {
    list.innerHTML = `<div class="empty-state">لا توجد حدائق مكتملة بعد. استمري في الالتزام وستُحفظ هنا كل دورة بإنجازها الجميل.</div>`;
    return;
  }

  list.innerHTML = state.archive.slice().reverse().map((item) => {
    const { plantsHTML, extrasHTML } = buildGardenPlantsHTML(item.flowers, item.completedDays);
    return `
      <div class="archive-item">
        <div class="archive-thumb">
          <svg viewBox="0 0 360 280" width="84" height="66" xmlns="http://www.w3.org/2000/svg">
            <rect width="360" height="280" fill="#eef3ef"/>
            ${extrasHTML}
            ${plantsHTML}
            <path d="M95,212 L265,212 L245,264 L115,264 Z" fill="#c9957a"/>
            <ellipse cx="180" cy="204" rx="88" ry="11" fill="#7c5c50"/>
          </svg>
        </div>
        <div class="archive-meta">
          <h4>من ${item.startDate} إلى ${item.endDate}</h4>
          <p>${item.totalPrayers} صلاة مؤداة • ${item.completedDays} يوم مكتمل</p>
        </div>
      </div>`;
  }).join("");
}

function updateUI() {
  const now = new Date();
  const todayKey = getTodayKey(now);
  document.getElementById("current-date").textContent = now.toLocaleDateString("ar-EG", {
    weekday: "long", day: "numeric", month: "long"
  });

  // تطبيق ثيم وضع العذر الشرعي
  document.body.classList.toggle("period-mode", state.isPeriodMode);
  document.getElementById("theme-color-meta").setAttribute(
    "content", state.isPeriodMode ? "#9381a8" : "#7c9885"
  );
  document.getElementById("toggle-period-btn").textContent =
    state.isPeriodMode ? "انتهت الفترة / بدء حديقة جديدة" : "بدء فترة العذر الشرعي";

  document.getElementById("prayer-section").classList.toggle("hidden", state.isPeriodMode);
  document.getElementById("schedule-section").classList.toggle("hidden", state.isPeriodMode);
  document.getElementById("period-section").classList.toggle("hidden", !state.isPeriodMode);

  if (state.isPeriodMode) {
    document.getElementById("dhikr-text").textContent = DHIKR_LIST[state.dhikrIndex];
    document.getElementById("tasbeeh-count").textContent = state.tasbeehCount;
  } else {
    const { times, active, nextDate } = getPrayerStatus(now);
    currentPrayerKey = active;
    const doneToday = state.currentGarden.dailyLog[todayKey] || [];
    const isActiveDone = doneToday.includes(active);

    document.getElementById("current-prayer-name").textContent = PRAYER_NAMES[active];
    document.getElementById("btn-prayer-name").textContent = PRAYER_NAMES[active];

    document.getElementById("open-oath-btn").classList.toggle("hidden", isActiveDone);
    document.getElementById("prayer-done-badge").classList.toggle("hidden", !isActiveDone);

    // جدول المواقيت
    const sched = document.getElementById("prayer-schedule");
    sched.innerHTML = PRAYER_KEYS.map((k) => {
      const done = doneToday.includes(k);
      const cls = done ? "done" : (k === active ? "current" : "");
      return `
        <div class="schedule-item ${cls}">
          <span class="p-name">${PRAYER_NAMES[k]}</span>
          <span class="p-time">${formatTime12(times[k])}</span>
        </div>`;
    }).join("");

    // تحديث العداد التنازلي
    const diff = Math.max(0, Math.floor((nextDate - now) / 1000));
    const hh = String(Math.floor(diff / 3600)).padStart(2, "0");
    const mm = String(Math.floor((diff % 3600) / 60)).padStart(2, "0");
    const ss = String(diff % 60).padStart(2, "0");
    document.getElementById("countdown-timer").textContent = `${hh}:${mm}:${ss}`;
  }

  renderGarden();
  renderArchive();
}

function showToast(msg) {
  const el = document.getElementById("toast");
  el.textContent = msg;
  el.classList.remove("hidden");
  setTimeout(() => el.classList.add("hidden"), 2600);
}

/* الأحداث (Event Listeners) */
document.querySelectorAll(".tab-btn").forEach((btn) => {
  btn.addEventListener("click", () => {
    document.querySelectorAll(".tab-btn").forEach((b) => b.classList.remove("active"));
    document.querySelectorAll(".tab-content").forEach((c) => c.classList.remove("active"));
    btn.classList.add("active");
    document.getElementById(`tab-${btn.dataset.tab}`).classList.add("active");
  });
});

// نافذة اليمين الغموس
const oathModal = document.getElementById("oath-modal");
const oathInput = document.getElementById("oath-input");
const confirmOathBtn = document.getElementById("confirm-oath-btn");

document.getElementById("open-oath-btn").addEventListener("click", () => {
  const pName = PRAYER_NAMES[currentPrayerKey];
  const tpl = OATH_TEMPLATES[Math.floor(Math.random() * OATH_TEMPLATES.length)];
  requiredPhrase = tpl(pName);
  document.getElementById("required-phrase").textContent = requiredPhrase;
  oathInput.value = "";
  confirmOathBtn.disabled = true;
  oathModal.classList.remove("hidden");
  setTimeout(() => oathInput.focus(), 100);
});

document.getElementById("cancel-oath-btn").addEventListener("click", () => {
  oathModal.classList.add("hidden");
});

oathInput.addEventListener("input", () => {
  const normalize = (s) => s.trim().replace(/\s+/g, " ");
  confirmOathBtn.disabled = normalize(oathInput.value) !== normalize(requiredPhrase);
});

confirmOathBtn.addEventListener("click", () => {
  const todayKey = getTodayKey();
  const g = state.currentGarden;
  if (!g.dailyLog[todayKey]) g.dailyLog[todayKey] = [];
  if (!g.dailyLog[todayKey].includes(currentPrayerKey)) {
    g.dailyLog[todayKey].push(currentPrayerKey);
    g.totalPrayers += 1;
    addFlowerToGarden();
    if (g.dailyLog[todayKey].length === 5) {
      g.completedDays += 1;
      showToast("ما شاء الله! اكتملت صلوات اليوم وأُضيفت فراشة لحديقتك ✨");
    } else {
      showToast("تقبل الله طاعتك، نبتت وردة جديدة في حديقتك 🌸");
    }
    saveState();
  }
  oathModal.classList.add("hidden");
  updateUI();
});

// وضع العذر الشرعي والسبحة
const periodModal = document.getElementById("period-modal");
document.getElementById("toggle-period-btn").addEventListener("click", () => {
  const title = document.getElementById("period-modal-title");
  const desc = document.getElementById("period-modal-desc");
  if (!state.isPeriodMode) {
    title.textContent = "بدء فترة العذر الشرعي";
    desc.textContent = "سيتم حفظ حديقتك الحالية فوراً في معرض الشهور، والتحول إلى وضع السكون والذكر حتى تنتهي الفترة. هل أنتِ متأكدة؟";
  } else {
    title.textContent = "بدء حديقة جديدة";
    desc.textContent = "الحمد لله على السلامة. سيتم إنهاء وضع السكون وبدء حديقة جديدة بيضاء من الصفر. هل أنتِ مستعدة؟";
  }
  periodModal.classList.remove("hidden");
});

document.getElementById("cancel-period-btn").addEventListener("click", () => {
  periodModal.classList.add("hidden");
});

document.getElementById("confirm-period-btn").addEventListener("click", () => {
  if (!state.isPeriodMode) {
    // حفظ الحديقة الحالية في الأرشيف
    state.archive.push({
      startDate: state.currentGarden.startDate,
      endDate: getTodayKey(),
      totalPrayers: state.currentGarden.totalPrayers,
      completedDays: state.currentGarden.completedDays,
      flowers: [...state.currentGarden.flowers]
    });
    state.isPeriodMode = true;
    state.tasbeehCount = 0;
    showToast("تم حفظ حديقتك في المعرض، وتفعيل وضع السكون والذكر 🌙");
  } else {
    state.isPeriodMode = false;
    state.currentGarden = {
      startDate: getTodayKey(),
      totalPrayers: 0,
      completedDays: 0,
      flowers: [],
      dailyLog: {}
    };
    showToast("بدأت حديقة جديدة، أسأل الله لكِ الثبات والقبول 🌱");
  }
  saveState();
  periodModal.classList.add("hidden");
  updateUI();
});

document.getElementById("tasbeeh-btn").addEventListener("click", () => {
  state.tasbeehCount += 1;
  saveState();
  document.getElementById("tasbeeh-count").textContent = state.tasbeehCount;
});

document.getElementById("change-dhikr-btn").addEventListener("click", () => {
  state.dhikrIndex = (state.dhikrIndex + 1) % DHIKR_LIST.length;
  state.tasbeehCount = 0;
  saveState();
  document.getElementById("dhikr-text").textContent = DHIKR_LIST[state.dhikrIndex];
  document.getElementById("tasbeeh-count").textContent = 0;
});

/* تسجيل الـ Service Worker للعمل أوفلاين */
if ("serviceWorker" in navigator) {
  window.addEventListener("load", () => {
    navigator.serviceWorker.register("./sw.js").catch(() => {});
  });
}

updateUI();
setInterval(updateUI, 1000);