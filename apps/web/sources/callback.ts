import { browserLanguage } from "../../i18n/language";

const params = new URLSearchParams(location.search);
history.replaceState(null, "", location.pathname);
const state = params.get("state");
if (state && /^[a-f0-9]{64}$/.test(state)) {
  const channel = new BroadcastChannel("mailroom." + state);
  channel.postMessage({ state, code: params.get("code") });
  channel.close();
  window.close();
}
const language = browserLanguage();
const [title, hint] = {
  en: [
    "Mailbox authorization",
    "Return to the console to check the connection. You can close this window.",
  ],
  "zh-CN": [
    "邮箱授权",
    "请返回发起授权的控制台，查看连接结果。可以关闭此窗口。",
  ],
  ja: [
    "メールの認証",
    "管理画面に戻り、接続結果を確認してください。この画面は閉じてかまいません。",
  ],
  es: [
    "Autorización del buzón",
    "Vuelve a la consola para comprobar la conexión. Puedes cerrar esta ventana.",
  ],
}[language];
document.documentElement.lang = language;
document.title = title + " · Agent Mailroom";
document.querySelector("h2")!.textContent = title;
document.querySelector("p")!.textContent = hint;
