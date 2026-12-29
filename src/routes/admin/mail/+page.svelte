<script>
  import { onMount, tick } from "svelte";
  import { page } from "$app/stores";
  import Swal from "sweetalert2";
  import Loader from "$lib/components/Loader.svelte";
  import DOMPurify from "dompurify";
  import { checkAuth, canAccess } from "$lib/utils/auth";
  import { errorHandle } from "$lib/utils/errorHandle";
  import { downloadBase64File, fileToBase64, mailFetch } from "$lib/utils/mailApi";

  let loadingData = true;
  let loadingList = false;
  let loadingMessage = false;
  let sending = false;
  let currentUser;
  let account = null;
  let folder = "INBOX";
  let messages = [];
  let sentMessages = [];
  let selected = null;
  let selectedSent = null;
  let errorMessage = "";
  let showCompose = false;
  let compose = emptyCompose();
  let attachments = [];
  let search = "";
  let mobileRead = false;
  let mailListEl;
  let loadingMore = false;
  let inboxPage = 1;
  let sentPage = 1;
  let inboxTotal = 0;
  let sentTotal = 0;
  let mailboxUsers = [];
  let selectedMailboxUserId = null;
  const PAGE_SIZE = 40;

  function emptyCompose(prefill = {}) {
    return {
      to: prefill.to || "",
      cc: prefill.cc || "",
      bcc: "",
      subject: prefill.subject || "",
      text: prefill.text || "",
      orderId: prefill.orderId || null,
      inReplyTo: prefill.inReplyTo || "",
    };
  }

  $: isMaster = currentUser?.role === "master";
  $: viewingOtherMailbox = isMaster && selectedMailboxUserId && Number(selectedMailboxUserId) !== Number(currentUser?.id);
  $: canSendOwn = currentUser?.role !== "admin" || canAccess("mail", "full", currentUser);
  $: canSend = canSendOwn && !viewingOtherMailbox;
  $: showMailShell = !!account?.configured;
  $: unreadCount = messages.filter((row) => !row.seen).length;
  $: query = search.trim().toLowerCase();
  $: visibleInbox = messages.filter((row) => {
    if (!query) return true;
    return `${row.from || ""} ${row.subject || ""}`.toLowerCase().includes(query);
  });
  $: visibleSent = sentMessages.filter((row) => {
    if (!query) return true;
    return `${row.toEmail || ""} ${row.subject || ""}`.toLowerCase().includes(query);
  });
  $: hasMore = folder === "SENT" ? sentMessages.length < sentTotal : messages.length < inboxTotal;
  $: loadedCount = folder === "SENT" ? sentMessages.length : messages.length;
  $: folderTotal = folder === "SENT" ? sentTotal : inboxTotal;

  onMount(async () => {
    currentUser = checkAuth();
    if (!currentUser || !canAccess("mail", "view", currentUser)) {
      loadingData = false;
      Swal.fire({
        icon: "warning",
        title: "Access Denied",
        text: "You are not authorized to use mail.",
        confirmButtonText: "Go Back",
      }).then(() => window.history.back());
      return;
    }

    try {
      account = await mailFetch("/me");
      if (currentUser?.role === "master") {
        mailboxUsers = await mailFetch("/users");
        const ownMailbox = mailboxUsers.find((row) => Number(row.userId) === Number(currentUser.id));
        selectedMailboxUserId = ownMailbox?.userId || mailboxUsers[0]?.userId || null;
        if (selectedMailboxUserId) {
          await openSelectedMailbox();
        }
      } else if (account?.configured) {
        await loadInbox();
      }
      const params = $page.url.searchParams;
      const viewingOther =
        currentUser?.role === "master" &&
        selectedMailboxUserId &&
        Number(selectedMailboxUserId) !== Number(currentUser.id);
      if (!viewingOther && (params.get("compose") === "1" || params.get("to"))) {
        openCompose({
          to: params.get("to") || "",
          subject: params.get("subject") || "",
          text: params.get("text") || "",
          orderId: params.get("orderId") ? Number(params.get("orderId")) : null,
        });
      }
    } catch (error) {
      errorMessage = error?.data?.message || error?.message || "Failed to load mailbox.";
      errorHandle(error);
    } finally {
      loadingData = false;
    }
  });

  function mailboxPath(path) {
    if (currentUser?.role === "master" && selectedMailboxUserId) {
      return `/users/${selectedMailboxUserId}${path}`;
    }
    return path;
  }

  async function openSelectedMailbox() {
    if (!selectedMailboxUserId) return;
    account = await mailFetch(`/users/${selectedMailboxUserId}`);
    search = "";
    errorMessage = "";
    messages = [];
    sentMessages = [];
    selected = null;
    selectedSent = null;
    if (account?.configured) await loadInbox();
  }

  async function selectMailbox(event) {
    selectedMailboxUserId = Number(event.currentTarget.value) || null;
    showCompose = false;
    try {
      await openSelectedMailbox();
    } catch (error) {
      errorMessage = error?.data?.message || error?.message || "Failed to load mailbox.";
    }
  }

  async function loadInbox() {
    loadingList = true;
    loadingMore = false;
    selected = null;
    selectedSent = null;
    mobileRead = false;
    folder = "INBOX";
    inboxPage = 1;
    try {
      const data = await mailFetch(mailboxPath(`/inbox?page=1&limit=${PAGE_SIZE}`));
      messages = data.messages || [];
      inboxTotal = Number(data.total) || messages.length;
    } catch (error) {
      errorMessage = error?.data?.message || error?.message || "Failed to load inbox.";
    } finally {
      loadingList = false;
      await fillListIfNeeded();
    }
  }

  async function loadSent() {
    loadingList = true;
    loadingMore = false;
    selected = null;
    selectedSent = null;
    mobileRead = false;
    folder = "SENT";
    sentPage = 1;
    try {
      const data = await mailFetch(mailboxPath(`/sent?page=1&limit=${PAGE_SIZE}`));
      sentMessages = data.messages || [];
      sentTotal = Number(data.total) || sentMessages.length;
    } catch (error) {
      errorMessage = error?.data?.message || error?.message || "Failed to load sent mail.";
    } finally {
      loadingList = false;
      await fillListIfNeeded();
    }
  }

  async function loadMore() {
    if (loadingList || loadingMore || !hasMore) return;
    loadingMore = true;
    try {
      if (folder === "SENT") {
        const nextPage = sentPage + 1;
        const data = await mailFetch(mailboxPath(`/sent?page=${nextPage}&limit=${PAGE_SIZE}`));
        const rows = data.messages || [];
        const seen = new Set(sentMessages.map((row) => row.id));
        sentMessages = [...sentMessages, ...rows.filter((row) => !seen.has(row.id))];
        sentPage = nextPage;
        sentTotal = Number(data.total) || sentTotal;
      } else {
        const nextPage = inboxPage + 1;
        const data = await mailFetch(mailboxPath(`/inbox?page=${nextPage}&limit=${PAGE_SIZE}`));
        const rows = data.messages || [];
        const seen = new Set(messages.map((row) => row.uid));
        messages = [...messages, ...rows.filter((row) => !seen.has(row.uid))];
        inboxPage = nextPage;
        inboxTotal = Number(data.total) || inboxTotal;
      }
    } catch (error) {
      errorMessage = error?.data?.message || error?.message || "Failed to load more mail.";
    } finally {
      loadingMore = false;
      if (!errorMessage) await fillListIfNeeded();
    }
  }

  async function fillListIfNeeded() {
    await tick();
    if (!mailListEl || loadingList || loadingMore || !hasMore) return;
    if (mailListEl.scrollHeight <= mailListEl.clientHeight + 24) {
      await loadMore();
    }
  }

  function onMailListScroll(event) {
    const el = event.currentTarget;
    if (el.scrollTop + el.clientHeight >= el.scrollHeight - 80) {
      loadMore();
    }
  }

  async function refreshFolder() {
    if (folder === "SENT") await loadSent();
    else await loadInbox();
  }

  async function openMessage(row) {
    loadingMessage = true;
    selectedSent = null;
    mobileRead = true;
    try {
      selected = await mailFetch(mailboxPath(`/messages/${row.uid}?folder=INBOX`));
      row.seen = true;
      messages = [...messages];
    } catch (error) {
      Swal.fire("Unable to open mail", error?.data?.message || error?.message, "error");
    } finally {
      loadingMessage = false;
    }
  }

  function openSent(row) {
    selected = null;
    selectedSent = row;
    mobileRead = true;
  }

  function openCompose(prefill = {}) {
    if (!canSend) {
      Swal.fire("Read only", "Full mail access is required to send.", "warning");
      return;
    }
    compose = emptyCompose(prefill);
    attachments = [];
    showCompose = true;
  }

  function replySelected() {
    if (!selected) return;
    const from = extractEmail(selected.from);
    openCompose({
      to: from,
      subject: selected.subject?.startsWith("Re:") ? selected.subject : `Re: ${selected.subject || ""}`,
      text: `\n\n----- Original message -----\n${selected.text || ""}`,
      inReplyTo: selected.messageId || "",
    });
  }

  function extractEmail(value) {
    const match = String(value || "").match(/<([^>]+)>/);
    return match ? match[1] : String(value || "").trim();
  }

  function displayName(value) {
    const raw = String(value || "").trim();
    const named = raw.match(/^"?([^"<]+)"?\s*</);
    if (named?.[1]?.trim()) return named[1].trim();
    return extractEmail(raw) || "Unknown";
  }

  function initials(value) {
    const name = displayName(value).replace(/@.*/, "");
    const parts = name.split(/[\s._-]+/).filter(Boolean);
    return ((parts[0]?.[0] || "") + (parts[1]?.[0] || parts[0]?.[1] || "")).toUpperCase() || "?";
  }

  function formatMailDate(value) {
    if (!value) return "";
    const date = new Date(value);
    if (Number.isNaN(date.getTime())) return "";
    const now = new Date();
    if (date.toDateString() === now.toDateString()) {
      return date.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
    }
    const sameYear = date.getFullYear() === now.getFullYear();
    return date.toLocaleDateString([], sameYear
      ? { day: "2-digit", month: "short" }
      : { day: "2-digit", month: "short", year: "numeric" });
  }

  function formatFullDate(value) {
    if (!value) return "";
    const date = new Date(value);
    if (Number.isNaN(date.getTime())) return "";
    return date.toLocaleString([], {
      day: "2-digit",
      month: "short",
      year: "numeric",
      hour: "2-digit",
      minute: "2-digit",
    });
  }

  function onAttach(event) {
    attachments = Array.from(event.target.files || []);
  }

  async function sendMail() {
    if (!compose.to.trim() || !compose.subject.trim()) {
      Swal.fire("Missing fields", "To and subject are required.", "warning");
      return;
    }
    sending = true;
    try {
      const files = [];
      for (const file of attachments) {
        files.push({
          filename: file.name,
          contentType: file.type || "application/octet-stream",
          contentBase64: await fileToBase64(file),
        });
      }
      await mailFetch("/send", {
        method: "POST",
        data: { ...compose, attachments: files },
      });
      showCompose = false;
      Swal.fire("Sent", "Mail sent successfully.", "success");
      if (folder === "SENT") await loadSent();
    } catch (error) {
      Swal.fire("Send failed", error?.data?.message || error?.message, "error");
    } finally {
      sending = false;
    }
  }

  async function downloadAttachment(att) {
    try {
      const data = await mailFetch(mailboxPath(`/messages/${selected.uid}/attachments/${att.index}?folder=INBOX`));
      downloadBase64File(data.filename, data.contentType, data.contentBase64);
    } catch (error) {
      Swal.fire("Download failed", error?.data?.message || error?.message, "error");
    }
  }

  function openWebmail() {
    if (account?.webmailUrl) window.open(account.webmailUrl, "_blank");
  }

  function sanitizeMailHtml(html) {
    return DOMPurify.sanitize(html || "", {
      USE_PROFILES: { html: true },
      ADD_ATTR: ["target"],
    });
  }
