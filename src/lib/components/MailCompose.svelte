<script>
  import { createEventDispatcher, onDestroy, onMount } from "svelte";
  import Swal from "sweetalert2";
  import MailQuillEditor from "$lib/components/MailQuillEditor.svelte";
  import MailRecipientInput from "$lib/components/MailRecipientInput.svelte";
  import MediaPickerModal from "$lib/components/MediaPickerModal.svelte";
  import { canUseMediaLibrary } from "$lib/utils/auth";
  import {
    base64ToFile,
    extractEmails,
    fileToBase64,
    formatBytes,
    htmlToText,
    mailErrorText,
    mailFetch,
    mailPostOnce,
    storedFile,
    textToHtml,
    toMailHtml,
  } from "$lib/utils/mailApi";

  export let account = null;

  const dispatch = createEventDispatcher();
  const MAX_ATTACH_BYTES = 8 * 1024 * 1024;
  const MAX_ATTACH_FILES = 8;
  const AUTOSAVE_MS = 30000;
  const UNDO_SECONDS = 10;
  const DEFAULT_REMIND_DAYS = 3;
  const NEEDS_ANSWER = /\b(proforma|quotation|quote|PI)\b/i;

  let visible = false;
  let compose = emptyCompose();
  let attachments = [];
  let vars = {};
  /** Addresses offered under "To", for clients with several contacts. */
  let contacts = [];
  let start = null;
  let normalized = false;
  let sending = false;
  let saving = null;
  let draftStatus = "";
  let autosaveTimer;
  let remind = false;
  let remindDays = DEFAULT_REMIND_DAYS;
  let remindTouched = false;
  let scheduling = false;
  let sendAt = "";
  let templates = [];
  let templatesLoaded = false;
  let selectedTemplateId = "";
  let orderFiles = null;
  let loadingFiles = false;
  let showMedia = false;
  let undo = null;
  let undoTimer;

  $: attachBytes = attachments.reduce((sum, file) => sum + (file.size || 0), 0);
  $: selectedTemplate = templates.find((row) => String(row.id) === String(selectedTemplateId)) || null;
  $: usedAddresses = extractEmails(`${compose.to}, ${compose.cc}, ${compose.bcc}`).map((email) => email.toLowerCase());
  $: unusedContacts = contacts.filter((email) => !usedAddresses.includes(email.toLowerCase()));
  $: slotsLeft = MAX_ATTACH_FILES - attachments.length;
  $: if (!remindTouched) remind = !compose.inReplyTo && NEEDS_ANSWER.test(compose.subject);

  onMount(() => {
    autosaveTimer = setInterval(() => {
      if (visible && isChanged()) saveDraft({ quiet: true });
    }, AUTOSAVE_MS);
  });

  onDestroy(() => {
    clearInterval(autosaveTimer);
    clearInterval(undoTimer);
  });

  function emptyCompose(prefill = {}) {
    return {
      to: prefill.to || "",
      cc: prefill.cc || "",
      bcc: prefill.bcc || "",
      subject: prefill.subject || "",
      html: prefill.html || textToHtml(prefill.text),
      orderId: prefill.orderId || null,
      inReplyTo: prefill.inReplyTo || "",
      draftUid: prefill.draftUid || null,
    };
  }

  export function isOpen() {
    return visible;
  }

  /** Opens the window. `unsaved` marks content that exists nowhere else, so it is saved at once. */
  export async function open(prefill = {}) {
    if (visible && !(await close())) return;
    compose = emptyCompose(prefill);
    vars = prefill.vars || {};
    contacts = prefill.contacts || [];
    attachments = prefill.files || [];
    selectedTemplateId = "";
    draftStatus = "";
    scheduling = false;
    sendAt = "";
    orderFiles = null;
    remindTouched = prefill.remindAfterDays !== undefined;
    remind = !!prefill.remindAfterDays;
    remindDays = prefill.remindAfterDays || DEFAULT_REMIND_DAYS;
    normalized = false;
    start = snapshot();
    visible = true;
    if (!templatesLoaded) loadTemplates();
    if (prefill.unsaved) {
      start = { ...start, head: null };
      await saveDraft({ quiet: true });
    }
  }

  /** Takes a waiting or failed mail out of the outbox and opens it for editing. */
  export async function openFromOutbox(id) {
    if (visible && !(await close())) return;
    const { mail } = await mailPostOnce(`/outbox/${id}/withdraw`, {});
    await open({
      ...mail,
      remindAfterDays: mail.remindAfterDays || 0,
      files: (mail.attachments || []).map((item) =>
        base64ToFile(item.filename, item.contentType, item.contentBase64),
      ),
      unsaved: true,
    });
  }

  function headText() {
    return JSON.stringify([compose.to, compose.cc, compose.bcc, compose.subject, Number(compose.orderId) || null]);
  }

  function snapshot() {
    return { head: headText(), subject: compose.subject, text: htmlToText(compose.html), attachments };
  }

  function isChanged() {
    return (
      headText() !== start.head ||
      htmlToText(compose.html) !== start.text ||
      attachments !== start.attachments
    );
  }

  // The editor may rewrite the first content it receives. That is not a change by the user.
  function onEditorLoaded(event) {
    if (normalized) return;
    normalized = true;
    start = { ...start, text: htmlToText(event.detail) };
  }

  function addContact(email) {
    const to = compose.to.trim().replace(/[,;]+$/, "");
    compose.to = to ? `${to}, ${email}` : email;
  }

  async function loadTemplates() {
    try {
      templates = (await mailFetch("/templates")) || [];
      templatesLoaded = true;
    } catch {
      /* loaded again the next time compose opens */
    }
  }

  function fillTemplate(value) {
    const values = { ...vars, orderNo: compose.orderId ? `#${compose.orderId}` : "" };
    return String(value || "").replace(/\{\{\s*(\w+)\s*\}\}/g, (match, key) => values[key] || match);
  }

  function unfilledPlaceholders() {
    const found = `${compose.subject} ${htmlToText(compose.html)}`.match(/\{\{\s*\w+\s*\}\}/g);
    return [...new Set(found || [])];
  }

  function applyTemplate() {
    // selectedTemplate is not updated yet while the change event runs.
    const tpl = templates.find((row) => String(row.id) === String(selectedTemplateId));
    if (!tpl) return;
    const body = textToHtml(fillTemplate(tpl.body));
    const isNewMail = !compose.inReplyTo && !compose.draftUid;
    const bodyUntouched = isNewMail && htmlToText(compose.html) === start.text;
    const subjectUntouched = isNewMail && compose.subject === start.subject;
    compose = {
      ...compose,
      subject: !compose.subject || subjectUntouched ? fillTemplate(tpl.subject) : compose.subject,
      html: bodyUntouched ? body : `${body}<br>${compose.html}`,
    };
  }

  async function saveAsTemplate() {
    const body = htmlToText(compose.html);
    if (!compose.subject.trim() || !body) {
      Swal.fire("Missing fields", "Write a subject and message first.", "warning");
      return;
    }
    await editTemplate({ subject: compose.subject.trim(), body });
  }

  async function editTemplate(tpl) {
    const field = (id, tag, label, max) =>
      `<label class="form-label d-block text-start mt-2" for="${id}">${label}</label>` +
      (tag === "textarea"
        ? `<textarea id="${id}" class="form-control" rows="8" maxlength="${max}"></textarea>`
        : `<input id="${id}" class="form-control" maxlength="${max}" />`);
    const result = await Swal.fire({
      title: tpl.id ? "Edit template" : "Save as template",
      html:
        '<p class="small text-muted mb-0">Everyone who can send mail will see it. Use {{clientName}}, {{orderNo}} or {{piNo}} where details change.</p>' +
        field("mail-tpl-name", "input", "Name", 120) +
        field("mail-tpl-subject", "input", "Subject", 250) +
        field("mail-tpl-body", "textarea", "Message", 20000),
      showCancelButton: true,
      confirmButtonText: "Save",
      showLoaderOnConfirm: true,
      didOpen: (popup) => {
        popup.querySelector("#mail-tpl-name").value = tpl.name || "";
        popup.querySelector("#mail-tpl-subject").value = tpl.subject || "";
        popup.querySelector("#mail-tpl-body").value = tpl.body || "";
      },
      preConfirm: async () => {
        const read = (id) => document.getElementById(id).value.trim();
        const data = { name: read("mail-tpl-name"), subject: read("mail-tpl-subject"), body: read("mail-tpl-body") };
        if (!data.name || !data.subject || !data.body) {
          Swal.showValidationMessage("Fill in the name, subject and message.");
          return false;
        }
        try {
          if (tpl.id) await mailFetch(`/templates/${tpl.id}`, { method: "PUT", data });
          else await mailPostOnce("/templates", data);
          return true;
        } catch (error) {
          Swal.showValidationMessage(textToHtml(mailErrorText(error, "Template not saved.")));
          return false;
        }
      },
    });
    if (result.isConfirmed) await loadTemplates();
  }

  async function deleteTemplate() {
    const tpl = selectedTemplate;
    if (!tpl) return;
    const result = await Swal.fire({
      title: "Delete template?",
      text: `"${tpl.name}" will be removed for everyone.`,
      icon: "warning",
      showCancelButton: true,
      confirmButtonText: "Delete",
    });
    if (!result.isConfirmed) return;
    try {
      await mailFetch(`/templates/${tpl.id}`, { method: "DELETE" });
      templates = templates.filter((row) => row.id !== tpl.id);
      selectedTemplateId = "";
    } catch (error) {
      Swal.fire("Template not deleted", mailErrorText(error), "error");
    }
  }

  function attachmentProblem(files) {
    if (files.length > MAX_ATTACH_FILES) return `Attach up to ${MAX_ATTACH_FILES} files.`;
    const total = files.reduce((sum, file) => sum + (file.size || 0), 0);
    return total > MAX_ATTACH_BYTES ? "Keep total attachments under 8 MB." : "";
  }

  function addFiles(files) {
    const next = [...attachments, ...files];
    const problem = attachmentProblem(next);
    if (problem) {
      Swal.fire("Attachment limit", problem, "warning");
      return;
    }
    attachments = next;
  }

  function onAttach(event) {
    const files = Array.from(event.target.files || []);
    event.target.value = "";
    addFiles(files);
  }

  async function addStoredFiles(items) {
    loadingFiles = true;
    try {
      addFiles(await Promise.all(items.map((item) => storedFile(item.url, item.name))));
    } catch (error) {
      Swal.fire("File not attached", mailErrorText(error), "error");
    } finally {
      loadingFiles = false;
    }
  }

  async function toggleOrderFiles() {
    if (orderFiles) {
      orderFiles = null;
      return;
    }
    const orderId = Number(compose.orderId);
    loadingFiles = true;
    try {
      const files = await mailFetch(`/orders/${orderId}/files`);
      if (Number(compose.orderId) === orderId) orderFiles = files || [];
    } catch (error) {
      Swal.fire("Order files not available", mailErrorText(error), "error");
    } finally {
      loadingFiles = false;
    }
  }

  async function payload() {
    const files = [];
    for (const file of attachments) {
      files.push({
        filename: file.name,
        contentType: file.type || "application/octet-stream",
        contentBase64: await fileToBase64(file),
      });
    }
    return {
      accountId: account?.id || undefined,
      to: compose.to.trim().replace(/[,;]+$/, ""),
      cc: compose.cc.trim().replace(/[,;]+$/, ""),
      bcc: compose.bcc.trim().replace(/[,;]+$/, ""),
      subject: compose.subject.trim(),
      html: toMailHtml(compose.html),
      text: htmlToText(compose.html),
      orderId: Number(compose.orderId) || undefined,
      inReplyTo: compose.inReplyTo || undefined,
      draftUid: compose.draftUid || undefined,
      attachments: files,
    };
  }

  /** Returns true when the draft is stored. Quiet saves report in the footer only. */
  async function saveDraft({ quiet = false } = {}) {
    if (saving) await saving;
    if (sending) return false;
    const problem = attachmentProblem(attachments);
    if (problem) {
      if (!quiet) Swal.fire("Attachment limit", problem, "warning");
      return false;
    }
    const run = async () => {
      const saved = snapshot();
      try {
        const data = await mailPostOnce("/drafts", await payload());
        compose.draftUid = data.uid || null;
        start = saved;
        const time = new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
        draftStatus = `Draft saved ${time}`;
        dispatch("drafts");
        return true;
      } catch (error) {
        draftStatus = "Draft not saved";
        if (!quiet) Swal.fire("Draft not saved", mailErrorText(error), "error");
        return false;
      }
    };
    saving = run();
    try {
      return await saving;
    } finally {
      saving = null;
    }
  }

  async function send() {
    if (sending) return;
    if (!compose.to.trim() || !compose.subject.trim()) {
      Swal.fire("Missing fields", "To and subject are required.", "warning");
      return;
    }
    const placeholders = unfilledPlaceholders();
    if (placeholders.length) {
      Swal.fire("Template not complete", `Replace ${placeholders.join(", ")} before sending.`, "warning");
      return;
    }
    const problem = attachmentProblem(attachments);
    if (problem) {
      Swal.fire("Attachment limit", problem, "warning");
      return;
    }
    const when = scheduling ? new Date(sendAt) : null;
    if (when && !(when.getTime() > Date.now())) {
      Swal.fire("Choose a time", "Pick a date and time in the future.", "warning");
      return;
    }
    const days = Math.round(Number(remindDays));
    if (remind && !(days >= 1 && days <= 60)) {
      Swal.fire("Reminder", "Choose between 1 and 60 days.", "warning");
      return;
    }
    sending = true;
    try {
      // A save in progress decides which draft must be removed after sending.
      if (saving) await saving;
      const result = await mailPostOnce("/send", {
        ...(await payload()),
        remindAfterDays: remind ? days : undefined,
        ...(when ? { sendAt: when.toISOString() } : { delaySeconds: UNDO_SECONDS }),
      });
      visible = false;
      if (when) {
        Swal.fire({
          toast: true,
          position: "top-end",
          icon: "success",
          title: `Scheduled for ${when.toLocaleString([], { dateStyle: "medium", timeStyle: "short" })}`,
          showConfirmButton: false,
          timer: 4000,
        });
      } else startUndo(result.id);
      dispatch("outbox");
      dispatch("drafts");
    } catch (error) {
      Swal.fire(
        "Send failed",
        error?.data?.message
          ? mailErrorText(error)
          : "No confirmation came back from the server. Check Sent, Scheduled and Failed before sending again.",
        "error",
      );
    } finally {
      sending = false;
    }
  }

  function startUndo(id) {
    clearInterval(undoTimer);
    // Stop offering undo a second early, since the request also needs time to arrive.
    undo = { id, left: UNDO_SECONDS - 1 };
    undoTimer = setInterval(() => {
      if (!undo || undo.left <= 1) endUndo();
      else undo = { ...undo, left: undo.left - 1 };
    }, 1000);
  }

  function endUndo() {
    clearInterval(undoTimer);
    undo = null;
  }

  async function undoSend() {
    const { id } = undo;
    endUndo();
    try {
      await openFromOutbox(id);
    } catch (error) {
      Swal.fire("Too late to undo", mailErrorText(error), "info");
    }
  }

  /** Returns true when the window closed. */
  export async function close() {
    if (sending) return false;
    if (saving) await saving;
    if (!isChanged()) {
      visible = false;
      return true;
    }
    const result = await Swal.fire({
      title: "Save draft?",
      text: "Keep this message in Drafts before closing?",
      icon: "question",
      showCancelButton: true,
      showDenyButton: true,
      confirmButtonText: "Save draft",
      denyButtonText: compose.draftUid ? "Delete draft" : "Discard",
      cancelButtonText: "Keep editing",
    });
    if (result.isConfirmed) {
      if (!(await saveDraft())) return false;
      visible = false;
      return true;
    }
    if (!result.isDenied) return false;
    if (saving) await saving;
    const uid = compose.draftUid;
    visible = false;
    if (uid) {
      try {
        const accountQuery = account?.id ? `&accountId=${account.id}` : "";
        await mailFetch(`/messages/${uid}?folder=DRAFTS${accountQuery}`, { method: "DELETE" });
        dispatch("drafts");
      } catch (error) {
        Swal.fire("Draft not deleted", mailErrorText(error), "error");
      }
    }
    return true;
  }

  function toggleSchedule() {
    scheduling = !scheduling;
    if (!scheduling || sendAt) return;
    const next = new Date();
    next.setDate(next.getDate() + 1);
    next.setHours(9, 0, 0, 0);
    sendAt = localInputValue(next);
  }

  function localInputValue(date) {
    return new Date(date.getTime() - date.getTimezoneOffset() * 60000).toISOString().slice(0, 16);
  }
