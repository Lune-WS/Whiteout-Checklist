/* ==========================================
   Whiteout Checklist V5.7
   script.js (9時リセット＆Firebase同期 安定修正版)
========================================== */

const STORAGE_INTERVALS = [
    0.5, 1, 1.5, 2.5, 5, 10, 10, 10, 10, 20, 
    30, 45, 60, 60, 72, 108, 108, 108, 108, 120, 
    120, 120, 120, 120, 120, 120, 120, 120, 120, 120
];

let currentCharacter = localStorage.getItem("ws_current_character") || "Lune";
let isEditMode = false;

// ==========================================
// 🕒 ホワサバ基準の日時ヘルパー（朝9時切り替え）
// ==========================================
function getWosLogicalToday(now = new Date()) {
    const logical = new Date(now);
    if (logical.getHours() < 9) {
        logical.setDate(logical.getDate() - 1);
    }
    logical.setHours(0, 0, 0, 0);
    return logical;
}

function getLatest9amResetDate(now = new Date()) {
    const resetTime = new Date(now);
    resetTime.setHours(9, 0, 0, 0);
    if (now < resetTime) {
        resetTime.setDate(resetTime.getDate() - 1);
    }
    return resetTime;
}

function parseDateYMD(dateStr) {
    const [y, m, d] = dateStr.split("-").map(Number);
    return new Date(y, m - 1, d);
}

// 消してはいけない設定・マスタデータの判定
function isProtectedKey(key) {
    if (!key) return true;
    return (
        key.includes("_hide_") ||
        key.startsWith("ws_") ||
        key.includes("_list") ||
        key.endsWith("_bear_time") ||
        key.endsWith("_storage_time") ||
        key.endsWith("_hero_time") ||
        key === "officer_list"
    );
}

function performDailyReset(resetTime = getLatest9amResetDate(new Date())) {
    const keysToRemove = [];

    for (let i = 0; i < localStorage.length; i++) {
        const key = localStorage.key(i);
        if (!key) continue;

        if (key === "officer_list") {
            try {
                let officers = JSON.parse(localStorage.getItem("officer_list") || "[]");
                officers = officers.map(o => ({ ...o, checked: false }));
                localStorage.setItem("officer_list", JSON.stringify(officers));
            } catch (e) {}
            continue;
        }

        if (isProtectedKey(key)) {
            continue;
        }

        keysToRemove.push(key);
    }

    keysToRemove.forEach((key) => {
        localStorage.removeItem(key);
    });

    const resetIso = resetTime.toISOString();
    localStorage.setItem("ws_last_reset_date", resetIso);

    if (dbRef && !isApplyingRemote) {
        pushLocalToCloud();
    }
}

function checkDailyReset(forceNow = false) {
    const lastResetStr = localStorage.getItem("ws_last_reset_date");
    const now = new Date();
    const resetTime = getLatest9amResetDate(now);

    const lastResetMs = lastResetStr ? new Date(lastResetStr).getTime() : 0;
    const isInvalidDate = Number.isNaN(lastResetMs);

    if (forceNow || !lastResetStr || isInvalidDate || lastResetMs < resetTime.getTime()) {
        performDailyReset(resetTime);
        return true;
    }
    return false;
}

function manualDailyReset() {
    if (!confirm("全キャラのデイリー・都市・時間チェックをリセットしますか？\n（※メモ帳・イベント・ToDo・非表示設定は消えません）")) {
        return;
    }
    performDailyReset(getLatest9amResetDate(new Date()));
    refreshAllViews();
    alert("リセットしました！");
}

function refreshAllViews() {
    renderCharacters();
    renderBear();
    renderStationSummary();
    renderDaily();
    renderCity();
    renderTime();
    renderRepeat();
    renderEvents();
    renderOfficers();
    renderFreeMemos();
    updateProgress();
    applyModeState();
}

function init() {
    checkDailyReset();
    refreshAllViews();
    setupEvents();
    injectManualResetButton();
}

function injectManualResetButton() {
    const syncEl = document.getElementById("syncStatus");
    if (!syncEl || document.getElementById("manualResetBtn")) return;

    const btn = document.createElement("button");
    btn.id = "manualResetBtn";
    btn.type = "button";
    btn.textContent = "🔄 9時リセット実行";
    btn.style.cssText = "margin-left:8px; font-size:11px; padding:2px 8px; border-radius:6px; border:1px solid #cbd5e1; background:#f8fafc; color:#475569; cursor:pointer;";
    btn.onclick = manualDailyReset;
    syncEl.parentNode.appendChild(btn);
}

document.addEventListener("DOMContentLoaded", init);

function getItemLabel(item) {
    if (typeof item === "string") return item;
    return item ? (item.label || item.name || item.title || "") : "";
}

function isTaskHidden(taskId) {
    return localStorage.getItem(`${currentCharacter}_hide_task_${taskId}`) === "1";
}

function toggleHideTask(taskId) {
    const key = `${currentCharacter}_hide_task_${taskId}`;
    if (isTaskHidden(taskId)) {
        localStorage.removeItem(key);
    } else {
        localStorage.setItem(key, "1");
    }
    renderDaily();
    renderCity();
    renderTime();
    updateProgress();
    renderCharacters();
}

function getCharProgressPercent(charName) {
    let total = 0, checked = 0;
    const isChecked = (id) => localStorage.getItem(`${charName}_${id}`) === "1";
    const isCharTaskHidden = (taskId) => localStorage.getItem(`${charName}_hide_task_${taskId}`) === "1";

    DAILY_TASKS.forEach(t => { 
        if (isCharTaskHidden(t.id)) return;
        total++; 
        if (isChecked(t.id)) checked++; 
    });

    CITY_TASKS.forEach(t => {
        if (isCharTaskHidden(t.id)) return;
        if (t.double) {
            total += 2;
            if (isChecked(`${t.id}_am`)) checked++;
            if (isChecked(`${t.id}_pm`)) checked++;
        } else {
            total++;
            if (isChecked(t.id)) checked++;
        }
    });

    TIME_TASKS.forEach(task => {
        if (isCharTaskHidden(task.id)) return;
        TIME_GROUPS.forEach(group => {
            const supported = task.times ? task.times.includes(group.id) : true;
            if (!supported) return;

            total++;
            if (isChecked(`time_${group.id}_${task.id}`)) {
                checked++;
            }
        });
    });

    return total === 0 ? 0 : Math.round((checked / total) * 100);
}

function renderCharacters() {
    const container = document.getElementById("characterBar");
    if (!container) return;
    container.innerHTML = "";

    const settings = SettingManager.get();
    const characters = settings.characters;
    const alliances = settings.alliances;
    const colors = ["#FFD700", "#FF6B6B", "#4ECDC4", "#45B7D1", "#96CEB4", "#FFEEAD"];

    characters.forEach((char, index) => {
        const btn = document.createElement("button");
        const isMain = (index === 0);
        const isActive = (char === currentCharacter);
        const color = colors[index % colors.length];

        btn.className = `character-btn ${isActive ? "active" : ""}`;
        btn.style.borderColor = isMain ? "#FFD700" : color;
        btn.style.borderWidth = "2px";
        btn.style.borderStyle = "solid";
        btn.style.borderRadius = "12px";
        btn.style.padding = "10px";
        btn.style.minWidth = "100px";

        const alliance = alliances[char] || "無所属";
        const charPercent = getCharProgressPercent(char);

        btn.innerHTML = `
            <div style="font-size:11px; font-weight:bold; color:#666; margin-bottom:4px;">[${alliance}]</div>
            <div style="font-size:18px; font-weight:900; color:#333; margin-bottom:2px;">${char}</div>
            <div style="font-size:13px; font-weight:bold; color:${color};">${charPercent}%</div>
        `;
        
        btn.onclick = () => {
            currentCharacter = char;
            localStorage.setItem(STORAGE?.character || "ws_current_character", char);
            refreshAllViews();
        };
        
        container.appendChild(btn);
    });
}

