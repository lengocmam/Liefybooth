import { Platform, Vibration } from 'react-native';

// Singleton Web AudioContext để tránh rò rỉ tài nguyên & vượt giới hạn 6 context trên trình duyệt
let sharedAudioCtx: AudioContext | null = null;

const getWebAudioContext = (): AudioContext | null => {
  if (Platform.OS !== 'web' || typeof window === 'undefined') return null;
  try {
    if (!sharedAudioCtx || sharedAudioCtx.state === 'closed') {
      const AudioContextClass = window.AudioContext || (window as any).webkitAudioContext;
      if (!AudioContextClass) return null;
      sharedAudioCtx = new AudioContextClass();
    }
    if (sharedAudioCtx.state === 'suspended') {
      sharedAudioCtx.resume().catch(() => {});
    }
    return sharedAudioCtx;
  } catch {
    return null;
  }
};

/**
 * Kích hoạt rung phản hồi xúc giác nhẹ (Haptic feedback)
 */
export const triggerHaptic = (duration = 18) => {
  try {
    if (Platform.OS !== 'web') {
      Vibration.vibrate(duration);
    }
  } catch {
    // Bỏ qua nếu thiết bị không hỗ trợ rung
  }
};

/**
 * Phát tiếng bíp đếm ngược nhẹ nhàng (khác với tiếng màn trập để người dùng nhận biết nhịp chụp)
 */
export const playCountdownBeep = (isFinalTick = false) => {
  triggerHaptic(isFinalTick ? 28 : 15);
  const ctx = getWebAudioContext();
  if (!ctx) return;

  try {
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    const now = ctx.currentTime;

    osc.type = 'sine';
    osc.frequency.setValueAtTime(isFinalTick ? 1046 : 740, now);

    gain.gain.setValueAtTime(0.18, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.065);

    osc.connect(gain);
    gain.connect(ctx.destination);

    osc.onended = () => {
      osc.disconnect();
      gain.disconnect();
    };

    osc.start(now);
    osc.stop(now + 0.07);
  } catch {
    // Bỏ qua nếu trình duyệt chặn autoplay
  }
};

/**
 * Phát âm thanh photobooth "tách" kèm rung phản hồi xúc giác
 */
export const playShutterSound = () => {
  triggerHaptic(18);
  const ctx = getWebAudioContext();
  if (!ctx) return;

  try {
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    const now = ctx.currentTime;

    // Tạo âm thanh tiếng tách cơ khí photobooth (shutter click)
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(820, now);
    osc.frequency.exponentialRampToValueAtTime(120, now + 0.075);

    gain.gain.setValueAtTime(0.32, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.08);

    osc.connect(gain);
    gain.connect(ctx.destination);

    osc.onended = () => {
      osc.disconnect();
      gain.disconnect();
    };

    osc.start(now);
    osc.stop(now + 0.085);
  } catch {
    // Bỏ qua nếu trình duyệt chặn autoplay
  }
};
