// ゲーム画面の配置順に対応させた12箇所のステーションデータ（ゲームアイコンの見た目を指定）
const stations = [
  // 1段目
  { id: 0, level: 1, name: "技術", icon: "🔬", bgClass: "bg-tech" },
  { id: 1, level: 1, name: "建築", icon: "🏗️", bgClass: "bg-build" },
  { id: 2, level: 3, name: "技術", icon: "🔬", bgClass: "bg-tech" },

  // 2段目
  { id: 3, level: 1, name: "生産", icon: "🔧", bgClass: "bg-prod" },   /* ゲーム内のスパナアイコン風 */
  { id: 4, level: 1, name: "採集", icon: "🚜", bgClass: "bg-gather" }, /* 車アイコン風 */
  { id: 5, level: 3, name: "建築", icon: "🏗️", bgClass: "bg-build" },

  // 3段目
  { id: 6, level: 2, name: "訓練", icon: "👤", bgClass: "bg-train" },  /* 兵士アイコン風 */
  { id: 7, level: 2, name: "武器", icon: "🔫", bgClass: "bg-weapon" },
  { id: 8, level: 2, name: "防御", icon: "🛡️", bgClass: "bg-defense" },

  // 4段目
  { id: 9, level: 4, name: "武器", icon: "🔫", bgClass: "bg-weapon" },
  { id: 10, level: 3, name: "遠征", icon: "🥾", bgClass: "bg-expedition" },
  { id: 11, level: 4, name: "防御", icon: "🛡️", bgClass: "bg-defense" }
];

const STORAGE_KEY = "wsStationManagerStateV4";

const defaultState = {
  currentAllianceId: "main",
  alliances: [{ id: "main", name: "メイン同盟" }],
  stationDataByAlliance: { main: {} }
};

let state = loadState();
let sortMode = "time";
let searchKeyword = "";
let enemyFilterMode = "all"; // "all" | "enemy" | "ally"

const container = document.getElementById("stations");
const closeNow = document.getElementById("closeNow");
const todayStations = document.getElementById("todayStations");
const allianceStats = document.getElementById("allianceStats");
const allianceSelect = document.getElementById("allianceSelect");
const allianceNameInput = document.getElementById("allianceNameInput");
const addAllianceBtn = document.getElementById("addAllianceBtn");
const renameAllianceBtn = document.getElementById("renameAllianceBtn");
const deleteAllianceBtn = document.getElementById("deleteAllianceBtn");
const searchInput = document.getElementById("searchInput");

// シールド・再シールドサイクル定義（ミリ秒）
const SHIELD_DURATION_MS = 3 * 24 * 60 * 60 * 1000; // 3日間 (72時間)
const OCCUPY_WINDOW_MS = 1 * 60 * 60 * 1000;       // 占領時間 (1時間)
const AUTO_RESET_CYCLE_MS = 4 * 24 * 60 * 60 * 1000; // 自動リセットサイクル (72H + 24H = 96時間)

injectEnemyFilterUI();
bindEvents();
normalizeState();
renderAllianceSelect();
drawStations();

setInterval(updateLiveContent, 1000);

function injectEnemyFilterUI() {
  const toolbar = document.querySelector(".toolbar");
  if (!toolbar || document.getElementById("enemyFilterGroup")) return;

  const group = document.createElement("div");
  group.className = "toolbar-group enemy-filter-group";
  group.id = "enemyFilterGroup";
  group.innerHTML = `
    <span class="field-label">占領状態:</span>
    <button type="button" class="filter-pill active" data-filter="all">すべて</button>
    <button type="button" class="filter-pill filter-pill--enemy" data-filter="enemy">⚔️ 敵占領中のみ (<span id="enemyCountBadge">0</span>)</button>
    <button type="button" class="filter-pill" data-filter="ally">🛡️ 敵占領を除く</button>
  `;

  if (searchInput && searchInput.parentElement) {
    toolbar.insertBefore(group, searchInput.parentElement);
  } else {
    toolbar.appendChild(group);
  }

  group.querySelectorAll(".filter-pill").forEach((btn) => {
    btn.addEventListener("click", () => {
      enemyFilterMode = btn.dataset.filter;
      group.querySelectorAll(".filter-pill").forEach((b) => b.classList.remove("active"));
      btn.classList.add("active");
      drawStations();
    });
  });
}