function renderBear() {
    const dateEl = document.getElementById("bearDate");
    const timeEl = document.getElementById("bearTime");
    if (!dateEl || !timeEl) return;

    const savedTime = localStorage.getItem(`${currentCharacter}_bear_time`) || DEFAULT_BEAR_TIME;
    timeEl.textContent = savedTime;

    const start = new Date(BEAR_START);
    const today = new Date();
    today.setHours(0, 0, 0, 0);

    let next = new Date(start);
    while (next < today) {
        next.setDate(next.getDate() + BEAR_INTERVAL);
    }

    dateEl.textContent = `${next.getMonth() + 1}/${next.getDate()}`;
}

function renderDaily() {
    const container = document.getElementById("dailyContainer");
    if (!container) return;
    container.innerHTML = "";

    const headerDiv = document.createElement("div");
    headerDiv.className = "quick-action-bar cute-bar";
    headerDiv.innerHTML = `
        <button class="quick-btn cute-btn daily-all" onclick="completeAllDaily(true)">⚡ デイリー一括完了</button>
        <button class="quick-btn cute-btn reset" onclick="completeAllDaily(false)">↺ 解除</button>
        <button class="quick-btn cute-btn" style="background:${isEditMode ? '#fed7d7' : '#edf2f7'}; color:${isEditMode ? '#c53030' : '#4a5568'};" onclick="toggleEditMode()">
            ${isEditMode ? "✖ 設定終了" : "⚙️ 非表示設定"}
        </button>
    `;
    container.appendChild(headerDiv);

    DAILY_TASKS.forEach(task => {
        const hidden = isTaskHidden(task.id);
        if (hidden && !isEditMode) return;

        const checked = localStorage.getItem(`${currentCharacter}_${task.id}`) === "1";
        const div = document.createElement("div");
        div.className = `task-item-row ${hidden ? "task-hidden" : ""}`;
        div.style.cssText = "display:flex; justify-content:space-between; align-items:center; width:100%;";

        div.innerHTML = `
            <label class="task-item ${checked ? "checked" : ""}" style="flex:1;">
                <input type="checkbox" ${checked ? "checked" : ""} onchange="toggleTask('${task.id}', this.checked)">
                <span>${getItemLabel(task)}</span>
            </label>
            ${isEditMode ? `
                <button class="icon-btn" onclick="toggleHideTask('${task.id}')" style="font-size:14px; padding:4px 8px;" title="${hidden ? '表示する' : '非表示にする'}">
                    ${hidden ? "👁️ 表示" : "🙈 隠す"}
                </button>
            ` : ""}
        `;
        container.appendChild(div);
    });
}

function toggleEditMode() {
    isEditMode = !isEditMode;
    renderDaily();
    renderCity();
    renderTime();
}

function completeAllDaily(state) {
    DAILY_TASKS.forEach(task => {
        if (!isTaskHidden(task.id)) {
            localStorage.setItem(`${currentCharacter}_${task.id}`, state ? "1" : "0");
        }
    });
    renderDaily();
    updateProgress();
    renderCharacters();
}

function renderCity() {
    const container = document.getElementById("cityContainer");
    if (!container) return;
    container.innerHTML = "";

    const headerDiv = document.createElement("div");
    headerDiv.className = "quick-action-bar cute-bar";
    headerDiv.innerHTML = `
        <button class="quick-btn cute-btn day" onclick="completeCityByTime('am', true)">🌅 昼一括</button>
        <button class="quick-btn cute-btn night" onclick="completeCityByTime('pm', true)">🌙 夜一括</button>
        <button class="quick-btn cute-btn reset" onclick="resetCityDouble()">↺ クリア</button>
    `;
    container.appendChild(headerDiv);

    CITY_TASKS.forEach(task => {
        const hidden = isTaskHidden(task.id);
        if (hidden && !isEditMode) return;

        const div = document.createElement("div");
        div.className = `city-item ${hidden ? "task-hidden" : ""}`;

        if (task.double) {
            const checkedAM = localStorage.getItem(`${currentCharacter}_${task.id}_am`) === "1";
            const checkedPM = localStorage.getItem(`${currentCharacter}_${task.id}_pm`) === "1";
            div.innerHTML = `
                <span class="city-label">${getItemLabel(task)}</span>
                <div style="display:flex; gap:10px; align-items:center;">
                    <label class="city-check">🌅 <input type="checkbox" ${checkedAM ? "checked" : ""} onchange="toggleTask('${task.id}_am', this.checked)"></label>
                    <label class="city-check">🌙 <input type="checkbox" ${checkedPM ? "checked" : ""} onchange="toggleTask('${task.id}_pm', this.checked)"></label>
                    ${isEditMode ? `
                        <button class="icon-btn" onclick="toggleHideTask('${task.id}')" style="font-size:14px; padding:2px 6px;">
                            ${hidden ? "👁️" : "🙈"}
                        </button>
                    ` : ""}
                </div>
            `;
        } else {
            const checked = localStorage.getItem(`${currentCharacter}_${task.id}`) === "1";
            div.innerHTML = `
                <span class="city-label">${getItemLabel(task)}</span>
                <div style="display:flex; gap:10px; align-items:center;">
                    <label class="city-check"><input type="checkbox" ${checked ? "checked" : ""} onchange="toggleTask('${task.id}', this.checked)"></label>
                    ${isEditMode ? `
                        <button class="icon-btn" onclick="toggleHideTask('${task.id}')" style="font-size:14px; padding:2px 6px;">
                            ${hidden ? "👁️" : "🙈"}
                        </button>
                    ` : ""}
                </div>
            `;
        }
        container.appendChild(div);
    });
}

function completeCityByTime(timeType, state) {
    CITY_TASKS.forEach(task => {
        if (task.double && !isTaskHidden(task.id)) {
            localStorage.setItem(`${currentCharacter}_${task.id}_${timeType}`, state ? "1" : "0");
        }
    });
    renderCity();
    updateProgress();
    renderCharacters();
}

function resetCityDouble() {
    CITY_TASKS.forEach(task => {
        if (task.double && !isTaskHidden(task.id)) {
            localStorage.setItem(`${currentCharacter}_${task.id}_am`, "0");
            localStorage.setItem(`${currentCharacter}_${task.id}_pm`, "0");
        }
    });
    renderCity();
    updateProgress();
    renderCharacters();
}

function renderTime() {
    const container = document.getElementById("timeContainer");
    if (!container) return;

    let html = `<table class="time-table"><thead><tr><th>タスク</th>`;
    TIME_GROUPS.forEach(g => {
        html += `<th class="${g.className || ""}">
            <div>${g.title}</div>
            <button class="time-quick-btn" onclick="completeTimeGroup('${g.id}', true)">一括</button>
        </th>`;
    });
    if (isEditMode) html += `<th>設定</th>`;
    html += `</tr></thead><tbody>`;

    TIME_TASKS.forEach(task => {
        const hidden = isTaskHidden(task.id);
        if (hidden && !isEditMode) return;

        html += `<tr class="${hidden ? 'task-hidden' : ''}"><td>${getItemLabel(task)}${task.note ? `<span class="small-note">${task.note}</span>` : ""}</td>`;
        TIME_GROUPS.forEach(g => {
            const isSupported = task.times ? task.times.includes(g.id) : true;
            if (isSupported) {
                const key = `time_${g.id}_${task.id}`;
                const checked = localStorage.getItem(`${currentCharacter}_${key}`) === "1";
                html += `<td><input type="checkbox" ${checked ? "checked" : ""} onchange="toggleTask('${key}', this.checked)"></td>`;
            } else {
                html += `<td style="color:#ccc;">-</td>`;
            }
        });
        if (isEditMode) {
            html += `<td>
                <button class="icon-btn" onclick="toggleHideTask('${task.id}')" style="font-size:14px;">
                    ${hidden ? "👁️" : "🙈"}
                </button>
            </td>`;
        }
        html += `</tr>`;
    });

    html += `</tbody></table>`;
    container.innerHTML = html;
}

