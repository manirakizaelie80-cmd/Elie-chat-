export type LowDataModePref = 'auto' | 'on' | 'off';

const LOW_DATA_PREF_KEY = 'elie_low_data_mode_v1';
export const LOW_DATA_CHANGED_EVENT = 'elie-low-data-changed';
export const LOW_INTERNET_THRESHOLD_MBPS = 5;

export function getLowDataModePreference(): LowDataModePref {
  if (typeof window === 'undefined') return 'auto';
  try {
    const val = localStorage.getItem(LOW_DATA_PREF_KEY);
    if (val === 'on' || val === 'off' || val === 'auto') {
      return val;
    }
  } catch {
    // ignore storage restriction
  }
  return 'auto';
}

export function setLowDataModePreference(pref: LowDataModePref): void {
  if (typeof window === 'undefined') return;
  try {
    localStorage.setItem(LOW_DATA_PREF_KEY, pref);
    window.dispatchEvent(new CustomEvent(LOW_DATA_CHANGED_EVENT, { detail: { pref } }));
  } catch {
    // ignore storage restriction
  }
}

export function isLowBandwidthConnection(): boolean {
  const pref = getLowDataModePreference();
  if (pref === 'on') return true;
  if (pref === 'off') return false;

  if (typeof navigator === 'undefined') return false;
  const conn =
    (navigator as any).connection ||
    (navigator as any).mozConnection ||
    (navigator as any).webkitConnection;
  if (!conn) return false;
  if (conn.saveData) return true;
  if (
    conn.effectiveType === 'slow-2g' ||
    conn.effectiveType === '2g' ||
    conn.effectiveType === '3g'
  ) {
    return true;
  }
  if (typeof conn.downlink === 'number' && conn.downlink > 0 && conn.downlink <= LOW_INTERNET_THRESHOLD_MBPS) {
    return true;
  }
  return false;
}

export function getNetworkSummary(): {
  isLowData: boolean;
  pref: LowDataModePref;
  downlinkMbps: number | null;
  effectiveType: string | null;
} {
  const pref = getLowDataModePreference();
  let downlinkMbps: number | null = null;
  let effectiveType: string | null = null;

  if (typeof navigator !== 'undefined') {
    const conn =
      (navigator as any).connection ||
      (navigator as any).mozConnection ||
      (navigator as any).webkitConnection;
    if (conn) {
      if (typeof conn.downlink === 'number' && conn.downlink > 0) {
        downlinkMbps = Math.round(conn.downlink * 10) / 10;
      }
      if (typeof conn.effectiveType === 'string') {
        effectiveType = conn.effectiveType;
      }
    }
  }

  return {
    isLowData: isLowBandwidthConnection(),
    pref,
    downlinkMbps,
    effectiveType,
  };
}
