const STORAGE_KEY = "pir_monitor_settings_v1";

const DEFAULT_SETTINGS = {
  scriptUrl: "",
  token: "",
  timeoutMin: 5,
  refreshSec: 15,
  demoMode: false
};

let settings = loadSettings();
let allEvents = [];
let deviceSlides = ["ALL"];
let selectedDevice = "ALL";
let lastSyncedText = "Last synced: —";
let currentRange = "today";
let chartInstance = null;
let refreshTimer = null;
let scrollDebounceTimer = null;

// DOM Elements
const connectionDot = document.getElementById("connectionDot");
const refreshBtn = document.getElementById("refreshBtn");
const settingsBtn = document.getElementById("settingsBtn");
const setupBanner = document.getElementById("setupBanner");
const openSetupBtn = document.getElementById("openSetupBtn");
const statusCarousel = document.getElementById("statusCarousel");
const carouselDots = document.getElementById("carouselDots");
const eventCountEl = document.getElementById("eventCount");
const eventListEl = document.getElementById("eventList");
const rangeTabs = document.querySelectorAll(".range-tab");

// Modal Elements
const settingsModal = document.getElementById("settingsModal");
const modalBackdrop = document.getElementById("modalBackdrop");
const closeSettingsBtn = document.getElementById("closeSettingsBtn");
const settingsForm = document.getElementById("settingsForm");
const scriptUrlInput = document.getElementById("scriptUrlInput");
const tokenInput = document.getElementById("tokenInput");
const timeoutInput = document.getElementById("timeoutInput");
const refreshIntervalInput = document.getElementById("refreshIntervalInput");
const demoModeBtn = document.getElementById("demoModeBtn");

function loadSettings() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    return raw ? { ...DEFAULT_SETTINGS, ...JSON.parse(raw) } : { ...DEFAULT_SETTINGS };
  } catch {
    return { ...DEFAULT_SETTINGS };
  }
}

function saveSettings(newSettings) {
  settings = { ...DEFAULT_SETTINGS, ...newSettings };
  localStorage.setItem(STORAGE_KEY, JSON.stringify(settings));
}

function registerServiceWorker() {
  if ("serviceWorker" in navigator) {
    navigator.serviceWorker.register("./sw.js").catch((err) => {
      console.warn("SW registration failed:", err);
    });
  }
}

function openSettings() {
  scriptUrlInput.value = settings.scriptUrl || "";
  tokenInput.value = settings.token || "";
  timeoutInput.value = settings.timeoutMin || 5;
  refreshIntervalInput.value = settings.refreshSec || 15;
  settingsModal.classList.remove("hidden");
}

function closeSettings() {
  settingsModal.classList.add("hidden");
}

function formatRelativeTime(date) {
  const diffSec = Math.max(0, Math.floor((Date.now() - date.getTime()) / 1000));
  if (diffSec < 10) return "Just now";
  if (diffSec < 60) return `${diffSec}s ago`;
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `${diffMin}m ago`;
  const diffHr = Math.floor(diffMin / 60);
  if (diffHr < 24) return `${diffHr}h ${diffMin % 60}m ago`;
  const diffDays = Math.floor(diffHr / 24);
  return `${diffDays}d ago`;
}

function formatDateTime(date) {
  return date.toLocaleString([], {
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit"
  });
}

function generateDemoEvents() {
  const now = Date.now();
  const events = [];
  const devices = ["ESP32C3_OFFICE", "ESP32C3_HALLWAY"];
  for (let i = 0; i < 65; i++) {
    const offsetMin = Math.floor(Math.random() * 60 * 24 * 10);
    const ts = new Date(now - offsetMin * 60 * 1000);
    events.push({
      timestamp: ts.toISOString(),
      device: devices[i % devices.length],
      event: "PIR_TRIGGER",
      event_id: `DEMO-${i}`
    });
  }
  events.push({
    timestamp: new Date(now - 2 * 60 * 1000).toISOString(),
    device: "ESP32C3_OFFICE",
    event: "PIR_TRIGGER",
    event_id: "DEMO-RECENT"
  });
  return events.sort((a, b) => new Date(b.timestamp) - new Date(a.timestamp));
}

