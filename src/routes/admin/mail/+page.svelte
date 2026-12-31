<script>
  import { onDestroy, onMount, tick } from "svelte";
  import { page } from "$app/stores";
  import { afterNavigate, goto } from "$app/navigation";
  import Swal from "sweetalert2";
  import { checkAuth, canAccess } from "$lib/utils/auth";
  import { errorHandle } from "$lib/utils/errorHandle";
  import {
    base64ToBlob,
    base64ToFile,
    downloadBase64File,
    extractEmails,
    formatBytes,
    formatFullDate,
    mailErrorText,
    mailFetch,
    mailPostOnce,
    previewKind,
    quotedBody,
    replyPrefill,
    takeMailComposePrefill,
    textToHtml,
    withSubjectPrefix,
  } from "$lib/utils/mailApi";
  import { portal } from "$lib/utils/portal";
  import MailCompose from "$lib/components/MailCompose.svelte";
  import MailHtmlFrame from "$lib/components/MailHtmlFrame.svelte";
  import { onMailLive } from "$lib/stores/mailLive";
  import { loadMailUnread } from "$lib/stores/mailUnreadStore";

  const PAGE_SIZE = 40;
  // Live alerts refresh the list at once. This covers other folders and lost connections.
  const REFRESH_MS = 90000;
  const FOLDER_TITLES = {
    INBOX: "Inbox",
    SENT: "Sent",
    DRAFTS: "Drafts",
    TRASH: "Trash",
    JUNK: "Spam",
    "@scheduled": "Scheduled",
    "@failed": "Failed",
    "@saved": "Saved",
  };
  /** The server saves this many mails per request. */
  const SAVE_BATCH = 25;
  const FOLDER_ICONS = {
    inbox: "ti-inbox",
    drafts: "ti-file-text",
    sent: "ti-send",
    junk: "ti-alert-circle",
    trash: "ti-trash",
  };

  let pageReady = false;
  let accessDenied = false;
  let loadingList = true;
  let loadingMessage = false;
  let currentUser;
  let account = null;
  let folder = "INBOX";
  let folders = [];
  let messages = [];
  let selected = null;
  let selectedSent = null;
  let errorMessage = "";
  let composer;
  let outbox = { scheduled: [], failed: [], older: [] };
  let checked = new Set();
  let working = false;
  let search = "";
  let searchTimer;
  let mobileRead = false;
  let mailListEl;
  let loadingMore = false;
  let listPage = 1;
  let listTotal = 0;
  let listSource = "imap";
  let mailboxUsers = [];
  let selectedMailboxUserId = null;
  let selectedAccountId = null;
  let showMailboxModal = false;
  let mailboxSearch = "";
  let mailboxLoadToken = 0;
  let preview = null;
  let refreshTimer;
  let listRequest = 0;
  let openRequest = 0;
  let preparingForward = false;
  let stopLive = () => {};
  let started = false;
  let saving = false;
  let importing = false;
  let savedFrom = "";
  let savedTo = "";
  let savedScope = "all";

  $: isMaster = currentUser?.role === "master";
  $: viewingOtherMailbox = isMaster && selectedMailboxUserId && Number(selectedMailboxUserId) !== Number(currentUser?.id);
  $: canSwitchMailbox = isMaster || mailboxUsers.length > 1;
  $: canSendOwn = currentUser?.role !== "admin" || canAccess("mail", "full", currentUser);
  $: canSend = canSendOwn && !viewingOtherMailbox;
  $: canMutate = canSend;
  $: showMailShell = !!account?.configured;
  $: unreadCount = messages.filter((row) => !row.seen).length;
  $: folderMeta = folders.find((row) => folderKey(row) === folder) || null;
  $: folderTitle = FOLDER_TITLES[folder] || folderMeta?.name || folder;
  $: showRecipient = folder === "SENT" || folder === "DRAFTS" || folder.startsWith("@");
  $: visibleAttachments = (selected?.attachments || []).filter((att) => !att.inline);
  $: hasMore = messages.length < listTotal;
  $: loadedCount = messages.length;
  $: isOutbox = isOutboxView(folder);
  $: isSavedView = folder === "@saved";
  $: canSelect = canMutate && listSource === "imap";
  // Master can also save mail while looking at another mailbox.
  $: canSave = (canSend || viewingOtherMailbox) && listSource === "imap" && folder !== "DRAFTS";
  $: checkedUnsaved = messages.filter((row) => checked.has(row.uid) && !row.saved).map((row) => row.uid);
  $: filtered = !!search.trim() || (isSavedView && !!(savedFrom || savedTo));
  $: allChecked = messages.length > 0 && checked.size === messages.length;
  $: customFolders = folders.filter((row) => !row.special);
  $: outboxFolders = canSend
    ? [
        { key: "@scheduled", name: "Scheduled", icon: "ti-clock", count: outbox.scheduled.length },
        { key: "@failed", name: "Failed", icon: "ti-alert-triangle", count: outbox.failed.length },
      ]
    : [];
  // Drafts only open correctly from the Drafts folder, so mail is never moved into it.
  $: moveTargets = folders.filter((row) => folderKey(row) !== folder && row.special !== "drafts");
  $: selectedMailbox =
    mailboxUsers.find((row) => Number(row.id) === Number(selectedAccountId)) || null;
  $: composeAccount = account
    ? {
        ...account,
        accounts:
          account.accounts ||
          mailboxUsers
            .filter((row) => Number(row.userId) === Number(currentUser?.id))
            .map((row) => ({ ...row, configured: true })),
      }
    : null;
  $: filteredMailboxUsers = (mailboxUsers || []).filter((row) => {
    const q = mailboxSearch.trim().toLowerCase();
    if (!q) return true;
    return `${row?.name || ""} ${row?.mailboxEmail || ""}`.toLowerCase().includes(q);
  });
  $: railFolders = folders.length
    ? folders.filter((row) => row.special)
    : [
        { path: "INBOX", name: "Inbox", special: "inbox", unseen: unreadCount },
        { path: "DRAFTS", name: "Drafts", special: "drafts", unseen: 0 },
        { path: "SENT", name: "Sent", special: "sent", unseen: 0 },
        { path: "JUNK", name: "Spam", special: "junk", unseen: 0 },
        { path: "TRASH", name: "Trash", special: "trash", unseen: 0 },
      ];

  onMount(async () => {
    currentUser = checkAuth();
    if (!currentUser || !canAccess("mail", "view", currentUser)) {
      accessDenied = true;
      pageReady = true;
      loadingList = false;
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
      } else {
        mailboxUsers = (account?.accounts || [])
          .filter((row) => row.configured)
          .map((row) => ({
            id: row.id,
            userId: row.userId,
            name: row.displayName || currentUser?.name,
            mailboxEmail: row.mailboxEmail,
            displayName: row.displayName,
          }));
      }
      const ownMailbox =
        mailboxUsers.find((row) => Number(row.userId) === Number(currentUser.id) && row.isDefault) ||
        mailboxUsers.find((row) => Number(row.userId) === Number(currentUser.id)) ||
        mailboxUsers[0] ||
        null;
      selectedAccountId = ownMailbox?.id || account?.id || null;
      selectedMailboxUserId = ownMailbox?.userId || currentUser?.id || null;
      if (selectedAccountId) account = await loadAccount(selectedAccountId);
      pageReady = true;
      if (account?.configured && selectedAccountId) {
        await loadFolders();
        await loadMessages(requestedFolder() || "INBOX");
        loadOutbox();
      } else {
        loadingList = false;
      }
      const params = $page.url.searchParams;
      const prefill = takeMailComposePrefill();
      if (prefill || params.get("compose") === "1" || params.get("to")) {
        await tick();
        openCompose({
          ...prefill,
          to: prefill?.to || params.get("to") || "",
          subject: prefill?.subject || params.get("subject") || "",
          text: prefill?.text || params.get("text") || "",
          orderId: prefill?.orderId || Number(params.get("orderId")) || null,
          vars: prefill?.vars || { clientName: params.get("clientName") || "" },
          files: (prefill?.attachments || []).map((item) =>
            base64ToFile(item.filename, item.contentType, item.contentBase64),
          ),
        });
      }
      clearQuery();
      started = true;
      stopLive = onMailLive(onLiveEvent);
      refreshTimer = setInterval(() => {
        if (document.hidden || !account?.configured) return;
        refreshQuietly();
      }, REFRESH_MS);
    } catch (error) {
      errorMessage = error?.data?.message || error?.message || "Failed to load mailbox.";
      errorHandle(error);
      loadingList = false;
    } finally {
      pageReady = true;
    }
  });

  /** Alerts link here with ?folder=inbox or ?folder=failed. */
  function requestedFolder() {
    const wanted = $page.url.searchParams.get("folder");
    if (wanted === "inbox") return "INBOX";
    return canSend && ["scheduled", "failed"].includes(wanted) ? `@${wanted}` : "";
  }

  function clearQuery() {
    if ($page.url.search) goto("/admin/mail", { replaceState: true, noScroll: true, keepFocus: true });
  }

  // Covers alerts clicked while this page is already open.
  afterNavigate(() => {
    if (!started || !account?.configured) return;
    const wanted = requestedFolder();
    if (wanted) loadMessages(wanted);
    clearQuery();
  });

  function onLiveEvent(event, data) {
    if (!account?.configured || viewingOtherMailbox) return;
    if (data?.accountId && selectedAccountId && Number(data.accountId) !== Number(selectedAccountId)) {
      loadMailUnread();
      return;
    }
    if (event === "mail-sent" || event === "mail-failed") {
      loadOutbox();
      if (isOutbox || folder === "SENT" || folder === "DRAFTS") refreshQuietly();
    } else if (event === "mail-new" || event === "mail-changed") {
      if (folder === "INBOX") refreshQuietly();
      else loadFolders();
    }
  }

  onDestroy(() => {
    stopLive();
    if (refreshTimer) clearInterval(refreshTimer);
    if (searchTimer) clearTimeout(searchTimer);
    revokePreview();
  });

  function mailboxPath(path) {
    if (!selectedAccountId) return path;
    return `${path}${path.includes("?") ? "&" : "?"}accountId=${selectedAccountId}`;
  }

  async function loadAccount(accountId) {
    const mine = await mailFetch("/me");
    const own = (mine.accounts || []).find((row) => Number(row.id) === Number(accountId));
    if (own) return { ...own, accounts: mine.accounts };
    if (currentUser?.role === "master") {
      const picked = mailboxUsers.find((row) => Number(row.id) === Number(accountId));
      if (picked) {
        const data = await mailFetch(`/users/${picked.userId}`);
        const match = (data.accounts || []).find((row) => Number(row.id) === Number(accountId));
        return match || data;
      }
    }
    return mine;
  }

  async function loadFolders(token = mailboxLoadToken) {
    try {
      const data = await mailFetch(mailboxPath("/folders"));
      if (token !== mailboxLoadToken) return;
      folders = data.folders || [];
    } catch {
      if (token !== mailboxLoadToken) return;
      folders = [];
    }
  }

  /** Mail waiting to be sent or not sent. It belongs to the signed-in user. */
  async function loadOutbox() {
    if (!canSend) return;
    try {
      const data = await mailFetch(mailboxPath("/outbox"));
      outbox = { scheduled: data.scheduled || [], failed: data.failed || [], older: data.older || [] };
    } catch {
      /* the next refresh tries again */
    }
  }

  function outboxRows(view) {
    const rows =
      view === "@scheduled"
        ? outbox.scheduled
        : [...outbox.failed, ...outbox.older.map((row) => ({ ...row, status: "failed", old: true }))];
    const q = search.trim().toLowerCase();
    return q ? rows.filter((row) => `${row.toEmail} ${row.subject}`.toLowerCase().includes(q)) : rows;
  }

  function isOutboxView(name) {
    return name === "@scheduled" || name === "@failed";
  }

  function rowKey(row) {
    if (row.savedId) return `saved-${row.savedId}`;
    if (listSource === "outbox") return `${row.old ? "old" : "out"}-${row.id}`;
    return listSource === "log" ? `log-${row.id}` : `uid-${row.uid}`;
  }

  /** Keeps the mailbox error at the top of the page current. */
  async function refreshAccount(token = mailboxLoadToken) {
    try {
      const next = selectedAccountId ? await loadAccount(selectedAccountId) : await mailFetch("/me");
      if (token === mailboxLoadToken) account = next;
    } catch {
      /* keep the last known state */
    }
  }

  async function openSelectedMailbox(token = mailboxLoadToken) {
    if (!selectedAccountId) return;
    const accountId = selectedAccountId;
    const nextAccount = await loadAccount(accountId);
    if (token !== mailboxLoadToken || Number(selectedAccountId) !== Number(accountId)) return;
    account = nextAccount;
    search = "";
    errorMessage = "";
    messages = [];
    selected = null;
    selectedSent = null;
    if (account?.configured) {
      await loadFolders(token);
      await loadMessages("INBOX", { token });
    } else loadingList = false;
  }

  function openMailboxModal() {
    mailboxSearch = "";
    showMailboxModal = true;
  }

  function closeMailboxModal() {
    showMailboxModal = false;
  }

  async function selectMailbox(accountId) {
    const nextId = Number(accountId) || null;
    if (!nextId) return;
    if (Number(nextId) === Number(selectedAccountId)) {
      showMailboxModal = false;
      return;
    }
    const previousId = selectedAccountId;
    const previousUserId = selectedMailboxUserId;
    const previousAccount = account;
    const picked = mailboxUsers.find((row) => Number(row.id) === nextId);
    if (composer?.isOpen() && !(await composer.close())) return;
    selectedAccountId = nextId;
    selectedMailboxUserId = picked?.userId || selectedMailboxUserId;
    showMailboxModal = false;
    checked = new Set();
    if (picked) {
      account = {
        ...(account || {}),
        id: picked.id,
        configured: true,
        displayName: picked.displayName || picked.name,
        mailboxEmail: picked.mailboxEmail,
      };
    }
    search = "";
    errorMessage = "";
    messages = [];
    selected = null;
    selectedSent = null;
    loadingList = true;
    const token = ++mailboxLoadToken;
    try {
      await openSelectedMailbox(token);
    } catch (error) {
      if (token !== mailboxLoadToken) return;
      selectedAccountId = previousId;
      selectedMailboxUserId = previousUserId;
      account = previousAccount;
      errorMessage = error?.data?.message || error?.message || "Failed to load mailbox.";
      loadingList = false;
      if (previousAccount?.configured) {
        try {
          await loadMessages("INBOX", { token });
        } catch {
          /* keep the switch error visible */
        }
      }
    }
  }

  function listEndpoint(nextFolder, pageNo) {
    const q = search.trim() ? `&q=${encodeURIComponent(search.trim())}` : "";
    if (nextFolder === "@saved") {
      const from = dayStart(savedFrom);
      const to = dayStart(savedTo, 1);
      const dates = `${from ? `&from=${from}` : ""}${to ? `&to=${to}` : ""}`;
      const path = `/saved?page=${pageNo}&limit=${PAGE_SIZE}${q}${dates}`;
      if (isMaster && savedScope === "all") return `${path}&scope=all`;
      return mailboxPath(path);
    }
    if (String(nextFolder).toUpperCase() === "SENT") {
      return mailboxPath(`/sent?page=${pageNo}&limit=${PAGE_SIZE}${q}`);
    }
    return mailboxPath(`/inbox?folder=${encodeURIComponent(nextFolder)}&page=${pageNo}&limit=${PAGE_SIZE}${q}`);
  }

  /** Local midnight of a picked date, moved by whole days, or "" when no date is picked. */
  function dayStart(value, addDays = 0) {
    const date = new Date(`${value}T00:00`);
    if (!value || Number.isNaN(date.getTime())) return "";
    date.setDate(date.getDate() + addDays);
    return date.toISOString();
  }

  function folderKey(item) {
    return item.special ? item.special.toUpperCase() : item.path;
  }

  async function loadMessages(nextFolder = folder, { token = mailboxLoadToken } = {}) {
    const request = ++listRequest;
    const isCurrent = () => token === mailboxLoadToken && request === listRequest;
    openRequest += 1;
    folder = nextFolder || "INBOX";
    listPage = 1;
    loadingList = true;
    loadingMore = false;
    loadingMessage = false;
    selected = null;
    selectedSent = null;
    mobileRead = false;
    errorMessage = "";
    checked = new Set();
    try {
      if (isOutboxView(folder)) {
        await loadOutbox();
        if (!isCurrent()) return;
        listSource = "outbox";
        messages = outboxRows(folder);
        listTotal = messages.length;
        return;
      }
      const data = await mailFetch(listEndpoint(folder, 1));
      if (!isCurrent()) return;
      messages = data.messages || [];
      listTotal = Number(data.total) || messages.length;
      listSource = data.source || "imap";
      importing = !!data.importing;
    } catch (error) {
      if (!isCurrent()) return;
      messages = [];
      listTotal = 0;
      errorMessage = error?.data?.message || error?.message || "Failed to load mail.";
      refreshAccount(token);
    } finally {
      if (isCurrent()) {
        loadingList = false;
        await fillListIfNeeded();
      }
    }
  }

  /** Updates the open list in place, keeping older pages and the open message. */
  async function refreshQuietly() {
    if (loadingList || loadingMore || listSource === "log") return;
    const request = listRequest;
    const token = mailboxLoadToken;
    if (listSource === "outbox") {
      await loadOutbox();
      if (request !== listRequest || token !== mailboxLoadToken) return;
      messages = outboxRows(folder);
      listTotal = messages.length;
      if (selectedSent && !messages.some((row) => rowKey(row) === rowKey(selectedSent))) selectedSent = null;
      return;
    }
    try {
      const data = await mailFetch(listEndpoint(folder, 1));
      if (request !== listRequest || token !== mailboxLoadToken || loadingMore || data.source === "log") return;
      const rows = data.messages || [];
      const last = rows[rows.length - 1];
      const shown = new Set(rows.map(rowKey));
      const isOlder = (row) =>
        row.savedId ? new Date(row.date) <= new Date(last?.date) : row.uid < (last?.uid || 0);
      const older = listPage > 1 ? messages.filter((row) => !shown.has(rowKey(row)) && isOlder(row)) : [];
      messages = [...rows, ...older];
      importing = !!data.importing;
      const present = new Set(messages.map((row) => row.uid));
      if (checked.size) checked = new Set([...checked].filter((uid) => present.has(uid)));
      listTotal = Number(data.total) || messages.length;
      errorMessage = "";
      if (account?.lastError) refreshAccount(token);
      await loadFolders(token);
    } catch {
      /* the next refresh tries again */
    }
  }

  async function loadMore() {
    if (loadingList || loadingMore || !hasMore) return;
    const request = listRequest;
    const token = mailboxLoadToken;
    const isCurrent = () => token === mailboxLoadToken && request === listRequest;
    loadingMore = true;
    let failed = false;
    try {
      const nextPage = listPage + 1;
      const data = await mailFetch(listEndpoint(folder, nextPage));
      if (!isCurrent()) return;
      const rows = data.messages || [];
      const seen = new Set(messages.map(rowKey));
      messages = [...messages, ...rows.filter((row) => !seen.has(rowKey(row)))];
      listPage = nextPage;
      listTotal = rows.length ? Number(data.total) || listTotal : messages.length;
      errorMessage = "";
    } catch (error) {
      if (!isCurrent()) return;
      failed = true;
      errorMessage = error?.data?.message || error?.message || "Failed to load more mail.";
    } finally {
      if (isCurrent()) {
        loadingMore = false;
        if (!failed) await fillListIfNeeded();
      }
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

  function onSearchInput() {
    if (searchTimer) clearTimeout(searchTimer);
    searchTimer = setTimeout(() => loadMessages(folder), 400);
  }

  async function refreshFolder() {
    // Saved mail does not depend on the mail server, so it does not wait for it.
    if (isSavedView) loadFolders();
    else await loadFolders();
    await loadMessages(folder);
    loadMailUnread();
    loadOutbox();
    refreshAccount();
  }

  function currentFolderQuery() {
    return encodeURIComponent(folder);
  }

  function messagePath(message, suffix = "") {
    if (message.savedId) return `/saved/${message.savedId}${suffix}`;
    return mailboxPath(`/messages/${message.uid}${suffix}?folder=${currentFolderQuery()}`);
  }

  async function openMessage(row) {
    if (listSource === "outbox" || listSource === "log") {
      selected = null;
      selectedSent = row;
      mobileRead = true;
      return;
    }
    if (folder === "DRAFTS" && canSend) {
      await openDraft(row);
      return;
    }
    const request = ++openRequest;
    loadingMessage = true;
    selectedSent = null;
    mobileRead = true;
    try {
      const message = await mailFetch(messagePath(row));
      if (request !== openRequest) return;
      const listed = messages.find((item) => rowKey(item) === rowKey(row)) || row;
      selected = { ...message, orderId: row.orderId || null, saved: !!listed.saved };
      if (!viewingOtherMailbox && !row.seen) {
        patchRow(row.uid, { seen: true });
        loadMailUnread();
        loadFolders();
      }
    } catch (error) {
      if (request !== openRequest) return;
      Swal.fire("Unable to open mail", error?.data?.message || error?.message, "error");
    } finally {
      if (request === openRequest) loadingMessage = false;
    }
  }

  function patchRow(uid, changes) {
    messages = messages.map((row) => (row.uid === uid ? { ...row, ...changes } : row));
  }

  async function fetchAttachmentFiles(message, items) {
    const files = [];
    for (const att of items) {
      const data = await mailFetch(messagePath(message, `/attachments/${att.index}`));
      files.push(base64ToFile(data.filename, data.contentType, data.contentBase64));
    }
    return files;
  }

  async function openDraft(row) {
    const request = ++openRequest;
    loadingMessage = true;
    try {
      const draft = await mailFetch(messagePath(row));
      const files = await fetchAttachmentFiles(draft, draft.attachments || []);
      if (request !== openRequest) return;
      openCompose({
        to: draft.to,
        cc: draft.cc,
        bcc: draft.bcc,
        subject: draft.subject === "(No subject)" ? "" : draft.subject,
        text: draft.text,
        html: draft.html,
        orderId: draft.orderId,
        inReplyTo: draft.inReplyTo,
        draftUid: draft.uid,
        files,
      });
    } catch (error) {
      if (request !== openRequest) return;
      Swal.fire("Unable to open draft", error?.data?.message || error?.message, "error");
    } finally {
      if (request === openRequest) loadingMessage = false;
    }
  }

  function openCompose(prefill = {}) {
    if (viewingOtherMailbox || !account?.configured) {
      Swal.fire("Own mailbox needed", "Sending needs your own mailbox to be configured and selected.", "warning");
      return;
    }
    if (!canSend) {
      Swal.fire("Read only", "Full mail access is required to send.", "warning");
      return;
    }
    composer.open(prefill);
  }

  function replySelected(all = false) {
    if (!selected) return;
    const ownEmail = String(account?.mailboxEmail || "");
    const outgoing = selected.savedId
      ? selected.direction === "out"
      : extractEmails(selected.from).some((email) => email.toLowerCase() === ownEmail.toLowerCase());
    openCompose(replyPrefill(selected, { ownEmail, outgoing, all }));
  }

  async function forwardSelected() {
    if (!selected || preparingForward) return;
    const message = selected;
    preparingForward = true;
    try {
      const files = await fetchAttachmentFiles(message, message.attachments || []);
      if (!selected || rowKey(selected) !== rowKey(message)) return;
      openCompose({
        subject: withSubjectPrefix("Fwd:", message.subject),
        html: [
          "<br><br>----- Forwarded message -----",
          `From: ${textToHtml(message.from)}`,
          `Date: ${textToHtml(formatFullDate(message.date))}`,
          `Subject: ${textToHtml(message.subject)}`,
          `To: ${textToHtml(message.to)}`,
          `<br>${quotedBody(message)}`,
        ].join("<br>"),
        files,
        remindAfterDays: 0,
      });
    } catch (error) {
      Swal.fire("Unable to forward", mailErrorText(error), "error");
    } finally {
      preparingForward = false;
    }
  }

  function toggleChecked(uid) {
    if (checked.has(uid)) checked.delete(uid);
    else checked.add(uid);
    checked = checked;
  }

  function toggleAll() {
    checked = allChecked ? new Set() : new Set(messages.map((row) => row.uid));
  }

  /** Runs one action on several messages and returns true when the server accepted it. */
  async function bulk(uids, action, toFolder) {
    if (!uids.length || working) return false;
    working = true;
    try {
      for (let i = 0; i < uids.length; i += 500) {
        await mailPostOnce(mailboxPath("/messages/bulk"), { folder, uids: uids.slice(i, i + 500), action, toFolder });
      }
      return true;
    } catch (error) {
      Swal.fire("Change not made", mailErrorText(error), "error");
      return false;
    } finally {
      working = false;
    }
  }

  async function markChecked(seen) {
    const uids = [...checked];
    if (!(await bulk(uids, seen ? "read" : "unread"))) return;
    messages = messages.map((row) => (checked.has(row.uid) ? { ...row, seen } : row));
    checked = new Set();
    loadFolders();
    loadMailUnread();
  }

  async function deleteChecked() {
    const uids = [...checked];
    if (!(await confirmDelete(uids.length)) || !(await bulk(uids, "delete"))) return;
    await refreshFolder();
  }

  async function moveMessages(uids, toFolder) {
    if (toFolder && (await bulk(uids, "move", toFolder))) await refreshFolder();
  }

  function onMovePicked(event, uids) {
    const target = event.currentTarget.value;
    event.currentTarget.value = "";
    moveMessages(uids, target);
  }

  async function confirmDelete(count) {
    const permanent = folder === "TRASH" || !folders.some((row) => row.special === "trash");
    const what = count === 1 ? "this mail" : `${count} mails`;
    const result = await Swal.fire({
      title: permanent ? `Delete ${what} permanently?` : `Move ${what} to Trash?`,
      icon: "warning",
      showCancelButton: true,
      confirmButtonText: permanent ? "Delete" : "Move to Trash",
    });
    return result.isConfirmed;
  }

  /** Keeps a copy in the database, so the mail stays readable after it leaves the mailbox. */
  async function saveMails(uids) {
    if (!uids.length || saving) return;
    saving = true;
    const request = listRequest;
    const path = mailboxPath("/messages/save");
    const from = folder;
    const total = { saved: 0, removed: 0, failed: 0 };
    let problem = "";
    for (let i = 0; i < uids.length; i += SAVE_BATCH) {
      const batch = uids.slice(i, i + SAVE_BATCH);
      try {
        const result = await mailPostOnce(path, { folder: from, uids: batch });
        for (const name of Object.keys(total)) total[name] += result[name];
        problem = result.error || problem;
        if (request === listRequest) markSaved(new Set(result.savedUids));
      } catch (error) {
        total.failed += batch.length;
        problem = mailErrorText(error);
      }
    }
    saving = false;
    if (request === listRequest) checked = new Set();
    if (total.failed || total.removed) {
      const lines = [];
      if (total.saved) lines.push(`${total.saved} saved.`);
      if (total.failed) lines.push(`${total.failed} could not be saved: ${problem}`);
      if (total.removed) lines.push(`${total.removed} not saved again, because master deleted the saved copy.`);
      Swal.fire(total.saved ? "Not everything was saved" : "Not saved", lines.join(" "), "warning");
    } else if (uids.length > 1) {
      Swal.fire({ toast: true, position: "top-end", icon: "success", title: `${uids.length} mails saved`, showConfirmButton: false, timer: 2500 });
    }
  }

  function markSaved(uids) {
    messages = messages.map((row) => (uids.has(row.uid) ? { ...row, saved: true } : row));
    if (selected && uids.has(selected.uid)) selected = { ...selected, saved: true };
  }

  async function deleteSavedCopy() {
    const message = selected;
    const result = await Swal.fire({
      title: "Delete this saved copy?",
      text: "It is removed for everyone, with its attachments, and will not be saved again. The mail in the mailbox stays.",
      icon: "warning",
      showCancelButton: true,
      confirmButtonText: "Delete",
      cancelButtonText: "Keep",
    });
    if (!result.isConfirmed) return;
    try {
      await mailFetch(`/saved/${message.savedId}`, { method: "DELETE" });
    } catch (error) {
      Swal.fire("Not deleted", mailErrorText(error), "error");
      return;
    }
    await loadMessages(folder);
  }

  async function editOutbox(row) {
    try {
      await composer.openFromOutbox(row.id);
    } catch (error) {
      Swal.fire("Unable to edit", mailErrorText(error), "error");
    }
    await refreshQuietly();
  }

  async function sendOutboxNow(row) {
    if (working) return;
    working = true;
    try {
      await mailPostOnce(`/outbox/${row.id}/send-now`, {});
      selectedSent = null;
      mobileRead = false;
    } catch (error) {
      Swal.fire("Not sent", mailErrorText(error), "error");
    } finally {
      working = false;
    }
    await refreshQuietly();
  }

  async function deleteOutbox(row) {
    const result = await Swal.fire({
      title: row.status === "failed" ? "Delete this failed mail?" : "Cancel this scheduled mail?",
      text: "The message is removed permanently.",
      icon: "warning",
      showCancelButton: true,
      confirmButtonText: "Delete",
      cancelButtonText: "Keep",
    });
    if (!result.isConfirmed) return;
    try {
      await mailFetch(`/outbox/${row.id}`, { method: "DELETE" });
      mobileRead = false;
    } catch (error) {
      Swal.fire("Not deleted", mailErrorText(error), "error");
    }
    await refreshQuietly();
  }

  function extractEmail(value) {
    return extractEmails(value)[0] || String(value || "").trim();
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

  async function downloadAttachment(att) {
    try {
      const data = await mailFetch(messagePath(selected, `/attachments/${att.index}`));
      downloadBase64File(data.filename, data.contentType, data.contentBase64);
    } catch (error) {
      Swal.fire("Download failed", error?.data?.message || error?.message, "error");
    }
  }

  async function previewAttachment(att) {
    try {
      const data = await mailFetch(messagePath(selected, `/attachments/${att.index}`));
      revokePreview();
      const kind = previewKind(data);
      preview = {
        filename: data.filename,
        kind,
        url: URL.createObjectURL(
          base64ToBlob(data.contentBase64, kind === "pdf" ? "application/pdf" : data.contentType),
        ),
      };
    } catch (error) {
      Swal.fire("Preview failed", error?.data?.message || error?.message, "error");
    }
  }

  function revokePreview() {
    if (preview?.url) URL.revokeObjectURL(preview.url);
    preview = null;
  }

  async function setFlag(message, field, value) {
    if (!canSelect) return false;
    try {
      await mailFetch(mailboxPath(`/messages/${message.uid}/flags`), {
        method: "PATCH",
        data: { folder, [field]: value },
      });
      patchRow(message.uid, { [field]: value });
      if (selected?.uid === message.uid) selected = { ...selected, [field]: value };
      return true;
    } catch (error) {
      Swal.fire("Update failed", error?.data?.message || error?.message, "error");
      return false;
    }
  }

  async function markUnreadSelected() {
    if (!selected || !(await setFlag(selected, "seen", false))) return;
    selected = null;
    mobileRead = false;
    loadMailUnread();
    loadFolders();
  }

  async function deleteSelected() {
    if (!selected || !canMutate) return;
    const message = selected;
    if (!(await confirmDelete(1))) return;
    try {
      await mailFetch(messagePath(message), { method: "DELETE" });
      selected = null;
      mobileRead = false;
      await refreshFolder();
    } catch (error) {
      Swal.fire("Delete failed", error?.data?.message || error?.message, "error");
    }
  }

  function openWebmail() {
    if (account?.webmailUrl) window.open(account.webmailUrl, "_blank");
  }

  function folderIcon(special) {
    return FOLDER_ICONS[special] || "ti-folder";
  }
</script>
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
    {#if account?.lastError}
      <div class="alert alert-warning">Last mailbox error: {account.lastError}</div>
    {/if}

    {#if accessDenied}
      <div class="card border-0 mail-empty-card">
        <div class="card-body text-center py-5">
          <span class="mail-empty-icon"><i class="ti ti-mail-off"></i></span>
          <h5 class="mt-3">Access denied</h5>
        </div>
      </div>
    {:else if !pageReady}
      <div class="mail-shell">
        <aside class="mail-rail">
          <div class="mail-account">
            <span class="mail-avatar mail-avatar-lg">?</span>
            <div class="mail-account-text">
              <strong>Mailbox</strong>
              <small>Loading...</small>
            </div>
          </div>
        </aside>
        <section class="mail-list-pane">
          <div class="mail-list">
            <div class="mail-status">Loading messages...</div>
          </div>
        </section>
        <section>
          <div class="mail-read-empty">
            <span class="mail-empty-icon"><i class="ti ti-mail-opened"></i></span>
            <h6>Select a message to read</h6>
          </div>
        </section>
      </div>
    {:else if isMaster && !mailboxUsers.length}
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
          <p class="text-muted mb-2">Ask master to enable your mailbox on the user form, then refresh this page.</p>
          <p class="text-muted small mb-0">Gmail needs an App Password. Company mail uses the IMAP/SMTP hosts from Settings.</p>
          {#if canSwitchMailbox}
            <button type="button" class="btn btn-outline-primary btn-sm mt-3" on:click={openMailboxModal}>Choose another mailbox</button>
          {/if}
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

          {#if canSwitchMailbox}
            <div class="mail-switcher">
              <span>View mailbox</span>
              <button type="button" class="mail-switcher-btn" on:click={openMailboxModal}>
                <span class="mail-switcher-current">
                  <strong>{selectedMailbox?.name || "Choose mailbox"}</strong>
                  <small>{selectedMailbox?.mailboxEmail || "Search a user mailbox"}</small>
                </span>
                <i class="ti ti-selector"></i>
              </button>
            </div>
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
            {#each railFolders as item}
              <button
                type="button"
                class="mail-folder"
                class:active={folderKey(item) === folder}
                on:click={() => loadMessages(folderKey(item))}
              >
                <i class="ti {folderIcon(item.special)}"></i>
                <span>{item.name}</span>
                {#if item.unseen}<em>{item.unseen}</em>{/if}
              </button>
            {/each}
            {#each outboxFolders as item}
              <button type="button" class="mail-folder" class:active={item.key === folder} on:click={() => loadMessages(item.key)}>
                <i class="ti {item.icon}"></i>
                <span>{item.name}</span>
                {#if item.count}<em class:quiet={item.key === "@scheduled"}>{item.count}</em>{/if}
              </button>
            {/each}
            <button type="button" class="mail-folder" class:active={isSavedView} on:click={() => loadMessages("@saved")}>
              <i class="ti ti-database"></i>
              <span>Saved</span>
            </button>
            {#if customFolders.length}
              <small class="mail-folder-heading">Folders</small>
              {#each customFolders as item (item.path)}
                <button type="button" class="mail-folder" class:active={item.path === folder} title={item.path} on:click={() => loadMessages(item.path)}>
                  <i class="ti ti-folder"></i>
                  <span>{item.name}</span>
                  {#if item.unseen}<em>{item.unseen}</em>{/if}
                </button>
              {/each}
            {/if}
          </nav>
        </aside>

        <section class="mail-list-pane">
          <div class="mail-list-toolbar">
            <div>
              <strong>{folderTitle}</strong>
              <small>
                {#if listTotal > loadedCount}
                  {loadedCount} of {listTotal} messages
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
            <input type="search" bind:value={search} on:input={onSearchInput} placeholder={isSavedView ? "Search words, client or order number" : `Search ${folderTitle}`} />
          </div>
          {#if isSavedView}
            <div class="mail-saved-filter">
              <label>From <input type="date" max="9999-12-31" bind:value={savedFrom} on:change={onSearchInput} /></label>
              <label>To <input type="date" max="9999-12-31" bind:value={savedTo} on:change={onSearchInput} /></label>
              {#if isMaster}
                <select bind:value={savedScope} on:change={() => loadMessages(folder)} aria-label="Whose saved mail">
                  <option value="all">All mailboxes</option>
                  <option value="one">{selectedMailbox?.name || "This mailbox"}</option>
                </select>
              {/if}
            </div>
            {#if importing}
              <div class="mail-saved-note">Older client mail is still being saved. More will appear here.</div>
            {/if}
          {/if}
          {#if canSelect && messages.length}
            <div class="mail-bulk">
              <label>
                <input type="checkbox" checked={allChecked} indeterminate={checked.size > 0 && !allChecked} on:change={toggleAll} />
                {checked.size ? `${checked.size} selected` : "Select all"}
              </label>
              {#if checked.size}
                <button class="mail-icon-btn" type="button" title="Mark as read" disabled={working} on:click={() => markChecked(true)}><i class="ti ti-mail-opened"></i></button>
                <button class="mail-icon-btn" type="button" title="Mark as unread" disabled={working} on:click={() => markChecked(false)}><i class="ti ti-mail"></i></button>
                {#if canSave}
                  <button class="mail-icon-btn" type="button" title={checkedUnsaved.length ? "Save a copy" : "Already saved"} disabled={saving || !checkedUnsaved.length} on:click={() => saveMails(checkedUnsaved)}><i class="ti ti-device-floppy"></i></button>
                {/if}
                <button class="mail-icon-btn" type="button" title="Delete" disabled={working} on:click={deleteChecked}><i class="ti ti-trash"></i></button>
                {#if folder !== "DRAFTS"}
                  <select disabled={working} aria-label="Move selected mail" on:change={(event) => onMovePicked(event, [...checked])}>
                    <option value="">Move to</option>
                    {#each moveTargets as item}<option value={folderKey(item)}>{item.name}</option>{/each}
                  </select>
                {/if}
              {/if}
            </div>
          {/if}

          <div class="mail-list" bind:this={mailListEl} on:scroll={onMailListScroll}>
            {#if loadingList}
              <div class="mail-status">Loading messages...</div>
            {:else if !messages.length}
              <div class="mail-status">{filtered ? "No matching messages." : isSavedView ? "No saved mail yet. Client mail is saved automatically, and Save keeps any other mail." : `${folderTitle} is empty.`}</div>
            {:else}
              {#each messages as row (rowKey(row))}
                {@const person = (row.savedId ? row.direction === "out" : showRecipient) ? row.to || row.toEmail : row.from}
                <div class="mail-row-wrap" class:active={(selected || selectedSent) && rowKey(selected || selectedSent) === rowKey(row)}>
                {#if canSelect}
                  <input type="checkbox" checked={checked.has(row.uid)} on:change={() => toggleChecked(row.uid)} aria-label="Select {row.subject || 'mail'}" />
                {/if}
                <button
                  type="button"
                  class="mail-row"
                  class:unread={!row.seen && listSource === "imap"}
                  on:click={() => openMessage(row)}
                >
                  <span class="mail-avatar">{initials(person)}</span>
                  <span class="mail-row-body">
                    <span class="mail-row-top">
                      <strong>{row.savedId && row.direction === "out" ? "To: " : ""}{displayName(person)}</strong>
                      <small>{formatMailDate(row.date || row.sendAt || row.createdAt)}</small>
                    </span>
                    <span class="mail-row-subject">
                      {#if row.flagged}<i class="ti ti-star-filled mail-star"></i>{/if}
                      {row.subject || "(No subject)"}
                      {#if row.hasAttachment || row.attachmentCount}<i class="ti ti-paperclip"></i>{/if}
                      {#if row.saved && !row.savedId}<i class="ti ti-database mail-saved-icon" title="Saved"></i>{/if}
                    </span>
                    {#if row.savedId}
                      <small class="mail-row-info">
                        {[row.clientName, row.orderId && `Order #${row.orderId}`, (isMaster && savedScope === "all") || mailboxUsers.length > 1 ? `${row.mailboxEmail || row.mailboxName}` : ""].filter(Boolean).join(" · ")}
                      </small>
                    {/if}
                    {#if row.success === false || row.status === "failed"}<span class="mail-fail">{row.error || "Failed"}</span>{/if}
                  </span>
                  {#if !row.seen && listSource === "imap"}<span class="mail-unread-dot"></span>{/if}
                </button>
                </div>
              {/each}
            {/if}
            {#if !loadingList && loadingMore}
              <div class="mail-load-more">Loading more...</div>
            {:else if !loadingList && hasMore}
              <div class="mail-load-more">Scroll for older mail</div>
            {:else if !loadingList && loadedCount > 0 && !filtered}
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
              <div class="mail-read-actions">
                {#if canSend}
                  <button class="btn btn-sm btn-outline-primary" type="button" on:click={() => replySelected(false)}>Reply</button>
                  <button class="btn btn-sm btn-outline-primary" type="button" on:click={() => replySelected(true)}>Reply all</button>
                  <button class="btn btn-sm btn-outline-secondary" type="button" on:click={forwardSelected} disabled={preparingForward}>{preparingForward ? "Preparing..." : "Forward"}</button>
                {/if}
                {#if selected.savedId}
                  {#if isMaster}
                    <button class="btn btn-sm btn-outline-danger" type="button" on:click={deleteSavedCopy}>Delete saved copy</button>
                  {/if}
                {:else if selected.saved}
                  <span class="mail-saved-label"><i class="ti ti-database"></i>Saved</span>
                {:else if canSave}
                  <button class="btn btn-sm btn-outline-secondary" type="button" title="Keep a copy, even if this mail is deleted from the mailbox" disabled={saving} on:click={() => saveMails([selected.uid])}>{saving ? "Saving..." : "Save"}</button>
                {/if}
                {#if canSelect}
                  {#if folder === "JUNK"}
                    <button class="btn btn-sm btn-outline-secondary" type="button" disabled={working} on:click={() => moveMessages([selected.uid], "INBOX")}>Not spam</button>
                  {:else if folder === "TRASH"}
                    <button class="btn btn-sm btn-outline-secondary" type="button" disabled={working} on:click={() => moveMessages([selected.uid], "INBOX")}>Restore to Inbox</button>
                  {/if}
                  <select class="mail-move" disabled={working} aria-label="Move this mail" on:change={(event) => onMovePicked(event, [selected.uid])}>
                    <option value="">Move to</option>
                    {#each moveTargets as item}<option value={folderKey(item)}>{item.name}</option>{/each}
                  </select>
                  <button class="mail-icon-btn" type="button" title="Star" on:click={() => setFlag(selected, "flagged", !selected.flagged)}>
                    <i class="ti {selected.flagged ? "ti-star-filled" : "ti-star"}"></i>
                  </button>
                  <button class="mail-icon-btn" type="button" title="Mark unread" on:click={markUnreadSelected}>
                    <i class="ti ti-mail"></i>
                  </button>
                  <button class="mail-icon-btn" type="button" title="Delete" on:click={deleteSelected}>
                    <i class="ti ti-trash"></i>
                  </button>
                {/if}
              </div>
            </div>
            <div class="mail-read-meta">
              <span class="mail-avatar">{initials(selected.from)}</span>
              <div>
                <strong>{displayName(selected.from)}</strong>
                <div class="mail-meta-line">From: {selected.from}</div>
                <div class="mail-meta-line">To: {selected.to}</div>
                {#if selected.cc}<div class="mail-meta-line">Cc: {selected.cc}</div>{/if}
                {#if selected.bcc}<div class="mail-meta-line">Bcc: {selected.bcc}</div>{/if}
                {#if selected.clientName}<div class="mail-meta-line">Client: {selected.clientName}</div>{/if}
                {#if selected.orderId}<div class="mail-meta-line">Order: <a href="/admin/order/{selected.orderId}">#{selected.orderId}</a></div>{/if}
                {#if selected.savedId && (isMaster || mailboxUsers.length > 1)}<div class="mail-meta-line">Mailbox: {selected.mailboxEmail || selected.mailboxName}</div>{/if}
              </div>
            </div>
            <div class="mail-body">
              {#if selected.html}
                {#key rowKey(selected)}
                  <MailHtmlFrame html={selected.html} />
                {/key}
              {:else}
                <pre class="mb-0 mail-plain">{selected.text}</pre>
              {/if}
              {#if visibleAttachments.length}
                <div class="mail-attachments">
                  <div class="fw-semibold mb-2">Attachments</div>
                  {#each visibleAttachments as att}
                    <button type="button" class="mail-attach-chip" on:click={() => (previewKind(att) ? previewAttachment(att) : downloadAttachment(att))}>
                      <i class="ti ti-paperclip"></i>{att.filename}
                      <small>{formatBytes(att.size)}</small>
                    </button>
                    <button type="button" class="mail-attach-chip" on:click={() => downloadAttachment(att)}>Download</button>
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
                <small>{formatFullDate(selectedSent.sendAt || selectedSent.createdAt)}</small>
              </div>
              {#if listSource === "outbox" && !selectedSent.old && selectedSent.status !== "sending"}
                <div class="mail-read-actions">
                  <button class="btn btn-sm btn-outline-primary" type="button" disabled={working} on:click={() => editOutbox(selectedSent)}>Edit</button>
                  <button class="btn btn-sm btn-primary" type="button" disabled={working} on:click={() => sendOutboxNow(selectedSent)}>{selectedSent.status === "failed" ? "Send again" : "Send now"}</button>
                  <button class="mail-icon-btn" type="button" title="Delete" on:click={() => deleteOutbox(selectedSent)}><i class="ti ti-trash"></i></button>
                </div>
              {/if}
            </div>
            <div class="mail-read-meta">
              <span class="mail-avatar">{initials(selectedSent.toEmail)}</span>
              <div>
                <strong>{displayName(selectedSent.toEmail)}</strong>
                <div class="mail-meta-line">From: {selectedSent.fromEmail || account.mailboxEmail}</div>
                <div class="mail-meta-line">To: {selectedSent.toEmail}</div>
                {#if selectedSent.ccEmail}<div class="mail-meta-line">Cc: {selectedSent.ccEmail}</div>{/if}
                {#if selectedSent.orderId}<div class="mail-meta-line">Order: <a href="/admin/order/{selectedSent.orderId}">#{selectedSent.orderId}</a></div>{/if}
                <div class="mail-meta-line">
                  Status:
                  {#if selectedSent.success}
                    <span class="text-success">Sent</span>
                  {:else if selectedSent.status === "sending"}
                    <span>Sending</span>
                  {:else if selectedSent.status === "scheduled"}
                    <span>Will be sent {formatFullDate(selectedSent.sendAt)}</span>
                  {:else}
                    <span class="text-danger">{selectedSent.error || "Failed"}</span>
                  {/if}
                </div>
              </div>
            </div>
            <div class="mail-status">
              {#if listSource === "log"}
                This mailbox Sent folder could not be opened, so only the delivery log is shown.
              {:else if selectedSent.old}
                This mail failed before messages were kept for resending. Write it again to send it.
              {:else}
                {#if selectedSent.attachmentCount}{selectedSent.attachmentCount} attachment{selectedSent.attachmentCount === 1 ? "" : "s"}. {/if}Choose Edit to read or change the message.
              {/if}
            </div>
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

<svelte:window on:keydown={(e) => showMailboxModal && e.key === "Escape" && closeMailboxModal()} />

{#if showMailboxModal}
  <div class="mail-switch-overlay" use:portal on:click={closeMailboxModal} role="presentation">
    <div class="mail-switch-modal" on:click|stopPropagation role="dialog" aria-modal="true" aria-labelledby="mail-switch-title">
      <div class="mail-switch-head">
        <h5 id="mail-switch-title" class="mb-0">View mailbox</h5>
        <button type="button" class="btn-close" on:click={closeMailboxModal} aria-label="Close"></button>
      </div>
      <div class="mail-switch-search">
        <i class="ti ti-search"></i>
        <input type="search" class="form-control form-control-sm" bind:value={mailboxSearch} placeholder="Search name or email…" autocomplete="off" />
      </div>
      <div class="mail-switch-list">
        {#if filteredMailboxUsers.length === 0}
          <p class="mail-switch-empty">No mailboxes found.</p>
        {:else}
          {#each filteredMailboxUsers as row (row.id)}
            <button type="button" class="mail-switch-row" class:is-current={Number(row.id) === Number(selectedAccountId)} on:click={() => selectMailbox(row.id)}>
              <span class="mail-switch-name">{row.name}</span>
              <span class="mail-switch-meta">{row.mailboxEmail}</span>
            </button>
          {/each}
        {/if}
      </div>
    </div>
  </div>
{/if}

<MailCompose
  bind:this={composer}
  account={composeAccount}
  on:drafts={() => folder === "DRAFTS" && refreshQuietly()}
  on:outbox={() => (isOutbox ? refreshQuietly() : loadOutbox())}
/>

{#if preview}
  <div class="mail-preview-overlay" use:portal on:click={revokePreview} role="presentation">
    <div class="mail-preview-modal" on:click|stopPropagation role="dialog" aria-modal="true">
      <div class="mail-switch-head">
        <h5 class="mb-0">{preview.filename}</h5>
        <button type="button" class="btn-close" on:click={revokePreview} aria-label="Close"></button>
      </div>
      <div class="mail-preview-body">
        {#if preview.kind === "image"}
          <img src={preview.url} alt={preview.filename} />
        {:else}
          <iframe title={preview.filename} src={preview.url}></iframe>
        {/if}
      </div>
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
  .mail-switcher > span {
    font-size: 11px;
    font-weight: 700;
    color: #8b95a5;
    text-transform: uppercase;
    letter-spacing: 0.04em;
  }
  .mail-switcher-btn {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
    width: 100%;
    border: 1px solid #e6eaf0;
    border-radius: 8px;
    padding: 8px 10px;
    background: #fff;
    text-align: left;
    cursor: pointer;
  }
  .mail-switcher-btn:hover {
    border-color: #cfd6e2;
    background: #f8fafc;
  }
  .mail-switcher-current {
    min-width: 0;
    display: flex;
    flex-direction: column;
    gap: 1px;
  }
  .mail-switcher-current strong,
  .mail-switcher-current small {
    display: block;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .mail-switcher-current strong {
    font-size: 12px;
    font-weight: 600;
    color: #1e293b;
  }
  .mail-switcher-current small {
    font-size: 11px;
    color: #8b95a5;
  }
  .mail-switcher-btn i {
    color: #94a3b8;
    font-size: 16px;
    flex-shrink: 0;
  }
  :global(.mail-switch-overlay) {
    position: fixed;
    inset: 0;
    z-index: 1090;
    background: rgba(15, 23, 42, 0.45);
    display: flex;
    align-items: flex-start;
    justify-content: center;
    padding: 12vh 16px 24px;
  }
  :global(.mail-switch-modal) {
    width: 100%;
    max-width: 420px;
    background: #fff;
    border-radius: 10px;
    box-shadow: 0 16px 40px rgba(15, 23, 42, 0.18);
    overflow: hidden;
  }
  :global(.mail-switch-head) {
    display: flex;
    align-items: center;
    justify-content: space-between;
    padding: 14px 16px 10px;
    border-bottom: 1px solid #eee;
  }
  :global(.mail-switch-head h5) {
    font-size: 16px;
    font-weight: 650;
  }
  :global(.mail-switch-search) {
    position: relative;
    padding: 10px 16px;
  }
  :global(.mail-switch-search i) {
    position: absolute;
    left: 26px;
    top: 50%;
    transform: translateY(-50%);
    color: #94a3b8;
    font-size: 14px;
  }
  :global(.mail-switch-search input) {
    padding-left: 28px;
  }
  :global(.mail-switch-list) {
    max-height: 360px;
    overflow: auto;
    padding: 0 8px 8px;
  }
  :global(.mail-switch-row) {
    width: 100%;
    display: flex;
    flex-direction: column;
    align-items: flex-start;
    gap: 2px;
    padding: 9px 10px;
    border: 0;
    border-radius: 8px;
    background: transparent;
    text-align: left;
    cursor: pointer;
  }
  :global(.mail-switch-row:hover:not(:disabled)) {
    background: #f8fafc;
  }
  :global(.mail-switch-row.is-current) {
    background: #fff1f0;
  }
  :global(.mail-switch-name) {
    font-size: 13px;
    font-weight: 600;
    color: #1e293b;
  }
  :global(.mail-switch-meta) {
    font-size: 11px;
    color: #64748b;
  }
  :global(.mail-switch-empty) {
    margin: 18px 0;
    text-align: center;
    font-size: 13px;
    color: #94a3b8;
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

  .mail-folder-heading { padding: 10px 12px 2px; color: #8b95a5; font-weight: 700; }
  .mail-folder span { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .mail-folder em.quiet { background: #8b95a5; }
  .mail-bulk { display: flex; align-items: center; gap: 6px; min-height: 42px; padding: 0 16px 8px; font-size: 12px; color: #5b6472; }
  .mail-bulk label { display: inline-flex; align-items: center; gap: 8px; margin: 0 auto 0 0; }
  .mail-bulk select, .mail-move { height: 34px; max-width: 110px; border: 1px solid #e6eaf0; border-radius: 8px; background: #fff; font-size: 12px; }
  .mail-row-wrap { display: flex; align-items: center; border-bottom: 1px solid #f1f3f6; }
  .mail-row-wrap > input { flex-shrink: 0; margin-left: 16px; }
  .mail-row-wrap .mail-row { min-width: 0; flex: 1; border-bottom: 0; background: transparent; }
  .mail-row-wrap:hover { background: #fafbfc; }
  .mail-row-wrap.active { background: #fff5f3; }
  .mail-rail { overflow: auto; }
  .mail-read-actions { display: flex; flex-wrap: wrap; gap: 6px; align-items: center; }
  .mail-star { color: #f5b301; }
  .mail-saved-filter { display: flex; flex-wrap: wrap; gap: 8px; padding: 0 16px 10px; font-size: 12px; color: #5b6472; }
  .mail-saved-filter label { display: inline-flex; align-items: center; gap: 6px; margin: 0; }
  .mail-saved-filter input, .mail-saved-filter select { height: 32px; padding: 0 6px; border: 1px solid #e6eaf0; border-radius: 8px; background: #fff; font-size: 12px; }
  .mail-saved-note { margin: 0 16px 10px; padding: 8px 12px; border-radius: 8px; background: #f8f9fb; color: #5b6472; font-size: 12px; }
  .mail-saved-icon { color: #8b95a5; }
  .mail-saved-label { display: inline-flex; align-items: center; gap: 4px; padding: 0 6px; color: #5b6472; font-size: 12px; }
  .mail-row-info { display: block; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; margin-top: 2px; color: #8b95a5; font-size: 11px; }
  .mail-preview-overlay { position: fixed; inset: 0; z-index: 1100; background: rgba(15, 23, 42, 0.5); display: flex; align-items: center; justify-content: center; padding: 24px; }
  .mail-preview-modal { width: min(860px, 100%); background: #fff; border-radius: 12px; overflow: hidden; }
  .mail-preview-body { padding: 16px; max-height: 75vh; overflow: auto; }
  .mail-preview-body img, .mail-preview-body iframe { width: 100%; min-height: 60vh; border: 0; }
  @media (max-width: 900px) { .mail-folders { flex-wrap: wrap; } }
</style>