function loadState() {
  try {
    for (const key of [STORAGE_KEY, "wsStationManagerStateV3", "wsStationManagerStateV2"]) {
      const saved = JSON.parse(localStorage.getItem(key));
      if (saved && typeof saved === "object" && saved.stationDataByAlliance) {
        return saved;
      }
    }

    const oldStationData = JSON.parse(localStorage.getItem("stationData") || "null");
    if (oldStationData && typeof oldStationData === "object") {
      return {
        currentAllianceId: "main",
        alliances: [{ id: "main", name: "メイン同盟" }],
        stationDataByAlliance: { main: oldStationData }
      };
    }
  } catch (e) {
    console.error("データ読込失敗", e);
  }

  return structuredClone(defaultState);
}

function normalizeState() {
  if (!Array.isArray(state.alliances) || state.alliances.length === 0) {
    state.alliances = structuredClone(defaultState.alliances);
  }

  if (!state.stationDataByAlliance || typeof state.stationDataByAlliance !== "object") {
    state.stationDataByAlliance = {};
  }

  state.alliances.forEach((alliance) => {
    if (!state.stationDataByAlliance[alliance.id]) {
      state.stationDataByAlliance[alliance.id] = {};
    }
  });

  const exists = state.alliances.some((alliance) => alliance.id === state.currentAllianceId);
  if (!exists) {
    state.currentAllianceId = state.alliances[0].id;
  }
}

function bindEvents() {
  document.querySelectorAll('input[name="sort"]').forEach((radio) => {
    radio.addEventListener("change", () => {
      sortMode = radio.value;
      drawStations();
    });
  });

  if (allianceSelect) {
    allianceSelect.addEventListener("change", (event) => {
      state.currentAllianceId = event.target.value;
      persistState();
      drawStations();
    });
  }

  if (addAllianceBtn) addAllianceBtn.addEventListener("click", addAlliance);
  if (renameAllianceBtn) renameAllianceBtn.addEventListener("click", renameAlliance);
  if (deleteAllianceBtn) deleteAllianceBtn.addEventListener("click", deleteAlliance);

  if (searchInput) {
    searchInput.addEventListener("input", (event) => {
      searchKeyword = event.target.value.trim();
      drawStations();
    });
  }

  if (allianceNameInput) {
    allianceNameInput.addEventListener("keydown", (event) => {
      if (event.key === "Enter") {
        addAlliance();
      }
    });
  }

  const copyTodayBtn = document.getElementById("copyTodayBtn");
  if (copyTodayBtn) {
    copyTodayBtn.addEventListener("click", () => {
      if (!window.todayCopyText) {
        alert("コピーする内容がありません。");
        return;
      }
      navigator.clipboard.writeText(window.todayCopyText).then(() => {
        alert("コピーしました！");
      }).catch(err => {
        console.error("コピー失敗", err);
        alert("コピーに失敗しました。");
      });
    });
  }
}

function getCurrentAlliance() {
  return state.alliances.find((alliance) => alliance.id === state.currentAllianceId) || state.alliances[0];
}

function getCurrentStationData() {
  const alliance = getCurrentAlliance();
  if (!state.stationDataByAlliance[alliance.id]) {
    state.stationDataByAlliance[alliance.id] = {};
  }
  return state.stationDataByAlliance[alliance.id];
}

function persistState() {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
    updateSummary();
  } catch (e) {
    console.error("データ保存失敗", e);
  }
}

function renderAllianceSelect() {
  if (!allianceSelect) return;
  const currentId = state.currentAllianceId;
  allianceSelect.innerHTML = state.alliances
    .map((alliance) => `<option value="${alliance.id}">${escapeHtml(alliance.name)}</option>`)
    .join("");
  allianceSelect.value = currentId;
}

function addAlliance() {
  if (!allianceNameInput) return;
  const name = allianceNameInput.value.trim();
  if (!name) {
    alert("同盟名を入力してください。");
    return;
  }

  const duplicate = state.alliances.some((alliance) => alliance.name === name);
  if (duplicate) {
    alert("同じ名前の同盟がすでにあります。");
    return;
  }

  const id = `alliance_${Date.now()}`;
  state.alliances.push({ id, name });
  state.stationDataByAlliance[id] = {};
  state.currentAllianceId = id;
  allianceNameInput.value = "";
  persistState();
  renderAllianceSelect();
  drawStations();
}

