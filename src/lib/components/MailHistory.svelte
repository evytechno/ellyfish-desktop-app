<script>
  import { onDestroy } from "svelte";
  import Swal from "sweetalert2";
  import MailHtmlFrame from "$lib/components/MailHtmlFrame.svelte";
  import { openMailCompose } from "$lib/stores/mailCompose";
  import { onMailLive } from "$lib/stores/mailLive";
  import { canAccess, checkAuth } from "$lib/utils/auth";
  import {
    downloadBase64File,
    formatBytes,
    formatFullDate,
    mailErrorText,
    mailFetch,
    replyPrefill,
  } from "$lib/utils/mailApi";

  /** Time for the mail server to list a mail that was just sent. */
  const SENT_DELAY_MS = 4000;

  /** Mail route that returns the history, such as "/clients/12/history". */
  export let path;
  /** Order to link when writing from here. */
  export let orderId = null;
  /** Subject of a new mail. */
  export let subject = "";
  export let clientName = "";

  const currentUser = checkAuth();
  const canSend = canAccess("mail", "full", currentUser);
  let composing = false;
  let sentTimer;
  let history = null;
  let loading = false;
  let searching = false;
  let errorMessage = "";
  let searchError = "";
  let request = 0;
  let openRow = null;
  let message = null;
  let messageError = "";

  $: load(path);

  const stopLive = onMailLive((event) => {
    if (event !== "mail-sent") return;
    clearTimeout(sentTimer);
    sentTimer = setTimeout(refreshQuietly, SENT_DELAY_MS);
  });

  onDestroy(() => {
    stopLive();
    clearTimeout(sentTimer);
  });

  // The same mail can come from the database first and from the mailbox a moment later.
  const rowKey = (row) => row.saveKey;
  const isOwn = (row) => Number(row.mailboxUserId) === Number(currentUser?.id);

  /** Tells the server which page a saved mail is opened from, because that decides who may read it. */
  function savedPage() {
    const [, kind, id] = path.split("/");
    return `${kind === "orders" ? "orderId" : "clientId"}=${id}`;
  }

  function messagePath(row, suffix = "") {
    if (row.savedId) return `/saved/${row.savedId}${suffix}?${savedPage()}`;
    const accountQuery = row.mailboxAccountId ? `&accountId=${row.mailboxAccountId}` : "";
    if (isOwn(row) || currentUser?.role !== "master") {
      return `/messages/${row.uid}${suffix}?folder=${encodeURIComponent(row.folder)}${accountQuery}`;
    }
    return `/users/${row.mailboxUserId}/messages/${row.uid}${suffix}?folder=${encodeURIComponent(row.folder)}${accountQuery}`;
  }

  /** Shows saved mail at once, then adds what is only in the mailboxes. */
  async function load(from) {
    const id = ++request;
    loading = true;
    searching = false;
    errorMessage = "";
    searchError = "";
    history = null;
    openRow = null;
    message = null;
    try {
      const saved = await mailFetch(from);
      if (id !== request) return;
      history = saved;
    } catch (error) {
      if (id === request) errorMessage = mailErrorText(error, "Mail could not be loaded.");
      return;
    } finally {
      if (id === request) loading = false;
    }
    if (!history.hasMailbox || !history.addresses.length) return;
    searching = true;
    try {
      const live = await mailFetch(`${from}?live=1`);
      if (id === request) history = live;
    } catch (error) {
      if (id === request) searchError = mailErrorText(error);
    } finally {
      if (id === request) searching = false;
    }
  }

  /** Adds a mail that was just sent, keeping the open one open. */
  async function refreshQuietly() {
    if (loading || searching || !history?.addresses.length) return;
    const id = request;
    try {
      const live = await mailFetch(`${path}?live=1`);
      if (id === request) history = live;
    } catch {
      /* Refresh shows the reason */
    }
  }

  async function toggle(row) {
    const closing = openRow && rowKey(openRow) === rowKey(row);
    message = null;
    messageError = "";
    openRow = closing ? null : row;
    if (closing) return;
    try {
      const data = await mailFetch(messagePath(row));
      if (openRow === row) message = data;
    } catch (error) {
      if (openRow === row) messageError = mailErrorText(error, "This mail could not be opened.");
    }
  }

  async function download(att) {
    try {
      // The attachment number belongs to the copy that was opened.
      const data = await mailFetch(messagePath(openRow, `/attachments/${att.index}`));
      downloadBase64File(data.filename, data.contentType, data.contentBase64);
    } catch (error) {
      Swal.fire("Download failed", mailErrorText(error), "error");
    }
  }

  async function openCompose(prefill) {
    composing = true;
    await openMailCompose({ ...prefill, vars: { clientName } });
    composing = false;
  }

  /** With several contacts the user picks who gets the mail. */
  function composeNew() {
    const contacts = history?.addresses || [];
    openCompose({ to: contacts.length === 1 ? contacts[0] : "", contacts, subject, orderId });
  }

  function reply(row) {
    openCompose(
      replyPrefill({ ...message, orderId: row.orderId || orderId }, { outgoing: row.direction === "out" }),
    );
  }
