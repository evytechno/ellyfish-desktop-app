<script>
  import { authApiFetch } from "$lib/api/client";
  import { API_ROUTES } from "$lib/constants/apiRoutes";
  import Swal from "sweetalert2";

  export let userId = null;
  export let mailEnabled = false;
  export let mailboxEmail = "";
  export let mailDisplayName = "";
  export let mailUsername = "";
  export let mailPassword = "";
  export let mailImapHost = "";
  export let mailImapPort = "";
  export let mailImapSecure = true;
  export let mailSmtpHost = "";
  export let mailSmtpPort = "";
  export let mailSmtpSecure = false;
  export let mailSignature = "";
  export let mailWebmailUrl = "";
  export let hasPassword = false;
  export let defaults = {
    imapHost: "",
    imapPort: 993,
    imapSecure: true,
    smtpHost: "",
    smtpPort: 587,
    smtpSecure: false,
    webmailUrl: "",
  };
  export let lastError = "";

  let testing = false;

  export function applyAccount(data) {
    if (!data) return;
    mailEnabled = !!data.enabled;
    mailboxEmail = data.mailboxEmail || "";
    mailDisplayName = data.displayName || "";
    mailUsername = data.username || "";
    mailPassword = "";
    mailImapHost = data.imapHost || "";
    mailImapPort = data.imapPort != null ? String(data.imapPort) : "";
    mailImapSecure = data.imapSecure ?? true;
    mailSmtpHost = data.smtpHost || "";
    mailSmtpPort = data.smtpPort != null ? String(data.smtpPort) : "";
    mailSmtpSecure = data.smtpSecure ?? false;
    mailSignature = data.signature || "";
    mailWebmailUrl = data.webmailUrl || "";
    hasPassword = !!data.hasPassword;
    defaults = data.defaults || defaults;
    lastError = data.lastError || "";
  }

  export function payload() {
    return {
      enabled: !!mailEnabled,
      mailboxEmail: mailboxEmail || null,
      displayName: mailDisplayName || null,
      username: mailUsername || mailboxEmail || null,
      password: mailPassword || undefined,
      imapHost: mailImapHost || null,
      imapPort: mailImapPort ? Number(mailImapPort) : null,
      imapSecure: mailImapHost ? !!mailImapSecure : null,
      smtpHost: mailSmtpHost || null,
      smtpPort: mailSmtpPort ? Number(mailSmtpPort) : null,
      smtpSecure: mailSmtpHost ? !!mailSmtpSecure : null,
      signature: mailSignature || null,
      webmailUrl: mailWebmailUrl || null,
    };
  }

  async function testConnection() {
    if (!userId) {
      Swal.fire("Save user first", "Create the user, then test the mailbox from Edit User.", "info");
      return;
    }
    testing = true;
    try {
      const data = await authApiFetch(`${API_ROUTES.MAIL}/users/${userId}/test`, {
        method: "POST",
        data: payload(),
        timeout: 45000,
      });
      lastError = "";
      Swal.fire("Connected", data.message || "IMAP and SMTP connection successful", "success");
    } catch (error) {
      lastError = error?.data?.message || error?.message || "Connection failed";
      Swal.fire("Connection failed", lastError, "error");
    } finally {
      testing = false;
    }
  }
</script>

<div class="border rounded-2 overflow-hidden">
  <div class="d-flex align-items-center justify-content-between p-3 bg-light border-bottom">
    <div class="d-flex align-items-center gap-2">
      <span class="d-flex align-items-center justify-content-center rounded-circle bg-primary bg-opacity-10 text-primary" style="width:32px;height:32px;">
        <i class="ti ti-mail fs-16"></i>
      </span>
      <div>
        <h6 class="mb-0 fw-semibold">User mailbox</h6>
        <small class="text-muted">Master assigns this user's mail so they can send and read mail in the sales panel</small>
      </div>
    </div>
    <div class="form-check form-switch mb-0">
      <input class="form-check-input" type="checkbox" id="mailEnabled" bind:checked={mailEnabled} />
      <label class="form-check-label" for="mailEnabled">{mailEnabled ? "Enabled" : "Disabled"}</label>
    </div>
  </div>

  {#if mailEnabled}
    <div class="p-3">
      <div class="grid grid-cols-3 gap-3">
        <div>
          <label class="form-label" for="mailboxEmail">Mailbox email <span class="text-danger">*</span></label>
          <input class="form-control" id="mailboxEmail" type="email" bind:value={mailboxEmail} placeholder="sales@company.com" />
        </div>
        <div>
          <label class="form-label" for="mailDisplayName">Display name</label>
          <input class="form-control" id="mailDisplayName" type="text" bind:value={mailDisplayName} placeholder="Sales Desk" />
        </div>
        <div>
          <label class="form-label" for="mailUsername">Username</label>
          <input class="form-control" id="mailUsername" type="text" bind:value={mailUsername} placeholder="Usually same as mailbox email" />
        </div>
        <div>
          <label class="form-label" for="mailPassword">App password {hasPassword ? "" : "*"}</label>
          <input class="form-control" id="mailPassword" type="password" bind:value={mailPassword} placeholder={hasPassword ? "Leave blank to keep current password" : "Mailbox password"} />
        </div>
        <div>
          <label class="form-label" for="mailWebmailUrl">Webmail URL</label>
          <input class="form-control" id="mailWebmailUrl" type="text" bind:value={mailWebmailUrl} placeholder={defaults.webmailUrl || "https://mail.company.com"} />
        </div>
        <div>
          <label class="form-label" for="mailSignature">Signature</label>
          <input class="form-control" id="mailSignature" type="text" bind:value={mailSignature} placeholder="Regards, Sales Team" />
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
            <label class="form-label" for="mailImapHost">IMAP host override</label>
            <input class="form-control" id="mailImapHost" type="text" bind:value={mailImapHost} placeholder={defaults.imapHost || "imap.company.com"} />
          </div>
          <div>
            <label class="form-label" for="mailImapPort">IMAP port</label>
            <input class="form-control" id="mailImapPort" type="number" bind:value={mailImapPort} placeholder={String(defaults.imapPort || 993)} />
          </div>
          <div class="d-flex align-items-end">
            <div class="form-check mb-2">
              <input class="form-check-input" type="checkbox" id="mailImapSecure" bind:checked={mailImapSecure} />
              <label class="form-check-label" for="mailImapSecure">IMAP SSL</label>
            </div>
          </div>
          <div>
            <label class="form-label" for="mailSmtpHost">SMTP host override</label>
            <input class="form-control" id="mailSmtpHost" type="text" bind:value={mailSmtpHost} placeholder={defaults.smtpHost || "smtp.company.com"} />
          </div>
          <div>
            <label class="form-label" for="mailSmtpPort">SMTP port</label>
            <input class="form-control" id="mailSmtpPort" type="number" bind:value={mailSmtpPort} placeholder={String(defaults.smtpPort || 587)} />
          </div>
          <div class="d-flex align-items-end">
            <div class="form-check mb-2">
              <input class="form-check-input" type="checkbox" id="mailSmtpSecure" bind:checked={mailSmtpSecure} />
              <label class="form-check-label" for="mailSmtpSecure">SMTP SSL (port 465)</label>
            </div>
          </div>
        </div>
      </div>

      {#if lastError}
        <p class="text-danger small mt-2 mb-0">{lastError}</p>
      {/if}

      <div class="mt-3">
        <button type="button" class="btn btn-outline-primary btn-sm" on:click={testConnection} disabled={testing}>
          {testing ? "Testing..." : "Test connection"}
        </button>
      </div>
    </div>
  {/if}
</div>
