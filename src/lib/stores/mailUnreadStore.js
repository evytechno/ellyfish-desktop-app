import { writable } from "svelte/store";
import { mailFetch } from "$lib/utils/mailApi";

export const mailUnreadCount = writable(0);

let lastUnread = 0;
let primed = false;

export async function loadMailUnread({ notify = false } = {}) {
  try {
    const data = await mailFetch("/unread");
    const unread = Number(data?.unread) || 0;
    mailUnreadCount.set(unread);
    if (notify && primed && unread > lastUnread && typeof window !== "undefined") {
      window.dispatchEvent(
        new CustomEvent("mail-unread-increased", {
          detail: { unread, previous: lastUnread },
        }),
      );
    }
    lastUnread = unread;
    primed = true;
    return unread;
  } catch {
    mailUnreadCount.set(0);
    return 0;
  }
}