</script>

{#if visible}
  <div class="mail-compose-backdrop" on:click={close} role="presentation"></div>
  <div class="mail-compose" role="dialog" aria-label="Compose mail">
    <div class="mail-compose-head">
      <strong>{compose.inReplyTo ? "Reply" : compose.draftUid ? "Draft" : "New message"}</strong>
      <button type="button" class="close-btn" on:click={close} aria-label="Close compose">
        <i class="ti ti-x"></i>
      </button>
    </div>
    <div class="mail-compose-body">
      {#if (account?.accounts || []).filter((row) => row.configured).length > 1}
        <label class="field">
          <span>From</span>
          <select
            value={account?.id || ""}
            on:change={(event) => {
              const next = (account.accounts || []).find((row) => String(row.id) === event.currentTarget.value);
              if (next) account = { ...next, accounts: account.accounts };
            }}
          >
            {#each (account.accounts || []).filter((row) => row.configured) as row (row.id)}
              <option value={row.id}>{row.displayName || row.mailboxEmail} · {row.mailboxEmail}</option>
            {/each}
          </select>
        </label>
      {/if}
      <div class="field"><span>To</span><MailRecipientInput bind:value={compose.to} label="To" placeholder="Client name or email" /></div>
      {#if unusedContacts.length}
        <div class="contacts">
          <span>Add client contact:</span>
          {#each unusedContacts as email (email)}
            <button type="button" on:click={() => addContact(email)}><i class="ti ti-plus"></i>{email}</button>
          {/each}
        </div>
      {/if}
      <div class="field"><span>Cc</span><MailRecipientInput bind:value={compose.cc} label="Cc" placeholder="Optional" /></div>
      <div class="field"><span>Bcc</span><MailRecipientInput bind:value={compose.bcc} label="Bcc" placeholder="Optional" /></div>
      <label class="field"><span>Subject</span><input bind:value={compose.subject} maxlength="250" placeholder="Subject" /></label>
      <label class="field">
        <span>Order</span>
        <input type="number" min="1" bind:value={compose.orderId} on:input={() => (orderFiles = null)} placeholder="Order number (optional)" />
      </label>
      <label class="field">
        <span>Template</span>
        <select bind:value={selectedTemplateId} on:change={applyTemplate}>
          <option value="">Choose a template</option>
          {#each templates as tpl}
            <option value={tpl.id}>{tpl.name}</option>
          {/each}
        </select>
      </label>
      <div class="template-actions">
        <button type="button" class="btn btn-link btn-sm p-0" on:click={saveAsTemplate}>Save as template</button>
        {#if selectedTemplate?.canEdit}
          <button type="button" class="btn btn-link btn-sm p-0" on:click={() => editTemplate(selectedTemplate)}>Edit template</button>
          <button type="button" class="btn btn-link btn-sm p-0 text-danger" on:click={deleteTemplate}>Delete template</button>
        {/if}
      </div>
      <MailQuillEditor bind:html={compose.html} on:loaded={onEditorLoaded} />
      {#if account?.signature}
        <div class="signature">Signature: {account.signature}</div>
      {/if}
      <div class="files">
        <label class="file-btn">
          <i class="ti ti-paperclip"></i>Attach files
          <input type="file" multiple on:change={onAttach} />
        </label>
        {#if compose.orderId}
          <button type="button" class="file-btn" on:click={toggleOrderFiles} disabled={loadingFiles}>
            <i class="ti ti-folder"></i>Order files
          </button>
        {/if}
        {#if canUseMediaLibrary()}
          <button type="button" class="file-btn" on:click={() => (showMedia = true)} disabled={loadingFiles || slotsLeft < 1}>
            <i class="ti ti-photo"></i>Media library
          </button>
        {/if}
        <small>{loadingFiles ? "Loading..." : `${formatBytes(attachBytes)} / 8 MB`}</small>
      </div>
      {#if orderFiles}
        <div class="order-files">
          {#each orderFiles as file (file.url)}
            <button type="button" on:click={() => addStoredFiles([file])} disabled={loadingFiles}>
              <i class="ti ti-plus"></i>{file.name}{#if file.title}<small>{file.title}</small>{/if}
            </button>
          {:else}
            <span class="text-muted small">This order has no files.</span>
          {/each}
        </div>
      {/if}
      {#if attachments.length}
        <div class="attached">
          {#each attachments as file, index}
            <span>
              {file.name}
              <button type="button" on:click={() => (attachments = attachments.filter((_, i) => i !== index))} aria-label="Remove {file.name}">×</button>
            </span>
          {/each}
        </div>
      {/if}
      <div class="options">
        <label>
          <input type="checkbox" bind:checked={remind} on:change={() => (remindTouched = true)} />
          Remind me if there is no reply in
        </label>
        <input type="number" min="1" max="60" bind:value={remindDays} disabled={!remind} aria-label="Days" />
        <span>days</span>
      </div>
      {#if scheduling}
        <div class="options">
          <label for="mail-send-at">Send on</label>
          <input id="mail-send-at" class="when" type="datetime-local" bind:value={sendAt} min={localInputValue(new Date())} />
        </div>
      {/if}
    </div>
    <div class="mail-compose-foot">
      <small>{saving ? "Saving draft..." : draftStatus}</small>
      <button class="btn btn-outline-secondary" type="button" on:click={() => saveDraft()} disabled={!!saving || sending}>Save draft</button>
      <button class="btn btn-outline-secondary" type="button" on:click={toggleSchedule} disabled={sending}>
        {scheduling ? "Send now instead" : "Send later"}
      </button>
      <button class="btn btn-primary" type="button" on:click={send} disabled={sending}>
        <i class="ti {scheduling ? 'ti-clock' : 'ti-send'} me-1"></i>{sending ? "Sending..." : scheduling ? "Schedule" : "Send"}
      </button>
    </div>
  </div>
{/if}

<MediaPickerModal bind:open={showMedia} maxSelect={slotsLeft} on:confirm={(event) => addStoredFiles(event.detail)} />

{#if undo}
  <div class="undo-bar" role="status">
    <span>Sending in {undo.left}s</span>
    <button type="button" on:click={undoSend}>Undo</button>
  </div>
{/if}

<style>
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
    width: min(680px, calc(100vw - 32px));
    max-height: calc(100vh - 48px);
    display: flex;
    flex-direction: column;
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
  .close-btn {
    border: 0;
    background: transparent;
    color: #fff;
  }
  .mail-compose-body {
    padding: 8px 16px;
    overflow: auto;
  }
  .field {
    display: flex;
    align-items: center;
    gap: 10px;
    border-bottom: 1px solid #f1f3f6;
    margin: 0;
    padding: 8px 0;
  }
  .field > span {
    width: 64px;
    flex-shrink: 0;
    color: #8b95a5;
    font-size: 13px;
  }
  .field > input,
  .field > select {
    border: 0;
    outline: 0;
    width: 100%;
    font-size: 14px;
    background: transparent;
  }
  .contacts {
    display: flex;
    align-items: center;
    flex-wrap: wrap;
    gap: 6px;
    padding: 8px 0;
    border-bottom: 1px solid #f1f3f6;
    color: #8b95a5;
    font-size: 12px;
  }
  .contacts button {
    display: inline-flex;
    align-items: center;
    gap: 4px;
    padding: 3px 10px;
    border: 1px solid #e6eaf0;
    border-radius: 999px;
    background: #f8f9fb;
    color: #374151;
  }
  .template-actions {
    display: flex;
    gap: 16px;
    padding: 4px 0;
  }
  .signature {
    font-size: 12px;
    color: #8b95a5;
    padding: 8px 0 0;
  }
  .files,
  .options {
    display: flex;
    align-items: center;
    flex-wrap: wrap;
    gap: 8px;
    padding: 8px 0;
    font-size: 13px;
  }
  .file-btn {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    margin: 0;
    padding: 6px 10px;
    border: 1px solid #e6eaf0;
    border-radius: 8px;
    background: #fff;
    cursor: pointer;
  }
  .file-btn input {
    display: none;
  }
  .options label {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    margin: 0;
  }
  .options input[type="number"],
  .options .when {
    border: 1px solid #e6eaf0;
    border-radius: 6px;
    padding: 3px 6px;
  }
  .options input[type="number"] {
    width: 58px;
  }
  .order-files {
    display: flex;
    flex-direction: column;
    gap: 2px;
    max-height: 150px;
    overflow: auto;
    padding: 6px;
    border: 1px solid #eef2f6;
    border-radius: 8px;
  }
  .order-files button {
    display: flex;
    align-items: center;
    gap: 6px;
    border: 0;
    background: transparent;
    padding: 4px 6px;
    text-align: left;
    font-size: 13px;
  }
  .order-files small {
    color: #8b95a5;
  }
  .attached {
    display: flex;
    flex-wrap: wrap;
    gap: 6px;
    padding-top: 6px;
  }
  .attached span {
    border: 1px solid #e6eaf0;
    background: #f8f9fb;
    border-radius: 999px;
    padding: 5px 10px;
    font-size: 12px;
  }
  .attached button {
    border: 0;
    background: transparent;
  }
  .mail-compose-foot {
    display: flex;
    align-items: center;
    justify-content: flex-end;
    flex-wrap: wrap;
    gap: 8px;
    padding: 12px 16px;
    border-top: 1px solid #f1f3f6;
  }
  .mail-compose-foot small {
    margin-right: auto;
    color: #8b95a5;
  }
  .undo-bar {
    position: fixed;
    left: 50%;
    bottom: 24px;
    transform: translateX(-50%);
    z-index: 1060;
    display: flex;
    align-items: center;
    gap: 16px;
    padding: 10px 18px;
    border-radius: 10px;
    background: #1f2937;
    color: #fff;
    font-size: 13px;
  }
  .undo-bar button {
    border: 0;
    background: transparent;
    color: #ffb4a8;
    font-weight: 700;
  }
</style>
