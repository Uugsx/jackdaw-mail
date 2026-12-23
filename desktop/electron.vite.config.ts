import { defineConfig, externalizeDepsPlugin } from 'electron-vite';
import { nodePolyfills } from "vite-plugin-node-polyfills";
import { svelte } from '@sveltejs/vite-plugin-svelte';
import { sentryVitePlugin } from "@sentry/vite-plugin";
import replace from '@rollup/plugin-replace';
import conditionalCompile from "vite-plugin-conditional-compile";
import { production, webMail, includeProprietary } from '../app/logic/build';
import { defaultClientConditions } from 'vite';

export default defineConfig({
  main: {
    define: {
      // Сборка выпуска в CI: без профиля автопроверок и ключей отладки (backend/testProfile.ts)
      __JACKDAW_RELEASE_BUILD__: JSON.stringify(process.env.GITHUB_ACTIONS == "true"),
    },
    plugins: [
      externalizeDepsPlugin({ exclude: ["@radically-straightforward/sqlite"] }),
      replace({
        __dirname: 'import.meta.dirname',
      }),
    ],
  },
  preload: {
    plugins: [
      externalizeDepsPlugin(),
    ],
  },
  renderer: {
    build: {
      sourcemap: production,
    },
    plugins: [
      conditionalCompile({
        // <https://github.com/LZS911/vite-plugin-conditional-compile/blob/master/README.md>
        env: {
          // For conditional `// #if [FOO]` statements in the code
          WEBMAIL: webMail && includeProprietary ? webMail : undefined,
          PROPRIETARY: includeProprietary ? true : undefined,
          PRODUCTION: production ? true : undefined,
          DEV: !production ? true : undefined,
        },
      }),
      nodePolyfills({include: ['buffer'], globals: {global: false, process: false}}),
      svelte(),
      sentryVitePlugin({
        org: "bugsink-has-no-orgs",
        project: "jackdaw",
        authToken: process.env.SENTRY_AUTH_TOKEN,
        // Приёмника отчётов сейчас нет, карты кода отправлять некуда. @see `kErrorReportDSN`
        disable: true,
      }),
    ],
    resolve: {
      // Explicitly set the resolve conditions for Vite 7+
      conditions: [...defaultClientConditions],
    },
    publicDir: '../../../app/public',
  }
})
