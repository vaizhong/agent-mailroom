const params = new URLSearchParams(location.search);
history.replaceState(null, "", location.pathname);
const state = params.get("state");
if (state && /^[a-f0-9]{64}$/.test(state)) {
  const channel = new BroadcastChannel("mailroom." + state);
  channel.postMessage({ state, code: params.get("code") });
  channel.close();
  window.close();
}
export {};