function completeTimeGroup(groupId, state) {
    TIME_TASKS.forEach(task => {
        if (isTaskHidden(task.id)) return;
        const isSupported = task.times ? task.times.includes(groupId) : true;
        if (isSupported) {
            const key = `time_${groupId}_${task.id}`;
            localStorage.setItem(`${currentCharacter}_${key}`, state ? "1" : "0");
        }
    });
    renderTime();
    updateProgress();
    renderCharacters();
}

function renderRepeat() {
    const container = document.getElementById("repeatContainer");
    if (!container) return;
    container.innerHTML = "";

    const tasks = [
        { id: "repeat_hero", icon: "🎖", label: "英雄募集", max: 5 },
        { id: "repeat_storage", icon: "📦", label: "倉庫回収", max: 30 }
    ];

    tasks.forEach(task => {
        const count = Number(localStorage.getItem(`${currentCharacter}_${task.id}`) || 0);
        const nextTimeStr = localStorage.getItem(`${currentCharacter}_${task.id}_time`) || "--:--";

        const div = document.createElement("div");
        div.className = "repeat-row";
        
        const stars = "★".repeat(Math.min(count, 10)) + (count > 10 ? ` +${count - 10}` : "");

        let timeDisplay = nextTimeStr;
        let isReady = false;

        if (nextTimeStr && nextTimeStr !== "--:--") {
            const now = new Date();
            let targetDate = new Date(nextTimeStr);
            if (isNaN(targetDate.getTime())) {
                const parts = nextTimeStr.split(":");
                if (parts.length >= 2) {
                    targetDate = new Date();
                    targetDate.setHours(Number(parts[0]), Number(parts[1]), Number(parts[2] || 0), 0);
                }
            }

            const diffMs = targetDate - now;
            if (!isNaN(diffMs)) {
                if (diffMs <= 0) {
                    timeDisplay = "READY";
                    isReady = true;
                } else {
                    const totalSec = Math.ceil(diffMs / 1000);
                    const h = Math.floor(totalSec / 3600);
                    const m = Math.floor((totalSec % 3600) / 60);
                    const s = totalSec % 60;

                    const pad = (n) => String(n).padStart(2, '0');
                    timeDisplay = h > 0 ? `${h}:${pad(m)}:${pad(s)}` : `${m}:${pad(s)}`;
                }
            }
        } else {
            timeDisplay = "READY";
            isReady = true;
        }

        div.innerHTML = `
            <div class="repeat-header">
                <div class="repeat-title">${task.icon} ${task.label}</div>
                <div class="repeat-count-badge">${count} / ${task.max}</div>
            </div>
            <div class="repeat-stars-row">${stars || "☆"}</div>
            <div class="repeat-bottom">
                <div class="repeat-time ${isReady ? 'ready' : ''}">${timeDisplay}</div>
                <button class="repeat-add-btn" onclick="addRepeat('${task.id}', ${task.max})">＋ 実行</button>
            </div>
        `;
        container.appendChild(div);
    });
}

function addRepeat(id, maxCount) {
    let count = Number(localStorage.getItem(`${currentCharacter}_${id}`) || 0);
    if (count >= maxCount) return;

    count++;
    localStorage.setItem(`${currentCharacter}_${id}`, count);

    let minutesToAdd = 5;
    if (id === "repeat_storage") {
        minutesToAdd = STORAGE_INTERVALS[count - 1] || 120;
    }

    const next = new Date();
    next.setSeconds(next.getSeconds() + Math.round(minutesToAdd * 60));

    localStorage.setItem(
        `${currentCharacter}_${id}_time`,
        next.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })
    );

    renderRepeat();
    updateProgress();
}

function toggleTask(id, checked) {
    localStorage.setItem(`${currentCharacter}_${id}`, checked ? "1" : "0");
    renderDaily();
    renderCity();
    renderTime();
    updateProgress();
    renderCharacters();
}

function updateProgress() {
    let total = 0, checked = 0;
    const isChecked = (id) => localStorage.getItem(`${currentCharacter}_${id}`) === "1";

    DAILY_TASKS.forEach(t => { 
        if (isTaskHidden(t.id)) return;
        total++; 
        if (isChecked(t.id)) checked++; 
    });

    CITY_TASKS.forEach(t => {
        if (isTaskHidden(t.id)) return;
        if (t.double) {
            total += 2;
            if (isChecked(`${t.id}_am`)) checked++;
            if (isChecked(`${t.id}_pm`)) checked++;
        } else {
            total++;
            if (isChecked(t.id)) checked++;
        }
    });

    TIME_TASKS.forEach(task => {
        if (isTaskHidden(task.id)) return;
        TIME_GROUPS.forEach(group => {
            const supported = task.times ? task.times.includes(group.id) : true;
            if (!supported) return;

            total++;
            if (isChecked(`time_${group.id}_${task.id}`)) {
                checked++;
            }
        });
    });

    const percent = total === 0 ? 0 : Math.round((checked / total) * 100);

    const fill = document.getElementById("progressFill");
    const percentEl = document.getElementById("progressPercent");
    const countEl = document.getElementById("progressCount");

    if (fill) fill.style.width = `${percent}%`;
    if (percentEl) percentEl.textContent = `${percent}%`;
    if (countEl) countEl.textContent = `${checked} / ${total}`;
}

function renderStationSummary() {
    const el = document.getElementById("stationToday");
    if (!el) return;

    const settings = SettingManager.get();
    const alliance = settings.alliances[currentCharacter] || "MRK";

    const urgent = Number(localStorage.getItem(`ws_station_${alliance}_now`) || 0);
    const today = Number(localStorage.getItem(`ws_station_${alliance}_today`) || 0);

    if (urgent > 0) {
        el.innerHTML = `🔴 今すぐ閉鎖：${urgent}件<br>🟡 24時間以内：${today}件`;
    } else {
        el.innerHTML = `🟢 24時間以内：${today}件`;
    }
}

