# Agent Mailroom 产品官网

独立静态站介绍统一收件箱、邮箱分派、自动化和发信审批。官网和管理控制台支持简体中文、英语、日语和西班牙语。官网不连接生产 API，也不需要管理员令牌。

版本链接和页脚版本号由 `package.json` 生成。V2.6 的本地体验入口运行 `node setup.mjs demo:trusted`。在发信审批中打开订单 4111，可对照新来信检查为什么旧稿不能直接发送。

[Contributing translations](#contributing-translations)

## 预览和构建

在项目根目录安装依赖后运行以下命令。

```sh
npm run site:dev
```

访问 [本地预览](http://127.0.0.1:8824/)。可以用环境变量 `PORT` 调整端口。运行期间，刷新浏览器会重新构建 TypeScript 和样式。变更模板、翻译或静态素材后运行一次 `npm run site:build`。

```sh
npm run site:build
```

成品在 `dist/site`，可直接用浏览器打开 `index.html`，也可作为独立静态站部署。分享指定语言时直接使用 `en.html`、`zh-CN.html`、`ja.html` 或 `es.html`。普通入口 `index.html` 优先使用本站保存的语言选择，其次使用浏览器语言，未匹配时显示英文。保留 `assets` 相对目录。邮箱控制台继续使用 `dist/web`，官网无需绑定 D1 或邮件路由。

## 部署到 Cloudflare Workers

官网使用仓库根目录的 `wrangler.site.jsonc`，只上传 `dist/site`。首次部署前核对账号及 Worker 名称。公开站点无需配置邮箱令牌、D1 或定时任务。

```sh
npm run site:build
npx wrangler deploy --config wrangler.site.jsonc
```

## 维护

- `index.html` 定义语义结构，`messages/` 按语言提供内容。构建时 `scripts/site-pages.mjs` 转义文本、检查缺失的翻译并生成各语言页面。`site.ts` 管理导航、截图与弹窗。
- `flight/` 计算纸飞机的三维顶点、机翼纸纹和画面投影。滚动、指针、试飞和暂停共用一条渲染循环。系统启用减少动态效果时，初始画面保持静止。
- `film.ts` 控制四幕共 24 秒的退货流程示例。页面内播放与弹窗播放共用同一个播放器。
- `connect.ts` 包含接入示例和命令复制。示例邮箱均为虚构地址。
- `styles/` 分别维护首屏、产品、演示和开发接入的样式。修改文案时注意桌面和手机的换行。
- 更新版本时检查页脚发布链接、文档版本、规则上限及 `assets/screens/<语言>/`。产品截图使用演示数据，分别保留桌面和手机版，避免包含真实邮件或令牌。

## 视觉素材

机翼、标识和轨迹由项目代码绘制。云海背景单独存放在 [sky.webp](../brand/sky.webp)。GitHub 图标来自 [Simple Icons](https://cdn.jsdelivr.net/npm/simple-icons@v14/icons/github.svg)，用于链接到公开仓库。

[Manrope](https://github.com/google/fonts/tree/main/ofl/manrope)、[Newsreader](https://github.com/google/fonts/tree/main/ofl/newsreader)、[Noto Serif SC](https://github.com/google/fonts/tree/main/ofl/notoserifsc) 和 [Noto Sans SC](https://github.com/google/fonts/tree/main/ofl/notosanssc) 使用 SIL Open Font License 1.1，授权文件在 `assets/fonts` 和 `../brand/fonts`。站点将所需字形打包为本地 WOFF2 子集。`song.woff2` 用于中文标题，`newsreader.woff2` 用于标题中的斜体 Agent，`han.woff2` 和 `manrope.woff2` 用于正文与导航。修改文案时，从上游字体补齐新增字形，保留原授权。

## Contributing translations

Run `npm ci` and `npm run site:dev` from the repository root. Open [the local site](http://127.0.0.1:8824/) or visit `/en.html`, `/zh-CN.html`, `/es.html` or `/ja.html` directly. Use `npm run site:build` after changing page copy, the template or assets. The output in `dist/site` is separate from the console in `dist/web`. Neither the local site nor its walkthrough needs access to mail.

- Put translated website copy in [messages](messages). The template escapes every text value. Keep commands and provider names intact.
- For console strings, start with [the English catalog](../web/i18n/en.ts). Each language implements the same typed messages. Use a function for a complete sentence when word order, counts or grammatical number vary. Translate display names, never data stored by the user.
- To add a language, register its code and native name in [the shared language list](../i18n/language.ts), add the console catalog to [the provider](../web/i18n/index.tsx), translate the [OAuth return page](../web/sources/callback.ts), and add the site copy. Include desktop and mobile PNGs for each gallery view in `assets/screens/<language>/`. Use only synthetic messages.
- Check the site with `npm run site:build`, run `npm run typecheck` and `node --test tests/i18n.test.mjs`. Confirm the language switch works with a keyboard and that long labels fit the narrowest supported layout.
