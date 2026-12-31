<script>
  import { authApiFetch } from "$lib/api/client";
  import { API_ROUTES } from "$lib/constants/apiRoutes";
  import Swal from "sweetalert2";

  export let userId = null;
  export let defaults = {
    imapHost: "",
    imapPort: 993,
    imapSecure: true,
    smtpHost: "",
    smtpPort: 587,
    smtpSecure: false,
    webmailUrl: "",
  };

  let boxes = [emptyBox(true)];
  let testingId = null;

  function emptyBox(isDefault = false) {
    return {
      key: `new-${Date.now()}-${Math.random().toString(16).slice(2)}`,
      id: null,
      isDefault,
      enabled: false,
      mailboxEmail: "",
      displayName: "",
      username: "",
      password: "",
      imapHost: "",
      imapPort: "",
      imapSecure: true,
      smtpHost: "",
      smtpPort: "",
      smtpSecure: false,
      signature: "",
      webmailUrl: "",
      hasPassword: false,
      lastError: "",
    };
  }

  function fromAccount(data, isDefault = false) {
    return {
      key: data.id ? `id-${data.id}` : emptyBox().key,
      id: data.id || null,
      isDefault: data.isDefault ?? isDefault,
      enabled: !!data.enabled,
      mailboxEmail: data.mailboxEmail || "",
      displayName: data.displayName || "",
      username: data.username || "",
      password: "",
      imapHost: data.imapHost || "",
      imapPort: data.imapPort != null ? String(data.imapPort) : "",
      imapSecure: data.imapSecure ?? true,
      smtpHost: data.smtpHost || "",
      smtpPort: data.smtpPort != null ? String(data.smtpPort) : "",
      smtpSecure: data.smtpSecure ?? false,
      signature: data.signature || "",
      webmailUrl: data.webmailUrl || "",
      hasPassword: !!data.hasPassword,
      lastError: data.lastError || "",
    };
  }

  export function applyAccount(data) {
    defaults = data?.defaults || defaults;
    const list = Array.isArray(data?.accounts) && data.accounts.length ? data.accounts : data?.mailboxEmail || data?.enabled ? [data] : [];
    boxes = list.length ? list.map((row, index) => fromAccount(row, index === 0)) : [emptyBox(true)];
  }

  export function applyAccounts(list, nextDefaults) {
    if (nextDefaults) defaults = nextDefaults;
    boxes = list?.length ? list.map((row, index) => fromAccount(row, index === 0)) : [emptyBox(true)];
  }

  function payloadOf(box) {
    return {
      enabled: !!box.enabled,
      isDefault: !!box.isDefault,
      mailboxEmail: box.mailboxEmail || null,
      displayName: box.displayName || null,
      username: box.username || box.mailboxEmail || null,
      password: box.password || undefined,
      imapHost: box.imapHost || null,
      imapPort: box.imapPort ? Number(box.imapPort) : null,
      imapSecure: box.imapHost ? !!box.imapSecure : null,
      smtpHost: box.smtpHost || null,
      smtpPort: box.smtpPort ? Number(box.smtpPort) : null,
      smtpSecure: box.smtpHost ? !!box.smtpSecure : null,
      signature: box.signature || null,
      webmailUrl: box.webmailUrl || null,
    };
  }

  export function payloads() {
    return boxes
      .filter((box) => box.enabled || box.mailboxEmail?.trim() || box.id)
      .map((box) => ({ id: box.id, ...payloadOf(box) }));
  }

  export function payload() {
    const first = boxes.find((box) => box.isDefault) || boxes[0];
    return first ? payloadOf(first) : payloadOf(emptyBox(true));
  }

  export function validate() {
    const active = boxes.filter((box) => box.enabled);
    for (const box of active) {
      if (!box.mailboxEmail?.trim()) return "Enter the mailbox email, or turn mail off.";
      if (!box.id && !box.hasPassword && !box.password?.trim()) return "Enter the mailbox password.";
    }
    const emails = active.map((box) => box.mailboxEmail.trim().toLowerCase());
    if (new Set(emails).size !== emails.length) return "Each mailbox email can be used only once.";
    return "";
  }

  /** Creates, updates and removes mailboxes so the user form can keep its own list. */
  export async function saveForUser(targetUserId) {
    const problem = validate();
    if (problem) throw new Error(problem);
    const current = await authApiFetch(`${API_ROUTES.MAIL}/users/${targetUserId}/accounts`);
    const keep = new Set();
    for (const box of boxes) {
      if (!box.enabled && !box.mailboxEmail?.trim() && !box.id) continue;
      const data = payloadOf(box);
      if (box.id) {
        keep.add(box.id);
        await authApiFetch(`${API_ROUTES.MAIL}/users/${targetUserId}/accounts/${box.id}`, { method: "PUT", data });
      } else if (box.enabled || box.mailboxEmail?.trim()) {
        const saved = await authApiFetch(`${API_ROUTES.MAIL}/users/${targetUserId}/accounts`, { method: "POST", data });
        if (saved?.data?.id) keep.add(saved.data.id);
      }
    }
    for (const row of current || []) {
      if (!keep.has(row.id)) {
        await authApiFetch(`${API_ROUTES.MAIL}/users/${targetUserId}/accounts/${row.id}`, { method: "DELETE" });
      }
    }
  }

  function addBox() {
    boxes = [...boxes, emptyBox(!boxes.some((box) => box.isDefault))];
  }

  function removeBox(key) {
    boxes = boxes.filter((box) => box.key !== key);
    if (!boxes.length) boxes = [emptyBox(true)];
    if (!boxes.some((box) => box.isDefault)) boxes[0].isDefault = true;
    boxes = boxes;
  }

  function makeDefault(key) {
    boxes = boxes.map((box) => ({ ...box, isDefault: box.key === key }));
  }

  async function testConnection(box) {
    if (!userId) {
      Swal.fire("Save user first", "Create the user, then test the mailbox from Edit User.", "info");
      return;
    }
    testingId = box.key;
    try {
      const path = box.id
        ? `${API_ROUTES.MAIL}/users/${userId}/accounts/${box.id}/test`
        : `${API_ROUTES.MAIL}/users/${userId}/test`;
      const data = await authApiFetch(path, {
        method: "POST",
        data: payloadOf(box),
        timeout: 45000,
      });
      box.lastError = "";
      boxes = boxes;
      Swal.fire("Connected", data.message || "IMAP and SMTP connection successful", "success");
    } catch (error) {
      box.lastError = error?.data?.message || error?.message || "Connection failed";
      boxes = boxes;
      Swal.fire("Connection failed", box.lastError, "error");
    } finally {
      testingId = null;
    }
  }
