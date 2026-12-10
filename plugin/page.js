// 插件页运行在 sandbox 里且 connect-src 'none'，因此先跳到插件自己的本地服务：
// 桌面窗口没有 magpie.service，直接走 127.0.0.1；magpie web 由 Magpie 反代到页面同目录的
// _magpie/service/。必须放在外部文件里：magpie web 会把经典脚本内联并按哈希放行，
// 页面内联脚本会被 CSP 拦下。
(async () => {
  let port = 3477;
  const asked = (async () => {
    await magpie.ready;
    const options = await magpie.options.get();
    const configured = Number(options && options.controlPort);
    if (Number.isInteger(configured) && configured > 0) port = configured;
  })();
  // hello 慢时也别卡在“正在连接”；端口只在桌面窗口有用，默认 3477 足够。
  await Promise.race([asked, new Promise((resolve) => setTimeout(resolve, 5000))]).catch(() => {});
  // 桌面窗口：wails://（老版本）或 Windows 的 http://wails.localhost；
  // 其余 http(s) 都是 magpie web，服务由 Magpie 反代到页面目录下。
  const desktop = location.protocol === "wails:" || location.hostname === "wails.localhost";
  const proxied = new URL("_magpie/service/", location.href).href;
  location.replace(magpie.service || (desktop ? "http://127.0.0.1:" + port + "/" : proxied));
})();