async function fetchEvents() {
  if (!settings.demoMode && (!settings.scriptUrl || !settings.token)) {
    setupBanner.classList.remove("hidden");
    connectionDot.className = "brand-dot";
    renderErrorSlide("Not Configured", "Waiting for setup");
    return;
  }

  setupBanner.classList.add("hidden");
  refreshBtn.classList.add("spinning");

  try {
    if (settings.demoMode) {
      allEvents = generateDemoEvents();
      connectionDot.className = "brand-dot online";
    } else {
      const url = new URL(settings.scriptUrl);
      url.searchParams.set("token", settings.token);
      url.searchParams.set("limit", "1000");
      url.searchParams.set("_t", Date.now());

      const res = await fetch(url.toString());
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = await res.json();
      if (data.status !== "ok") throw new Error(data.message || "API error");

      allEvents = Array.isArray(data.events) ? data.events : [];
      connectionDot.className = "brand-dot online";
    }

    lastSyncedText = `Last synced: ${new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", second: "2-digit" })}`;
    renderAll();
  } catch (err) {
    console.error("Fetch failed:", err);
    connectionDot.className = "brand-dot error";
    renderErrorSlide("Sync Error", `Sync error: ${err.message}`);
  } finally {
    refreshBtn.classList.remove("spinning");
  }
}

function getFilteredEvents() {
  if (selectedDevice === "ALL") return allEvents;
  return allEvents.filter((e) => e.device === selectedDevice);
}

function renderErrorSlide(pillText, detailText) {
  statusCarousel.innerHTML = `
    <div class="card status-card status-slide">
      <div class="status-header">
        <span class="status-pill">${pillText}</span>
        <span class="device-tag">—</span>
      </div>
      <div class="status-main">
        <p class="label">Last Trigger Time</p>
        <h2 class="trigger-time">—</h2>
        <p class="relative-time">${detailText}</p>
      </div>
      <div class="status-footer">
        <span>${lastSyncedText}</span>
        <span>Today: 0 triggers</span>
      </div>
    </div>
  `;
  carouselDots.innerHTML = "";
}

function renderAll() {
  renderStatusCarousel();
  renderChart();
  renderEventList();
}

function buildSlideHtml(deviceKey) {
  const events = deviceKey === "ALL" ? allEvents : allEvents.filter((e) => e.device === deviceKey);
  const triggers = events.filter((e) => e.event === "PIR_TRIGGER");
  const latestEvent = events[0];
  const latestTrigger = triggers[0];
  const tagLabel = deviceKey === "ALL" ? "All Devices" : deviceKey;

  if (!latestTrigger) {
    return `
      <div class="card status-card status-slide" data-device="${deviceKey}">
        <div class="status-header">
          <span class="status-pill">Clear · No Data</span>
          <span class="device-tag">${tagLabel}</span>
        </div>
        <div class="status-main">
          <p class="label">Last Trigger Time</p>
          <h2 class="trigger-time">No triggers yet</h2>
          <p class="relative-time">Waiting for motion</p>
        </div>
        <div class="status-footer">
          <span>${lastSyncedText}</span>
          <span>Today: 0 triggers</span>
        </div>
      </div>
    `;
  }

  const triggerDate = new Date(latestTrigger.timestamp);
  const timeoutMs = (settings.timeoutMin || 5) * 60 * 1000;
  const isWithinTimeout = Date.now() - triggerDate.getTime() <= timeoutMs;
  const isCleared = latestEvent && latestEvent.event === "PIR_CLEAR";
  const isOccupied = !isCleared && isWithinTimeout;

  const startOfToday = new Date();
  startOfToday.setHours(0, 0, 0, 0);
  const todayCount = triggers.filter((e) => new Date(e.timestamp) >= startOfToday).length;
  const footerTag = deviceKey === "ALL" && latestTrigger.device ? `All · ${latestTrigger.device}` : tagLabel;

  return `
    <div class="card status-card status-slide" data-device="${deviceKey}">
      <div class="status-header">
        <span class="status-pill ${isOccupied ? "occupied" : ""}">${isOccupied ? "Occupied · Motion Detected" : "Clear · No Motion"}</span>
        <span class="device-tag">${footerTag}</span>
      </div>
      <div class="status-main">
        <p class="label">Last Trigger Time</p>
        <h2 class="trigger-time">${formatDateTime(triggerDate)}</h2>
        <p class="relative-time">${formatRelativeTime(triggerDate)}</p>
      </div>
      <div class="status-footer">
        <span>${lastSyncedText}</span>
        <span>Today: ${todayCount} trigger${todayCount === 1 ? "" : "s"}</span>
      </div>
    </div>
  `;
}

