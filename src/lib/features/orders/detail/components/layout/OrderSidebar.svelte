<script>
  import { afterUpdate } from "svelte";
  import { slide } from "svelte/transition";
  import { open as openExternal } from "@tauri-apps/api/shell";
  import { maskAssignedName } from "$lib/utils/maskUser";
  import { convertDate } from "../../utils/index.js";
  import DOMPurify from "dompurify";

  export let order;
  export let currentUser = null;
  export let orderInfoExpanded = false;

  // Client modal visibility — bind: from parent
  export let showChangeClientModal = false;
  export let showAddContactModal = false;
  export let showNewClientModal = false;
  export let showEditClientModal = false;

  // Contact management — functions from parent
  export let linkContact;
  export let setPrimaryContact;
  export let unlinkContact;

  // Assigned users modal trigger — function from parent
  export let setAssignedUsers;
  export let removeAssignedUser;
  export let setActiveAssignedUser;
  export let canMutateOrder = true;
  export let isOldAssignee = false;

  // Local state
  let visibilityMap = {};
  let descCollapsed = true;
  let orderDescEl;

  $: resolvedActiveUserId = (() => {
    const list = order?.assignedUsers || [];
    if (!list.length) return null;
    if (order?.activeUserId != null && list.some((u) => u.id === order.activeUserId)) {
      return order.activeUserId;
    }
    // Fallback for older orders before activeUserId existed
    return list.length === 1 ? list[0].id : list[0]?.id ?? null;
  })();

  function isActiveAssignee(user) {
    return resolvedActiveUserId != null && Number(user?.id) === Number(resolvedActiveUserId);
  }

  function toggleVisibility(index) {
    visibilityMap[index] = !visibilityMap[index];
    visibilityMap = visibilityMap;
  }

  function isHtml(str) {
    return str ? /<[a-z][\s\S]*>/i.test(str) : false;
  }

  function safeHtml(str) {
    return DOMPurify.sanitize(str ?? "");
  }

  afterUpdate(() => {
    if (!orderDescEl) return;
    orderDescEl.querySelectorAll("a[href]").forEach((a) => {
      if (a.__externalHandled) return;
      a.__externalHandled = true;
      a.addEventListener("click", (e) => {
        const href = a.getAttribute("href");
        if (href && (href.startsWith("http") || href.startsWith("www"))) {
          e.preventDefault();
          openExternal(href.startsWith("www") ? "https://" + href : href);
        }
      });
    });
  });
</script>

