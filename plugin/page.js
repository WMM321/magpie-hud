// 插件页运行在 sandbox 里且 connect-src 'none'，因此先跳到插件自己的本地服务：
// 桌面窗口没有 magpie.service，直接走 127.0.0.1；magpie web 由 Magpie 反代到页面同目录的
// _magpie/service/。必须放在外部文件里：magpie web 会把经典脚本内联并按哈希放行，
// 页面内联脚本会被 CSP 拦下。
(async () => {
let port = 3500;
  const theme = { value: null, lang: null, tokens: null, wall: false };
  const asked = (async () => {
    // magpie.ready resolves to the window theme: { dark, lang, tokens, wall }.
    const readyTheme = await magpie.ready;
    const current = readyTheme && typeof readyTheme === "object" ? readyTheme : (magpie.theme || {});
    const options = await magpie.options.get();
    const configured = Number(options && options.controlPort);
    if (Number.isInteger(configured) && configured > 0) port = configured;
    // 主题跟随 Magpie 本体：bridge 的短 token（bg/fg/...）映射为 --magpie-*。
    theme.value = current.dark === true ? "dark" : "light";
    if (typeof current.lang === "string" && /^[A-Za-z-]{2,10}$/.test(current.lang)) theme.lang = current.lang;
    theme.wall = current.wall === true;
    const mapped = {};
    if (current.tokens && typeof current.tokens === "object" && !Array.isArray(current.tokens)) {
      for (const [key, value] of Object.entries(current.tokens)) {
        if (/^[a-z0-9-]+$/.test(key) && typeof value === "string") mapped["--magpie-" + key] = value;
      }
    }
    if (Object.keys(mapped).length > 0) theme.tokens = mapped;
  })();
// hello 慢时也别卡在“正在连接”；端口只在桌面窗口有用，默认 3500 足够。
  await Promise.race([asked, new Promise((resolve) => setTimeout(resolve, 5000))]).catch(() => {});
  // 桌面窗口：wails://（老版本）或 Windows 的 http://wails.localhost；
  // 其余 http(s) 都是 magpie web，服务由 Magpie 反代到页面目录下。
  const desktop = location.protocol === "wails:" || location.hostname === "wails.localhost";
  const proxied = new URL("_magpie/service/", location.href).href;
  const target = new URL(magpie.service || (desktop ? "http://127.0.0.1:" + port + "/" : proxied));
  if (theme.value || theme.lang || theme.tokens || theme.wall) {
    const payload = { theme: theme.value, lang: theme.lang, tokens: theme.tokens, wall: theme.wall };
    const raw = JSON.stringify(payload);
    const encoded = btoa(String.fromCharCode(...new TextEncoder().encode(raw)))
      .replace(/\+/g, "-")
      .replace(/\//g, "_")
      .replace(/=+$/, "");
    target.searchParams.set("t", encoded);
  }
  location.replace(target.href);
})();
