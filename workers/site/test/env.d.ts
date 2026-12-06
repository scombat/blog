// Types the main module exports used by the tests (`exports.default`).
declare namespace Cloudflare {
  interface GlobalProps {
    mainModule: typeof import("../src/index");
  }
}