function renameAlliance() {
  if (!allianceNameInput) return;
  const alliance = getCurrentAlliance();
  const nextName = allianceNameInput.value.trim();
  if (!nextName) {
    alert("変更後の同盟名を入力してください。");
    return;
  }

  const duplicate = state.alliances.some((item) => item.id !== alliance.id && item.name === nextName);
  if (duplicate) {
    alert("同じ名前の同盟がすでにあります。");
    return;
  }

  alliance.name = nextName;
  allianceNameInput.value = "";
  persistState();
  renderAllianceSelect();
  drawStations();
}

function deleteAlliance() {
  if (state.alliances.length === 1) {
    alert("最後の1つは削除できません。");
    return;
  }

  const alliance = getCurrentAlliance();
  const ok = confirm(`「${alliance.name}」を削除します。\nこの同盟の記録もすべて消えます。`);
  if (!ok) return;

  state.alliances = state.alliances.filter((item) => item.id !== alliance.id);
  delete state.stationDataByAlliance[alliance.id];
  state.currentAllianceId = state.alliances[0].id;
  persistState();
  renderAllianceSelect();
  drawStations();
}

function getCalculatedShieldInfo(record) {
  if (!record || !record.closeTime) return null;

  const baseStart = new Date(record.closeTime).getTime();
  const now = Date.now();

  if (now < baseStart) {
    const shieldEnd = new Date(baseStart + SHIELD_DURATION_MS);
    return {
      currentShieldEnd: shieldEnd,
      nextShieldEnd: new Date(shieldEnd.getTime() + SHIELD_DURATION_MS + OCCUPY_WINDOW_MS),
      nextNextShieldEnd: new Date(shieldEnd.getTime() + (SHIELD_DURATION_MS + OCCUPY_WINDOW_MS) * 2),
      isAutoLoop: false
    };
  }

  const elapsed = now - baseStart;
  const cycleCount = Math.floor(elapsed / AUTO_RESET_CYCLE_MS);
  const currentCycleStart = baseStart + (cycleCount * AUTO_RESET_CYCLE_MS);

  const currentShieldEnd = new Date(currentCycleStart + SHIELD_DURATION_MS);

  const nextShieldEnd = new Date(currentShieldEnd.getTime() + SHIELD_DURATION_MS + OCCUPY_WINDOW_MS);
  const nextNextShieldEnd = new Date(nextShieldEnd.getTime() + SHIELD_DURATION_MS + OCCUPY_WINDOW_MS);

  return {
    currentShieldEnd,
    nextShieldEnd,
    nextNextShieldEnd,
    isAutoLoop: cycleCount > 0
  };
}

// ゲーム内表記（1d 14:12:30 / 24時間未満は 14:12:30）で残り時間をフォーマット
function formatRemainTime(remainMs) {
  const totalSeconds = Math.floor(remainMs / 1000);
  const days = Math.floor(totalSeconds / 86400);
  const hours = String(Math.floor((totalSeconds % 86400) / 3600)).padStart(2, '0');
  const minutes = String(Math.floor((totalSeconds % 3600) / 60)).padStart(2, '0');
  const seconds = String(totalSeconds % 60).padStart(2, '0');

  if (days > 0) {
    return `（あと ${days}d ${hours}:${minutes}:${seconds}）`;
  }
  return `（あと ${hours}:${minutes}:${seconds}）`;
}

