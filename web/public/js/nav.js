// Thin indirection so views can navigate without importing app.js (avoids cycles).
export const go = (...a) => window.__go(...a);
export const refresh = () => window.__refresh();
export const back = () => window.__back();
