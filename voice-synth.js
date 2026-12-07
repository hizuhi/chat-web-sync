/**
 * 微讯网页版 轻提示音与日常语音条环境音合成器（Web Audio API）
 * - 全部发声均需用户交互后触发，音量轻柔克制
 * - 语音条模拟真实手机麦克风室内环境录音质感（冰箱压缩机低噪、木地板轻步、两声轻叩木门、门锁轻响）
 */

window.VoiceSynth = (function () {
  "use strict";

  function createSynth() {
    let ctx = null;
    let muted = false;
    let activeStop = null;

    function ensureCtx() {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return null;
      if (!ctx) ctx = new AC();
      if (ctx.state === "suspended") ctx.resume().catch(() => {});
      return ctx;
    }

    function playNotifyPop() {
      if (muted) return;
      const c = ensureCtx();
      if (!c) return;
      const now = c.currentTime;
      const osc = c.createOscillator();
      const g = c.createGain();
      osc.type = "sine";
      osc.frequency.setValueAtTime(660, now);
      osc.frequency.exponentialRampToValueAtTime(880, now + 0.06);
      g.gain.setValueAtTime(0.0001, now);
      g.gain.linearRampToValueAtTime(0.032, now + 0.008);
      g.gain.exponentialRampToValueAtTime(0.0001, now + 0.11);
      osc.connect(g);
      g.connect(c.destination);
      osc.start(now);
      osc.stop(now + 0.12);
    }

    // 合成真实室内手机录音语音条（按 preset: 'helper_knock' | 'mom_latch' | 'neighbor_hall'）
    function playVoiceMessage(preset, durationSec, onEnd) {
      if (activeStop) {
        activeStop();
        activeStop = null;
      }

      const endTimer = setTimeout(() => {
        activeStop = null;
        if (onEnd) onEnd();
      }, durationSec * 1000);

      if (muted) {
        activeStop = () => clearTimeout(endTimer);
        return;
      }

      const c = ensureCtx();
      if (!c) {
        activeStop = () => clearTimeout(endTimer);
        return;
      }

      const now = c.currentTime;
      const master = c.createGain();
      master.gain.setValueAtTime(0.0001, now);
      master.gain.linearRampToValueAtTime(1.0, now + 0.12);
      master.gain.setValueAtTime(1.0, now + Math.max(0.2, durationSec - 0.2));
      master.gain.linearRampToValueAtTime(0.0001, now + durationSec);
      master.connect(c.destination);

      // 手机麦克风窄带通讯滤镜（300Hz–2800Hz，极度逼真的微信语音压缩感！）
      const phoneBp = c.createBiquadFilter();
      phoneBp.type = "bandpass";
      phoneBp.frequency.value = 1150;
      phoneBp.Q.value = 0.65;
      phoneBp.connect(master);

      // 室内底噪（冰箱/夜静房间空气声）
      const bufLen = Math.floor(c.sampleRate * durationSec);
      const buf = c.createBuffer(1, bufLen, c.sampleRate);
      const data = buf.getChannelData(0);
      let prev = 0;
      for (let i = 0; i < bufLen; i++) {
        const w = Math.random() * 2 - 1;
        prev = (prev + 0.05 * w) / 1.05;
        data[i] = prev * 0.45;
      }
      const noiseSrc = c.createBufferSource();
      noiseSrc.buffer = buf;
      const nGain = c.createGain();
      nGain.gain.value = 0.075;
      noiseSrc.connect(nGain);
      nGain.connect(phoneBp);
      noiseSrc.start(now);

      function addWoodKnock(atSec, pitch, amp) {
        const t = now + atSec;
        const osc = c.createOscillator();
        const g = c.createGain();
        osc.type = "triangle";
        osc.frequency.setValueAtTime(pitch, t);
        osc.frequency.exponentialRampToValueAtTime(pitch * 0.42, t + 0.055);
        g.gain.setValueAtTime(0.0001, t);
        g.gain.linearRampToValueAtTime(amp, t + 0.004);
        g.gain.exponentialRampToValueAtTime(0.0001, t + 0.075);
        osc.connect(g);
        g.connect(phoneBp);
        osc.start(t);
        osc.stop(t + 0.085);
      }

      function addSoftStep(atSec, amp) {
        const t = now + atSec;
        const osc = c.createOscillator();
        const g = c.createGain();
        osc.type = "sine";
        osc.frequency.setValueAtTime(140, t);
        osc.frequency.exponentialRampToValueAtTime(62, t + 0.11);
        g.gain.setValueAtTime(0.0001, t);
        g.gain.linearRampToValueAtTime(amp, t + 0.02);
        g.gain.exponentialRampToValueAtTime(0.0001, t + 0.14);
        osc.connect(g);
        g.connect(master);
        osc.start(t);
        osc.stop(t + 0.16);
      }

      function addBreath(atSec, dur, amp) {
        const t = now + atSec;
        const bSrc = c.createBufferSource();
        bSrc.buffer = buf;
        const bp = c.createBiquadFilter();
        bp.type = "bandpass";
        bp.frequency.value = 920;
        bp.Q.value = 2.4;
        const g = c.createGain();
        g.gain.setValueAtTime(0.0001, t);
        g.gain.linearRampToValueAtTime(amp, t + dur * 0.45);
        g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
        bSrc.connect(bp);
        bp.connect(g);
        g.connect(phoneBp);
        bSrc.start(t);
        bSrc.stop(t + dur + 0.05);
      }

      if (preset === "helper_knock") {
        // 拖鞋在客厅走两步 -> 停在门外 -> 极轻叩了两下木门 -> 轻吸气
        addSoftStep(0.9, 0.045);
        addSoftStep(1.85, 0.055);
        addWoodKnock(3.2, 240, 0.085);
        addWoodKnock(3.68, 225, 0.08);
        addBreath(4.45, 1.0, 0.055);
      } else if (preset === "mom_latch") {
        // 贴近听筒的安静呼吸 + 一声极其清晰的金属门把手轻压回弹声
        addBreath(0.7, 1.3, 0.06);
        addWoodKnock(2.55, 780, 0.055);
        addWoodKnock(2.82, 520, 0.042);
        addBreath(3.5, 1.1, 0.055);
      } else {
        // 楼道空旷轻步远去
        addSoftStep(0.7, 0.05);
        addSoftStep(1.5, 0.036);
        addSoftStep(2.3, 0.022);
      }

      activeStop = () => {
        clearTimeout(endTimer);
        try {
          master.gain.cancelScheduledValues(c.currentTime);
          master.gain.linearRampToValueAtTime(0.0001, c.currentTime + 0.08);
        } catch (_) {}
      };
    }

    return {
      toggleMute() {
        muted = !muted;
        if (muted && activeStop) {
          activeStop();
          activeStop = null;
        }
        return muted;
      },
      isMuted() {
        return muted;
      },
      playNotifyPop,
      playVoiceMessage,
    };
  }

  return { createSynth };
})();
