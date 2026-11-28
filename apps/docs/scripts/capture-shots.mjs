/* global process, Buffer, console, document, Image, NodeFilter, localStorage */
/**
 * 功能帮助页的真实界面截图：登录线上研协，逐个打开页面截图，转成 webp 写到
 * apps/docs/public/shots/，尺寸写到 apps/docs/src/shots.json（正文图片的 width / height 用它）。
 *
 * 重新截一遍（在服务器上跑，别在笔记本上跑）：
 *
 *   docker run --rm --network host --cpus=2 --memory=2g -v <仓库>:/w \
 *     -e SHOTS_EMAIL=… -e SHOTS_PASSWORD=… \
 *     -e PLAYWRIGHT_CORE=/app/node_modules/playwright-core/index.mjs \
 *     --entrypoint node srh-app:latest /w/apps/docs/scripts/capture-shots.mjs [名字…]
 *
 * srh-app 镜像里自带 chromium（/usr/bin/chromium）、playwright-core 和中文字体。
 * 不传名字就全截；传名字只截这几张。中文界面存 name.webp，英文界面存 name.en.webp。
 * 用的是测试课题「测速课题」的现成数据，只浏览、打开菜单和对话框，不发消息、不改数据。
 * 页面上的邮箱、令牌一类字样会先打码再截。
 */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
const REPO = join(HERE, '../../..');
const OUT = join(HERE, '../public/shots');
const MANIFEST = join(HERE, '../src/shots.json');
const APP = process.env.SHOTS_APP ?? 'https://co.thinkloft.io/app';
const PROJECT = process.env.SHOTS_PROJECT ?? 'prj_01M606GMNSQRW0Z259S0M0NFP9';
const EMAIL = process.env.SHOTS_EMAIL;
const PASSWORD = process.env.SHOTS_PASSWORD;
const CHROMIUM = process.env.CHROMIUM ?? '/usr/bin/chromium';
/** 桌面图缩到这个宽度：正文栏约 720px，留 2 倍清晰度 */
const MAX_W = 1600;
const MAX_BYTES = 200 * 1024;

if (!EMAIL || !PASSWORD) {
  console.error('需要 SHOTS_EMAIL 和 SHOTS_PASSWORD');
  process.exit(1);
}

/** 中文界面文字 → 英文界面文字（用应用自己的翻译表） */
const EN = JSON.parse(readFileSync(join(REPO, 'apps/web/src/i18n/en/web.json'), 'utf8'));
const tx = (zh, lang) => (lang === 'en' ? (EN[zh] ?? zh) : zh);

const DESKTOP = { width: 1440, height: 900 };
const MOBILE = { width: 390, height: 844, mobile: true };
const P = `/p/${PROJECT}`;

/**
 * 每张图：name、path、可选 viewport、steps（依次执行）、clip（裁剪区域，CSS 像素）。
 * step：{ click: '中文按钮名' } 按 aria-label / 按钮 / 页签名点；{ css } 按选择器点；
 * { key } 按键；{ type: [选择器, 文字] } 只输入不发送；{ wait } 毫秒；{ reveal: 选择器 } 滚到可见。
 */