function drawStations() {
  if (!container) return;
  const alliance = getCurrentAlliance();
  const stationData = getCurrentStationData();
  const keyword = searchKeyword.toLowerCase();

  let list = [...stations].filter((station) => {
    const record = stationData[station.id];
    const isEnemy = Boolean(record && record.enemyOccupied);

    if (enemyFilterMode === "enemy" && !isEnemy) return false;
    if (enemyFilterMode === "ally" && isEnemy) return false;

    if (!keyword) return true;
    const memoText = record && record.memo ? record.memo : "";
    const text = `lv${station.level} ${station.name} ${isEnemy ? "敵占領" : ""} ${memoText}`.toLowerCase();
    return text.includes(keyword);
  });

  if (sortMode === "time") {
    list.sort((a, b) => getRemainSeconds(a.id) - getRemainSeconds(b.id));
  } else {
    list.sort((a, b) => (a.level !== b.level ? a.level - b.level : a.id - b.id));
  }

  if (list.length === 0) {
    container.innerHTML = `
      <div class="empty-state">
        <strong>${escapeHtml(alliance.name)}</strong> に一致するステーションがありません。<br />
        フィルターや検索語を変えてみてください。
      </div>
    `;
    updateSummary();
    return;
  }

  container.innerHTML = list.map((station) => buildStationCard(station, stationData[station.id])).join("");

  list.forEach((station) => {
    const inputEl = document.getElementById(`remain${station.id}`);
    if (inputEl) {
      inputEl.addEventListener("keydown", (event) => {
        if (event.key === "Enter") {
          event.preventDefault();
          saveRemain(station.id);
        }
      });
    }

    const memoEl = document.getElementById(`memo${station.id}`);
    if (memoEl) {
      memoEl.addEventListener("keydown", (event) => {
        if (event.key === "Enter") {
          event.preventDefault();
          saveMemo(station.id);
        }
      });
    }
  });

  updateSummary();
}

function buildStationCard(station, record) {
  const status = getStationStatus(record);
  const calc = getCalculatedShieldInfo(record);
  const isEnemy = Boolean(record && record.enemyOccupied);
  const memoValue = record && record.memo ? record.memo : "";

  let dateText = isEnemy ? "敵占領中（シールド時間未登録）" : "未登録";
  let utcBadge = "";
  let remainText = "";
  let futureText = "";

  if (calc) {
    const shieldEnd = calc.currentShieldEnd;
    dateText = formatShortDate(shieldEnd);
    utcBadge = ` <span class="utc-time">(UTC ${formatShortDateUTC(shieldEnd)})</span>`;

    const remainMs = shieldEnd.getTime() - Date.now();
    if (remainMs > 0) {
      remainText = formatRemainTime(remainMs);
    } else {
      remainText = isEnemy ? "（敵シールド切れ・奪還チャンス）" : "（シールド切れ・要占領）";
    }

    const nextStr = formatShortDate(calc.nextShieldEnd);
    const nextNextStr = formatShortDate(calc.nextNextShieldEnd);
    futureText = `
      <div class="schedule-future">
        <span>次回切: <strong>${nextStr}</strong></span>
        <span>次々回切: <strong>${nextNextStr}</strong></span>
        ${calc.isAutoLoop ? `<span style="color:#d97706;">🔄 自動ループ中</span>` : ''}
      </div>
    `;
  }

  const stationTitle = `Lv${station.level} ${escapeHtml(station.name)}`;
  const enemyBadge = isEnemy ? `<span class="enemy-badge">⚔️ 敵占領中</span>` : "";

  return `
<div class="station-row ${isEnemy ? "is-enemy-occupied" : ""}" data-id="${station.id}">
    <div class="station-header">
        <div class="station-header-left">
            <div class="game-icon-badge ${station.bgClass}">${station.icon}</div>
            <div class="station-name">${stationTitle}${enemyBadge}</div>
        </div>
        <div class="station-header-actions">
            <button type="button" class="btn-action-enemy ${isEnemy ? "active" : ""}" onclick="toggleEnemyOccupied(${station.id})">
                ${isEnemy ? "⚔️ 敵占領中" : "⚔️ 敵占領"}
            </button>
            <button type="button" class="btn-action-now" onclick="confirmSaveNow(${station.id}, '${escapeHtml(station.name)}')">⚡ 今占領</button>
        </div>
    </div>

    <div class="station-date" data-field="dateText">
        ${status.icon} ${dateText}${utcBadge} <span data-field="remainText" style="font-size: 0.85em; color: #666;">${remainText}</span>
    </div>

    ${futureText}

    <div class="quick-time-presets">
        <button type="button" onclick="addTimeInput(${station.id}, 1, 0, 0)">+1日</button>
        <button type="button" onclick="addTimeInput(${station.id}, 0, 12, 0)">+12H</button>
        <button type="button" onclick="addTimeInput(${station.id}, 0, 5, 0)">+5H</button>
        <button type="button" onclick="addTimeInput(${station.id}, 0, 1, 0)">+1H</button>
        <button type="button" onclick="addTimeInput(${station.id}, 0, 0, 30)">+30分</button>
        <button type="button" onclick="addTimeInput(${station.id}, 0, 0, 10)">+10分</button>
        <button type="button" onclick="addTimeInput(${station.id}, 0, 0, 5)">+5分</button>
        <button type="button" onclick="addTimeInput(${station.id}, 0, 0, 1)">+1分</button>
        <button type="button" onclick="clearTimeInput(${station.id})" class="btn-clear">✕</button>
    </div>

    <div class="station-input-group">
        <input
            id="remain${station.id}"
            type="text"
            inputmode="numeric"
            placeholder="日 時 分 (例: 2 4 30)"
        >
        <button type="button" class="btn-action-save" onclick="saveRemain(${station.id})">手動保存</button>
        <button type="button" class="btn-action-reset" onclick="resetStation(${station.id})">🗑</button>
    </div>

    <div class="station-memo-group">
        <input
            id="memo${station.id}"
            type="text"
            placeholder="📝 繋がっている同盟メモ（例: AAA / BBB）"
            value="${escapeHtml(memoValue)}"
        >
        <button type="button" class="btn-action-memo" onclick="saveMemo(${station.id})">メモ保存</button>
    </div>
</div>
`;
}