function renderStatusCarousel() {
  const uniqueDevices = [...new Set(allEvents.map((e) => e.device).filter(Boolean))];
  deviceSlides = uniqueDevices.length > 1 ? ["ALL", ...uniqueDevices] : (uniqueDevices.length === 1 ? [uniqueDevices[0]] : ["ALL"]);

  if (!deviceSlides.includes(selectedDevice)) {
    selectedDevice = deviceSlides[0];
  }

  statusCarousel.innerHTML = deviceSlides.map(buildSlideHtml).join("");

  if (deviceSlides.length > 1) {
    carouselDots.innerHTML = deviceSlides
      .map((dev, idx) => `<button type="button" class="carousel-dot ${dev === selectedDevice ? "active" : ""}" data-index="${idx}" aria-label="Show ${dev === "ALL" ? "All Devices" : dev}"></button>`)
      .join("");

    carouselDots.querySelectorAll(".carousel-dot").forEach((dot) => {
      dot.addEventListener("click", () => {
        const idx = parseInt(dot.dataset.index, 10);
        const slideWidth = statusCarousel.clientWidth;
        statusCarousel.scrollTo({ left: idx * (slideWidth + 12), behavior: "smooth" });
      });
    });
  } else {
    carouselDots.innerHTML = "";
  }

  const activeIdx = deviceSlides.indexOf(selectedDevice);
  if (activeIdx > 0) {
    requestAnimationFrame(() => {
      statusCarousel.scrollTo({ left: activeIdx * (statusCarousel.clientWidth + 12), behavior: "instant" });
    });
  }
}

function buildChartData(range) {
  const triggers = getFilteredEvents().filter((e) => e.event === "PIR_TRIGGER");
  const now = new Date();

  if (range === "today") {
    const labels = Array.from({ length: 24 }, (_, h) => String(h).padStart(2, "0"));
    const tooltipLabels = Array.from({ length: 24 }, (_, h) => {
      const hh = String(h).padStart(2, "0");
      return `Today ${hh}:00 – ${hh}:59`;
    });
    const counts = new Array(24).fill(0);
    const startOfToday = new Date(now);
    startOfToday.setHours(0, 0, 0, 0);

    triggers.forEach((e) => {
      const d = new Date(e.timestamp);
      if (d >= startOfToday) {
        counts[d.getHours()]++;
      }
    });
    return { labels, tooltipLabels, counts, hourly: true };
  }

  if (range === "48h") {
    const labels = [];
    const tooltipLabels = [];
    const counts = [];
    const hourMap = new Map();

    const currentHour = new Date(now);
    currentHour.setMinutes(0, 0, 0);

    for (let i = 47; i >= 0; i--) {
      const d = new Date(currentHour.getTime() - i * 3600 * 1000);
      const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}T${String(d.getHours()).padStart(2, "0")}`;
      const hh = String(d.getHours()).padStart(2, "0");
      const dayStr = d.toLocaleDateString([], { month: "short", day: "numeric" });
      labels.push(d.getHours() === 0 ? dayStr : hh);
      tooltipLabels.push(`${dayStr} ${hh}:00 – ${hh}:59`);
      hourMap.set(key, 0);
    }

    triggers.forEach((e) => {
      const d = new Date(e.timestamp);
      const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}T${String(d.getHours()).padStart(2, "0")}`;
      if (hourMap.has(key)) {
        hourMap.set(key, hourMap.get(key) + 1);
      }
    });

    for (const val of hourMap.values()) {
      counts.push(val);
    }
    return { labels, tooltipLabels, counts, hourly: false };
  }

  const days = range === "7d" ? 7 : 30;
  const labels = [];
  const tooltipLabels = [];
  const counts = [];
  const dayMap = new Map();

  for (let i = days - 1; i >= 0; i--) {
    const d = new Date(now);
    d.setDate(now.getDate() - i);
    const key = d.toISOString().slice(0, 10);
    const label = d.toLocaleDateString([], { month: "short", day: "numeric" });
    labels.push(label);
    tooltipLabels.push(label);
    dayMap.set(key, 0);
  }

  triggers.forEach((e) => {
    const key = new Date(e.timestamp).toISOString().slice(0, 10);
    if (dayMap.has(key)) {
      dayMap.set(key, dayMap.get(key) + 1);
    }
  });

  for (const val of dayMap.values()) {
    counts.push(val);
  }

  return { labels, tooltipLabels, counts, hourly: false };
}