// ----------------------------------------------------
// イベント描画関数
// ----------------------------------------------------
function renderEvents() {
    const container = document.getElementById("eventContainer");
    if (!container) return;
    
    let events = JSON.parse(localStorage.getItem(STORAGE?.events || "ws_events") || "null");
    if (!events || events.length === 0) {
        events = typeof DEFAULT_EVENTS !== "undefined" ? DEFAULT_EVENTS : [];
    }

    const now = new Date();
    const wosToday = getWosLogicalToday(now);

    const getEventStartTime = (e) => {
        if (!e.startDate) return null;
        const d = parseDateYMD(e.startDate);
        d.setHours(9, 0, 0, 0);
        return d;
    };

    const getEventEndTime = (e) => {
        if (!e.endDate) return null;
        const d = parseDateYMD(e.endDate);
        d.setDate(d.getDate() + 1);
        const endHour = e.endHour !== undefined ? Number(e.endHour) : 9;
        d.setHours(endHour, 0, 0, 0);
        return d;
    };

    const activeEvents = [];
    const upcomingEvents = [];

    events.forEach((e, index) => {
        const eventId = e.id ? String(e.id) : `evt_${index}_${e.title}`;
        const itemData = { ...e, eventId };

        const startTime = getEventStartTime(e);
        
        if (startTime && now < startTime) {
            upcomingEvents.push(itemData);
        } else {
            activeEvents.push(itemData);
        }
    });

    activeEvents.sort((a, b) => {
        const aPinned = !!a.isPinned;
        const bPinned = !!b.isPinned;
        if (aPinned !== bPinned) return aPinned ? -1 : 1;

        const aEnd = getEventEndTime(a)?.getTime() ?? Infinity;
        const bEnd = getEventEndTime(b)?.getTime() ?? Infinity;
        if (aEnd !== bEnd) return aEnd - bEnd;

        const aStart = getEventStartTime(a)?.getTime() ?? Infinity;
        const bStart = getEventStartTime(b)?.getTime() ?? Infinity;
        return aStart - bStart;
    });

    upcomingEvents.sort((a, b) => {
        const aStart = getEventStartTime(a)?.getTime() ?? Infinity;
        const bStart = getEventStartTime(b)?.getTime() ?? Infinity;
        return aStart - bStart;
    });

    const createEventHtml = (e) => {
        const hideKey = `${currentCharacter}_hide_event_${e.eventId}`;
        const isHidden = localStorage.getItem(hideKey) === "1";
        const checkKey = `${currentCharacter}_check_event_${e.eventId}`;
        const isChecked = localStorage.getItem(checkKey) === "1";
        const isPinned = !!e.isPinned;

        let dateBadge = "";
        if (e.startDate && e.endDate) {
            const startDateObj = parseDateYMD(e.startDate);
            const endDateObj = parseDateYMD(e.endDate);
            const startTime = getEventStartTime(e);
            const endTime = getEventEndTime(e);
            const endHour = e.endHour !== undefined ? Number(e.endHour) : 9;

            const startFormat = `${startDateObj.getMonth() + 1}/${startDateObj.getDate()}`;
            const endFormat = `${endDateObj.getMonth() + 1}/${endDateObj.getDate()}`;
            const endHourNote = endHour === 8 ? " 翌8時迄" : "";

            const diffDays = Math.round((endDateObj - wosToday) / (1000 * 60 * 60 * 24));

            if (now < startTime) {
                dateBadge = `<span class="event-badge upcoming">📅 ${startFormat} 9:00〜${endFormat} (予告)</span>`;
            } else if (now < endTime) {
                if (diffDays <= 0) {
                    const limitLabel = endHour === 8 ? "朝8時まで！" : "朝9時まで！";
                    dateBadge = `<span class="event-badge active" style="background:#ff4d4f; color:#fff;">🔥 本日最終日 (${limitLabel})</span>`;
                } else {
                    dateBadge = `<span class="event-badge active">🔥 開催中 (あと${diffDays}日${endHourNote})</span>`;
                }
            } else {
                dateBadge = `<span class="event-badge ended">⌛ 終了</span>`;
            }
        }

        return `
            <div class="event-item ${isHidden ? "event-hidden" : ""} ${isChecked ? "checked" : ""} ${isPinned ? "is-pinned" : ""}" data-id="${e.eventId}">
                <div class="event-left" style="display:flex; align-items:center; gap:8px;">
                    <input type="checkbox" ${isChecked ? "checked" : ""} onchange="toggleEventCheck('${e.eventId}', this.checked, this)">
                    <div>
                        <div class="event-title">
                            ${isPinned ? '<span class="pinned-tag">📌 固定</span>' : ''}
                            ${escapeHtml(e.title)} ${dateBadge}
                        </div>
                        ${e.memo ? `<div class="event-memo">⏰ ${escapeHtml(e.memo)}</div>` : ""}
                    </div>
                </div>
                <div class="event-right">
                    <button type="button" class="pin-btn ${isPinned ? "active" : ""}" onclick="togglePinEvent('${e.eventId}')" title="${isPinned ? "固定解除" : "一番上に固定"}">📌</button>
                    <button type="button" onclick="editEvent('${e.eventId}')" title="編集">✏️</button>
                    <button type="button" onclick="toggleHideEvent('${e.eventId}')" title="目隠し">${isHidden ? "👁" : "🙈"}</button>
                    <button type="button" onclick="deleteEvent('${e.eventId}')" title="削除">❌</button>
                </div>
            </div>
        `;
    };

    let html = activeEvents.map(createEventHtml).join("");

    if (upcomingEvents.length > 0) {
        html += `
            <div class="upcoming-section-header">
                📅 今後の予定（朝9:00開始順）
            </div>
            ${upcomingEvents.map(createEventHtml).join("")}
        `;
    }

    container.innerHTML = html;
    initListSortable();
}

function togglePinEvent(eventId) {
    let events = JSON.parse(localStorage.getItem(STORAGE?.events || "ws_events") || "[]");
    const eventObj = events.find((e, index) => {
        const id = e.id ? String(e.id) : `evt_${index}_${e.title}`;
        return id === String(eventId);
    });

    if (eventObj) {
        eventObj.isPinned = !eventObj.isPinned;
        localStorage.setItem(STORAGE?.events || "ws_events", JSON.stringify(events));
        renderEvents();
    }
}

function editEvent(eventId) {
    let events = JSON.parse(localStorage.getItem(STORAGE?.events || "ws_events") || "[]");
    const eventObj = events.find((e, index) => {
        const id = e.id ? String(e.id) : `evt_${index}_${e.title}`;
        return id === String(eventId);
    });

    if (!eventObj) return;

    const newTitle = prompt("イベント名を修正:", eventObj.title);
    if (newTitle === null) return;
    
    const trimmedTitle = newTitle.trim();
    if (!trimmedTitle) {
        alert("イベント名を入力してください。");
        return;
    }

    const newMemo = prompt("備考・時間を修正 (任意):", eventObj.memo || "");
    if (newMemo === null) return;

    eventObj.title = trimmedTitle;
    eventObj.memo = newMemo.trim();

    localStorage.setItem(STORAGE?.events || "ws_events", JSON.stringify(events));
    renderEvents();
}

function toggleEventCheck(eventId, checked, inputEl) {
    const checkKey = `${currentCharacter}_check_event_${eventId}`;
    localStorage.setItem(checkKey, checked ? "1" : "0");
    
    if (inputEl) {
        const itemEl = inputEl.closest(".event-item");
        if (itemEl) {
            if (checked) {
                itemEl.classList.add("checked");
            } else {
                itemEl.classList.remove("checked");
            }
        }
    }
}

function toggleHideEvent(eventId) {
    const hideKey = `${currentCharacter}_hide_event_${eventId}`;
    const isHidden = localStorage.getItem(hideKey) === "1";
    
    if (isHidden) {
        localStorage.removeItem(hideKey);
    } else {
        localStorage.setItem(hideKey, "1");
    }
    
    renderEvents();
}

function deleteEvent(eventId) {
    let events = JSON.parse(localStorage.getItem(STORAGE?.events || "ws_events") || "[]");
    events = events.filter((e, index) => {
        const id = e.id ? String(e.id) : `evt_${index}_${e.title}`;
        return id !== String(eventId);
    });
    localStorage.setItem(STORAGE?.events || "ws_events", JSON.stringify(events));
    renderEvents();
}

function escapeHtml(text) {
    return String(text)
        .replaceAll("&", "&amp;")
        .replaceAll("<", "&lt;")
        .replaceAll(">", "&gt;")
        .replaceAll('"', "&quot;")
        .replaceAll("'", "&#39;");
}