function getStationStatus(record) {
  const isEnemy = Boolean(record && record.enemyOccupied);

  if (!record || !record.closeTime) {
    return isEnemy
      ? { icon: "⚔️", badgeText: "敵占領中" }
      : { icon: "⚪", badgeText: "未登録" };
  }

  const calc = getCalculatedShieldInfo(record);
  if (!calc) return { icon: "⚪", badgeText: "未登録" };

  const now = Date.now();
  const remain = calc.currentShieldEnd.getTime() - now;

  if (isEnemy) {
    return { icon: "⚔️", badgeText: "敵占領中" };
  }
  if (remain <= 0) {
    return { icon: "🔴", badgeText: "今閉じる" };
  }
  if (remain <= 86400000) {
    return { icon: "🟠", badgeText: "本日注意" };
  }
  return { icon: "🟢", badgeText: "シールド中" };
}

function toggleEnemyOccupied(id) {
  const stationData = getCurrentStationData();
  const current = stationData[id] || {};
  const nextEnemyState = !current.enemyOccupied;

  if (!nextEnemyState && !current.closeTime && !current.memo) {
    delete stationData[id];
  } else {
    stationData[id] = {
      ...current,
      enemyOccupied: nextEnemyState
    };
  }

  persistState();
  drawStations();
}

function saveMemo(id) {
  const input = document.getElementById(`memo${id}`);
  if (!input) return;

  const memo = input.value.trim();
  const stationData = getCurrentStationData();
  const current = stationData[id] || {};

  if (!memo && !current.closeTime && !current.enemyOccupied) {
    delete stationData[id];
  } else {
    stationData[id] = {
      ...current,
      memo
    };
  }

  persistState();
  drawStations();
}

function confirmSaveNow(id, name) {
  if (confirm(`「${name}」を今占領（たった今から3日間のシールド開始・敵占領解除）にしますか？`)) {
    saveNow(id);
  }
}

function saveNow(id) {
  const stationData = getCurrentStationData();
  const current = stationData[id] || {};
  stationData[id] = {
    ...current,
    closeTime: new Date().toISOString(),
    enemyOccupied: false
  };
  persistState();
  drawStations();
}

function addTimeInput(id, addDays, addHours, addMins) {
  const input = document.getElementById(`remain${id}`);
  if (!input) return;

  const parts = input.value.trim().split(/\s+/);
  let d = parseInt(parts[0], 10) || 0;
  let h = parseInt(parts[1], 10) || 0;
  let m = parseInt(parts[2], 10) || 0;

  d += addDays;
  h += addHours;
  m += addMins;

  if (m >= 60) {
    h += Math.floor(m / 60);
    m = m % 60;
  }
  if (h >= 24) {
    d += Math.floor(h / 24);
    h = h % 24;
  }

  input.value = `${d} ${h} ${m}`;
}

