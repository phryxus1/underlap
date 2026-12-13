// localStorage that never throws (private browsing, full disk and blocked
// storage all raise errors). Values are stored as JSON under "underlap.<key>".
const PREFIX = "underlap.";

export function loadSetting(key, fallback = null) {
  try {
    const raw = localStorage.getItem(PREFIX + key);
    return raw === null ? fallback : JSON.parse(raw);
  } catch (e) {
    return fallback;
  }
}

export function saveSetting(key, value) {
  try {
    localStorage.setItem(PREFIX + key, JSON.stringify(value));
    return true;
  } catch (e) {
    return false;
  }
}