</script>

<div class="card border-0 mb-0">
  <div class="card-body">
    <div class="d-flex align-items-center justify-content-between gap-2 mb-2">
      <small class="text-muted">
        {#if history?.addresses?.length}Mail with {history.addresses.join(", ")}{/if}
        {#if searching}<span class="d-block">Checking the mailbox for more...</span>{/if}
      </small>
      <div class="d-flex flex-shrink-0 gap-2">
        {#if canSend}
          <button type="button" class="btn btn-sm btn-primary" on:click={composeNew} disabled={loading || composing}>
            <i class="ti ti-pencil me-1"></i>Compose
          </button>
        {/if}
        <button type="button" class="btn btn-sm btn-outline-secondary" on:click={() => load(path)} disabled={loading || searching}>
          <i class="ti ti-refresh me-1"></i>Refresh
        </button>
      </div>
    </div>
    {#if searchError}
      <div class="alert alert-warning py-2">Only saved mail is shown. The mailbox could not be checked: {searchError}</div>
    {:else if history?.unavailable?.length}
      <div class="alert alert-warning py-2">Only saved mail is shown for {history.unavailable.join(", ")}, because the mailbox could not be read.</div>
    {/if}
    {#if loading}
      <p class="text-center text-muted py-4 mb-0">Loading mail...</p>
    {:else if errorMessage}
      <div class="alert alert-danger mb-0">{errorMessage}</div>
    {:else if history?.messages.length}
      {#each history.messages as row (rowKey(row))}
        {@const isOpen = !!openRow && rowKey(openRow) === rowKey(row)}
        <div class="history-item">
          <button type="button" class="history-row" on:click={() => toggle(row)} aria-expanded={isOpen}>
            <i class="ti {row.direction === 'in' ? 'ti-arrow-down-left text-success' : 'ti-arrow-up-right text-primary'}" title={row.direction === "in" ? "Received" : "Sent"}></i>
            <span class="history-text">
              <strong>{row.subject || "(No subject)"}{#if row.hasAttachment}<i class="ti ti-paperclip ms-1"></i>{/if}</strong>
              <small>
                {row.direction === "in" ? `From ${row.from}` : `To ${row.to}`}{#if !isOwn(row)} · {row.mailboxName}'s mailbox{:else if row.mailboxEmail} · {row.mailboxEmail}{/if}
              </small>
            </span>
            {#if row.orderId}<span class="badge bg-light text-dark">Order #{row.orderId}</span>{/if}
            <small class="text-muted">{formatFullDate(row.date)}</small>
          </button>
          {#if isOpen}
            <div class="history-body">
              {#if messageError}
                <div class="text-danger">{messageError}</div>
              {:else if !message}
                <div class="text-muted">Opening message...</div>
              {:else}
                {#if message.html}
                  <MailHtmlFrame html={message.html} />
                {:else}
                  <pre class="mb-0">{message.text}</pre>
                {/if}
                <div class="d-flex flex-wrap gap-2 mt-3">
                  {#each (message.attachments || []).filter((att) => !att.inline) as att}
                    <button type="button" class="btn btn-sm btn-outline-secondary" on:click={() => download(att)}>
                      <i class="ti ti-download me-1"></i>{att.filename} ({formatBytes(att.size)})
                    </button>
                  {/each}
                  {#if (isOwn(row) || row.savedId) && canSend}
                    <button type="button" class="btn btn-sm btn-primary" on:click={() => reply(row)} disabled={composing}>Reply</button>
                  {/if}
                </div>
              {/if}
            </div>
          {/if}
        </div>
      {/each}
    {:else if history && !history.addresses.length}
      <p class="text-center text-muted py-4 mb-0">Add the client's email address to see mail here.</p>
    {:else if searching}
      <p class="text-center text-muted py-4 mb-0">No saved mail yet. Checking the mailbox...</p>
    {:else if history && !history.hasMailbox}
      <p class="text-center text-muted py-4 mb-0">No saved mail with this client. Your own mailbox is not configured; ask master to enable it on the user form.</p>
    {:else if history}
      <p class="text-center text-muted py-4 mb-0">No mail with this client in Inbox, Sent or Spam.</p>
    {/if}
  </div>
</div>

<style>
  .history-item {
    border-bottom: 1px solid #f1f3f6;
  }
  .history-row {
    display: flex;
    align-items: center;
    gap: 10px;
    width: 100%;
    padding: 10px 4px;
    border: 0;
    background: transparent;
    text-align: left;
  }
  .history-row:hover {
    background: #fafbfc;
  }
  .history-text {
    flex: 1;
    min-width: 0;
  }
  .history-text strong,
  .history-text small {
    display: block;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .history-text small {
    color: #8b95a5;
  }
  .history-body {
    padding: 8px 12px 16px 28px;
  }
  .history-body pre {
    white-space: pre-wrap;
    font-family: inherit;
  }
</style>