</script>

<div class="d-flex flex-column gap-3">
  {#each boxes as box, index (box.key)}
    <div class="border rounded-2 overflow-hidden">
      <div class="d-flex align-items-center justify-content-between p-3 bg-light border-bottom">
        <div class="d-flex align-items-center gap-2">
          <span class="d-flex align-items-center justify-content-center rounded-circle bg-primary bg-opacity-10 text-primary" style="width:32px;height:32px;">
            <i class="ti ti-mail fs-16"></i>
          </span>
          <div>
            <h6 class="mb-0 fw-semibold">Mailbox {index + 1}{box.isDefault ? " · Default" : ""}</h6>
            <small class="text-muted">Master assigns this user's mail so they can send and read mail in the sales panel</small>
          </div>
        </div>
        <div class="d-flex align-items-center gap-2">
          {#if boxes.length > 1}
            <button type="button" class="btn btn-outline-secondary btn-sm" on:click={() => makeDefault(box.key)} disabled={box.isDefault}>
              {box.isDefault ? "Default" : "Set default"}
            </button>
            <button type="button" class="btn btn-outline-danger btn-sm" on:click={() => removeBox(box.key)}>Remove</button>
          {/if}
          <div class="form-check form-switch mb-0">
            <input class="form-check-input" type="checkbox" id={`mailEnabled-${box.key}`} bind:checked={box.enabled} />
            <label class="form-check-label" for={`mailEnabled-${box.key}`}>{box.enabled ? "Enabled" : "Disabled"}</label>
          </div>
        </div>
      </div>

      {#if box.enabled}
        <div class="p-3">
          <div class="grid grid-cols-3 gap-3">
            <div>
              <label class="form-label" for={`mailboxEmail-${box.key}`}>Mailbox email <span class="text-danger">*</span></label>
              <input class="form-control" id={`mailboxEmail-${box.key}`} type="email" bind:value={box.mailboxEmail} placeholder="sales@company.com" />
            </div>
            <div>
              <label class="form-label" for={`mailDisplayName-${box.key}`}>Display name</label>
              <input class="form-control" id={`mailDisplayName-${box.key}`} type="text" bind:value={box.displayName} placeholder="Sales Desk" />
            </div>
            <div>
              <label class="form-label" for={`mailUsername-${box.key}`}>Username</label>
              <input class="form-control" id={`mailUsername-${box.key}`} type="text" bind:value={box.username} placeholder="Usually same as mailbox email" />
            </div>
            <div>
              <label class="form-label" for={`mailPassword-${box.key}`}>App password {box.hasPassword ? "" : "*"}</label>
              <input class="form-control" id={`mailPassword-${box.key}`} type="password" bind:value={box.password} placeholder={box.hasPassword ? "Leave blank to keep current password" : "Mailbox password"} />
            </div>
            <div>
              <label class="form-label" for={`mailWebmailUrl-${box.key}`}>Webmail URL</label>
              <input class="form-control" id={`mailWebmailUrl-${box.key}`} type="text" bind:value={box.webmailUrl} placeholder={defaults.webmailUrl || "https://mail.company.com"} />
            </div>
            <div>
              <label class="form-label" for={`mailSignature-${box.key}`}>Signature</label>
              <input class="form-control" id={`mailSignature-${box.key}`} type="text" bind:value={box.signature} placeholder="Regards, Sales Team" />
            </div>
          </div>

          <div class="mt-3">
            <small class="text-muted d-block mb-2">
              Gmail uses an App Password, not the normal login password. Username is usually the full mailbox email.
              Leave host fields blank to use company defaults
              {#if defaults.imapHost || defaults.smtpHost}
                (IMAP {defaults.imapHost || "-"} / SMTP {defaults.smtpHost || "-"})
              {/if}
            </small>
            <div class="grid grid-cols-3 gap-3">
              <div>
                <label class="form-label" for={`mailImapHost-${box.key}`}>IMAP host override</label>
                <input class="form-control" id={`mailImapHost-${box.key}`} type="text" bind:value={box.imapHost} placeholder={defaults.imapHost || "imap.company.com"} />
              </div>
              <div>
                <label class="form-label" for={`mailImapPort-${box.key}`}>IMAP port</label>
                <input class="form-control" id={`mailImapPort-${box.key}`} type="number" bind:value={box.imapPort} placeholder={String(defaults.imapPort || 993)} />
              </div>
              <div class="d-flex align-items-end">
                <div class="form-check mb-2">
                  <input class="form-check-input" type="checkbox" id={`mailImapSecure-${box.key}`} bind:checked={box.imapSecure} />
                  <label class="form-check-label" for={`mailImapSecure-${box.key}`}>IMAP SSL</label>
                </div>
              </div>
              <div>
                <label class="form-label" for={`mailSmtpHost-${box.key}`}>SMTP host override</label>
                <input class="form-control" id={`mailSmtpHost-${box.key}`} type="text" bind:value={box.smtpHost} placeholder={defaults.smtpHost || "smtp.company.com"} />
              </div>
              <div>
                <label class="form-label" for={`mailSmtpPort-${box.key}`}>SMTP port</label>
                <input class="form-control" id={`mailSmtpPort-${box.key}`} type="number" bind:value={box.smtpPort} placeholder={String(defaults.smtpPort || 587)} />
              </div>
              <div class="d-flex align-items-end">
                <div class="form-check mb-2">
                  <input class="form-check-input" type="checkbox" id={`mailSmtpSecure-${box.key}`} bind:checked={box.smtpSecure} />
                  <label class="form-check-label" for={`mailSmtpSecure-${box.key}`}>SMTP SSL (port 465)</label>
                </div>
              </div>
            </div>
          </div>

          {#if box.lastError}
            <p class="text-danger small mt-2 mb-0">{box.lastError}</p>
          {/if}

          <div class="mt-3">
            <button type="button" class="btn btn-outline-primary btn-sm" on:click={() => testConnection(box)} disabled={testingId === box.key}>
              {testingId === box.key ? "Testing..." : "Test connection"}
            </button>
          </div>
        </div>
      {/if}
    </div>
  {/each}

  <div>
    <button type="button" class="btn btn-outline-primary btn-sm" on:click={addBox}>
      <i class="ti ti-plus me-1"></i>Add mailbox
    </button>
  </div>
</div>
