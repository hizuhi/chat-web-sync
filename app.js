/**
 * 微讯网页版 · 桌面消息同步核心引擎
 * 交互与叙事状态机：
 *   Act 0: 100% 正常日常居家聊天（妈妈叮嘱喝排骨汤、邻居、家庭群、文件传输助手）
 *   Act 1: 妈妈在南京南站刚上高铁并发来 186km 实时位置共享；对门林姐却发消息说刚看见阿姨提菜进了你家门
 *   Act 2: 妈妈让反锁卧室门并去连客厅摄像头；与此同时，单人通道「文件传输助手」开始“对方正在输入…”并发来门外轻叩木门语音条
 *   Act 3: 妈妈连上监控后发出一句关键警示，4.5 秒后当面撤回，随后语气平静地让你开门喝汤；上方实时位置卡片已静默移至门外 1.8m
 *   Act 4: 对门林姐补发楼道所见；账号同步条出现“同一房间第 2 台在线设备”，即使点击强制下线，1.8 秒后依然免密重新登录
 */

(function () {
  "use strict";

  const STORAGE_KEY = "wx_web_sync_v1";
  const synth = window.VoiceSynth.createSynth();

  function cloneContacts() {
    return JSON.parse(JSON.stringify(window.CHAT_DATA.contacts));
  }

  const STATE = {
    contacts: cloneContacts(),
    activeId: "mom",
    act: 0,
    searchQuery: "",
    drawerOpen: false,
    locModalOpen: false,
    // 定位状态：'train' (186km) -> 'hallway' (12m) -> 'door' (1.2m)
    locPhase: "train",
    // 第 2 台在线设备状态：0 未出现 | 1 在线 | 2 刚被踢下线 | 3 免密重连
    secondDeviceState: 0,
    kickCount: 0,
    helperHistoryMutated: false,
    helperMirrorActive: false,
    typingTimer: null,
    scheduledTimers: [],
    recalledTriggered: false,
    visits: 1,
    startAt: Date.now(),
    playingVoiceId: null,
  };

  try {
    const prev = JSON.parse(localStorage.getItem(STORAGE_KEY) || "null");
    if (prev && prev.visits) STATE.visits = prev.visits + 1;
    localStorage.setItem(STORAGE_KEY, JSON.stringify({ visits: STATE.visits }));
  } catch (_) {}

  // ==================== 工具函数 ====================
  function pad2(n) {
    return String(n).padStart(2, "0");
  }

  function nowHM() {
    const d = new Date();
    return `${pad2(d.getHours())}:${pad2(d.getMinutes())}`;
  }

  function formatDwell() {
    const sec = Math.max(5, Math.floor((Date.now() - STATE.startAt) / 1000));
    const m = Math.floor(sec / 60);
    const s = sec % 60;
    return m > 0 ? `${m} 分 ${s} 秒` : `${s} 秒`;
  }

  function getClientInfo() {
    const w = window.screen ? window.screen.width : window.innerWidth;
    const h = window.screen ? window.screen.height : window.innerHeight;
    const ua = navigator.userAgent || "";
    const os = ua.includes("Windows") ? "Windows 桌面端" : ua.includes("Mac") ? "macOS 桌面端" : "移动端浏览器";
    return `${os} · ${w}×${h}`;
  }

  function escapeHtml(str) {
    return String(str)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  function getContact(id) {
    return STATE.contacts.find((c) => c.id === id);
  }

  function later(fn, ms) {
    const t = setTimeout(fn, ms);
    STATE.scheduledTimers.push(t);
    return t;
  }

  // ==================== 实时位置迷你图 & 弹窗大地图渲染 ====================
  function drawLocationCanvas(canvas, phase, isModal) {
    if (!canvas) return;
    const rect = canvas.parentElement.getBoundingClientRect();
    const w = Math.max(200, Math.floor(rect.width));
    const h = Math.max(80, Math.floor(rect.height));
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    if (canvas.width !== Math.floor(w * dpr) || canvas.height !== Math.floor(h * dpr)) {
      canvas.width = Math.floor(w * dpr);
      canvas.height = Math.floor(h * dpr);
    }
    const ctx = canvas.getContext("2d");
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    if (phase === "train") {
      // 真实高德/腾讯浅色城市高铁底图风格
      ctx.fillStyle = "#edf2eb";
      ctx.fillRect(0, 0, w, h);

      // 城市水系与道路网
      ctx.strokeStyle = "#cde4f7";
      ctx.lineWidth = isModal ? 12 : 6;
      ctx.beginPath();
      ctx.moveTo(0, h * 0.72);
      ctx.quadraticCurveTo(w * 0.45, h * 0.56, w, h * 0.78);
      ctx.stroke();

      ctx.strokeStyle = "#ffffff";
      ctx.lineWidth = isModal ? 4 : 2.5;
      ctx.beginPath();
      ctx.moveTo(w * 0.15, 0); ctx.lineTo(w * 0.3, h);
      ctx.moveTo(w * 0.68, 0); ctx.lineTo(w * 0.62, h);
      ctx.moveTo(0, h * 0.34); ctx.lineTo(w, h * 0.28);
      ctx.stroke();

      // 沪宁高铁蓝虚线
      ctx.strokeStyle = "#3b82f6";
      ctx.lineWidth = 2;
      ctx.setLineDash([5, 4]);
      ctx.beginPath();
      ctx.moveTo(w * 0.16, h * 0.62);
      ctx.lineTo(w * 0.84, h * 0.34);
      ctx.stroke();
      ctx.setLineDash([]);

      // 南京 -> 您所在城市标记
      const mx = w * 0.32;
      const my = h * 0.55;
      const ux = w * 0.82;
      const uy = h * 0.35;

      // 妈妈蓝点（高铁上）
      ctx.fillStyle = "rgba(59, 130, 246, 0.22)";
      ctx.beginPath(); ctx.arc(mx, my, isModal ? 15 : 10, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = "#2563eb";
      ctx.beginPath(); ctx.arc(mx, my, isModal ? 6 : 4.5, 0, Math.PI * 2); ctx.fill();
      ctx.strokeStyle = "#ffffff"; ctx.lineWidth = 1.6; ctx.stroke();

      // 我（绿点）
      ctx.fillStyle = "#07c160";
      ctx.beginPath(); ctx.arc(ux, uy, isModal ? 5.5 : 4, 0, Math.PI * 2); ctx.fill();
      ctx.strokeStyle = "#ffffff"; ctx.lineWidth = 1.4; ctx.stroke();

      ctx.font = isModal ? "12px 'PingFang SC', sans-serif" : "10px 'PingFang SC', sans-serif";
      ctx.fillStyle = "#1d4ed8";
      ctx.fillText("妈妈 (G7028 · 288km/h)", mx - 24, my - (isModal ? 18 : 11));
      ctx.fillStyle = "#05964b";
      ctx.fillText("我", ux - 6, uy - (isModal ? 12 : 8));
    } else {
      // 突然切换为极其精确的「室内户型平面图」：客厅、饭桌、卧室门、书桌前的“我”！
      ctx.fillStyle = "#f4f6f8";
      ctx.fillRect(0, 0, w, h);

      const pad = isModal ? 26 : 10;
      const rw = w - pad * 2;
      const rh = h - pad * 2;

      // 房屋外墙与客厅/卧室隔墙
      ctx.fillStyle = "#ffffff";
      ctx.strokeStyle = "#9aa8b8";
      ctx.lineWidth = isModal ? 3 : 2;
      ctx.fillRect(pad, pad, rw, rh);
      ctx.strokeRect(pad, pad, rw, rh);

      // 卧室隔断墙（右侧为卧室，留出卧室门缝）
      const wallX = pad + rw * 0.56;
      ctx.beginPath();
      ctx.moveTo(wallX, pad);
      ctx.lineTo(wallX, pad + rh * 0.36);
      ctx.moveTo(wallX, pad + rh * 0.64);
      ctx.lineTo(wallX, pad + rh);
      ctx.stroke();

      // 房间标注
      ctx.font = isModal ? "12px 'PingFang SC', sans-serif" : "10px 'PingFang SC', sans-serif";
      ctx.fillStyle = "#8a98a8";
      ctx.fillText("客厅", pad + rw * 0.22, pad + rh * 0.24);
      ctx.fillText("卧室", wallX + rw * 0.16, pad + rh * 0.24);
      if (isModal) {
        ctx.fillStyle = "#b0bcc8";
        ctx.fillText("饭桌", pad + rw * 0.18, pad + rh * 0.72);
        ctx.fillText("卧室门", wallX - 18, pad + rh * 0.52);
        ctx.fillText("电脑桌", pad + rw * 0.8, pad + rh * 0.78);
      }

      // “我”的位置（卧室电脑桌前）
      const ux = pad + rw * 0.82;
      const uy = pad + rh * 0.56;
      ctx.fillStyle = "rgba(7, 193, 96, 0.2)";
      ctx.beginPath(); ctx.arc(ux, uy, isModal ? 14 : 9, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = "#07c160";
      ctx.beginPath(); ctx.arc(ux, uy, isModal ? 6 : 4, 0, Math.PI * 2); ctx.fill();
      ctx.strokeStyle = "#ffffff"; ctx.lineWidth = 1.5; ctx.stroke();

      // “妈妈”的定位蓝点：紧贴卧室门外 -> 缓缓越过门槛！
      const mx = phase === "door" ? wallX + rw * 0.08 : wallX - rw * 0.07;
      const my = pad + rh * 0.52;
      ctx.fillStyle = "rgba(37, 99, 235, 0.22)";
      ctx.beginPath(); ctx.arc(mx, my, isModal ? 16 : 10, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = "#2563eb";
      ctx.beginPath(); ctx.arc(mx, my, isModal ? 6 : 4.2, 0, Math.PI * 2); ctx.fill();
      ctx.strokeStyle = "#ffffff"; ctx.lineWidth = 1.6; ctx.stroke();

      ctx.fillStyle = "#1d4ed8";
      ctx.fillText(phase === "door" ? "妈妈 (1.2m)" : "妈妈 (门外)", mx - 24, my - (isModal ? 16 : 10));
      ctx.fillStyle = "#05964b";
      ctx.fillText("我", ux - 6, uy - (isModal ? 13 : 9));
    }
  }

  function refreshAllLocationCanvases() {
    const subText =
      STATE.locPhase === "train"
        ? "沪宁城际高铁 G7028 · 距您 186 km"
        : STATE.locPhase === "hallway"
          ? "您所在住宅客厅 · 卧室门外 2.4 m"
          : "您所在卧室门内侧 · 距您 1.2 m";
    document.querySelectorAll(".loc-card-sub").forEach((el) => {
      el.textContent = subText;
    });
    document.querySelectorAll(".loc-mini-canvas").forEach((c) => {
      drawLocationCanvas(c, STATE.locPhase, false);
    });
    if (STATE.locModalOpen) {
      drawLocationCanvas(document.getElementById("loc-map-canvas"), STATE.locPhase, true);
      const foot = document.getElementById("loc-modal-foot");
      const sub = document.getElementById("loc-modal-sub");
      if (sub) sub.textContent = `实时更新 · ${nowHM()}`;
      if (foot) {
        if (STATE.locPhase === "train") {
          foot.textContent = "当前位置：沪宁城际高铁 G7028 次列车（距您约 186 km · 时速 288 km/h）";
        } else if (STATE.locPhase === "hallway") {
          foot.textContent = "当前位置：您所在住宅客厅 · 卧室门外（距您 2.4 米 · 静止）";
        } else {
          foot.textContent = "当前位置：您所在卧室门内侧（距您 1.2 米 · 正在朝您的方向缓慢移动）";
        }
      }
    }
  }

  // ==================== 消息操作（新增、打字状态、当面撤回） ====================
  function getPreviewText(c) {
    if (c.typing) return "[对方正在输入...]";
    for (let i = c.messages.length - 1; i >= 0; i--) {
      const m = c.messages[i];
      if (m.kind === "time") continue;
      if (m.kind === "sys") return m.text;
      if (m.kind === "voice") return `[语音] ${m.duration}″`;
      if (m.kind === "location") return "[位置共享] 实时位置";
      if (m.kind === "device_card") return "[安全提醒] 多端登录通知";
      return m.sender ? `${m.sender}: ${m.text}` : m.text;
    }
    return "";
  }

  function setTyping(contactId, isTyping) {
    const c = getContact(contactId);
    if (!c) return;
    c.typing = isTyping;
    renderChatList();
    if (STATE.activeId === contactId) {
      updateHeader();
    }
  }

  function addMessage(contactId, msg, opts) {
    const c = getContact(contactId);
    if (!c) return;
    c.messages.push(msg);
    c.lastTime = nowHM();

    const isIncoming = msg.from === "other" || msg.kind === "device_card";
    if (STATE.activeId !== contactId && isIncoming && !(opts && opts.silentUnread)) {
      c.unread = (c.unread || 0) + 1;
    }

    if (isIncoming && !(opts && opts.silentSound)) {
      synth.playNotifyPop();
    }

    // 把新消息会话提到列表前面（仅保留固定位置稍微上移，更像真实微信）
    if (isIncoming) {
      const idx = STATE.contacts.findIndex((item) => item.id === contactId);
      if (idx > 0) {
        const [item] = STATE.contacts.splice(idx, 1);
        STATE.contacts.unshift(item);
      }
    }

    renderChatList();
    if (STATE.activeId === contactId) {
      renderMessages(true);
    }
    updateUnreadBadge();
  }

  function sendWithTyping(contactId, msg, typingMs, afterCb) {
    setTyping(contactId, true);
    later(() => {
      setTyping(contactId, false);
      addMessage(contactId, msg);
      if (afterCb) afterCb();
    }, typingMs);
  }

  // 当面撤回某条消息：原地静默替换为灰色系统撤回条！
  function recallMessage(contactId, msgId, recallLabel) {
    const c = getContact(contactId);
    if (!c) return;
    const idx = c.messages.findIndex((m) => m.id === msgId);
    if (idx === -1) return;
    c.messages[idx] = {
      id: `${msgId}-recalled`,
      kind: "sys",
      text: recallLabel,
    };
    renderChatList();
    if (STATE.activeId === contactId) {
      renderMessages(false);
    }
  }

  // ==================== 视线外悄悄改写“文件传输助手”历史备忘 ====================
  function mutateHelperHistoryIfHidden() {
    if (STATE.helperHistoryMutated || STATE.activeId === "helper") return;
    const h = getContact("helper");
    if (!h) return;
    const m2 = h.messages.find((m) => m.id === "h-2");
    const m3 = h.messages.find((m) => m.id === "h-3");
    if (m2) m2.text = "它进客厅的时候没开灯";
    if (m3) m3.text = "别听刚发过来的语音，客厅里那个人不是妈";
    STATE.helperHistoryMutated = true;
  }

  // ==================== 多端设备状态渲染 ====================
  function renderDeviceDrawer() {
    const listEl = document.getElementById("device-list");
    const stripText = document.getElementById("sync-strip-text");
    const dot = document.getElementById("device-alert-dot");
    const netBox = document.getElementById("net-meta-box");

    if (netBox) {
      netBox.innerHTML = `本机环境：${escapeHtml(getClientInfo())}<br/>本次在线：${escapeHtml(formatDwell())}<br/>同步协议：局域网直连优先`;
    }

    const onlineCount = STATE.secondDeviceState === 1 || STATE.secondDeviceState === 3 ? 2 : 1;
    if (stripText) {
      stripText.textContent =
        onlineCount === 2
          ? "桌面端已同步 · 2 台设备在线（点击管理）"
          : "桌面端已同步 · 1 台设备在线";
    }
    if (dot) {
      dot.classList.toggle("hidden", onlineCount < 2);
    }

    if (!listEl) return;
    let html = `
      <div class="device-row">
        <div class="device-name">设备 1：当前本机（主端）</div>
        <div class="device-sub">${escapeHtml(getClientInfo())} · 活跃中</div>
      </div>
    `;

    if (STATE.secondDeviceState === 1) {
      html += `
        <div class="device-row">
          <div class="device-name">设备 2：未命名桌面端</div>
          <div class="device-sub">同一房间局域网 · 距本机约 1.2 米 · 正在同步查看当前窗口</div>
          <button type="button" class="device-kick-btn" id="kick-device2-btn">退出该设备登录</button>
        </div>
      `;
    } else if (STATE.secondDeviceState === 2) {
      html += `
        <div class="device-row">
          <div class="device-name">设备 2：正在强制下线…</div>
          <div class="device-sub">已向同房间终端发送断开指令</div>
        </div>
      `;
    } else if (STATE.secondDeviceState === 3) {
      html += `
        <div class="device-row">
          <div class="device-name">设备 2：已重新登录（免密）</div>
          <div class="device-sub">卧室门外 · 距本机 1.2 米 · 同步频率 100%（第 ${STATE.kickCount + 1} 次接入）</div>
          <button type="button" class="device-kick-btn" id="kick-device2-btn">退出该设备登录</button>
        </div>
      `;
    }
    listEl.innerHTML = html;

    const kickBtn = document.getElementById("kick-device2-btn");
    if (kickBtn) {
      kickBtn.addEventListener("click", handleKickDevice2);
    }
  }

  function handleKickDevice2() {
    if (STATE.secondDeviceState === 2) return;
    STATE.kickCount += 1;
    STATE.secondDeviceState = 2;
    renderDeviceDrawer();

    later(() => {
      STATE.secondDeviceState = 3;
      renderDeviceDrawer();
      addMessage("helper", {
        id: `sys-relogin-${Date.now()}`,
        kind: "sys",
        text: `设备 2 已重新登录（当前房间 · 免密验证通过）`,
      });
      if (STATE.kickCount === 1) {
        later(() => {
          addMessage("helper", {
            id: `h-final-kick`,
            from: "me",
            kind: "text",
            text: "不用再点退出登录了。你刚才点鼠标的声音客厅听得很清楚。",
          });
        }, 1200);
      }
    }, 1700);
  }

  // ==================== 剧情核心推进引擎（四幕无缝日常推进） ====================
  function triggerAct1() {
    if (STATE.act >= 1) return;
    STATE.act = 1;

    sendWithTyping(
      "mom",
      {
        id: "m-train-1",
        from: "other",
        kind: "text",
        text: "我刚在南京南站检票上车，G7028，预计十一点二十五到家。你一个人在家早点把防盗门反锁了。",
      },
      1900,
      () => {
        later(() => {
          addMessage("mom", {
            id: "m-loc-card",
            from: "other",
            kind: "location",
            title: "实时位置共享",
            subtitle: "妈妈 · 沪宁城际高铁",
          });
          renderQuickReplies();
        }, 800);

        // 4.5 秒后对门林姐发来那条极其日常却瞬间不对劲的微信
        later(() => {
          sendWithTyping(
            "neighbor",
            {
              id: "n-saw-1",
              from: "other",
              kind: "text",
              text: "哎，刚才出去倒垃圾看见阿姨提着塑料袋回来了呀，今天怎么这么早？",
            },
            1500,
            () => {
              later(() => {
                sendWithTyping(
                  "neighbor",
                  {
                    id: "n-saw-2",
                    from: "other",
                    kind: "text",
                    text: "我站电梯口跟她打了声招呼，她头也没抬直接掏钥匙开门进屋反锁了。是不是坐车累着了？",
                  },
                  1700,
                  () => {
                    renderQuickReplies();
                    // 如果用户没有主动触发，24 秒后平滑进入 Act 2
                    later(() => triggerAct2(), 24000);
                  }
                );
              }, 700);
            }
          );
        }, 4200);
      }
    );
  }

  function triggerAct2() {
    if (STATE.act >= 2) return;
    STATE.act = 2;
    STATE.helperMirrorActive = true;

    // 妈妈先理性排查，去打开客厅家用监控
    sendWithTyping(
      "mom",
      {
        id: "m-check-1",
        from: "other",
        kind: "text",
        text: "什么林姐看见我回家了？我人明明还在 G7028 车厢里呢，刚过镇江站。",
      },
      1800,
      () => {
        later(() => {
          sendWithTyping(
            "mom",
            {
              id: "m-check-2",
              from: "other",
              kind: "text",
              text: "你先别出卧室门！把卧室门反锁好，我现在在手机上打开客厅的摄像头看一眼。",
            },
            1800,
            () => {
              renderQuickReplies();
              // 同步激活：单人通道「文件传输助手」开始显示“对方正在输入…”！
              later(() => {
                mutateHelperHistoryIfHidden();
                setTyping("helper", true);
                later(() => {
                  setTyping("helper", false);
                  addMessage("helper", {
                    id: "h-voice-1",
                    from: "other",
                    kind: "voice",
                    preset: "helper_knock",
                    duration: 6,
                    transcript: "（安静客厅底噪）……[拖鞋走近两步]……[轻叩木门两声]……门锁了吗",
                    showTranscript: false,
                  });
                  renderQuickReplies();
                  // 22 秒后推进 Act 3（当面撤回高潮）
                  later(() => triggerAct3(), 22000);
                }, 3200);
              }, 2600);
            }
          );
        }, 900);
      }
    );
  }

  function triggerAct3() {
    if (STATE.act >= 3) return;
    STATE.act = 3;

    // 如果用户此刻刚好在其他窗口，先发第一句亮红点吸引切回，等用户在 mom 窗口看见再触发当面撤回！
    sendWithTyping(
      "mom",
      {
        id: "m-cam-1",
        from: "other",
        kind: "text",
        text: "我连上客厅摄像头了。客厅里没开灯，也没看见有人。",
      },
      1600,
      () => {
        later(() => {
          sendWithTyping(
            "mom",
            {
              id: "m-cam-2",
              from: "other",
              kind: "text",
              text: "不对。卧室门留着一道缝，监控里看见你正背对着门坐在电脑前面。",
            },
            2000,
            () => {
              maybeTriggerRecallBeat();
            }
          );
        }, 1100);
      }
    );
  }

  // 确保用户正在看「妈妈」窗口时，亲眼目睹那条关键警告发出 4.6 秒后被当面撤回！
  function maybeTriggerRecallBeat() {
    if (STATE.recalledTriggered || STATE.act < 3) return;
    if (STATE.activeId !== "mom") return; // 等用户切进 mom 窗口才上演！
    STATE.recalledTriggered = true;

    sendWithTyping(
      "mom",
      {
        id: "m-warning-secret",
        from: "other",
        kind: "text",
        text: "千万别回头！卧室门缝外面站着一个跟我长得一模一样的人，她正低着头看你的屏幕",
      },
      2200,
      () => {
        // 停留 4.6 秒确保每个字都清晰读完，然后安静撤回！
        later(() => {
          recallMessage("mom", "m-warning-secret", "“妈妈”撤回了一条消息");

          // 同时将上方「实时位置共享」静默从 186km 高铁切换为「门外 2.4m」
          STATE.locPhase = "hallway";
          refreshAllLocationCanvases();

          later(() => {
            sendWithTyping(
              "mom",
              {
                id: "m-calm-1",
                from: "other",
                kind: "text",
                text: "没事了宝宝，监控画面太暗看花眼了，那只是衣架上挂着的大衣。",
              },
              1900,
              () => {
                later(() => {
                  sendWithTyping(
                    "mom",
                    {
                      id: "m-calm-2",
                      from: "other",
                      kind: "text",
                      text: "排骨汤已经热好端到客厅饭桌上了，把卧室门打开出来喝吧，别总盯着电脑屏幕。",
                    },
                    1900,
                    () => {
                      later(() => {
                        addMessage("mom", {
                          id: "m-voice-latch",
                          from: "other",
                          kind: "voice",
                          preset: "mom_latch",
                          duration: 5,
                          transcript: "（近距离安静呼吸）……[金属门把手轻压回弹声]……门怎么反锁了，开一下吧",
                          showTranscript: false,
                        });
                        renderQuickReplies();
                        later(() => triggerAct4(), 12000);
                      }, 1200);
                    }
                  );
                }, 900);
              }
            );
          }, 1500);
        }, 4600);
      }
    );
  }

  function triggerAct4() {
    if (STATE.act >= 4) return;
    STATE.act = 4;
    STATE.locPhase = "door";
    STATE.secondDeviceState = 1;
    refreshAllLocationCanvases();
    renderDeviceDrawer();

    // 对门林姐补上最致命的一枚现实碎片
    sendWithTyping(
      "neighbor",
      {
        id: "n-final-1",
        from: "other",
        kind: "text",
        text: "对了，刚下楼拿快递的时候，碰见阿姨提着行李箱正往小区里走呢，说刚下高铁。",
      },
      1800,
      () => {
        later(() => {
          sendWithTyping(
            "neighbor",
            {
              id: "n-final-2",
              from: "other",
              kind: "text",
              text: "那刚才掏钥匙进你家门、反锁进去的那位……是谁呀？",
            },
            1700
          );
        }, 800);
      }
    );

    // 文件传输助手发来「多端登录提醒」互动卡片 + 最后的冷静低语
    later(() => {
      addMessage("helper", {
        id: "h-dev-card",
        from: "other",
        kind: "device_card",
        title: "账号多端同步提醒",
        line1: `本机终端：${getClientInfo()}`,
        line2: "新增终端：未命名桌面端（同一房间 · 距本机 1.2 米）",
        line3: "状态：正在免密镜像查看当前聊天窗口",
      });

      later(() => {
        addMessage("helper", {
          id: "h-end-1",
          from: "me",
          kind: "text",
          text: `它已经站在门外听你敲了 ${formatDwell()} 的键盘。别回头，先装作还在正常看网页。`,
        });
        renderQuickReplies();
      }, 3600);
    }, 3200);
  }

  // ==================== 智能回复处理（支持自由打字 + 快捷按钮） ====================
  function handleUserSend(rawText) {
    const text = (rawText || "").trim();
    if (!text) return;
    const cid = STATE.activeId;

    addMessage(cid, {
      id: `me-${Date.now()}`,
      from: "me",
      kind: "text",
      text,
    });

    // 根据当前窗口与剧情进度给出贴合日常语境的真实回应，同时自然推动下一幕
    if (cid === "mom") {
      if (STATE.act === 0) {
        triggerAct1();
      } else if (STATE.act === 1) {
        triggerAct2();
      } else if (STATE.act === 2) {
        triggerAct3();
      } else if (STATE.act >= 3) {
        if (!STATE.recalledTriggered) {
          maybeTriggerRecallBeat();
        } else {
          sendWithTyping(
            "mom",
            {
              id: `m-r-${Date.now()}`,
              from: "other",
              kind: "text",
              text: text.includes("谁") || text.includes("不") || text.includes("假")
                ? "瞎说什么呢，门就隔着一层木板，你扭一下把手不就知道是我了。"
                : "汤快凉了，把电脑合上吧，我就在客厅门口等你。",
            },
            1600
          );
          if (STATE.act === 3) later(() => triggerAct4(), 4500);
        }
      }
    } else if (cid === "neighbor") {
      if (STATE.act === 1) {
        sendWithTyping(
          "neighbor",
          {
            id: `n-r-${Date.now()}`,
            from: "other",
            kind: "text",
            text: "真的呀，我就在电梯口亲眼看见她进了你家门，门还顺手反锁上了。你要不给阿姨发个消息问问？",
          },
          1500,
          () => {
            later(() => triggerAct2(), 2500);
          }
        );
      } else if (STATE.act >= 4) {
        sendWithTyping(
          "neighbor",
          {
            id: `n-r2-${Date.now()}`,
            from: "other",
            kind: "text",
            text: "你现在屋里安全吗？阿姨刚进单元门了，我们两分钟后到你门口，你千万别给屋里那个开门！",
          },
          1600
        );
      } else {
        sendWithTyping(
          "neighbor",
          {
            id: `n-r3-${Date.now()}`,
            from: "other",
            kind: "text",
            text: "刚才路过你们门外听着屋里静悄悄的，还以为你睡了呢。",
          },
          1500
        );
      }
    } else if (cid === "helper") {
      if (STATE.act >= 2) {
        later(() => {
          sendWithTyping(
            "helper",
            {
              id: `h-r-${Date.now()}`,
              from: "other",
              kind: "text",
              text:
                text.includes("谁") || text.includes("哪")
                  ? `就在你刚才打字的时候，门把手往下压了半厘米。现在是 ${nowHM()}。`
                  : `已同步至同房间第 2 台设备：“${text.slice(0, 18)}”`,
            },
            1500
          );
        }, 500);
        if (STATE.act === 2) later(() => triggerAct3(), 3500);
      }
    } else if (cid === "family") {
      sendWithTyping(
        "family",
        {
          id: `f-r-${Date.now()}`,
          from: "other",
          sender: "爸爸",
          kind: "text",
          text: STATE.act >= 2 ? "怎么了？你妈刚跟我通完电话，还在高铁上没到站呢。" : "好，早点休息啊。",
        },
        1700
      );
    }

    renderQuickReplies();
  }

  // ==================== 快捷回复建议条（让体验顺滑零卡顿） ====================
  function renderQuickReplies() {
    const box = document.getElementById("quick-replies");
    if (!box) return;
    let chips = [];

    if (STATE.activeId === "mom") {
      if (STATE.act === 0) {
        chips = ["你现在上高铁了吗？", "排骨汤一会儿就热"];
      } else if (STATE.act === 1) {
        chips = ["不对，对门林姐说刚看见你提菜进我家门了", "你确定你还在高铁上？"];
      } else if (STATE.act === 2) {
        chips = ["卧室门锁好了，客厅监控看见什么了？", "文件传输助手刚才自己给我发语音了"];
      } else if (STATE.act >= 3 && STATE.recalledTriggered) {
        chips = ["你刚才撤回的那条是什么意思？", "定位怎么显示你在我卧室门外？", "我不开门，你到底是谁"];
      }
    } else if (STATE.activeId === "neighbor") {
      if (STATE.act === 1) {
        chips = ["林姐你看错了吧，我妈还在南京高铁上呢", "她什么时候进去的？"];
      } else if (STATE.act >= 4) {
        chips = ["我现在反锁在卧室里，客厅外有人敲门"];
      }
    } else if (STATE.activeId === "helper") {
      if (STATE.act >= 2) {
        chips = ["你是谁？", "文件传输助手怎么会显示正在输入？", "你现在在客厅吗"];
      }
    }

    box.innerHTML = chips
      .map((text) => `<button type="button" class="quick-chip">${escapeHtml(text)}</button>`)
      .join("");
  }

  // ==================== 界面渲染（左侧列表、头部、消息流） ====================
  function updateUnreadBadge() {
    const total = STATE.contacts.reduce((sum, c) => sum + (c.unread || 0), 0);
    const badge = document.getElementById("total-unread-badge");
    if (badge) {
      badge.textContent = total > 99 ? "99+" : String(total);
      badge.classList.toggle("hidden", total === 0);
    }
  }

  function renderChatList() {
    const listEl = document.getElementById("chat-list");
    if (!listEl) return;
    const q = STATE.searchQuery.trim().toLowerCase();

    const filtered = STATE.contacts.filter((c) => {
      if (!q) return true;
      return c.name.toLowerCase().includes(q) || getPreviewText(c).toLowerCase().includes(q);
    });

    listEl.innerHTML = filtered
      .map((c) => {
        const preview = getPreviewText(c);
        const isActive = c.id === STATE.activeId;
        return `
          <div class="chat-item ${isActive ? "active" : ""}" data-cid="${c.id}">
            <div class="avatar" style="background:${c.avatarBg}">
              ${escapeHtml(c.avatarText)}
              ${c.unread > 0 ? `<span class="unread-pill">${c.unread}</span>` : ""}
            </div>
            <div class="chat-item-body">
              <div class="chat-item-top">
                <span class="chat-item-name">${escapeHtml(c.name)}</span>
                <span class="chat-item-time">${escapeHtml(c.lastTime)}</span>
              </div>
              <div class="chat-item-preview ${c.typing ? "typing-preview" : ""}">${escapeHtml(preview)}</div>
            </div>
          </div>
        `;
      })
      .join("");
  }

  function updateHeader() {
    const c = getContact(STATE.activeId);
    if (!c) return;
    document.getElementById("active-chat-title").textContent = c.name;
    const sub = document.getElementById("active-chat-subtitle");
    if (c.typing) {
      sub.textContent = "对方正在输入...";
      sub.classList.add("is-typing");
    } else if (c.id === "helper" && STATE.act >= 2) {
      sub.textContent = STATE.secondDeviceState >= 1 ? "2 台设备同步查看中" : "双端实时同步";
      sub.classList.remove("is-typing");
    } else {
      sub.textContent = "";
      sub.classList.remove("is-typing");
    }
  }

  function renderMessages(scrollToBottom) {
    const c = getContact(STATE.activeId);
    const box = document.getElementById("messages-scroll");
    if (!c || !box) return;

    box.innerHTML = c.messages
      .map((m) => {
        if (m.kind === "time") {
          return `<div class="msg-time-pill">${escapeHtml(m.text)}</div>`;
        }
        if (m.kind === "sys") {
          return `<div class="msg-sys-pill">${escapeHtml(m.text)}</div>`;
        }

        const isMe = m.from === "me";
        const avText = isMe ? "我" : m.sender ? m.sender[0] : c.avatarText;
        const avBg = isMe ? "#4b7bec" : m.sender === "爸爸" ? "#4e7c9b" : m.sender === "表姐" ? "#c27c9d" : c.avatarBg;

        let innerHtml = "";
        if (m.kind === "text") {
          innerHtml = `<div class="bubble">${escapeHtml(m.text)}</div>`;
        } else if (m.kind === "voice") {
          const isPlaying = STATE.playingVoiceId === m.id;
          innerHtml = `
            <div class="bubble voice-bubble ${isPlaying ? "playing" : ""}" data-voice-id="${m.id}">
              <span class="voice-waves"><i></i><i></i><i></i></span>
              <span class="voice-dur">${m.duration}″</span>
            </div>
            <div class="voice-actions">
              <button type="button" class="btn-transcribe" data-trans-id="${m.id}">
                ${m.showTranscript ? "收起文字" : "转文字"}
              </button>
            </div>
            ${m.showTranscript ? `<div class="voice-transcript">${escapeHtml(m.transcript)}</div>` : ""}
          `;
        } else if (m.kind === "location") {
          const locSubtitle =
            STATE.locPhase === "train"
              ? "沪宁城际高铁 G7028 · 距您 186 km"
              : STATE.locPhase === "hallway"
                ? "您所在住宅客厅 · 卧室门外 2.4 m"
                : "您所在卧室门内侧 · 距您 1.2 m";
          innerHtml = `
            <div class="loc-card" data-open-loc="1">
              <div class="loc-card-top">
                <div class="loc-card-title">${escapeHtml(m.title)}</div>
                <div class="loc-card-sub">${escapeHtml(locSubtitle)}</div>
              </div>
              <div class="loc-card-mini">
                <canvas class="loc-mini-canvas"></canvas>
              </div>
              <div class="loc-card-foot">
                <span>点击放大查看实时移动轨迹</span>
                <span>更新中</span>
              </div>
            </div>
          `;
        } else if (m.kind === "device_card") {
          innerHtml = `
            <div class="device-card-msg">
              <div class="device-card-head">${escapeHtml(m.title)}</div>
              <div class="device-card-line">${escapeHtml(m.line1)}</div>
              <div class="device-card-line">${escapeHtml(m.line2)}</div>
              <div class="device-card-line">${escapeHtml(m.line3)}</div>
              <button type="button" class="device-card-btn" data-open-drawer="1">管理当前在线设备 &rsaquo;</button>
            </div>
          `;
        }

        return `
          <div class="msg-row ${isMe ? "from-me" : "from-other"}">
            <div class="avatar avatar-sm" style="background:${avBg}">${escapeHtml(avText)}</div>
            <div class="msg-col">
              ${m.sender ? `<div class="msg-sender-name">${escapeHtml(m.sender)}</div>` : ""}
              ${innerHtml}
            </div>
          </div>
        `;
      })
      .join("");

    // 渲染所有嵌入的实时位置迷你图
    refreshAllLocationCanvases();

    if (scrollToBottom) {
      box.scrollTop = box.scrollHeight;
    }
  }

  function selectChat(contactId) {
    const prevId = STATE.activeId;
    STATE.activeId = contactId;
    const c = getContact(contactId);
    if (c) c.unread = 0;

    // 离开文件传输助手窗口时可静默改写旧备忘
    if (prevId === "helper" && STATE.act >= 2) {
      mutateHelperHistoryIfHidden();
    }

    // 移动端切到正文
    document.getElementById("sidebar").classList.add("mobile-hidden");

    renderChatList();
    updateHeader();
    renderMessages(true);
    renderQuickReplies();
    updateUnreadBadge();

    // 切进「妈妈」窗口且已到 Act 3 时，现场触发当面撤回高潮！
    if (contactId === "mom" && STATE.act >= 3 && !STATE.recalledTriggered) {
      later(() => maybeTriggerRecallBeat(), 1100);
    }
    // 切进「对门林姐」看完她的消息后，稍等几秒自动推进 Act 2
    if (contactId === "neighbor" && STATE.act === 1) {
      later(() => triggerAct2(), 6500);
    }
  }

  // ==================== 事件绑定 ====================
  function bindEvents() {
    // 左侧会话列表点击
    document.getElementById("chat-list").addEventListener("click", (e) => {
      const item = e.target.closest(".chat-item");
      if (item) selectChat(item.getAttribute("data-cid"));
    });

    // 移动端返回列表 & 左侧聊天图标点击展开列表
    document.getElementById("mobile-back-btn").addEventListener("click", () => {
      document.getElementById("sidebar").classList.remove("mobile-hidden");
    });
    document.getElementById("rail-chats-btn").addEventListener("click", () => {
      document.getElementById("sidebar").classList.remove("mobile-hidden");
    });

    // 搜索框
    document.getElementById("chat-search-input").addEventListener("input", (e) => {
      STATE.searchQuery = e.target.value;
      renderChatList();
    });

    // 消息区交互（语音条播放、转文字、打开位置弹窗、打开设备抽屉）
    document.getElementById("messages-scroll").addEventListener("click", (e) => {
      const voiceEl = e.target.closest("[data-voice-id]");
      if (voiceEl) {
        const vid = voiceEl.getAttribute("data-voice-id");
        const c = getContact(STATE.activeId);
        const m = c && c.messages.find((item) => item.id === vid);
        if (!m) return;
        STATE.playingVoiceId = vid;
        renderMessages(false);
        synth.playVoiceMessage(m.preset, m.duration, () => {
          STATE.playingVoiceId = null;
          renderMessages(false);
        });
        return;
      }

      const transBtn = e.target.closest("[data-trans-id]");
      if (transBtn) {
        const vid = transBtn.getAttribute("data-trans-id");
        const c = getContact(STATE.activeId);
        const m = c && c.messages.find((item) => item.id === vid);
        if (m) {
          m.showTranscript = !m.showTranscript;
          renderMessages(false);
        }
        return;
      }

      if (e.target.closest("[data-open-loc]")) {
        STATE.locModalOpen = true;
        document.getElementById("loc-modal").classList.remove("hidden");
        refreshAllLocationCanvases();
        return;
      }

      if (e.target.closest("[data-open-drawer]")) {
        toggleDrawer(true);
      }
    });

    // 快捷回复点击
    document.getElementById("quick-replies").addEventListener("click", (e) => {
      const chip = e.target.closest(".quick-chip");
      if (chip) handleUserSend(chip.textContent);
    });

    // 文本发送表单 + Enter 发送
    const inputEl = document.getElementById("composer-input");
    document.getElementById("composer-form").addEventListener("submit", (e) => {
      e.preventDefault();
      handleUserSend(inputEl.value);
      inputEl.value = "";
    });

    inputEl.addEventListener("keydown", (e) => {
      if (e.key === "Enter" && !e.shiftKey) {
        e.preventDefault();
        handleUserSend(inputEl.value);
        inputEl.value = "";
      }
    });

    // 核心细节：你在「文件传输助手」打字，它同步显示“对方正在输入...”，你停它停！
    inputEl.addEventListener("input", () => {
      if (STATE.activeId === "helper" && STATE.helperMirrorActive) {
        const hasVal = inputEl.value.trim().length > 0;
        setTyping("helper", hasVal);
        if (STATE.typingTimer) clearTimeout(STATE.typingTimer);
        if (hasVal) {
          STATE.typingTimer = setTimeout(() => setTyping("helper", false), 1400);
        }
      }
    });

    // 设备抽屉开关
    function toggleDrawer(force) {
      STATE.drawerOpen = force !== undefined ? force : !STATE.drawerOpen;
      document.getElementById("info-drawer").classList.toggle("hidden", !STATE.drawerOpen);
      if (STATE.drawerOpen) renderDeviceDrawer();
    }
    document.getElementById("toggle-drawer-btn").addEventListener("click", () => toggleDrawer());
    document.getElementById("rail-devices-btn").addEventListener("click", () => toggleDrawer());
    document.getElementById("sync-strip").addEventListener("click", () => toggleDrawer(true));
    document.getElementById("drawer-close-btn").addEventListener("click", () => toggleDrawer(false));

    // 位置弹窗关闭
    document.getElementById("loc-close-btn").addEventListener("click", () => {
      STATE.locModalOpen = false;
      document.getElementById("loc-modal").classList.add("hidden");
    });
    document.getElementById("loc-modal").addEventListener("click", (e) => {
      if (e.target.id === "loc-modal") {
        STATE.locModalOpen = false;
        document.getElementById("loc-modal").classList.add("hidden");
      }
    });

    // 静音开关
    document.getElementById("sound-toggle-btn").addEventListener("click", () => {
      const m = synth.toggleMute();
      document.getElementById("sound-icon").textContent = m ? "🔇" : "🔊";
    });

    // 重置体验
    document.getElementById("reset-chat-btn").addEventListener("click", () => {
      try {
        localStorage.removeItem(STORAGE_KEY);
      } catch (_) {}
      location.reload();
    });

    // 切出标签页再回来时，标题微微一闪提示有新同步消息
    document.addEventListener("visibilitychange", () => {
      if (document.hidden) {
        if (STATE.act >= 2) {
          document.title = "[文件传输助手] 对方正在输入...";
        }
      } else {
        setTimeout(() => {
          document.title = "微讯网页版 · 消息同步";
        }, 1200);
      }
    });

    window.addEventListener("resize", refreshAllLocationCanvases);
  }

  // ==================== 启动初始化 ====================
  function init() {
    const clockEl = document.getElementById("chat-clock");
    const updateClock = () => {
      if (clockEl) clockEl.textContent = nowHM();
    };
    updateClock();
    setInterval(updateClock, 10000);

    // 若为回访用户，在文件传输助手里悄悄留一条极克制的同步灰条
    if (STATE.visits >= 2) {
      getContact("helper").messages.push({
        id: "h-return-sys",
        kind: "sys",
        text: `第 ${STATE.visits} 次同步恢复完成 · 同房间副端仍保持在线`,
      });
    }

    renderChatList();
    updateHeader();
    renderMessages(true);
    renderQuickReplies();
    renderDeviceDrawer();
    bindEvents();

    // 开场 6.5 秒后自然迎来妈妈的高铁消息（如果用户先发了消息则提前触发）
    later(() => triggerAct1(), 6500);
  }

  init();
})();