function clearTimeInput(id) {
  const input = document.getElementById(`remain${id}`);
  if (input) input.value = "";
}

function saveRemain(id) {
  const input = document.getElementById(`remain${id}`);
  if (!input) return;

  const text = input.value.trim();
  if (!text) {
    alert("残り時間を入力してください。\n例：2 4 30 (日 時間 分)");
    return;
  }

  const parts = text.split(/\s+/);
  const day = Number(parts[0] || 0);
  const hour = Number(parts[1] || 0);
  const minute = Number(parts[2] || 0);

  if (isNaN(day) || isNaN(hour) || isNaN(minute)) {
    alert("数字を正しく入力してください。\n例：2 4 30");
    return;
  }

  if (day === 0 && hour === 0 && minute === 0) {
    alert("入力が正しくありません。\n例：2 4 30");
    return;
  }

  const shieldEnd = new Date();
  shieldEnd.setDate(shieldEnd.getDate() + day);
  shieldEnd.setHours(shieldEnd.getHours() + hour);
  shieldEnd.setMinutes(shieldEnd.getMinutes() + minute);

  const closeTime = new Date(shieldEnd.getTime() - SHIELD_DURATION_MS);

  const stationData = getCurrentStationData();
  const current = stationData[id] || {};
  stationData[id] = {
    ...current,
    closeTime: closeTime.toISOString(),
    enemyOccupied: Boolean(current.enemyOccupied)
  };

  persistState();
  drawStations();
}

function resetStation(id) {
  const stationData = getCurrentStationData();
  delete stationData[id];
  persistState();
  drawStations();
}

function getRemainSeconds(id) {
  const stationData = getCurrentStationData();
  if (!stationData[id] || !stationData[id].closeTime) return Number.MAX_SAFE_INTEGER;

  const calc = getCalculatedShieldInfo(stationData[id]);
  if (!calc) return Number.MAX_SAFE_INTEGER;

  return calc.currentShieldEnd.getTime() - Date.now();
}