// ----------------------------------------------------
// ✅ ToDoリスト
// ----------------------------------------------------
function generateUniqueId() {
    return `todo_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
}

function renderOfficers() {
    const container = document.getElementById("officerContainer");
    if (!container) return;

    const officerCard = document.getElementById("officerCard");
    if (officerCard) {
        officerCard.style.display = ""; 
    }

    const settings = SettingManager.get();
    const characters = settings.characters || [];

    let officers = JSON.parse(localStorage.getItem("officer_list") || "null");
    if (!officers) {
        officers = DEFAULT_OFFICERS.map((t, idx) => ({ id: `init_${idx}_${Date.now()}`, text: t, checked: false, author: "" }));
        localStorage.setItem("officer_list", JSON.stringify(officers));
    } else {
        let fixed = false;
        const seenIds = new Set();
        officers = officers.map((o) => {
            if (!o.id || seenIds.has(String(o.id))) {
                fixed = true;
                const newId = generateUniqueId();
                seenIds.add(newId);
                return { ...o, id: newId };
            }
            seenIds.add(String(o.id));
            return o;
        });
        if (fixed) {
            localStorage.setItem("officer_list", JSON.stringify(officers));
        }
    }

    container.innerHTML = officers.map(o => {
        const safeId = escapeHtml(String(o.id));
        const charIdx = o.author ? characters.indexOf(o.author) : -1;
        const badgeColorClass = charIdx >= 0 ? `char-color-${charIdx % 6}` : "char-color-default";
        const authorTag = o.author
            ? `<span class="todo-author-badge ${badgeColorClass}">${escapeHtml(o.author)}</span>`
            : "";
        
        return `
            <div class="officer-item ${o.checked ? "checked" : ""}" data-todo-id="${safeId}" style="display:flex; align-items:center;">
                <input type="checkbox" ${o.checked ? "checked" : ""} onchange="toggleOfficer('${safeId}', this.checked)">
                <div style="flex-grow:1; display:flex; align-items:center; margin-left: 8px; min-width: 0;">
                    ${authorTag}
                    <span style="word-break: break-word;">${escapeHtml(o.text)}</span>
                </div>
                <div style="display:flex; gap:4px; flex-shrink:0;">
                    <button type="button" class="officer-delete" onclick="editOfficer('${safeId}')" title="編集">✏️</button>
                    <button type="button" class="officer-delete" onclick="deleteOfficer('${safeId}')" title="削除">❌</button>
                </div>
            </div>
        `;
    }).join("");

    initListSortable();
}

function editOfficer(id) {
    let officers = JSON.parse(localStorage.getItem("officer_list") || "[]");
    const target = officers.find(o => String(o.id) === String(id));
    if (!target) return;

    const newText = prompt("ToDoの内容を修正:", target.text);
    if (newText === null) return;

    const trimmed = newText.trim();
    if (!trimmed) {
        alert("内容を入力してください。");
        return;
    }

    target.text = trimmed;
    localStorage.setItem("officer_list", JSON.stringify(officers));
    renderOfficers();
}

function deleteOfficer(id) {
    let officers = JSON.parse(localStorage.getItem("officer_list") || "[]");
    officers = officers.filter(o => String(o.id) !== String(id));
    localStorage.setItem("officer_list", JSON.stringify(officers));
    renderOfficers();
}

function toggleOfficer(id, checked) {
    let officers = JSON.parse(localStorage.getItem("officer_list") || "[]");
    officers = officers.map(o => {
        if (String(o.id) === String(id)) {
            o.checked = checked;
        }
        return o;
    });
    localStorage.setItem("officer_list", JSON.stringify(officers));
    renderOfficers();
}

// ----------------------------------------------------
// ⚡ 定例セット
// ----------------------------------------------------
let pendingPresetData = null;

function openPresetModal() {
    const modal = document.getElementById("presetModal");
    const charNameEl = document.getElementById("modalCharName");
    if (charNameEl) {
        charNameEl.textContent = currentCharacter;
    }

    pendingPresetData = null;
    backToPresetStep1();

    if (modal) modal.classList.remove("hidden");
}

function closePresetModal() {
    const modal = document.getElementById("presetModal");
    if (modal) modal.classList.add("hidden");
    pendingPresetData = null;
}

function backToPresetStep1() {
    document.getElementById("presetStep1")?.classList.remove("hidden");
    document.getElementById("presetStep2")?.classList.add("hidden");
}

function formatDateLocal(dateObj) {
    const y = dateObj.getFullYear();
    const m = String(dateObj.getMonth() + 1).padStart(2, "0");
    const d = String(dateObj.getDate()).padStart(2, "0");
    return `${y}-${m}-${d}`;
}

function goToPresetStep2(title, days, memoText, setType = null, endHour = 9) {
    pendingPresetData = { title, days, memo: memoText, setType, endHour };

    const titleEl = document.getElementById("selectedPresetTitle");
    const memoEl = document.getElementById("selectedPresetMemo");
    if (titleEl) titleEl.textContent = title;
    if (memoEl) memoEl.textContent = memoText ? `備考: ${memoText}` : "";

    const wosToday = getWosLogicalToday(new Date());
    const startDateStr = formatDateLocal(wosToday);
    const endObj = new Date(wosToday.getFullYear(), wosToday.getMonth(), wosToday.getDate() + Math.max(0, days - 1));
    const endDateStr = formatDateLocal(endObj);

    const startInput = document.getElementById("presetStartDate");
    const endInput = document.getElementById("presetEndDate");
    const endHourSelect = document.getElementById("presetEndHour");
    if (startInput) startInput.value = startDateStr;
    if (endInput) endInput.value = endDateStr;
    if (endHourSelect) endHourSelect.value = String(endHour);

    document.getElementById("presetStep1")?.classList.add("hidden");
    document.getElementById("presetStep2")?.classList.remove("hidden");
}

function onPresetStartDateChange() {
    if (!pendingPresetData) return;
    const startVal = document.getElementById("presetStartDate")?.value;
    const endInput = document.getElementById("presetEndDate");
    if (!startVal || !endInput) return;

    const parts = startVal.split("-").map(Number);
    const startObj = new Date(parts[0], parts[1] - 1, parts[2]);
    const endObj = new Date(startObj.getFullYear(), startObj.getMonth(), startObj.getDate() + Math.max(0, pendingPresetData.days - 1));
    endInput.value = formatDateLocal(endObj);
}

function selectPresetEvent(title, days, memoOverride = null, endHour = 9) {
    const memoText = memoOverride ? memoOverride : (days === 1 ? "1日開催イベント" : `${days}日間イベント`);
    goToPresetStep2(title, days, memoText, null, endHour);
}

function selectGyoshoSet() {
    goToPresetStep2("🐫 雪原行商（5項目セット一括追加）", 7, "護送1〜3回目＋支援護送＋略奪（7日間）", "gyosho", 9);
}

function selectHyokaSet() {
    goToPresetStep2("🔥 氷火戦歌リーグ（3項目セット一括追加）", 7, "リーグ本体＋リーグミッション＋ショップ（7日間）", "hyoka", 9);
}

function selectHihoHunterSet() {
    goToPresetStep2("🧭 秘宝ハンター（2項目セット一括追加）", 5, "本体＋奪宝密命デイリー（5日間）", "hiho_hunter", 9);
}

function selectHyoketsuSet() {
    goToPresetStep2("🌹 氷結の秘宝 / バライベント（3項目セット一括追加）", 7, "箱開け＋宝探し特訓＋秘宝商会（7日間）", "hyoketsu", 9);
}

function selectNensoEvent(selectedTime) {
    goToPresetStep2("🌋 燃霜鉱区", 1, `エントリー: ${selectedTime} (${currentCharacter})`, null, 9);
}

function selectSoryuSet() {
    goToPresetStep2("🐉 霜竜イベント（4項目セット一括追加）", 7, "エントリー(火曜迄)・旅程(今期/デイリー)・争覇予想(水曜〜)・竜族の商人", "soryu", 9);
}

function confirmAddPreset() {
    if (!pendingPresetData) return;

    let startDate = document.getElementById("presetStartDate")?.value;
    let endDate = document.getElementById("presetEndDate")?.value;
    const endHourVal = Number(document.getElementById("presetEndHour")?.value || pendingPresetData.endHour || 9);

    if (!startDate) {
        startDate = formatDateLocal(getWosLogicalToday(new Date()));
    }
    if (!endDate) {
        endDate = startDate;
    }

    const events = JSON.parse(localStorage.getItem(STORAGE?.events || "ws_events") || "[]");
    const nowId = Date.now();

    if (pendingPresetData.setType === "gyosho") {
        const gyoshoItems = [
            { title: "🐫 雪原行商: 護送 1回目", memo: "17:00 スタート" },
            { title: "🐫 雪原行商: 護送 2回目", memo: "21:00 スタート" },
            { title: "🐫 雪原行商: 護送 3回目", memo: "1:00 スタート" },
            { title: "🤝 雪原行商: 支援護送", memo: "同盟員の護送を支援" },
            { title: "⚔️ 雪原行商: 略奪", memo: "4回完了でチェック" }
        ];
        gyoshoItems.forEach((item, idx) => {
            events.push({
                id: `${nowId}_${idx}_${Math.random().toString(36).slice(2, 6)}`,
                title: item.title,
                memo: item.memo,
                startDate: startDate,
                endDate: endDate,
                endHour: endHourVal,
                isPinned: false
            });
        });
    } else if (pendingPresetData.setType === "hyoka") {
        const hyokaItems = [
            { title: "🔥 氷火戦歌リーグ", memo: "月火エントリー／水曜予選／木曜〜投票" },
            { title: "🎯 氷火戦歌: リーグミッション", memo: "デイリータスク消化" },
            { title: "🛒 氷火戦歌: ショップ", memo: "交換忘れ注意" }
        ];
        hyokaItems.forEach((item, idx) => {
            events.push({
                id: `${nowId}_hyoka_${idx}_${Math.random().toString(36).slice(2, 6)}`,
                title: item.title,
                memo: item.memo,
                startDate: startDate,
                endDate: endDate,
                endHour: endHourVal,
                isPinned: false
            });
        });
    } else if (pendingPresetData.setType === "hiho_hunter") {
        const hihoItems = [
            { title: "🧭 秘宝ハンター", memo: "イベント本体（5日間）" },
            { title: "📜 秘宝ハンター: 奪宝密命", memo: "デイリータスク消化" }
        ];
        hihoItems.forEach((item, idx) => {
            events.push({
                id: `${nowId}_hiho_${idx}_${Math.random().toString(36).slice(2, 6)}`,
                title: item.title,
                memo: item.memo,
                startDate: startDate,
                endDate: endDate,
                endHour: endHourVal,
                isPinned: false
            });
        });
    } else if (pendingPresetData.setType === "hyoketsu") {
        const hyoketsuItems = [
            { title: "🌹 氷結の秘宝（箱開け）", memo: "バラ集め・宝箱開け" },
            { title: "🎯 氷結の秘宝: 宝探し特訓", memo: "デイリータスク消化" },
            { title: "🛒 氷結の秘宝: 秘宝商会", memo: "アイテム交換忘れ注意" }
        ];
        hyoketsuItems.forEach((item, idx) => {
            events.push({
                id: `${nowId}_hyoketsu_${idx}_${Math.random().toString(36).slice(2, 6)}`,
                title: item.title,
                memo: item.memo,
                startDate: startDate,
                endDate: endDate,
                endHour: endHourVal,
                isPinned: false
            });
        });
    } else if (pendingPresetData.setType === "soryu") {
        const soryuItems = [
            { title: "🐉 霜竜: 同盟エントリー", memo: "月曜〜火曜まで" },
            { title: "📜 霜竜: 霜風の旅程（今期・デイリー）", memo: "竜鱗水晶・竜息の印回収" },
            { title: "🎯 霜竜: 争覇予想", memo: "水曜頃から（竜息の印で予想・交換）" },
            { title: "🛒 霜竜: 竜族の商人", memo: "交換忘れ注意" }
        ];
        soryuItems.forEach((item, idx) => {
            events.push({
                id: `${nowId}_soryu_${idx}_${Math.random().toString(36).slice(2, 6)}`,
                title: item.title,
                memo: item.memo,
                startDate: startDate,
                endDate: endDate,
                endHour: endHourVal,
                isPinned: false
            });
        });

    
    } else {
        events.push({
            id: `${nowId}_${Math.random().toString(36).slice(2, 6)}`,
            title: pendingPresetData.title,
            memo: pendingPresetData.memo,
            startDate: startDate,
            endDate: endDate,
            endHour: endHourVal,
            isPinned: false
        });
    }

    localStorage.setItem(STORAGE?.events || "ws_events", JSON.stringify(events));
    closePresetModal();
    renderEvents();
}

function applyModeState() {
    const isShortMode = localStorage.getItem("ws_mode_short") === "1";
    const body = document.body;
    
    if (isShortMode) {
        body.classList.add("short-mode");
    } else {
        body.classList.remove("short-mode");
    }

    const radioShort = document.getElementById("modeShort");
    const radioFull = document.getElementById("modeFull");
    if (radioShort && radioFull) {
        radioShort.checked = isShortMode;
        radioFull.checked = !isShortMode;
    }
}

function toggleShortMode(enabled) {
    localStorage.setItem("ws_mode_short", enabled ? "1" : "0");
    applyModeState();
}

function setupEvents() {
    const editBearBtn = document.getElementById("editBearTime");
    if (editBearBtn) {
        editBearBtn.onclick = () => {
            const cur = document.getElementById("bearTime")?.textContent || "21:00";
            const val = prompt(`【${currentCharacter}】の熊罠時間を入力してください`, cur);
            if (val) {
                localStorage.setItem(`${currentCharacter}_bear_time`, val);
                renderBear();
            }
        };
    }
    
    const toggleMemoBtn = document.getElementById("toggleMemo");
    const memoBody = document.getElementById("memoBody");
    if (toggleMemoBtn && memoBody) {
        toggleMemoBtn.onclick = () => memoBody.classList.toggle("hidden");
    }

    const toggleEventBtn = document.getElementById("toggleEventForm");
    const eventForm = document.getElementById("eventForm");
    if (toggleEventBtn && eventForm) {
        toggleEventBtn.onclick = () => eventForm.classList.toggle("hidden");
    }

    const addEventBtn = document.getElementById("addEventBtn");
    if (addEventBtn) {
        addEventBtn.onclick = () => {
            const titleInput = document.getElementById("eventTitle");
            const memoInput = document.getElementById("eventMemo");
            const startInput = document.getElementById("eventStartDate");
            const endInput = document.getElementById("eventEndDate");
            const endHourInput = document.getElementById("eventEndHour");

            const title = titleInput.value.trim();
            const memo = memoInput.value.trim();
            const startDate = startInput.value;
            const endDate = endInput.value;
            const endHour = Number(endHourInput?.value || 9);

            if (!title) return;

            const events = JSON.parse(localStorage.getItem(STORAGE?.events || "ws_events") || "[]");
            events.push({ id: `${Date.now()}_${Math.random().toString(36).slice(2, 6)}`, title, memo, startDate, endDate, endHour, isPinned: false });
            localStorage.setItem(STORAGE?.events || "ws_events", JSON.stringify(events));

            titleInput.value = "";
            memoInput.value = "";
            startInput.value = "";
            endInput.value = "";
            if (endHourInput) endHourInput.value = "9";
            eventForm.classList.add("hidden");
            renderEvents();
        };
    }

    const toggleOfficerBtn = document.getElementById("toggleOfficerForm");
    const officerForm = document.getElementById("officerForm");
    if (toggleOfficerBtn && officerForm) {
        toggleOfficerBtn.onclick = () => officerForm.classList.toggle("hidden");
    }

    const addOfficerBtn = document.getElementById("addOfficerBtn");
    if (addOfficerBtn) {
        addOfficerBtn.onclick = () => {
            const input = document.getElementById("officerInput");
            const val = input.value.trim();
            if (!val) return;

            const officers = JSON.parse(localStorage.getItem("officer_list") || "[]");
            officers.push({ id: generateUniqueId(), text: val, checked: false, author: currentCharacter });
            localStorage.setItem("officer_list", JSON.stringify(officers));

            input.value = "";
            officerForm.classList.add("hidden");
            renderOfficers();
        };
    }
    
    const exportBtn = document.getElementById("exportJson");
    if (exportBtn) {
        exportBtn.onclick = () => {
            const data = {};
            for (let i = 0; i < localStorage.length; i++) {
                const k = localStorage.key(i);
                data[k] = localStorage.getItem(k);
            }
            const blob = new Blob([JSON.stringify(data, null, 2)], { type: "application/json" });
            const a = document.createElement("a");
            a.href = URL.createObjectURL(blob);
            a.download = `whiteout_backup_${new Date().toISOString().slice(0,10)}.json`;
            a.click();
        };
    }

    const importBtn = document.getElementById("importJson");
    const importFile = document.getElementById("importJsonFile");
    if (importBtn && importFile) {
        importBtn.onclick = () => importFile.click();
        importFile.onchange = (e) => {
            const file = e.target.files[0];
            if (!file) return;
            const reader = new FileReader();
            reader.onload = (evt) => {
                try {
                    const data = JSON.parse(evt.target.result);
                    Object.keys(data).forEach(k => localStorage.setItem(k, data[k]));
                    pushLocalToCloud();
                    alert("復元完了しました！");
                    refreshAllViews();
                } catch (err) {
                    alert("ファイルの読み込みに失敗しました。");
                }
            };
            reader.readAsText(file);
        };
    }

    const openStationBtn = document.getElementById("openStation");
    if (openStationBtn) {
        openStationBtn.onclick = () => {
            renderStationSummary();
            window.location.href = "station.html";
        };
    }
}

function makeListSortable(containerId, storageKey) {
    const container = document.getElementById(containerId);
    if (!container) return;

    let draggedItem = null;

    container.querySelectorAll('.event-item, .officer-item').forEach(item => {
        item.setAttribute('draggable', 'true');
        item.style.cursor = 'grab';

        item.addEventListener('dragstart', (e) => {
            if (['INPUT', 'BUTTON'].includes(e.target.tagName)) {
                e.preventDefault();
                return;
            }
            draggedItem = item;
            item.classList.add('item-dragging');
            e.dataTransfer.effectAllowed = 'move';
        });

        item.addEventListener('dragend', () => {
            item.classList.remove('item-dragging');
            draggedItem = null;
            saveItemOrder(containerId, storageKey);
        });

        item.addEventListener('dragover', (e) => {
            e.preventDefault();
            e.dataTransfer.dropEffect = 'move';

            if (!draggedItem || draggedItem === item) return;

            const rect = item.getBoundingClientRect();
            const next = (e.clientY - rect.top) / (rect.bottom - rect.top) > 0.5;
            container.insertBefore(draggedItem, next ? item.nextSibling : item);
        });
    });
}

function saveItemOrder(containerId, storageKey) {
    const container = document.getElementById(containerId);
    if (!container) return;

    if (containerId === 'eventContainer') {
        const events = JSON.parse(localStorage.getItem(storageKey) || "[]");
        const newEvents = [];
        container.querySelectorAll('.event-item').forEach(el => {
            const eventId = el.getAttribute('data-id');
            const found = events.find((e, idx) => {
                const id = e.id ? String(e.id) : `evt_${idx}_${e.title}`;
                return id === eventId;
            });
            if (found && !newEvents.includes(found)) newEvents.push(found);
        });

        events.forEach(e => {
            if (!newEvents.includes(e)) newEvents.push(e);
        });

        if (newEvents.length > 0) {
            localStorage.setItem(storageKey, JSON.stringify(newEvents));
        }
    } else if (containerId === 'officerContainer') {
        const officers = JSON.parse(localStorage.getItem(storageKey) || "[]");
        const newOfficers = [];
        container.querySelectorAll('.officer-item').forEach(el => {
            const todoId = el.getAttribute('data-todo-id');
            const found = officers.find(o => String(o.id) === String(todoId));
            if (found && !newOfficers.includes(found)) newOfficers.push(found);
        });
        officers.forEach(o => {
            if (!newOfficers.includes(o)) newOfficers.push(o);
        });
        if (newOfficers.length > 0) {
            localStorage.setItem(storageKey, JSON.stringify(newOfficers));
        }
    }
}

function initListSortable() {
    makeListSortable('eventContainer', STORAGE?.events || "ws_events");
    makeListSortable('officerContainer', 'officer_list');
}

let tickCounter = 0;
setInterval(() => {
    renderRepeat();
    tickCounter++;
    if (tickCounter >= 60) {
        tickCounter = 0;
        if (checkDailyReset()) {
            refreshAllViews();
        } else {
            renderEvents();
        }
    }
}, 1000);

const openSettingsBtn = document.getElementById("openSettings");
if (openSettingsBtn) {
    openSettingsBtn.onclick = () => {
        const form = document.getElementById("settingsForm");
        form.classList.toggle("hidden");
        
        const settings = SettingManager.get();
        document.getElementById("editChars").value = settings.characters.join(",");
        
        const allianceText = Object.entries(settings.alliances)
            .map(([char, ally]) => `${char}:${ally}`)
            .join(",");
        document.getElementById("editAlliances").value = allianceText;
    };
}

const saveSettingsBtn = document.getElementById("saveSettings");
if (saveSettingsBtn) {
    saveSettingsBtn.onclick = () => {
        const charsInput = document.getElementById("editChars").value;
        const chars = charsInput.split(",").map(s => s.trim()).filter(s => s !== "");

        const alliances = {};
        const alliancesInput = document.getElementById("editAlliances").value;
        alliancesInput.split(",").forEach(item => {
            const parts = item.split(":");
            if (parts.length === 2) {
                const char = parts[0].trim();
                const ally = parts[1].trim();
                if (char && ally) {
                    alliances[char] = ally;
                }
            }
        });

        SettingManager.save({ characters: chars, alliances: alliances });
    };
}

// ==========================================
// 📝 がっつりメモ帳（定型文・長文保存）機能
// ==========================================
let currentMemoScope = "common";
let currentFreeMemoId = null;

function getFreeMemoStorageKey() {
    return currentMemoScope === "common"
        ? "ws_free_memos_common"
        : `ws_free_memos_${currentCharacter}`;
}

function loadFreeMemos() {
    const key = getFreeMemoStorageKey();
    let memos = JSON.parse(localStorage.getItem(key) || "null");
    if (!memos || memos.length === 0) {
        memos = [
            {
                id: generateUniqueId(),
                title: currentMemoScope === "common" ? "共通メモ①" : `${currentCharacter}のメモ①`,
                content: ""
            }
        ];
        localStorage.setItem(key, JSON.stringify(memos));
    }
    return memos;
}

function switchMemoScope(scope) {
    currentMemoScope = scope;
    currentFreeMemoId = null;
    document.getElementById("memoScopeCommon")?.classList.toggle("active", scope === "common");
    document.getElementById("memoScopeChar")?.classList.toggle("active", scope === "char");
    renderFreeMemos();
}

function renderFreeMemos() {
    const charLabel = document.getElementById("memoCharLabel");
    if (charLabel) charLabel.textContent = currentCharacter;

    const memos = loadFreeMemos();
    if (!currentFreeMemoId || !memos.some(m => String(m.id) === String(currentFreeMemoId))) {
        currentFreeMemoId = memos[0].id;
    }

    const listContainer = document.getElementById("freeMemoList");
    if (listContainer) {
        listContainer.innerHTML = memos.map(m => {
            const isActive = String(m.id) === String(currentFreeMemoId);
            const preview = m.content ? m.content.replace(/\n/g, " ").slice(0, 24) : "（内容なし）";
            return `
                <div class="memo-tab-item ${isActive ? "active" : ""}" onclick="selectFreeMemo('${escapeHtml(String(m.id))}')">
                    <div class="memo-tab-title">${escapeHtml(m.title || "無題のメモ")}</div>
                    <div class="memo-tab-preview">${escapeHtml(preview)}</div>
                </div>
            `;
        }).join("");
    }

    const activeMemo = memos.find(m => String(m.id) === String(currentFreeMemoId)) || memos[0];
    const titleInput = document.getElementById("freeMemoTitle");
    const contentInput = document.getElementById("freeMemoContent");

    if (titleInput && contentInput && activeMemo) {
        titleInput.value = activeMemo.title;
        contentInput.value = activeMemo.content;
        updateFreeMemoCount(activeMemo.content);
    }
}

function selectFreeMemo(id) {
    currentFreeMemoId = id;
    renderFreeMemos();
}

function createNewFreeMemo() {
    const memos = loadFreeMemos();
    const newMemo = {
        id: generateUniqueId(),
        title: `新規メモ ${memos.length + 1}`,
        content: ""
    };
    memos.unshift(newMemo);
    localStorage.setItem(getFreeMemoStorageKey(), JSON.stringify(memos));
    currentFreeMemoId = newMemo.id;
    renderFreeMemos();
}

function saveCurrentFreeMemo() {
    const titleInput = document.getElementById("freeMemoTitle");
    const contentInput = document.getElementById("freeMemoContent");
    const statusEl = document.getElementById("freeMemoStatus");
    if (!titleInput || !contentInput) return;

    const memos = loadFreeMemos();
    const target = memos.find(m => String(m.id) === String(currentFreeMemoId));
    if (target) {
        target.title = titleInput.value;
        target.content = contentInput.value;
        localStorage.setItem(getFreeMemoStorageKey(), JSON.stringify(memos));
        updateFreeMemoCount(target.content);

        const activeTab = document.querySelector(".memo-tab-item.active");
        if (activeTab) {
            activeTab.querySelector(".memo-tab-title").textContent = target.title || "無題のメモ";
            activeTab.querySelector(".memo-tab-preview").textContent = target.content
                ? target.content.replace(/\n/g, " ").slice(0, 24)
                : "（内容なし）";
        }

        if (statusEl) {
            statusEl.textContent = "✓ 保存しました";
        }
    }
}

function deleteCurrentFreeMemo() {
    let memos = loadFreeMemos();
    if (memos.length <= 1) {
        if (!confirm("最後の1件です。内容をクリアしますか？")) return;
        memos[0].title = "メモ①";
        memos[0].content = "";
        localStorage.setItem(getFreeMemoStorageKey(), JSON.stringify(memos));
        renderFreeMemos();
        return;
    }

    if (!confirm("このメモを削除しますか？")) return;
    memos = memos.filter(m => String(m.id) !== String(currentFreeMemoId));
    localStorage.setItem(getFreeMemoStorageKey(), JSON.stringify(memos));
    currentFreeMemoId = memos[0].id;
    renderFreeMemos();
}

function updateFreeMemoCount(text) {
    const countEl = document.getElementById("freeMemoCharCount");
    if (countEl) {
        countEl.textContent = `${(text || "").length} 文字`;
    }
}

function copyFreeMemoToClipboard() {
    const contentInput = document.getElementById("freeMemoContent");
    const btn = document.getElementById("copyFreeMemoBtn");
    if (!contentInput || !contentInput.value) {
        alert("コピーする内容がありません。");
        return;
    }

    navigator.clipboard.writeText(contentInput.value).then(() => {
        if (btn) {
            const originalText = btn.textContent;
            btn.textContent = "✅ コピー完了！";
            btn.style.background = "#2b6cb0";
            setTimeout(() => {
                btn.textContent = originalText;
                btn.style.background = "";
            }, 1800);
        }
    }).catch(() => {
        contentInput.select();
        document.execCommand("copy");
        alert("クリップボードにコピーしました！");
    });
}

// ==========================================
// ☁️ Firebase Realtime Database 同期設定
// ==========================================
const firebaseConfig = {
  apiKey: "AIzaSyBKpLYGPDWfUjYiT7FmpH1V8HQmHaSsM7s",
  authDomain: "whiteoutchecklist.firebaseapp.com",
  databaseURL: "https://whiteoutchecklist-default-rtdb.firebaseio.com",
  projectId: "whiteoutchecklist",
  storageBucket: "whiteoutchecklist.firebasestorage.app",
  messagingSenderId: "1067323303397",
  appId: "1:1067323303397:web:73f1c72c6b4439922abb0c"
};

let dbRef = null;
let isApplyingRemote = false;

function updateSyncBadge(text, color = "#2563eb") {
  const el = document.getElementById("syncStatus");
  if (el) {
    el.textContent = text;
    el.style.color = color;
  }
}

function pushLocalToCloud() {
  if (!dbRef || isApplyingRemote) return;
  updateSyncBadge("🔄 送信中...", "#2563eb");
  const payload = {};
  for (let i = 0; i < localStorage.length; i++) {
    const k = localStorage.key(i);
    if (k && k !== "ws_current_character") {
      payload[k] = localStorage.getItem(k);
    }
  }
  dbRef.set(payload).then(() => {
    updateSyncBadge("☁️ 同期済み", "#16a34a");
  }).catch((err) => {
    console.error("Firebase送信エラー:", err);
    updateSyncBadge("⚠️ 送信失敗", "#dc2626");
  });
}

function initCloudSync() {
  if (typeof firebase === "undefined") {
    updateSyncBadge("⚠️ オフライン表示中", "#d97706");
    return;
  }

  const app = firebase.apps.length ? firebase.app() : firebase.initializeApp(firebaseConfig);
  const db = firebase.database(app);
  dbRef = db.ref("whiteout_checklist_shared_v1");

  dbRef.on("value", (snapshot) => {
    const remoteData = snapshot.val();
    if (!remoteData || typeof remoteData !== "object") {
      pushLocalToCloud();
      return;
    }

    isApplyingRemote = true;
    try {
      // ローカルにしかない古いチェックキーを削除（保護キー以外）
      Object.keys(localStorage).forEach((k) => {
        if (!(k in remoteData) && !isProtectedKey(k)) {
          localStorage.removeItem(k);
        }
      });

      // リモートのデータを反映（今選択中のキャラだけは端末ごとに維持）
      Object.keys(remoteData).forEach((key) => {
        if (key === "ws_current_character") return;
        if (remoteData[key] !== null && remoteData[key] !== undefined) {
          localStorage.setItem(key, String(remoteData[key]));
        }
      });
    } finally {
      isApplyingRemote = false;
    }

    // リモート反映後に9時リセット基準をチェック（必要ならここで1回だけリセット＆送信）
    checkDailyReset();
    refreshAllViews();
    updateSyncBadge("☁️ 同期済み", "#16a34a");
  }, (err) => {
    console.error("Firebase読み込みエラー:", err);
    updateSyncBadge("⚠️ 同期エラー", "#dc2626");
  });

  const origSetItem = Storage.prototype.setItem;
  Storage.prototype.setItem = function (key, value) {
    origSetItem.call(this, key, value);
    if (
      this === window.localStorage &&
      !isApplyingRemote &&
      dbRef &&
      key !== "ws_current_character"
    ) {
      updateSyncBadge("🔄 送信中...", "#2563eb");
      dbRef.child(key).set(String(value)).then(() => {
        updateSyncBadge("☁️ 同期済み", "#16a34a");
      }).catch((err) => {
        console.error("Firebase送信エラー:", err);
        updateSyncBadge("⚠️ 送信失敗", "#dc2626");
      });
    }
  };
}

document.addEventListener("DOMContentLoaded", () => {
  setTimeout(initCloudSync, 100);
});
