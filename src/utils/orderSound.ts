let sharedAudioCtx: AudioContext | null = null;
let unlockBound = false;

function getAudioContext(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  const AudioCtx =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!AudioCtx) return null;
  if (!sharedAudioCtx || sharedAudioCtx.state === 'closed') {
    sharedAudioCtx = new AudioCtx();
  }
  return sharedAudioCtx;
}

export function initOrderSoundUnlock(): void {
  if (typeof window === 'undefined' || unlockBound) return;
  unlockBound = true;
  const unlock = () => {
    try {
      const ctx = getAudioContext();
      if (ctx && ctx.state === 'suspended') {
        void ctx.resume();
      }
    } catch {
      // Ignore unlock failures
    }
  };
  window.addEventListener('pointerdown', unlock, { passive: true });
  window.addEventListener('keydown', unlock, { passive: true });
  window.addEventListener('touchstart', unlock, { passive: true });
}

export function playNewOrderChime(doubleRing = true): void {
  try {
    const ctx = getAudioContext();
    if (!ctx) return;
    if (ctx.state === 'suspended') {
      void ctx.resume();
    }

    const playBurst = (offsetSec: number) => {
      const now = ctx.currentTime + offsetSec;
      const notes = [880, 1174.66, 1567.98];
      notes.forEach((freq, idx) => {
        const startAt = now + idx * 0.095;
        const osc = ctx.createOscillator();
        const overtone = ctx.createOscillator();
        const gain = ctx.createGain();

        osc.type = 'triangle';
        osc.frequency.setValueAtTime(freq, startAt);

        overtone.type = 'sine';
        overtone.frequency.setValueAtTime(freq * 2, startAt);

        gain.gain.setValueAtTime(0.001, startAt);
        gain.gain.exponentialRampToValueAtTime(0.28, startAt + 0.018);
        gain.gain.exponentialRampToValueAtTime(0.0001, startAt + 0.36);

        const overtoneGain = ctx.createGain();
        overtoneGain.gain.setValueAtTime(0.08, startAt);
        overtoneGain.gain.exponentialRampToValueAtTime(0.0001, startAt + 0.22);

        osc.connect(gain);
        overtone.connect(overtoneGain);
        overtoneGain.connect(gain);
        gain.connect(ctx.destination);

        osc.start(startAt);
        overtone.start(startAt);
        osc.stop(startAt + 0.38);
        overtone.stop(startAt + 0.25);
      });
    };

    playBurst(0);
    if (doubleRing) {
      playBurst(0.42);
    }
  } catch {
    // Ignore Web Audio blocks when browser has no user gesture yet
  }
}

export function triggerDesktopOrderNotification(
  orderNumber: string,
  sourceLabel: string,
  customerName: string,
  totalAmount: number
): void {
  if (typeof window === 'undefined' || !('Notification' in window)) return;
  if (Notification.permission === 'granted') {
    try {
      new Notification(`New ${sourceLabel} Order · ${orderNumber}`, {
        body: `${customerName} — Rs. ${Math.round(totalAmount).toLocaleString()}`,
        tag: `agha-order-${orderNumber}`,
      });
    } catch {
      // Ignore notification errors inside sandboxed iframes
    }
  }
}