function updateSummary() {
  const stationData = getCurrentStationData();
  const now = Date.now();

  const urgent = [];
  const warningMap = {};

  let registeredCount = 0;
  let enemyCount = 0;

  stations.forEach((station) => {
    const record = stationData[station.id];
    if (!record) return;

    const isEnemy = Boolean(record.enemyOccupied);
    if (isEnemy) enemyCount++;

    if (!record.closeTime) {
      if (isEnemy) {
        urgent.push(`
<div class="summary-item">
<strong>Lv${station.level} ${escapeHtml(station.name)}</strong> <span class="enemy-badge">⚔️ 敵占領中</span><br>
時間未登録
</div>
`);
      }
      return;
    }

    registeredCount++;

    const calc = getCalculatedShieldInfo(record);
    if (!calc) return;

    const shieldEnd = calc.currentShieldEnd;
    const remain = shieldEnd.getTime() - now;

    if (remain <= 0) {
      urgent.push(`
<div class="summary-item">
<strong>Lv${station.level} ${escapeHtml(station.name)}</strong>${isEnemy ? ' <span class="enemy-badge">⚔️ 敵占領中</span>' : ''}<br>
${isEnemy ? '敵シールド切れ（奪還可能）' : 'シールド切れ（占領可能）'}
</div>
`);
      return;
    }

    if (remain > 0 && remain <= 86400000) {
      const month = shieldEnd.getMonth() + 1;
      const date = shieldEnd.getDate();
      const dateKey = `${month}/${date}`;

      const hoursStr = String(shieldEnd.getHours()).padStart(2, '0');
      const minutesStr = String(shieldEnd.getMinutes()).padStart(2, '0');
      const timeOnlyStr = `${hoursStr}:${minutesStr}`;
      const enemyLabelHtml = isEnemy ? ' <span class="enemy-badge">⚔️ 敵占領</span>' : '';
      const enemyLabelText = isEnemy ? ' [⚔️敵占領]' : '';

      if (!warningMap[dateKey]) {
        warningMap[dateKey] = {
          minRemain: remain,
          items: []
        };
      } else if (remain < warningMap[dateKey].minRemain) {
        warningMap[dateKey].minRemain = remain;
      }

      warningMap[dateKey].items.push({
        remain,
        html: `
<div class="summary-item">
<strong>Lv${station.level} ${escapeHtml(station.name)}：${dateKey} ${timeOnlyStr}</strong>${enemyLabelHtml}
</div>
`,
        text: `Lv${station.level} ${station.name}：${timeOnlyStr}${enemyLabelText}`
      });
    }
  });

  const warningHtmlList = [];
  const copyTextLines = [];

  // 日付グループ自体を「最も早くシールドが切れる順（＝今日 → 明日）」に並び替え
  const sortedDateKeys = Object.keys(warningMap).sort(
    (a, b) => warningMap[a].minRemain - warningMap[b].minRemain
  );

  sortedDateKeys.forEach((dateKey) => {
    const items = warningMap[dateKey].items;
    items.sort((a, b) => a.remain - b.remain);

    copyTextLines.push(`📅 ステーション ${dateKey}`);
    items.forEach((item) => {
      warningHtmlList.push(item.html);
      copyTextLines.push(item.text);
    });
    copyTextLines.push("");
  });

  if (closeNow) closeNow.innerHTML = urgent.length ? urgent.join("") : "ありません";
  if (todayStations) todayStations.innerHTML = warningHtmlList.length ? warningHtmlList.join("") : "ありません";
  if (allianceStats) {
    allianceStats.innerHTML = `${registeredCount} / ${stations.length} 登録` + (enemyCount > 0 ? `（⚔️ 敵占領: ${enemyCount}）` : "");
  }

  const enemyCountBadge = document.getElementById("enemyCountBadge");
  if (enemyCountBadge) {
    enemyCountBadge.textContent = enemyCount;
  }

  window.todayCopyText = copyTextLines.join("\n").trim();

  const alliance = getCurrentAlliance();

  localStorage.setItem(`ws_station_${alliance.name}_now`, urgent.length);
  localStorage.setItem(`ws_station_${alliance.name}_today`, warningHtmlList.length);
  localStorage.setItem("ws_station_now_count", urgent.length);
  localStorage.setItem("ws_station_today_count", warningHtmlList.length);
  localStorage.setItem("ws_station_registered_count", registeredCount);
}

function updateLiveContent() {
  const activeEl = document.activeElement;
  if (activeEl && activeEl.tagName === "INPUT") {
    return;
  }

  const stationData = getCurrentStationData();
  const now = Date.now();

  stations.forEach((station) => {
    const card = container.querySelector(`.station-row[data-id="${station.id}"]`);
    if (!card) return;

    const record = stationData[station.id];
    if (!record || !record.closeTime) return;

    const calc = getCalculatedShieldInfo(record);
    if (!calc) return;

    const isEnemy = Boolean(record.enemyOccupied);
    const shieldEnd = calc.currentShieldEnd;
    const status = getStationStatus(record);
    const dateTextEl = card.querySelector('[data-field="dateText"]');

    if (dateTextEl) {
      const remainMs = shieldEnd.getTime() - now;
      let remainText = "";
      if (remainMs > 0) {
        remainText = formatRemainTime(remainMs);
      } else {
        remainText = isEnemy ? "（敵シールド切れ・奪還チャンス）" : "（シールド切れ・要占領）";
      }

      const currentUtcStr = formatShortDateUTC(shieldEnd);
      dateTextEl.innerHTML = `${status.icon} ${formatShortDate(shieldEnd)} <span class="utc-time">(UTC ${currentUtcStr})</span> <span data-field="remainText" style="font-size: 0.85em; color: #666;">${remainText}</span>`;
    }
  });

  updateSummary();
}

function formatShortDate(date) {
  const month = date.getMonth() + 1;
  const day = date.getDate();
  const hours = String(date.getHours()).padStart(2, '0');
  const minutes = String(date.getMinutes()).padStart(2, '0');
  return `${month}/${day} ${hours}:${minutes}`;
}

function formatShortDateUTC(date) {
  const month = date.getUTCMonth() + 1;
  const day = date.getUTCDate();
  const hours = String(date.getUTCHours()).padStart(2, '0');
  const minutes = String(date.getUTCMinutes()).padStart(2, '0');
  return `${month}/${day} ${hours}:${minutes}`;
}