export const SHOTS = [
  { name: 'hub', path: P },
  {
    name: 'hub-composer',
    path: P,
    steps: [{ css: 'main textarea' }],
    clip: { x: 400, y: 640, width: 1040, height: 260 },
  },
  {
    name: 'slash-menu',
    path: P,
    steps: [{ type: ['main textarea', '/'] }, { wait: 800 }],
    clip: { x: 400, y: 160, width: 1040, height: 740 },
  },
  {
    name: 'model-picker',
    path: P,
    steps: [
      { css: 'main [aria-label^="模型与推理强度"], main [aria-label^="Model"]' },
      { wait: 600 },
    ],
    clip: { x: 0, y: 60, width: 1040, height: 840 },
  },
  { name: 'command-palette', path: P, steps: [{ key: 'Control+k' }, { wait: 800 }] },
  { name: 'discussion', path: P, steps: [{ click: '团队讨论' }, { wait: 1000 }] },
  {
    name: 'side-panel',
    path: `${P}/threads/thr_01M6BTZFVVQ8Y25QMEX4ZB3PWX`,
    steps: [{ click: '展开辅助面板' }, { wait: 1200 }],
  },
  {
    name: 'side-panel-todos',
    path: P,
    steps: [{ click: '展开辅助面板' }, { wait: 800 }, { tab: '待办' }, { wait: 1000 }],
  },
  { name: 'threads', path: `${P}/threads` },
  { name: 'thread', path: `${P}/threads/thr_01M6BTZFVVQ8Y25QMEX4ZB3PWX` },
  {
    name: 'thread-menu',
    path: `${P}/threads/thr_01M6BTZFVVQ8Y25QMEX4ZB3PWX`,
    steps: [{ click: '更多操作', first: true }, { wait: 600 }],
  },
  { name: 'workspace', path: `${P}/workspace` },
  { name: 'inbox', path: `${P}/inbox` },
  { name: 'docs', path: `${P}/docs` },
  { name: 'docs-new', path: `${P}/docs`, steps: [{ click: '新建' }, { wait: 600 }] },
  { name: 'rich-text', path: `${P}/docs/doc_01M67TGA9Q2X0M2H71P412PE5R` },
  {
    name: 'doc-ai',
    path: `${P}/docs/doc_01M67TGA9Q2X0M2H71P412PE5R`,
    steps: [{ css: 'button:has-text("AI")' }, { wait: 1000 }],
  },
  { name: 'sheet', path: `${P}/docs/doc_01M6C36EJJSX5YH3K6FSTY263V` },
  { name: 'latex', path: `${P}/docs/doc_01M6BV4Q3H2ZTM3ST76GRSAAJE`, wait: 6000 },
  { name: 'library', path: `${P}/library` },
  { name: 'notebook', path: `${P}/notebooks/nb_01M6JXNCNJCTZTBKBTRC6AW8Y0`, wait: 4000 },
  { name: 'research', path: `${P}/research` },
  {
    name: 'research-detail',
    path: `${P}/research`,
    steps: [{ css: 'main a[href*="/research/"]' }, { wait: 2500 }],
  },
  { name: 'reports', path: `${P}/reports` },
  {
    name: 'report-detail',
    path: `${P}/reports`,
    steps: [{ css: 'main a[href*="/reports/rpt_"]' }, { wait: 2500 }],
  },
  { name: 'settings-members', path: `${P}/settings?tab=members` },
  { name: 'settings-instructions', path: `${P}/settings?tab=instructions` },
  { name: 'settings-memory', path: `${P}/settings?tab=memory` },
  { name: 'settings-models', path: `${P}/settings?tab=models` },
  { name: 'settings-routines', path: `${P}/settings?tab=routines` },
  { name: 'settings-versioning', path: `${P}/settings?tab=versioning` },
  { name: 'settings-profile', path: `${P}/settings?tab=profile` },
  { name: 'settings-integrations', path: `${P}/settings?tab=integrations` },
  { name: 'settings-commands', path: `${P}/settings?tab=commands` },
  { name: 'usage', path: `${P}/usage` },
  { name: 'billing', path: '/billing' },
  { name: 'feedback', path: '/feedback' },
  { name: 'feedback-changelog', path: '/feedback', steps: [{ tab: '更新日志' }, { wait: 1200 }] },
  { name: 'press', path: '/press' },
  { name: 'm-hub', path: P, viewport: MOBILE },
  { name: 'm-nav', path: P, viewport: MOBILE, steps: [{ click: '打开导航' }, { wait: 800 }] },
  { name: 'm-threads', path: `${P}/threads`, viewport: MOBILE },
  { name: 'm-docs', path: `${P}/docs`, viewport: MOBILE },
];

async function clickByLabel(page, label, first) {
  const loc = page
    .locator(`[aria-label="${label}"]`)
    .or(page.getByRole('button', { name: label, exact: true }))
    .or(page.getByRole('menuitem', { name: label, exact: true }));
  await (first ? loc.first() : loc.first()).click({ timeout: 8000 });
}

/** 邮箱、令牌前缀（列表里的 srh_pat_xxxx…）打模糊；说明文字里的示例 srh_pat_… 不动 */
async function maskPrivate(page) {
  await page.evaluate(() => {
    const email = /[\w.+-]+@[\w-]+\.[\w.]+/u;
    const token = /\b(?:srh|sk)_/u;
    const blur = (el) => {
      el.style.filter = 'blur(5px)';
    };
    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    for (let n = walker.nextNode(); n; n = walker.nextNode()) {
      const text = n.textContent ?? '';
      const el = n.parentElement;
      if (!el) continue;
      if (email.test(text)) blur(el);
      // 令牌前缀被拆成好几个文字节点：往上找到整段不超过 40 字的那层一起糊掉
      if (
        token.test(text) &&
        !/Bearer|\.\.\.|…"/u.test(text) &&
        (el.textContent ?? '').length < 40
      ) {
        let box = el;
        while (box.parentElement && (box.parentElement.textContent ?? '').length < 40)
          box = box.parentElement;
        blur(box);
      }
    }
    for (const el of document.querySelectorAll('input')) {
      if (email.test(el.value)) blur(el);
    }
  });
}

