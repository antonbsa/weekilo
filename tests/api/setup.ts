// What wrangler.toml sets on the Worker: without it the OAuth library turns metadata documents off and says so on every request.
Object.assign(globalThis, {
  Cloudflare: { compatibilityFlags: { global_fetch_strictly_public: true } },
})
