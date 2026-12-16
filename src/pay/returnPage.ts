// GET /pay/return — where the bank sends the client after the payment page, paid or not (07-payments §10). Proves
// nothing and changes nothing: only the way back to Telegram.
import type { Context } from "hono";
import { botStartLink, type Env } from "../env";
import { escapeHtml, t, type Lang } from "../texts/i18n";

export function payReturnPage(c: Context<{ Bindings: Env }>): Response {
  const lang: Lang = c.req.query("l") === "en" ? "en" : "uk";
  const id = c.req.query("b") ?? "";
  // Stage 13 sets up the Main Mini App: then this becomes ?startapp=done_<id> (decision 77).
  const href = botStartLink(c.env, /^[A-Za-z0-9-]{1,61}$/.test(id) ? `bk_${id}` : undefined);
  const html = `<!doctype html>
<html lang="${lang}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex">
<title>${t(lang, "pay.return.title")}</title>
<style>
:root{color-scheme:light dark;--bg:#fbf6f3;--text:#2b2320;--muted:#6f625c;--cta:#2b2320;--on-cta:#fff}
@media(prefers-color-scheme:dark){:root{--bg:#1c1715;--text:#f5ece7;--muted:#b9aaa2;--cta:#f5ece7;--on-cta:#1c1715}}
body{margin:0;min-height:100vh;min-height:100dvh;display:flex;align-items:center;justify-content:center;background:var(--bg);color:var(--text);font:17px/1.45 system-ui,sans-serif}
main{max-width:22rem;padding:2rem 1.5rem;text-align:center}
h1{font-size:1.5rem;line-height:1.25;margin:0 0 .75rem}
p{margin:0 0 1.75rem;color:var(--muted)}
a{display:block;padding:1rem 1.5rem;border-radius:999px;background:var(--cta);color:var(--on-cta);font-weight:600;text-decoration:none}
</style>
</head>
<body><main>
<h1>${t(lang, "pay.return.title")}</h1>
<p>${t(lang, "pay.return.text")}</p>
<a href="${escapeHtml(href)}">${t(lang, "pay.return.button")}</a>
</main></body>
</html>`;
  return c.html(html, 200, {
    "Cache-Control": "no-store",
    "Referrer-Policy": "no-referrer",
    "Content-Security-Policy": "default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'",
  });
}
