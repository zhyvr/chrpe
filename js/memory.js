// What this browser remembers for the next visit: what was picked, and the last language that was heard.
export function recall(key) {
  try { return localStorage.getItem(`chrpe.${key}`); } catch { return null; }
}
export function remember(key, value) {
  try { localStorage.setItem(`chrpe.${key}`, value); } catch { /* storage is off: nothing is remembered */ }
}
