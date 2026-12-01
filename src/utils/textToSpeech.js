// Modul Text-to-Speech Bahasa Indonesia berbasis Web Speech Synthesis API
// 100% Client-Side sesuai batasan arsitektur ARSIK & UU PDP No. 27/2022

const DEFAULT_COOLDOWN_MS = 10000;

class TextToSpeechService {
  constructor() {
    this.enabled = true;
    this.lastSpokenAt = new Map();
    this.preferredVoice = null;

    if (TextToSpeechService.isSupported()) {
      this.loadIndonesianVoice();
      if (typeof window.speechSynthesis.addEventListener === 'function') {
        window.speechSynthesis.addEventListener('voiceschanged', () => {
          this.loadIndonesianVoice();
        });
      } else {
        window.speechSynthesis.onvoiceschanged = () => {
          this.loadIndonesianVoice();
        };
      }
    }
  }

  static isSupported() {
    return (
      typeof window !== 'undefined' &&
      'speechSynthesis' in window &&
      typeof window.SpeechSynthesisUtterance !== 'undefined'
    );
  }

  loadIndonesianVoice() {
    if (!TextToSpeechService.isSupported()) return;
    const voices = window.speechSynthesis.getVoices() || [];
    this.preferredVoice =
      voices.find((v) => v.lang && v.lang.toLowerCase().startsWith('id')) || null;
  }

  setEnabled(value) {
    this.enabled = Boolean(value);
    if (!this.enabled) {
      this.stop();
    }
  }

  isEnabled() {
    return this.enabled;
  }

  stop() {
    if (TextToSpeechService.isSupported()) {
      window.speechSynthesis.cancel();
    }
  }

  resetCooldown(key) {
    if (key) {
      this.lastSpokenAt.delete(key);
    } else {
      this.lastSpokenAt.clear();
    }
  }

  /**
   * Nada peringatan lembut 2-ketuk via Web Audio API agar tidak mengagetkan pasien lansia.
   */
  playWarningTone() {
    try {
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      if (!AudioCtx) return;

      const ctx = new AudioCtx();
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();

      osc.type = 'sine';
      osc.frequency.setValueAtTime(520, ctx.currentTime);
      osc.frequency.setValueAtTime(420, ctx.currentTime + 0.16);

      gain.gain.setValueAtTime(0.001, ctx.currentTime);
      gain.gain.linearRampToValueAtTime(0.12, ctx.currentTime + 0.03);
      gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.36);

      osc.connect(gain);
      gain.connect(ctx.destination);

      osc.start(ctx.currentTime);
      osc.stop(ctx.currentTime + 0.38);
      osc.onended = () => {
        ctx.close().catch(() => {});
      };
    } catch {
      // Abaikan jika AudioContext belum mendapat izin gestur pengguna
    }
  }

  /**
   * Mengucapkan teks dengan proteksi cooldown per kunci identitas.
   * Mengembalikan true jika ucapan dijadwalkan, false jika dilewati (nonaktif/cooldown/sibuk).
   */
  speak(
    text,
    {
      key,
      cooldownMs = DEFAULT_COOLDOWN_MS,
      interrupt = false,
      isWarning = false,
      onEnd,
    } = {}
  ) {
    if (!this.enabled || !TextToSpeechService.isSupported() || !text) {
      return false;
    }

    const now = Date.now();
    if (key) {
      const lastTime = this.lastSpokenAt.get(key) || 0;
      if (now - lastTime < cooldownMs) {
        return false;
      }
    }

    if (interrupt) {
      window.speechSynthesis.cancel();
    } else if (window.speechSynthesis.speaking || window.speechSynthesis.pending) {
      return false;
    }

    if (key) {
      this.lastSpokenAt.set(key, now);
    }

    if (isWarning) {
      this.playWarningTone();
    }

    const utterance = new window.SpeechSynthesisUtterance(text);
    utterance.lang = 'id-ID';
    if (this.preferredVoice) {
      utterance.voice = this.preferredVoice;
    }
    // Tempo sedikit lebih tenang agar mudah ditangkap oleh pasien lansia
    utterance.rate = 0.9;
    utterance.pitch = 1.0;
    utterance.volume = 1.0;

    if (typeof onEnd === 'function') {
      let finished = false;
      let fallbackTimer = null;

      const handleFinish = () => {
        if (finished) return;
        finished = true;
        if (fallbackTimer) {
          clearTimeout(fallbackTimer);
          fallbackTimer = null;
        }
        onEnd();
      };

      utterance.onend = handleFinish;
      utterance.onerror = handleFinish;
      // Pengaman jika event onend tidak terpanggil di sebagian browser mobile
      fallbackTimer = setTimeout(handleFinish, 6500);
    }

    window.speechSynthesis.speak(utterance);
    return true;
  }
}

export const ttsService = new TextToSpeechService();