function escapeHtml(text) {
  return String(text)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

function exportData() {
  const exportObj = {
    stationState: state,
  };
  for (let i = 0; i < localStorage.length; i++) {
    const key = localStorage.key(i);
    if (key && (key.startsWith("ws_station") || key.includes("StationManager"))) {
      exportObj[key] = localStorage.getItem(key);
    }
  }

  const dataStr = JSON.stringify(exportObj, null, 2);
  const blob = new Blob([dataStr], { type: "application/json" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = `ws_station_backup_${new Date().toISOString().slice(0,10)}.json`;
  a.click();
  URL.revokeObjectURL(url);
}

function importData(event) {
  const file = event.target.files[0];
  if (!file) return;
  const reader = new FileReader();
  reader.onload = (e) => {
    try {
      const imported = JSON.parse(e.target.result);
      if (!imported || typeof imported !== "object") {
        throw new Error("無効なデータ形式です");
      }

      if (imported.stationState) {
        state = imported.stationState;
        persistState();
      } else if (imported.alliances && imported.stationDataByAlliance) {
        state = imported;
        persistState();
      } else {
        Object.keys(imported).forEach(key => {
          if (key.startsWith("ws_")) {
            localStorage.setItem(key, imported[key]);
          }
        });
        state = loadState();
      }

      alert("ステーションデータを正常に復元しました！");
      location.reload();
    } catch (err) {
      console.error(err);
      alert("ファイルの読み込みに失敗しました。正しいバックアップファイルを選択してください。");
    }
  };
  reader.readAsText(file);
}
// ==========================================
// ☁️ ステーション管理 Firebase 同期設定
// ==========================================
const STATION_FIREBASE_CONFIG = {
  apiKey: "AIzaSyBKpLYGPDWfUjYiT7FmpH1V8HQmHaSsM7s",
  authDomain: "whiteoutchecklist.firebaseapp.com",
  databaseURL: "https://whiteoutchecklist-default-rtdb.firebaseio.com",
  projectId: "whiteoutchecklist",
  storageBucket: "whiteoutchecklist.firebasestorage.app",
  messagingSenderId: "1067323303397",
  appId: "1:1067323303397:web:73f1c72c6b4439922abb0c"
};

let stationDbRef = null;
let isApplyingStationRemote = false;

function pushStationStateToCloud() {
  if (!stationDbRef || isApplyingStationRemote) return;
  const payload = {
    [STORAGE_KEY]: JSON.stringify(state)
  };
  for (let i = 0; i < localStorage.length; i++) {
    const k = localStorage.key(i);
    if (k && k.startsWith("ws_station_")) {
      payload[k] = localStorage.getItem(k);
    }
  }
  stationDbRef.update(payload).catch((err) => {
    console.error("ステーションFirebase送信エラー:", err);
  });
}

function initStationCloudSync() {
  if (typeof firebase === "undefined") return;

  const app = firebase.apps.length ? firebase.app() : firebase.initializeApp(STATION_FIREBASE_CONFIG);
  const db = firebase.database(app);
  stationDbRef = db.ref("whiteout_station_shared_v1");

  // クラウド側のデータが変わったら自動反映
  stationDbRef.on("value", (snapshot) => {
    const remoteData = snapshot.val();
    if (!remoteData || typeof remoteData !== "object") {
      pushStationStateToCloud();
      return;
    }

    isApplyingStationRemote = true;
    try {
      Object.keys(remoteData).forEach((key) => {
        if (remoteData[key] !== null && remoteData[key] !== undefined) {
          localStorage.setItem(key, String(remoteData[key]));
        }
      });

      const loaded = loadState();
      if (loaded && loaded.stationDataByAlliance) {
        state = loaded;
        normalizeState();
        renderAllianceSelect();
        drawStations();
      }
    } finally {
      isApplyingStationRemote = false;
    }
  }, (err) => {
    console.error("ステーションFirebase読込エラー:", err);
  });

  // persistState() が呼ばれたらクラウドへ送信
  const originalPersistState = persistState;
  persistState = function () {
    originalPersistState();
    pushStationStateToCloud();
  };
}

initStationCloudSync();
