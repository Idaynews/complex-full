import type { KdsStationFilter } from './kdsGrouping';
import type { Order } from '../../types';

export const KDS_SOUND_STORAGE_KEY = 'restomax_kds_sound_v1';

let sharedAudioCtx: AudioContext | null = null;
let audioUnlockAttached = false;

function getAudioContext(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  const AudioCtx =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext?: typeof AudioContext })
      .webkitAudioContext;
  if (!AudioCtx) return null;
  if (!sharedAudioCtx || sharedAudioCtx.state === 'closed') {
    sharedAudioCtx = new AudioCtx();
  }
  return sharedAudioCtx;
}

export function loadKdsSoundEnabled(): boolean {
  try {
    const raw = localStorage.getItem(KDS_SOUND_STORAGE_KEY);
    return raw === null ? true : raw === 'true';
  } catch {
    return true;
  }
}

export function saveKdsSoundEnabled(enabled: boolean): void {
  try {
    localStorage.setItem(KDS_SOUND_STORAGE_KEY, String(enabled));
  } catch {
    // Ignore storage errors (private browsing / restricted quota)
  }
}

/**
 * Unlocks the shared Web Audio context on the first user gesture so that
 * subsequent real-time WebSocket order alerts are not blocked by autoplay policy.
 */
export function unlockKdsAudio(): void {
  try {
    const ctx = getAudioContext();
    if (!ctx) return;
    if (ctx.state === 'suspended') {
      void ctx.resume().catch(() => {
        // Browser still waiting for an explicit gesture
      });
    }
  } catch {
    // Ignore Web Audio restrictions
  }
}

/**
 * Registers one-time passive listeners to unlock the shared AudioContext
 * as soon as the operator taps or presses a key on the KDS screen.
 */
export function attachKdsAudioUnlockListeners(): () => void {
  if (typeof window === 'undefined' || audioUnlockAttached) {
    return () => {};
  }
  audioUnlockAttached = true;
  const onFirstGesture = () => {
    unlockKdsAudio();
    window.removeEventListener('pointerdown', onFirstGesture);
    window.removeEventListener('keydown', onFirstGesture);
    audioUnlockAttached = false;
  };
  window.addEventListener('pointerdown', onFirstGesture, { passive: true });
  window.addEventListener('keydown', onFirstGesture, { passive: true });
  return () => {
    window.removeEventListener('pointerdown', onFirstGesture);
    window.removeEventListener('keydown', onFirstGesture);
    audioUnlockAttached = false;
  };
}

/**
 * Plays a short, non-leaking Web Audio chime when a new order reaches the KDS.
 * Uses a single reusable AudioContext to avoid browser context exhaustion.
 */
export function playKdsNewOrderChime(station: KdsStationFilter = 'ALL'): boolean {
  try {
    const ctx = getAudioContext();
    if (!ctx) return false;
    if (ctx.state === 'suspended') {
      void ctx.resume().catch(() => {});
    }
    const notes = station === 'BAR' ? [1046.5, 1318.51] : [659.25, 880, 1174.66];
    const startBase = ctx.currentTime + 0.02;
    notes.forEach((freq, idx) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      const start = startBase + idx * 0.11;
      osc.type = station === 'BAR' ? 'triangle' : 'sine';
      osc.frequency.setValueAtTime(freq, start);
      gain.gain.setValueAtTime(0.001, start);
      gain.gain.linearRampToValueAtTime(0.14, start + 0.015);
      gain.gain.exponentialRampToValueAtTime(0.001, start + 0.3);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(start);
      osc.stop(start + 0.32);
    });
    return true;
  } catch {
    return false;
  }
}

/**
 * Returns true if any active order contains a brand-new PENDING item matching
 * the currently selected KDS station filter.
 */
export function hasNewPendingForStation(
  orders: ReadonlyArray<Pick<Order, 'items'>>,
  knownItemIds: ReadonlySet<string>,
  stationFilter: KdsStationFilter,
): boolean {
  return orders.some((order) =>
    order.items.some(
      (item) =>
        item.prepStatus === 'PENDING' &&
        !knownItemIds.has(item.id) &&
        (stationFilter === 'ALL' || !item.station || item.station === stationFilter),
    ),
  );
}
