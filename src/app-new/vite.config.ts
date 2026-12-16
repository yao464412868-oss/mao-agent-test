import { defineConfig } from "vite";
import uni from "@dcloudio/vite-plugin-uni";

// Android 10 及更早的系统自带 WebView 74，不支持可选链 `?.` 和空值合并 `??`。
// 17 台设备实测：Nexus 5X（Android 10 / WebView 74）打开直接白屏，
// Logcat 报 `Uncaught SyntaxError: Unexpected token ?`，整个 bundle 解析失败。
// 这批用户至今仍占相当比例，上架前必须兼容。
//
// 把构建目标降到 es2015：esbuild 会把 ?. / ?? 展开成等价的 ES5 写法。
// 代价只是包体略大，性能几乎无差（语法降级，不是全量 polyfill）。
export default defineConfig({
  plugins: [uni()],
  build: {
    target: "es2015",
    cssTarget: "chrome61",
  },
});