<!-- Contact Sidebar -->
<div class="col-xl-4">
  <div class="card order-sidebar !sticky top-[75px]">
    <div class="card-body p-0">
      <!-- Order Information -->
      <div class="order-sidebar-section">
        <div class="order-sidebar-section-head">
          <i class="ti ti-info-circle"></i>
          <span>Order Information</span>
        </div>
        <div class="order-sidebar-meta-list">
          <div class="order-sidebar-row">
            <span class="order-sidebar-label"><i class="ti ti-hash"></i>Order ID</span>
            <span class="order-sidebar-value fw-semibold font-mono">
              {order?.financialYear}/{order?.pId?.toString().padStart(6, "0")}
            </span>
          </div>
          {#if order?.workOrderNumber}
            <div class="order-sidebar-row">
              <span class="order-sidebar-label"
                ><i class="ti ti-file-description"></i>Work Order</span
              >
              <span class="order-sidebar-value">{order.workOrderNumber}</span>
            </div>
          {/if}
          {#if order?.inqCode}
            <div class="order-sidebar-row">
              <span class="order-sidebar-label"><i class="ti ti-barcode"></i>Inq. Code</span>
              <span class="order-sidebar-value font-mono">{order.inqCode}</span>
            </div>
          {/if}
          {#if order?.sampleCode}
            <div class="order-sidebar-row">
              <span class="order-sidebar-label"><i class="ti ti-package"></i>Sample code</span>
              <span class="order-sidebar-value font-mono">{order.sampleCode}</span>
            </div>
          {/if}
          <div class="order-sidebar-row">
            <span class="order-sidebar-label"><i class="ti ti-calendar-event"></i>Order Date</span>
            <span class="order-sidebar-value">
              {order?.orderDate &&
                convertDate(order?.orderDate, {
                  timeZone: "Asia/Kolkata",
                  day: "2-digit",
                  month: "short",
                  year: "numeric",
                })}
            </span>
          </div>
          <div class="order-sidebar-row">
            <span class="order-sidebar-label"><i class="ti ti-clock"></i>Created</span>
            <span class="order-sidebar-value">
              {order?.createdAt &&
                convertDate(order?.createdAt, {
                  timeZone: "Asia/Kolkata",
                  day: "2-digit",
                  month: "short",
                  year: "numeric",
                  hour: "2-digit",
                  minute: "2-digit",
                  hour12: true,
                })}
            </span>
          </div>
          {#if orderInfoExpanded}
            <div
              transition:slide={{ duration: 250 }}
              style="overflow:hidden;margin:0;padding:0;display:flex;flex-direction:column;"
            >
              <div class="order-sidebar-row">
                <span class="order-sidebar-label"><i class="ti ti-file-text"></i>Price Terms</span>
                <span class="order-sidebar-value">{order?.priceTerms || "—"}</span>
              </div>
              <div class="order-sidebar-row">
                <span class="order-sidebar-label"><i class="ti ti-currency-rupee"></i>Price</span>
                <span class="order-sidebar-value fw-semibold text-success">
                  {new Intl.NumberFormat("en-IN", {
                    style: "currency",
                    currency: order?.currency || "INR",
                  })
                    .format(order?.price || 0)
                    .replace("₹", "₹ ")
                    .replace("$", "$ ")}
                </span>
              </div>
              <div class="order-sidebar-row">
                <span class="order-sidebar-label"><i class="ti ti-player-play"></i>Start Date</span>
                <span class="order-sidebar-value">
                  {order?.startDate
                    ? convertDate(order?.startDate, {
                        timeZone: "Asia/Kolkata",
                        day: "2-digit",
                        month: "short",
                        year: "numeric",
                      })
                    : "—"}
                </span>
              </div>
              <div class="order-sidebar-row">
                <span class="order-sidebar-label"><i class="ti ti-flag"></i>Deadline</span>
                <span class="order-sidebar-value">
                  {order?.deadlineDate
                    ? convertDate(order?.deadlineDate, {
                        timeZone: "Asia/Kolkata",
                        day: "2-digit",
                        month: "short",
                        year: "numeric",
                      })
                    : "—"}
                </span>
              </div>
              <div class="order-sidebar-row">
                <span class="order-sidebar-label"><i class="ti ti-source-code"></i>Source</span>
                <span class="order-sidebar-value capitalize">{order?.source || "—"}</span>
              </div>
            </div>
          {/if}
        </div>
        <div class="order-sidebar-expand">
          <button
            type="button"
            class="btn btn-xs btn-outline-secondary"
            on:click={() => (orderInfoExpanded = !orderInfoExpanded)}
          >
            {#if orderInfoExpanded}
              <i class="ti ti-chevron-up me-1"></i>Show less
            {:else}
              <i class="ti ti-chevron-down me-1"></i>Show more
            {/if}
          </button>
        </div>
      </div>

      <!-- Client -->
      <div class="order-sidebar-section">
        <div class="order-sidebar-section-head">
          <i class="ti ti-building-store"></i>
          <span>Client</span>
          {#if canMutateOrder}
          <div class="order-sidebar-actions">
            {#if order.client}
              <button
                type="button"
                class="btn btn-xs btn-outline-warning"
                on:click={() => (showChangeClientModal = true)}
              >
                <i class="ti ti-replace me-1"></i>Change
              </button>
              <button
                type="button"
                class="btn btn-xs btn-outline-secondary"
                on:click={() => (showAddContactModal = true)}
              >
                <i class="ti ti-plus me-1"></i>Contact
              </button>
            {:else}
              <button
                type="button"
                class="btn btn-xs btn-outline-primary"
                on:click={() => (showChangeClientModal = true)}
              >
                <i class="ti ti-link me-1"></i>Link
              </button>
              <button
                type="button"
                class="btn btn-xs btn-outline-secondary"
                on:click={() => (showNewClientModal = true)}
              >
                <i class="ti ti-plus me-1"></i>Contact
              </button>
            {/if}
          </div>
          {/if}
        </div>
        {#if isOldAssignee}
          <div class="order-sidebar-empty-state">
            <i class="ti ti-eye-off"></i>
            <span>Client details are hidden for Old assignees.</span>
          </div>
        {:else if order.client}
          <div class="order-sidebar-client-card">
            <div class="d-flex align-items-center justify-content-between gap-2">
              <a href="/admin/client/{order.client.id}" class="order-sidebar-client-name">
                <i class="ti ti-building-store me-1"></i>{order.client.name}
              </a>
              {#if canMutateOrder}
              <button
                type="button"
                class="btn btn-xs btn-outline-secondary flex-shrink-0"
                title="Edit client"
                on:click={() => (showEditClientModal = true)}
              >
                <i class="ti ti-pencil"></i>
              </button>
              {/if}
            </div>
            {#if order.client.gstNumber}
              <div class="order-sidebar-client-gst">
                GST: {order.client.gstNumber}
              </div>
            {/if}
          </div>

          {#if order.orderContacts?.length > 0}
            {#each order.orderContacts as oc, index}
              <div class="order-sidebar-contact">
                <div class="d-flex align-items-start gap-2 min-w-0">
                  <span class="avatar avatar-xs rounded-circle flex-shrink-0">
                    <img
                      src="/assets/img/profiles/user.png"
                      alt=""
                      class="img-fluid rounded-circle w-auto h-auto"
                    />
                  </span>
                  <div class="min-w-0">
                    <div
                      class="order-sidebar-contact-name capitalize d-flex align-items-center gap-1"
                    >
                      {#if oc.isPrimary}
                        <i
                          class="ti ti-star-filled text-warning"
                          style="font-size:11px;flex-shrink:0;"
                          title="Primary contact"
                        ></i>
                      {/if}
                      {oc.clientContact?.name}
                      {#if oc.clientContact?.designation}
                        <span class="order-sidebar-contact-role"
                          >({oc.clientContact.designation})</span
                        >
                      {/if}
                    </div>
                    {#if visibilityMap[index]}
                      {#if oc.clientContact?.email}
                        <a
                          href="/admin/mail?compose=1&to={encodeURIComponent(oc.clientContact.email)}&subject={encodeURIComponent(order?.orderNo ? `Order ${order.orderNo}` : 'Sales enquiry')}&orderId={order?.id || ''}"
                          class="order-sidebar-contact-detail"
                        >
                          <i class="ti ti-mail"></i>{oc.clientContact.email}
                        </a>
                      {/if}
                      {#if oc.clientContact?.mobile}
                        <a
                          href="tel:{oc.clientContact.mobile}"
                          class="order-sidebar-contact-detail"
                        >
                          <i class="ti ti-phone"></i>{oc.clientContact.mobile}
                        </a>
                      {/if}
                    {/if}
                  </div>
                </div>
                <div class="order-sidebar-contact-actions">
                  {#if canMutateOrder}
                  <button
                    type="button"
                    on:click={() => !oc.isPrimary && setPrimaryContact(oc.id)}
                    class="btn btn-icon btn-xs {oc.isPrimary ? 'btn-warning' : 'btn-outline-light'}"
                    title={oc.isPrimary ? "Primary contact" : "Set as primary"}
                    style={oc.isPrimary ? "pointer-events:none;" : ""}
                  >
                    <i class="ti {oc.isPrimary ? 'ti-star-filled' : 'ti-star'}"></i>
                  </button>
                  {/if}
                  {#if !isOldAssignee}
                  <button
                    type="button"
                    on:click={() => toggleVisibility(index)}
                    class="btn btn-icon btn-xs btn-outline-light"
                    title={visibilityMap[index] ? "Hide details" : "Show details"}
                  >
                    <i class="ti {visibilityMap[index] ? 'ti-eye-off' : 'ti-eye'}"></i>
                  </button>
                  {/if}
                  {#if canMutateOrder}
                  <button
                    type="button"
                    on:click={() => unlinkContact(oc.id, oc.clientContact?.name)}
                    class="btn btn-icon btn-xs btn-outline-light text-danger"
                    title="Remove contact"
                  >
                    <i class="ti ti-x"></i>
                  </button>
                  {/if}
                </div>
              </div>
            {/each}
          {:else if order.orderClients?.filter((oc) => !oc.deletedAt && !order.orderContacts?.some((linked) => (linked.clientContact?.mobile && linked.clientContact.mobile === oc.mobile) || linked.clientContact?.name?.toLowerCase() === oc.name?.toLowerCase())).length > 0}
            {#each order.orderClients.filter((oc) => !oc.deletedAt && !order.orderContacts?.some((linked) => (linked.clientContact?.mobile && linked.clientContact.mobile === oc.mobile) || linked.clientContact?.name?.toLowerCase() === oc.name?.toLowerCase())) as oc}
              <div class="order-sidebar-contact-item d-flex align-items-start gap-2 py-1">
                <i class="ti ti-user text-muted mt-1" style="font-size:12px;"></i>
                <div style="font-size:12px;">
                  <div class="fw-semibold">{oc.name || "—"}</div>
                  {#if oc.mobile}<div class="text-muted" style="font-size:11px;">
                      📞 {oc.mobile}
                    </div>{/if}
                  {#if oc.email}<div class="text-muted" style="font-size:11px;">
                      ✉ {oc.email}
                    </div>{/if}
                </div>
              </div>
            {/each}
          {:else}
            <p class="order-sidebar-empty mb-0">No contacts linked yet.</p>
          {/if}

          {#if canMutateOrder && order.client.contacts?.filter((c) => !order.orderContacts?.some((oc) => oc.clientContact?.id === c.id)).length > 0}
            <div class="order-sidebar-chip-section">
              <div class="order-sidebar-chip-label">
                Quick add from {order.client.name}
              </div>
              <div class="order-sidebar-chip-list">
                {#each order.client.contacts.filter((c) => !order.orderContacts?.some((oc) => oc.clientContact?.id === c.id)) as contact}
                  <button
                    type="button"
                    class="btn btn-xs btn-outline-secondary"
                    on:click={() => linkContact(contact)}
                  >
                    <i class="ti ti-plus me-1"></i>{contact.name}
                  </button>
                {/each}
              </div>
            </div>
          {/if}
        {:else if order.orderClients?.length > 0}
          <!-- Legacy company name from order.company text field -->
          {#if order.company}
            <div class="order-sidebar-client-card mb-2">
              <div class="d-flex align-items-center gap-1">
                <i class="ti ti-building text-muted" style="font-size:12px;"></i>
                <span class="fw-semibold" style="font-size:12px;">{order.company}</span>
              </div>
              {#if order.gstNumber}
                <div class="order-sidebar-client-gst">GST: {order.gstNumber}</div>
              {/if}
            </div>
          {/if}
          <p class="order-sidebar-chip-label mb-2">Legacy contacts</p>
          {#each order.orderClients as orderClient, index}
            {#if orderClient?.deletedAt == null}
              <div class="order-sidebar-contact">
                <div class="d-flex align-items-start gap-2 min-w-0">
                  <span class="avatar avatar-xs rounded-circle flex-shrink-0">
                    <img
                      src="/assets/img/profiles/user.png"
                      alt=""
                      class="img-fluid rounded-circle w-auto h-auto"
                    />
                  </span>
                  <div class="min-w-0">
                    <div class="order-sidebar-contact-name">
                      {orderClient?.name}
                      {#if orderClient?.designation}
                        <span class="order-sidebar-contact-role">({orderClient.designation})</span>
                      {/if}
                    </div>
                    {#if visibilityMap[index]}
                      {#if orderClient?.email}
                        <span class="order-sidebar-contact-detail">
                          <i class="ti ti-mail"></i>{orderClient.email}
                        </span>
                      {/if}
                      {#if orderClient?.mobile}
                        <span class="order-sidebar-contact-detail">
                          <i class="ti ti-phone"></i>{orderClient.mobile}
                        </span>
                      {/if}
                    {/if}
                  </div>
                </div>
                <button
                  type="button"
                  on:click={() => toggleVisibility(index)}
                  class="btn btn-icon btn-xs btn-outline-light flex-shrink-0"
                  title={visibilityMap[index] ? "Hide details" : "Show details"}
                >
                  <i class="ti {visibilityMap[index] ? 'ti-eye-off' : 'ti-eye'}"></i>
                </button>
              </div>
            {/if}
          {/each}
        {:else if order.company}
          <!-- No orderClients but company text exists -->
          <div class="order-sidebar-client-card">
            <div class="d-flex align-items-center gap-1">
              <i class="ti ti-building text-muted" style="font-size:12px;"></i>
              <span class="fw-semibold" style="font-size:12px;">{order.company}</span>
            </div>
            {#if order.gstNumber}
              <div class="order-sidebar-client-gst">GST: {order.gstNumber}</div>
            {/if}
            <div class="text-muted mt-1" style="font-size:11px;">No contacts linked.</div>
          </div>
        {:else}
          <div class="order-sidebar-empty-state">
            <i class="ti ti-link-off"></i>
            <span>No client linked to this order.</span>
          </div>
        {/if}
      </div>

      <!-- Assigned Users -->
      <div class="order-sidebar-section">
        <div class="order-sidebar-section-head">
          <i class="ti ti-users"></i>
          <span>Assigned Users</span>
          {#if currentUser?.role === "master"}
            <a
              on:click={() => setAssignedUsers()}
              href="#tag"
              class="btn btn-xs btn-outline-primary ms-auto"
              data-bs-toggle="modal"
              data-bs-target="#add_contact"
            >
              <i class="ti ti-plus me-1"></i>Add
            </a>
          {/if}
        </div>

        {#if order.assignedUsers?.some((u) => u.status === "banned")}
          <div
            class="alert alert-danger py-1 px-2 mb-2 d-flex align-items-center gap-1 order-sidebar-alert"
          >
            <i class="ti ti-alert-triangle"></i>
            <span>Some users are <strong>banned</strong> — consider reassigning.</span>
          </div>
        {/if}
        {#if order.assignedUsers?.some((u) => u.status === "inactive")}
          <div
            class="alert alert-warning py-1 px-2 mb-2 d-flex align-items-center gap-1 order-sidebar-alert"
          >
            <i class="ti ti-alert-circle"></i>
            <span>Some users are <strong>inactive</strong>.</span>
          </div>
        {/if}

        {#if order.assignedUsers?.length > 0}
          {#each [...order.assignedUsers].sort((a, b) => {
            const aActive = isActiveAssignee(a) ? 0 : 1;
            const bActive = isActiveAssignee(b) ? 0 : 1;
            return aActive - bActive;
          }) as assignedUser}
            {@const active = isActiveAssignee(assignedUser)}
            {@const isYou = Number(currentUser?.id) === Number(assignedUser?.id)}
            <div
              class="order-sidebar-user"
              class:order-sidebar-user--active={active}
              class:order-sidebar-user--old={!active}
            >
              <span class="avatar avatar-xs rounded-circle flex-shrink-0">
                <img
                  src="/assets/img/profiles/user.png"
                  alt=""
                  class="img-fluid rounded-circle w-auto h-auto"
                />
              </span>
              <div class="order-sidebar-user-main min-w-0">
                <div class="order-sidebar-user-line">
                  <span class="order-sidebar-user-name" class:order-sidebar-user-name--old={!active}>
                    {maskAssignedName(assignedUser, currentUser)}
                  </span>
                  {#if isYou}
                    <span class="order-sidebar-you-chip">You</span>
                  {/if}
                  {#if active}
                    <span class="badge bg-success order-sidebar-badge">
                      <i class="ti ti-star-filled me-1" style="font-size:9px;"></i>Active
                    </span>
                  {:else}
                    <span class="badge order-sidebar-badge order-sidebar-badge--old">Old</span>
                  {/if}
                  {#if assignedUser?.status === "banned"}
                    <span class="badge bg-danger order-sidebar-badge">Banned</span>
                  {:else if assignedUser?.status === "inactive"}
                    <span class="badge bg-secondary order-sidebar-badge">Inactive</span>
                  {/if}
                </div>
                <div class="order-sidebar-user-sub">
                  {#if active}
                    Live owner · can update status &amp; work this order
                  {:else}
                    Previous assignee · frozen view (as of transfer)
                  {/if}
                </div>
              </div>
              <div class="order-sidebar-user-actions">
                {#if typeof setActiveAssignedUser === "function" && currentUser?.role === "master" && !active}
                  <button
                    type="button"
                    class="btn btn-xs btn-outline-success"
                    title="Set as active"
                    on:click={() => setActiveAssignedUser(assignedUser.id)}
                  >
                    Set Active
                  </button>
                {/if}
                {#if typeof removeAssignedUser === "function" && currentUser?.role === "master" && order.assignedUsers.length > 1 && !active}
                  <button
                    type="button"
                    class="btn btn-xs btn-outline-danger order-sidebar-user-remove"
                    title="Remove from order"
                    on:click={() => removeAssignedUser(assignedUser.id)}
                  >
                    <i class="ti ti-x"></i>
                  </button>
                {/if}
              </div>
            </div>
          {/each}
        {:else}
          <p class="order-sidebar-empty mb-0">No users assigned.</p>
        {/if}

        <div class="order-sidebar-meta-list order-sidebar-audit mt-3">
          <div class="order-sidebar-row">
            <span class="order-sidebar-label"><i class="ti ti-history"></i>Last Modified</span>
            <span class="order-sidebar-value">
              {order?.updatedAt &&
                convertDate(order?.updatedAt, {
                  timeZone: "Asia/Kolkata",
                  day: "2-digit",
                  month: "short",
                  year: "numeric",
                  hour: "2-digit",
                  minute: "2-digit",
                  hour12: true,
                })}
            </span>
          </div>
          {#if order?.assignedUsers?.[0]?.name}
            <div class="order-sidebar-row">
              <span class="order-sidebar-label"><i class="ti ti-user-edit"></i>Modified By</span>
              <span class="order-sidebar-value">{maskAssignedName(order.assignedUsers[0], currentUser)}</span>
            </div>
          {/if}
        </div>
      </div>

      <!-- Description Section -->
      {#if order?.description}
        <div class="order-sidebar-section" style="border-bottom:none;">
          <div
            class="order-sidebar-section-head"
            style="cursor:pointer;"
            on:click={() => (descCollapsed = !descCollapsed)}
          >
            <i class="ti ti-align-left"></i>
            <span>Description</span>
            <i
              class="ti {descCollapsed ? 'ti-chevron-down' : 'ti-chevron-up'} ms-auto text-muted"
              style="font-size:12px;"
            ></i>
          </div>
          {#if !descCollapsed}
            <div
              bind:this={orderDescEl}
              style="font-size:12px;line-height:1.6;padding:8px 12px;max-height:350px;overflow-y:auto;overflow-x:auto;"
            >
              {#if isHtml(order.description)}
                {@html safeHtml(order.description)}
              {:else}
                <pre
                  style="white-space:pre-wrap;font-family:inherit;margin:0;">{order.description}</pre>
              {/if}
            </div>
          {/if}
        </div>
      {/if}
      <!-- /Description Section -->
    </div>
  </div>
</div>

<!-- /Contact Sidebar -->

<style>
  .order-sidebar {
    border: none;
    box-shadow: 0 1px 4px rgba(15, 23, 42, 0.08);
    overflow: hidden;
  }
  .order-sidebar-section {
    padding: 1rem 1.125rem;
    border-bottom: 1px solid #eef1f4;
  }
  .order-sidebar-section:last-child {
    border-bottom: none;
  }
  .order-sidebar-section-head {
    display: flex;
    align-items: center;
    gap: 0.5rem;
    margin-bottom: 0.75rem;
    font-size: 12px;
    font-weight: 500;
    color: #344767;
  }
  .order-sidebar-section-head > i {
    color: var(--bs-primary, #3554d1);
    font-size: 12px;
    line-height: 1;
  }
  .order-sidebar-actions {
    margin-left: auto;
    display: flex;
    flex-wrap: wrap;
    gap: 0.375rem;
    justify-content: flex-end;
  }
  .order-sidebar-meta-list {
    display: flex;
    flex-direction: column;
    gap: 0;
  }
  .order-sidebar-row {
    display: flex;
    align-items: baseline;
    justify-content: space-between;
    gap: 0.75rem;
    font-size: 12px;
    font-weight: 400;
    line-height: 1.4;
    padding: 4px 0;
  }
  .order-sidebar-label {
    color: #6c757d;
    flex-shrink: 0;
    display: inline-flex;
    align-items: center;
    gap: 0.3rem;
    max-width: 52%;
  }
  .order-sidebar-label i {
    font-size: 12px;
    opacity: 0.8;
  }
  .order-sidebar-value {
    color: #212529;
    text-align: right;
    word-break: break-word;
  }
  .order-sidebar-expand {
    text-align: right;
    margin-top: 1rem;
    padding-top: 0.25rem;
  }
  .order-sidebar-client-card {
    background: #f8fafc;
    border: 1px solid #e8edf2;
    border-radius: 0.5rem;
    padding: 0.75rem;
    margin-bottom: 0.75rem;
  }
  .order-sidebar-client-name {
    display: block;
    font-weight: 500;
    font-size: 12px;
    color: var(--bs-primary, #3554d1);
    text-decoration: none;
    line-height: 1.35;
  }
  .order-sidebar-client-name:hover {
    text-decoration: underline;
  }
  .order-sidebar-client-gst {
    margin-top: 0.25rem;
    font-size: 11px;
    color: #6c757d;
  }
  .order-sidebar-contact {
    display: flex;
    align-items: flex-start;
    justify-content: space-between;
    gap: 0.5rem;
    padding: 0.5rem 0.65rem;
    background: #fff;
    border: 1px solid #e8edf2;
    border-radius: 0.5rem;
    margin-bottom: 0.5rem;
  }
  .order-sidebar-contact-name {
    font-size: 12px;
    font-weight: 400;
    color: #212529;
    line-height: 1.35;
  }
  .order-sidebar-contact-role {
    font-size: 11px;
    font-weight: 400;
    color: #6c757d;
    margin-left: 0.125rem;
  }
  .order-sidebar-contact-detail {
    display: flex;
    align-items: center;
    gap: 0.3rem;
    font-size: 11px;
    color: #6c757d;
    margin-top: 0.2rem;
    text-decoration: none;
    word-break: break-all;
  }
  .order-sidebar-contact-detail:hover {
    color: var(--bs-primary, #3554d1);
  }
  .order-sidebar-contact-actions {
    display: flex;
    gap: 0.125rem;
    flex-shrink: 0;
  }
  .order-sidebar-empty {
    font-size: 12px;
    color: #6c757d;
    font-style: italic;
  }
  .order-sidebar-empty-state {
    display: flex;
    align-items: center;
    gap: 0.5rem;
    padding: 0.65rem;
    background: #f8fafc;
    border: 1px dashed #dee2e6;
    border-radius: 0.5rem;
    font-size: 12px;
    color: #6c757d;
  }
  .order-sidebar-empty-state i {
    font-size: 14px;
    opacity: 0.65;
  }
  .order-sidebar-chip-section {
    margin-top: 0.75rem;
    padding-top: 0.75rem;
    border-top: 1px dashed #e8edf2;
  }
  .order-sidebar-chip-label {
    font-size: 11px;
    font-weight: 400;
    text-transform: none;
    letter-spacing: 0;
    color: #6c757d;
    margin-bottom: 0.5rem;
  }
  .order-sidebar-chip-list {
    display: flex;
    flex-wrap: wrap;
    gap: 0.375rem;
  }
  .order-sidebar-user {
    display: flex;
    align-items: flex-start;
    gap: 0.5rem;
    padding: 0.5rem 0.5rem;
    margin: 0 -0.5rem 0.25rem;
    font-size: 12px;
    border-radius: 6px;
  }
  .order-sidebar-user--active {
    background: #f0fdf4;
    border: 1px solid #bbf7d0;
  }
  .order-sidebar-user--old {
    background: #f8fafc;
    border: 1px solid transparent;
  }
  .order-sidebar-user-main {
    flex: 1;
    min-width: 0;
  }
  .order-sidebar-user-line {
    display: flex;
    align-items: center;
    flex-wrap: wrap;
    gap: 0.35rem;
  }
  .order-sidebar-user-name {
    font-weight: 600;
    color: #212529;
  }
  .order-sidebar-user-name--old {
    font-weight: 500;
    color: #64748b;
  }
  .order-sidebar-user-sub {
    font-size: 10.5px;
    color: #64748b;
    margin-top: 0.15rem;
    line-height: 1.3;
  }
  .order-sidebar-user--active .order-sidebar-user-sub {
    color: #166534;
  }
  .order-sidebar-you-chip {
    font-size: 9px;
    font-weight: 700;
    text-transform: uppercase;
    letter-spacing: 0.02em;
    color: #1d4ed8;
    background: #dbeafe;
    border-radius: 999px;
    padding: 0.1rem 0.4rem;
  }
  .order-sidebar-user-actions {
    display: flex;
    align-items: center;
    gap: 0.25rem;
    flex-shrink: 0;
    margin-left: auto;
    padding-top: 0.1rem;
  }
  .order-sidebar-user-remove {
    padding: 0.1rem 0.35rem;
    line-height: 1;
    border-radius: 4px;
    opacity: 0.7;
  }
  .order-sidebar-user-remove:hover {
    opacity: 1;
  }
  .order-sidebar-badge {
    font-size: 10px;
    font-weight: 500;
    padding: 0.15em 0.45em;
  }
  .order-sidebar-badge--old {
    background: #fff7ed;
    color: #c2410c;
    border: 1px solid #fdba74;
  }
  .order-sidebar-alert {
    font-size: 11px;
  }
  .order-sidebar-audit {
    padding-top: 0.75rem;
    border-top: 1px dashed #e8edf2;
  }
  .ribbon {
    position: absolute;
    overflow: hidden;
    width: 75px;
    height: 75px;
    z-index: 99;
  }
  .ribbon-top-right {
    top: -3px;
    right: -3px;
  }
  .ribbon-top-left {
    top: -3px;
    left: -3px;
  }
  .ribbon span {
    position: absolute;
    display: block;
    width: 100px;
    padding: 4px 0;
    color: #fff;
    font-size: 8px;
    font-weight: 600;
    text-align: center;
    text-transform: uppercase;
    box-shadow: 0 3px 10px rgba(0, 0, 0, 0.2);
  }
  .ribbon-top-left span {
    left: -25px;
    top: 15px;
    transform: rotate(-45deg);
  }
</style>
