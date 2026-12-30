import { io } from "socket.io-client";
import { writable } from "svelte/store";
import { API_BASE_URL } from "$lib/constants/constants";

const EVENTS = ["mail-new", "mail-changed", "mail-sent", "mail-failed", "mail-reminder"];
const REFUSED_RETRY_MS = 60000;

/** False while alerts cannot arrive, so screens can check for mail themselves. */
export const mailLiveConnected = writable(false);

const listeners = new Set();
let socket = null;
let retryTimer;

/** Calls `listener(event, data)` for every live mail event. Returns a function that stops it. */
export function onMailLive(listener) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function connectMailLive() {
  if (socket) return;
  const current = io(`${API_BASE_URL}/mail`, {
    auth: (send) => send({ token: localStorage.getItem("access_token") }),
    transports: ["websocket"],
    reconnectionDelay: 1000,
    reconnectionDelayMax: 15000,
  });
  socket = current;
  current.on("connect", () => mailLiveConnected.set(true));
  current.on("disconnect", (reason) => {
    mailLiveConnected.set(false);
    // The server refused this session. The token may be renewed later, so try again slowly.
    if (reason === "io server disconnect") {
      clearTimeout(retryTimer);
      retryTimer = setTimeout(() => current.connect(), REFUSED_RETRY_MS);
    }
  });
  for (const event of EVENTS) {
    current.on(event, (data) => listeners.forEach((listener) => listener(event, data || {})));
  }
}

export function disconnectMailLive() {
  clearTimeout(retryTimer);
  socket?.disconnect();
  socket = null;
  mailLiveConnected.set(false);
}