function renderChart() {
  if (typeof Chart === "undefined") return;
  const { labels, tooltipLabels, counts, hourly } = buildChartData(currentRange);
  const ctx = document.getElementById("historyChart").getContext("2d");

  const xTickConfig = hourly
    ? { color: "#94a3b8", maxRotation: 0, autoSkip: false, font: { size: 10 } }
    : { color: "#94a3b8", maxRotation: 0, autoSkip: true, maxTicksLimit: 10, font: { size: 11 } };

  if (chartInstance) {
    chartInstance.data.labels = labels;
    chartInstance.data.datasets[0].data = counts;
    chartInstance.options.scales.x.ticks = xTickConfig;
    chartInstance.options.plugins.tooltip.callbacks.title = (items) => tooltipLabels[items[0].dataIndex] || items[0].label;
    chartInstance.update();
    return;
  }

  chartInstance = new Chart(ctx, {
    type: "bar",
    data: {
      labels,
      datasets: [
        {
          label: "Triggers",
          data: counts,
          backgroundColor: "rgba(56, 189, 248, 0.75)",
          borderRadius: 4,
          borderSkipped: false
        }
      ]
    },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      plugins: {
        legend: { display: false },
        tooltip: {
          callbacks: {
            title: (items) => tooltipLabels[items[0].dataIndex] || items[0].label
          }
        }
      },
      scales: {
        x: {
          grid: { display: false },
          ticks: xTickConfig
        },
        y: {
          beginAtZero: true,
          ticks: { color: "#94a3b8", precision: 0 },
          grid: { color: "rgba(148, 163, 184, 0.12)" }
        }
      }
    }
  });
}

function renderEventList() {
  const filtered = getFilteredEvents();
  const recent = filtered.slice(0, 50);
  eventCountEl.textContent = `${filtered.length} event${filtered.length === 1 ? "" : "s"}`;

  if (recent.length === 0) {
    eventListEl.innerHTML = `<li class="empty-state">No events recorded yet.</li>`;
    return;
  }

  eventListEl.innerHTML = recent
    .map((ev) => {
      const d = new Date(ev.timestamp);
      const isClear = ev.event === "PIR_CLEAR";
      return `
        <li class="event-item">
          <div class="event-left">
            <span class="event-badge ${isClear ? "clear" : ""}"></span>
            <div>
              <div class="event-name">${ev.event}</div>
              <div class="event-device">${ev.device}</div>
            </div>
          </div>
          <div class="event-time">
            <div>${formatDateTime(d)}</div>
            <div>${formatRelativeTime(d)}</div>
          </div>
        </li>
      `;
    })
    .join("");
}

function startAutoRefresh() {
  if (refreshTimer) clearInterval(refreshTimer);
  const intervalMs = Math.max(5, settings.refreshSec || 15) * 1000;
  refreshTimer = setInterval(fetchEvents, intervalMs);
}

// Event Listeners
statusCarousel.addEventListener("scroll", () => {
  if (deviceSlides.length <= 1) return;
  clearTimeout(scrollDebounceTimer);
  scrollDebounceTimer = setTimeout(() => {
    const slideStep = statusCarousel.clientWidth + 12;
    const idx = Math.min(deviceSlides.length - 1, Math.max(0, Math.round(statusCarousel.scrollLeft / slideStep)));
    const newDevice = deviceSlides[idx];
    if (newDevice && newDevice !== selectedDevice) {
      selectedDevice = newDevice;
      carouselDots.querySelectorAll(".carousel-dot").forEach((dot, i) => {
        dot.classList.toggle("active", i === idx);
      });
      renderChart();
      renderEventList();
    }
  }, 60);
});

refreshBtn.addEventListener("click", fetchEvents);
settingsBtn.addEventListener("click", openSettings);
openSetupBtn.addEventListener("click", openSettings);
closeSettingsBtn.addEventListener("click", closeSettings);
modalBackdrop.addEventListener("click", closeSettings);

rangeTabs.forEach((tab) => {
  tab.addEventListener("click", () => {
    rangeTabs.forEach((t) => t.classList.remove("active"));
    tab.classList.add("active");
    currentRange = tab.dataset.range;
    renderChart();
  });
});

settingsForm.addEventListener("submit", (e) => {
  e.preventDefault();
  saveSettings({
    scriptUrl: scriptUrlInput.value.trim(),
    token: tokenInput.value.trim(),
    timeoutMin: parseInt(timeoutInput.value, 10) || 5,
    refreshSec: parseInt(refreshIntervalInput.value, 10) || 15,
    demoMode: false
  });
  closeSettings();
  startAutoRefresh();
  fetchEvents();
});

demoModeBtn.addEventListener("click", () => {
  saveSettings({
    ...settings,
    timeoutMin: parseInt(timeoutInput.value, 10) || 5,
    refreshSec: parseInt(refreshIntervalInput.value, 10) || 15,
    demoMode: true
  });
  closeSettings();
  startAutoRefresh();
  fetchEvents();
});

// Init
registerServiceWorker();
startAutoRefresh();
fetchEvents();