async function shoot(ctx, shot, lang) {
  const vp = shot.viewport ?? DESKTOP;
  const page = await ctx.newPage();
  await page.setViewportSize({ width: vp.width, height: vp.height });
  await page
    .goto(`${APP}${shot.path}`, { waitUntil: 'networkidle', timeout: 45000 })
    .catch(() => {});
  await page.waitForTimeout(shot.wait ?? 1800);
  for (const s of shot.steps ?? []) {
    if (s.click) await clickByLabel(page, tx(s.click, lang), s.first);
    else if (s.tab)
      await page
        .getByRole('tab', { name: tx(s.tab, lang) })
        .first()
        .click({ timeout: 8000 });
    else if (s.css) await page.locator(s.css).first().click({ timeout: 8000 });
    else if (s.key) await page.keyboard.press(s.key);
    else if (s.type) {
      await page.locator(s.type[0]).first().click();
      await page.keyboard.type(s.type[1]);
    } else if (s.reveal)
      await page
        .locator(s.reveal)
        .first()
        .evaluate((el) => el.scrollIntoView({ block: 'center' }));
    else if (s.wait) await page.waitForTimeout(s.wait);
  }
  await page.waitForTimeout(500);
  await maskPrivate(page);
  const png = await page.screenshot({ clip: shot.clip, animations: 'disabled' });
  await page.close();
  return png;
}

/** 用浏览器自己的 canvas 缩放并编码 webp，省得装图片库 */
async function toWebp(page, png, maxW) {
  for (const q of [0.82, 0.74, 0.66, 0.58]) {
    const r = await page.evaluate(
      async ({ b64, maxW, q }) => {
        const img = new Image();
        img.src = `data:image/png;base64,${b64}`;
        await img.decode();
        const scale = Math.min(1, maxW / img.naturalWidth);
        const w = Math.round(img.naturalWidth * scale);
        const h = Math.round(img.naturalHeight * scale);
        const c = document.createElement('canvas');
        c.width = w;
        c.height = h;
        const g = c.getContext('2d');
        g.imageSmoothingQuality = 'high';
        g.drawImage(img, 0, 0, w, h);
        return { url: c.toDataURL('image/webp', q), w, h };
      },
      { b64: png.toString('base64'), maxW, q },
    );
    const buf = Buffer.from(r.url.split(',')[1], 'base64');
    if (buf.length <= MAX_BYTES || q === 0.58) return { buf, w: r.w, h: r.h };
  }
  throw new Error('unreachable');
}

const { chromium } = await import(process.env.PLAYWRIGHT_CORE ?? 'playwright-core');
const only = process.argv.slice(2);
const list = only.length ? SHOTS.filter((s) => only.includes(s.name)) : SHOTS;
mkdirSync(OUT, { recursive: true });
let manifest = {};
try {
  manifest = JSON.parse(readFileSync(MANIFEST, 'utf8'));
} catch {
  /* 第一次跑 */
}

const browser = await chromium.launch({ executablePath: CHROMIUM, args: ['--no-sandbox'] });
const encoder = await browser.newPage();
for (const lang of ['zh', 'en']) {
  for (const mobile of [false, true]) {
    const ctx = await browser.newContext({
      viewport: mobile ? MOBILE : DESKTOP,
      deviceScaleFactor: 2,
      isMobile: mobile,
      hasTouch: mobile,
      locale: lang === 'en' ? 'en-US' : 'zh-CN',
      timezoneId: 'Asia/Shanghai',
    });
    await ctx.addInitScript((l) => {
      localStorage.setItem('srh-lang', l);
      localStorage.setItem('srh-theme', 'light');
      localStorage.setItem('srh-onboarding:off', '1');
    }, lang);
    const res = await ctx.request.post(`${APP}/api/v1/auth/login`, {
      data: { email: EMAIL, password: PASSWORD },
    });
    if (!res.ok()) throw new Error(`登录失败 ${res.status()}`);
    for (const shot of list.filter((s) => Boolean(s.viewport?.mobile) === mobile)) {
      const file = lang === 'en' ? `${shot.name}.en.webp` : `${shot.name}.webp`;
      try {
        const png = await shoot(ctx, shot, lang);
        const { buf, w, h } = await toWebp(encoder, png, mobile ? 780 : MAX_W);
        writeFileSync(join(OUT, file), buf);
        manifest[file] = [w, h];
        console.log(`${file} ${w}x${h} ${Math.round(buf.length / 1024)}KB`);
      } catch (e) {
        console.error(`跳过 ${file}: ${e.message.split('\n')[0]}`);
      }
    }
    await ctx.close();
  }
}
await browser.close();
const sorted = Object.fromEntries(Object.entries(manifest).sort(([a], [b]) => a.localeCompare(b)));
writeFileSync(MANIFEST, `${JSON.stringify(sorted, null, 2)}\n`);