</script>

{#if loadingData}<Loader />{/if}

<div class="page-wrapper">
  <div class="content pb-0">
    <div class="mail-page-head">
      <div>
        <h4 class="mb-1">Mail</h4>
        <nav aria-label="breadcrumb">
          <ol class="breadcrumb mb-0 p-0">
            <li class="breadcrumb-item"><a href="/admin/dashboard">Home</a></li>
            <li class="breadcrumb-item active">Mail</li>
          </ol>
        </nav>
      </div>
      <div class="mail-page-actions">
        {#if account?.webmailUrl}
          <button class="btn btn-outline-secondary" type="button" on:click={openWebmail}>
            <i class="ti ti-external-link me-1"></i>Open webmail
          </button>
        {/if}
        {#if account?.configured && canSend}
          <button class="btn btn-primary" type="button" on:click={() => openCompose()}>
            <i class="ti ti-pencil me-1"></i>Compose
          </button>
        {/if}
      </div>
    </div>

    {#if errorMessage}
      <div class="alert alert-danger">{errorMessage}</div>
    {/if}

    {#if isMaster && !mailboxUsers.length}
      <div class="card border-0 mail-empty-card">
        <div class="card-body text-center py-5">
          <span class="mail-empty-icon"><i class="ti ti-mail-off"></i></span>
          <h5 class="mt-3">No user mailboxes configured</h5>
          <p class="text-muted mb-0">Enable a mailbox on the user form, then refresh this page.</p>
        </div>
      </div>
    {:else if !showMailShell}
      <div class="card border-0 mail-empty-card">
        <div class="card-body text-center py-5">
          <span class="mail-empty-icon"><i class="ti ti-mail-off"></i></span>
          <h5 class="mt-3">Mailbox not configured</h5>
          <p class="text-muted mb-0">Ask master to enable your mailbox on the user form, then refresh this page.</p>
        </div>
      </div>
    {:else}
      <div class="mail-shell" class:mobile-read={mobileRead}>
        <aside class="mail-rail">
          <div class="mail-account">
            <span class="mail-avatar mail-avatar-lg">{initials(account.displayName || account.mailboxEmail)}</span>
            <div class="mail-account-text">
              <strong>{account.displayName || "Mailbox"}</strong>
              <small>{account.mailboxEmail}</small>
            </div>
          </div>

          {#if isMaster}
            <label class="mail-switcher">
              <span>View mailbox</span>
              <select value={selectedMailboxUserId} on:change={selectMailbox}>
                {#each mailboxUsers as row}
                  <option value={row.userId}>{row.name} · {row.mailboxEmail}</option>
                {/each}
              </select>
            </label>
            {#if viewingOtherMailbox}
              <div class="mail-view-note">Master view only. Sending stays with the mailbox owner.</div>
            {/if}
          {/if}

          {#if canSend}
            <button class="btn btn-primary mail-compose-btn" type="button" on:click={() => openCompose()}>
              <i class="ti ti-pencil"></i>Compose
            </button>
          {/if}

          <nav class="mail-folders">
            <button type="button" class="mail-folder" class:active={folder === "INBOX"} on:click={loadInbox}>
              <i class="ti ti-inbox"></i>
              <span>Inbox</span>
              {#if unreadCount}<em>{unreadCount}</em>{/if}
            </button>
            <button type="button" class="mail-folder" class:active={folder === "SENT"} on:click={loadSent}>
              <i class="ti ti-send"></i>
              <span>Sent</span>
            </button>
          </nav>
        </aside>

        <section class="mail-list-pane">
          <div class="mail-list-toolbar">
            <div>
              <strong>{folder === "SENT" ? "Sent" : "Inbox"}</strong>
              <small>
                {#if query}
                  {folder === "SENT" ? visibleSent.length : visibleInbox.length} match{(folder === "SENT" ? visibleSent.length : visibleInbox.length) === 1 ? "" : "es"}
                  · {loadedCount} loaded
                {:else if folderTotal > loadedCount}
                  {loadedCount} of {folderTotal} messages
                {:else}
                  {loadedCount} message{loadedCount === 1 ? "" : "s"}
                {/if}
              </small>
            </div>
            <button class="mail-icon-btn" type="button" title="Refresh" on:click={refreshFolder} disabled={loadingList}>
              <i class="ti ti-refresh" class:spin={loadingList}></i>
            </button>
          </div>
          <div class="mail-search">
            <i class="ti ti-search"></i>
            <input type="search" bind:value={search} placeholder={folder === "SENT" ? "Search sent mail" : "Search inbox"} />
          </div>

          <div class="mail-list" bind:this={mailListEl} on:scroll={onMailListScroll}>
            {#if loadingList}
              <div class="mail-status">Loading messages...</div>
            {:else if folder === "INBOX"}
              {#if !visibleInbox.length}
                <div class="mail-status">{search ? "No matching messages." : "Inbox is empty."}</div>
              {:else}
                {#each visibleInbox as row}
                  <button
                    type="button"
                    class="mail-row"
                    class:active={selected?.uid === row.uid}
                    class:unread={!row.seen}
                    on:click={() => openMessage(row)}
                  >
                    <span class="mail-avatar">{initials(row.from)}</span>
                    <span class="mail-row-body">
                      <span class="mail-row-top">
                        <strong>{displayName(row.from)}</strong>
                        <small>{formatMailDate(row.date)}</small>
                      </span>
                      <span class="mail-row-subject">
                        {row.subject || "(No subject)"}
                        {#if row.hasAttachment}<i class="ti ti-paperclip"></i>{/if}
                      </span>
                    </span>
                    {#if !row.seen}<span class="mail-unread-dot"></span>{/if}
                  </button>
                {/each}
              {/if}
            {:else if !visibleSent.length}
              <div class="mail-status">{search ? "No matching messages." : "No sent mail logged yet."}</div>
            {:else}
              {#each visibleSent as row}
                <button
                  type="button"
                  class="mail-row"
                  class:active={selectedSent?.id === row.id}
                  on:click={() => openSent(row)}
                >
                  <span class="mail-avatar">{initials(row.toEmail)}</span>
                  <span class="mail-row-body">
                    <span class="mail-row-top">
                      <strong>{displayName(row.toEmail)}</strong>
                      <small>{formatMailDate(row.createdAt)}</small>
                    </span>
                    <span class="mail-row-subject">{row.subject || "(No subject)"}</span>
                    {#if !row.success}<span class="mail-fail">{row.error || "Failed"}</span>{/if}
                  </span>
                </button>
              {/each}
            {/if}
            {#if !loadingList && loadingMore}
              <div class="mail-load-more">Loading more...</div>
            {:else if !loadingList && hasMore}
              <div class="mail-load-more">Scroll for older mail</div>
            {:else if !loadingList && loadedCount > 0 && !query}
              <div class="mail-load-more">No more messages</div>
            {/if}
          </div>
        </section>

        <section class="mail-read-pane">
          {#if loadingMessage}
            <div class="mail-status">Opening message...</div>
          {:else if selected}
            <div class="mail-read-head">
              <button class="mail-back" type="button" on:click={() => (mobileRead = false)}>
                <i class="ti ti-arrow-left"></i>
              </button>
              <div class="mail-read-title">
                <h5>{selected.subject || "(No subject)"}</h5>
                <small>{formatFullDate(selected.date)}</small>
              </div>
              {#if canSend}
                <button class="btn btn-sm btn-outline-primary" type="button" on:click={replySelected}>
                  <i class="ti ti-arrow-back-up me-1"></i>Reply
                </button>
              {/if}
            </div>
            <div class="mail-read-meta">
              <span class="mail-avatar">{initials(selected.from)}</span>
              <div>
                <strong>{displayName(selected.from)}</strong>
                <div class="mail-meta-line">From: {selected.from}</div>
                <div class="mail-meta-line">To: {selected.to}</div>
                {#if selected.cc}<div class="mail-meta-line">Cc: {selected.cc}</div>{/if}
              </div>
            </div>
            <div class="mail-body">
              {#if selected.html}
                <div class="mail-html">{@html sanitizeMailHtml(selected.html)}</div>
              {:else}
                <pre class="mb-0 mail-plain">{selected.text}</pre>
              {/if}
              {#if selected.attachments?.length}
                <div class="mail-attachments">
                  <div class="fw-semibold mb-2">Attachments</div>
                  {#each selected.attachments as att}
                    <button type="button" class="mail-attach-chip" on:click={() => downloadAttachment(att)}>
                      <i class="ti ti-paperclip"></i>{att.filename}
                    </button>
                  {/each}
                </div>
              {/if}
            </div>
          {:else if selectedSent}
            <div class="mail-read-head">
              <button class="mail-back" type="button" on:click={() => (mobileRead = false)}>
                <i class="ti ti-arrow-left"></i>
              </button>
              <div class="mail-read-title">
                <h5>{selectedSent.subject || "(No subject)"}</h5>
                <small>{formatFullDate(selectedSent.createdAt)}</small>
              </div>
            </div>
            <div class="mail-read-meta">
              <span class="mail-avatar">{initials(selectedSent.toEmail)}</span>
              <div>
                <strong>{displayName(selectedSent.toEmail)}</strong>
                <div class="mail-meta-line">From: {selectedSent.fromEmail}</div>
                <div class="mail-meta-line">To: {selectedSent.toEmail}</div>
                {#if selectedSent.ccEmail}<div class="mail-meta-line">Cc: {selectedSent.ccEmail}</div>{/if}
                <div class="mail-meta-line">
                  Status:
                  {#if selectedSent.success}
                    <span class="text-success">Sent</span>
                  {:else}
                    <span class="text-danger">{selectedSent.error || "Failed"}</span>
                  {/if}
                </div>
              </div>
            </div>
            <div class="mail-status">Sent mail is stored as a delivery log. Open webmail to view the original sent copy.</div>
          {:else}
            <div class="mail-read-empty">
              <span class="mail-empty-icon"><i class="ti ti-mail-opened"></i></span>
              <h6>Select a message to read</h6>
              <p>Choose a conversation from the list to preview it here.</p>
            </div>
          {/if}
        </section>
      </div>
    {/if}
  </div>
</div>

{#if showCompose}
  <div class="mail-compose-backdrop" on:click={() => (showCompose = false)}></div>
  <div class="mail-compose">
    <div class="mail-compose-head">
      <strong>{compose.inReplyTo ? "Reply" : "New message"}</strong>
      <button type="button" class="mail-icon-btn light" on:click={() => (showCompose = false)} aria-label="Close compose">
        <i class="ti ti-x"></i>
      </button>
    </div>
    <div class="mail-compose-body">
      <label>
        <span>To</span>
        <input bind:value={compose.to} placeholder="client@company.com" />
      </label>
      <label>
        <span>Cc</span>
        <input bind:value={compose.cc} placeholder="Optional" />
      </label>
      <label>
        <span>Subject</span>
        <input bind:value={compose.subject} placeholder="Subject" />
      </label>
      <textarea rows="9" bind:value={compose.text} placeholder="Write your message"></textarea>
      <div class="mail-compose-files">
        <label class="mail-file-btn">
          <i class="ti ti-paperclip"></i>
          Attach files
          <input type="file" multiple on:change={onAttach} />
        </label>
        {#if attachments.length}
          <small>{attachments.map((file) => file.name).join(", ")}</small>
        {/if}
      </div>
    </div>
    <div class="mail-compose-foot">
      <button class="btn btn-light" type="button" on:click={() => (showCompose = false)}>Discard</button>
      <button class="btn btn-primary" type="button" on:click={sendMail} disabled={sending}>
        <i class="ti ti-send me-1"></i>{sending ? "Sending..." : "Send"}
      </button>
    </div>
  </div>
{/if}

<style>
  .mail-page-head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    flex-wrap: wrap;
    gap: 12px;
    margin-bottom: 16px;
  }
  .mail-page-actions {
    display: flex;
    gap: 8px;
  }
  .mail-shell {
    display: grid;
    grid-template-columns: 220px minmax(280px, 380px) 1fr;
    height: calc(100vh - 188px);
    min-height: 560px;
    background: #fff;
    border: 1px solid #eceff3;
    border-radius: 16px;
    overflow: hidden;
    box-shadow: 0 10px 30px rgba(15, 23, 42, 0.04);
  }
  .mail-rail {
    background: #f8f9fb;
    border-right: 1px solid #eceff3;
    padding: 16px 12px;
    display: flex;
    flex-direction: column;
    gap: 14px;
  }
  .mail-account {
    display: flex;
    align-items: center;
    gap: 10px;
    padding: 4px 6px 8px;
  }
  .mail-account-text {
    min-width: 0;
  }
  .mail-account-text strong,
  .mail-account-text small {
    display: block;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .mail-account-text small {
    color: #8b95a5;
    font-size: 11px;
  }
  .mail-compose-btn {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    gap: 8px;
    border-radius: 10px;
    font-weight: 600;
  }
  .mail-switcher {
    display: flex;
    flex-direction: column;
    gap: 6px;
    margin: 0;
  }
  .mail-switcher span {
    font-size: 11px;
    font-weight: 700;
    color: #8b95a5;
    text-transform: uppercase;
    letter-spacing: 0.04em;
  }
  .mail-switcher select {
    width: 100%;
    border: 1px solid #e6eaf0;
    border-radius: 8px;
    padding: 8px 10px;
    font-size: 12px;
    background: #fff;
  }
  .mail-view-note {
    font-size: 11px;
    color: #8b95a5;
    line-height: 1.4;
  }
  .mail-folders {
    display: flex;
    flex-direction: column;
    gap: 4px;
  }
  .mail-folder {
    display: flex;
    align-items: center;
    gap: 10px;
    width: 100%;
    border: 0;
    background: transparent;
    color: #4b5565;
    border-radius: 10px;
    padding: 10px 12px;
    font-weight: 600;
    font-size: 13px;
  }
  .mail-folder i {
    font-size: 18px;
  }
  .mail-folder em {
    margin-left: auto;
    font-style: normal;
    background: #e41f07;
    color: #fff;
    border-radius: 999px;
    min-width: 20px;
    height: 20px;
    padding: 0 6px;
    font-size: 11px;
    display: inline-flex;
    align-items: center;
    justify-content: center;
  }
  .mail-folder.active {
    background: #fff;
    color: #e41f07;
    box-shadow: 0 1px 2px rgba(15, 23, 42, 0.06);
  }
  .mail-list-pane,
  .mail-read-pane {
    min-width: 0;
    display: flex;
    flex-direction: column;
    min-height: 0;
    height: 100%;
    overflow: hidden;
  }
  .mail-list-pane {
    border-right: 1px solid #eceff3;
  }
  .mail-list-toolbar {
    display: flex;
    align-items: center;
    justify-content: space-between;
    padding: 16px 16px 8px;
  }
  .mail-list-toolbar strong {
    display: block;
    font-size: 15px;
  }
  .mail-list-toolbar small {
    color: #8b95a5;
  }
  .mail-search {
    display: flex;
    align-items: center;
    gap: 8px;
    margin: 0 16px 10px;
    padding: 8px 12px;
    border: 1px solid #e6eaf0;
    border-radius: 10px;
    background: #f8f9fb;
    color: #8b95a5;
  }
  .mail-search input {
    border: 0;
    outline: 0;
    background: transparent;
    width: 100%;
    font-size: 13px;
  }
  .mail-list {
    overflow: auto;
    flex: 1;
  }
  .mail-load-more {
    padding: 12px 16px 16px;
    text-align: center;
    color: #8b95a5;
    font-size: 12px;
  }
  .mail-row {
    display: flex;
    align-items: flex-start;
    gap: 10px;
    width: 100%;
    text-align: left;
    border: 0;
    border-bottom: 1px solid #f1f3f6;
    background: #fff;
    padding: 12px 16px;
    position: relative;
  }
  .mail-row:hover {
    background: #fafbfc;
  }
  .mail-row.active {
    background: #fff5f3;
  }
  .mail-row.unread strong,
  .mail-row.unread .mail-row-subject {
    font-weight: 700;
    color: #1f2937;
  }
  .mail-row-body {
    min-width: 0;
    flex: 1;
  }
  .mail-row-top {
    display: flex;
    justify-content: space-between;
    gap: 8px;
  }
  .mail-row-top strong,
  .mail-row-subject {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .mail-row-top small {
    color: #8b95a5;
    flex-shrink: 0;
    font-size: 11px;
  }
  .mail-row-subject {
    display: flex;
    align-items: center;
    gap: 6px;
    color: #5b6472;
    font-size: 13px;
    margin-top: 2px;
  }
  .mail-unread-dot {
    width: 8px;
    height: 8px;
    border-radius: 50%;
    background: #e41f07;
    margin-top: 8px;
    flex-shrink: 0;
  }
  .mail-fail {
    display: block;
    color: #d92d20;
    font-size: 11px;
    margin-top: 2px;
  }
  .mail-avatar {
    width: 34px;
    height: 34px;
    border-radius: 50%;
    background: #fee8e4;
    color: #e41f07;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    font-size: 12px;
    font-weight: 700;
    flex-shrink: 0;
  }
  .mail-avatar-lg {
    width: 40px;
    height: 40px;
  }
  .mail-icon-btn {
    width: 34px;
    height: 34px;
    border: 1px solid #e6eaf0;
    background: #fff;
    border-radius: 8px;
    color: #4b5565;
    display: inline-flex;
    align-items: center;
    justify-content: center;
  }
  .mail-icon-btn.light {
    border-color: transparent;
    background: transparent;
    color: #fff;
  }
  .mail-read-head {
    display: flex;
    align-items: flex-start;
    gap: 10px;
    padding: 18px 20px 12px;
    border-bottom: 1px solid #f1f3f6;
  }
  .mail-read-title {
    flex: 1;
    min-width: 0;
  }
  .mail-read-title h5 {
    margin: 0 0 4px;
    font-size: 18px;
  }
  .mail-read-title small,
  .mail-meta-line {
    color: #8b95a5;
    font-size: 12px;
  }
  .mail-read-meta {
    display: flex;
    gap: 12px;
    padding: 16px 20px;
    border-bottom: 1px solid #f1f3f6;
  }
  .mail-body {
    padding: 20px;
    overflow: auto;
    flex: 1;
    line-height: 1.6;
  }
  .mail-plain {
    white-space: pre-wrap;
    font-family: inherit;
  }
  .mail-attachments {
    margin-top: 20px;
    padding-top: 16px;
    border-top: 1px solid #f1f3f6;
  }
  .mail-attach-chip {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    border: 1px solid #e6eaf0;
    background: #f8f9fb;
    border-radius: 999px;
    padding: 6px 10px;
    margin: 0 8px 8px 0;
    font-size: 12px;
  }
  .mail-read-empty,
  .mail-status {
    margin: auto;
    text-align: center;
    color: #8b95a5;
    padding: 32px 20px;
  }
  .mail-read-empty {
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    flex: 1;
    width: 100%;
  }
  .mail-html {
    line-height: 1.6;
    overflow-wrap: anywhere;
  }
  .mail-html :global(img) {
    max-width: 100%;
    height: auto;
  }
  .mail-html :global(table) {
    max-width: 100%;
  }
  .mail-html :global(a) {
    color: #e41f07;
  }
  .mail-read-empty h6 {
    margin: 12px 0 4px;
    color: #334155;
  }
  .mail-empty-icon {
    width: 56px;
    height: 56px;
    border-radius: 16px;
    background: #fff5f3;
    color: #e41f07;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    font-size: 26px;
  }
  .mail-empty-card {
    border-radius: 16px;
  }
  .mail-back {
    display: none;
    border: 0;
    background: transparent;
    color: #4b5565;
    font-size: 18px;
    padding: 0;
  }
  .mail-compose-backdrop {
    position: fixed;
    inset: 0;
    background: rgba(15, 23, 42, 0.28);
    z-index: 1040;
  }
  .mail-compose {
    position: fixed;
    right: 24px;
    bottom: 24px;
    width: min(560px, calc(100vw - 32px));
    z-index: 1050;
    background: #fff;
    border-radius: 16px;
    overflow: hidden;
    box-shadow: 0 24px 60px rgba(15, 23, 42, 0.2);
  }
  .mail-compose-head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    background: #1f2937;
    color: #fff;
    padding: 12px 14px;
  }
  .mail-compose-body {
    padding: 8px 16px 0;
  }
  .mail-compose-body label {
    display: flex;
    align-items: center;
    gap: 10px;
    border-bottom: 1px solid #f1f3f6;
    margin: 0;
    padding: 8px 0;
  }
  .mail-compose-body label span {
    width: 58px;
    color: #8b95a5;
    font-size: 13px;
  }
  .mail-compose-body input,
  .mail-compose-body textarea {
    border: 0;
    outline: 0;
    width: 100%;
    font-size: 14px;
  }
  .mail-compose-body textarea {
    margin-top: 10px;
    resize: vertical;
    min-height: 180px;
  }
  .mail-compose-files {
    display: flex;
    align-items: center;
    gap: 10px;
    padding: 8px 0 12px;
  }
  .mail-file-btn {
    display: inline-flex !important;
    align-items: center;
    gap: 6px;
    border: 1px solid #e6eaf0 !important;
    border-radius: 8px;
    padding: 6px 10px !important;
    cursor: pointer;
    font-size: 13px;
  }
  .mail-file-btn input {
    display: none;
  }
  .mail-compose-foot {
    display: flex;
    justify-content: flex-end;
    gap: 8px;
    padding: 12px 16px 16px;
    border-top: 1px solid #f1f3f6;
  }
  .spin {
    animation: mail-spin 0.8s linear infinite;
  }
  @keyframes mail-spin {
    to { transform: rotate(360deg); }
  }
  @media (max-width: 1100px) {
    .mail-shell {
      grid-template-columns: 200px minmax(240px, 320px) 1fr;
    }
  }
  @media (max-width: 900px) {
    .mail-shell {
      grid-template-columns: 1fr;
      height: auto;
      min-height: 70vh;
    }
    .mail-rail {
      border-right: 0;
      border-bottom: 1px solid #eceff3;
    }
    .mail-folders {
      flex-direction: row;
    }
    .mail-list-pane {
      border-right: 0;
      min-height: 52vh;
    }
    .mail-read-pane {
      display: none;
    }
    .mail-shell.mobile-read .mail-list-pane,
    .mail-shell.mobile-read .mail-rail {
      display: none;
    }
    .mail-shell.mobile-read .mail-read-pane {
      display: flex;
      min-height: 70vh;
    }
    .mail-back {
      display: inline-flex;
    }
  }
</style>
