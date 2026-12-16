import { build, defineConfig, type Plugin } from "vite";
import { fileURLToPath } from "node:url";

const here = (p: string) => fileURLToPath(new URL(p, import.meta.url));

const NAME = "mametech SPCT-1000";

/** manifest.json をビルドごとに生成する（開発ビルドは名前で見分けられるようにする） */
function manifest(dev: boolean): Plugin {
  return {
    name: "spct-manifest",
    generateBundle() {
      const m = {
        manifest_version: 3,
        name: dev ? `${NAME} (dev)` : NAME,
        short_name: "SPCT-1000",
        version: process.env.npm_package_version ?? "0.1.0",
        // 説明とボタンの説明は Chrome の言語に合わせる（public/_locales/*/messages.json。対応していない言語は英語）
        default_locale: "en",
        description: "__MSG_extDescription__",
        minimum_chrome_version: "116",
        // scripting: アイコンを押したタブにだけ、曲の情報を読むスクリプトを入れるため（activeTab の範囲でだけ動く）
        permissions: ["tabCapture", "activeTab", "declarativeContent", "scripting"],
        // 再生中の曲の情報（Media Session）を読む content script と、操作の処理を受け取るページ側のスクリプト。
        // どちらも open.spotify.com だけに入れる
        content_scripts: [
          {
            matches: dev ? ["https://open.spotify.com/*", "http://localhost/*"] : ["https://open.spotify.com/*"],
            js: ["mediactl-main.js"],
            run_at: "document_start",
            world: "MAIN",
          },
          {
            matches: dev ? ["https://open.spotify.com/*", "http://localhost/*"] : ["https://open.spotify.com/*"],
            js: ["nowplaying-content.js"],
            run_at: "document_idle",
          },
        ],
        background: { service_worker: "background.js", type: "module" },
        // カセットテープのアイコン（元の絵は src/icons/*.svg。16 と 32 は小さい表示用に描き分けている）
        icons: { "16": "icons/icon16.png", "32": "icons/icon32.png", "48": "icons/icon48.png", "128": "icons/icon128.png" },
        action: {
          default_title: "__MSG_actionTitle__",
          default_icon: { "16": "icons/icon16.png", "32": "icons/icon32.png" },
        },
      };
      this.emitFile({ type: "asset", fileName: "manifest.json", source: JSON.stringify(m, null, 2) + "\n" });
    },
  };
}

/**
 * content script は ES モジュールとして読み込まれず、別のファイルを import できない。
 * 本体のビルドが終わった後に、1 本ずつ依存を埋め込んだ単独のファイル（IIFE）としてビルドする。
 */
const CONTENT_SCRIPTS = {
  "nowplaying-content": "./src/nowplaying-content.ts",
  "mediactl-main": "./src/mediactl-main.ts",
} as const;

function contentScripts(dev: boolean, outDir: string): Plugin {
  return {
    name: "spct-content-scripts",
    apply: "build",
    async closeBundle() {
      for (const [name, entry] of Object.entries(CONTENT_SCRIPTS)) {
        await build({
          configFile: false,
          logLevel: "warn",
          define: { __DEV__: JSON.stringify(dev) },
          build: {
            outDir,
            emptyOutDir: false,
            target: "chrome116",
            minify: !dev,
            sourcemap: dev ? "inline" : false,
            lib: { entry: here(entry), formats: ["iife"], name: "spct", fileName: () => `${name}.js` },
          },
        });
      }
    },
  };
}

export default defineConfig(({ mode }) => {
  const dev = mode === "development";
  return {
    root: here("./src"),
    base: "./",
    publicDir: here("./public"),
    define: { __DEV__: JSON.stringify(dev) },
    build: {
      outDir: here(dev ? "./dist-dev" : "./dist"),
      emptyOutDir: true,
      target: "chrome116",
      modulePreload: false,
      sourcemap: dev,
      minify: !dev,
      rollupOptions: {
        input: {
          meter: here("./src/meter.html"),
          background: here("./src/background.ts"),
          "peak-worklet": here("./src/peak-worklet.ts"),
          "azimuth-worklet": here("./src/tape/azimuth-worklet.ts"),
          "dropout-worklet": here("./src/tape/dropout-worklet.ts"),
          "dolby-worklet": here("./src/tape/dolby-worklet.ts"),
        },
        output: {
          entryFileNames: "[name].js",
          chunkFileNames: "chunks/[name].js",
          assetFileNames: "assets/[name][extname]",
        },
      },
    },
    plugins: [manifest(dev), contentScripts(dev, here(dev ? "./dist-dev" : "./dist"))],
  };
});
