let openWindow = null;

/** Called by MailComposeHost in the admin layout. Returns a function that removes it. */
export function registerMailCompose(open) {
  openWindow = open;
  return () => {
    if (openWindow === open) openWindow = null;
  };
}

/** Opens the compose window on top of the current page. See MailCompose `open` for the fields. */
export async function openMailCompose(prefill = {}) {
  await openWindow?.(prefill);
}
