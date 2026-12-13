// Loads the vendored HiGHS WebAssembly solver once and reuses it.
// Address is relative to THIS file, so it works from any folder the site is served from.
let instance = null;

export async function getHighs() {
  if (!instance) {
    const base = new URL("../../../vendor/highs/", import.meta.url);
    const { default: loader } = await import(new URL("highs.mjs", base).href);
    instance = await loader({ locateFile: (file) => new URL(file, base).href });
  }
  return instance;
}
