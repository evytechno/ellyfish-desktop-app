<script>
  import { onMount } from "svelte";
  import { page } from "$app/stores";
  import { goto } from "$app/navigation";
  import { checkAuth } from "$lib/utils/auth";
  import { authApiFetch } from "$lib/api/client";
  import { API_ROUTES } from "$lib/constants/apiRoutes";
  import { errorHandle } from "$lib/utils/errorHandle";
  import { usersAllStore } from "$lib/stores/dataStores";
  import { statusNamesStore } from "$lib/stores/statusNames";
  import { get } from "svelte/store";
  import Loader from "$lib/components/Loader.svelte";
  import WorkOrderQuickView from "$lib/components/WorkOrderQuickView.svelte";

  const STATUSES = [
    "New Lead", "Contacted", "Follow Up", "Needs Assessment", "Quotation Sent",
    "Qualified", "Negotiation In Progress", "Deal Won", "Unqualified", "Deal Lost",
    "Dispatched", "Completed",
  ];
  const STATUS_COLORS = {
    "New Lead": { bg: "#cff4fc", color: "#055160" },
    Contacted: { bg: "#dbeafe", color: "#1d4ed8" },
    "Quotation Sent": { bg: "#f3e8ff", color: "#7e22ce" },
    "Follow Up": { bg: "#ede9fe", color: "#6d28d9" },
    "Needs Assessment": { bg: "#ffedd5", color: "#c2410c" },
    Qualified: { bg: "#dcfce7", color: "#15803d" },
    "Negotiation In Progress": { bg: "#fef9c3", color: "#a16207" },
    "Deal Won": { bg: "#d1fae5", color: "#047857" },
    Unqualified: { bg: "#f3f4f6", color: "#4b5563" },
    "Deal Lost": { bg: "#fee2e2", color: "#b91c1c" },
    Reference: { bg: "#ede9fe", color: "#6d28d9" },
    Dispatched: { bg: "#e0f2fe", color: "#0369a1" },
    Completed: { bg: "#dcfce7", color: "#166534" },
  };
  const ROLE_TABS = [
    { val: "", label: "All" },
    { val: "telecaller", label: "Telecaller" },
    { val: "tech", label: "Tech" },
    { val: "tech_helper", label: "Sr. Tech" },
  ];

  let currentUser = null;
  let loading = true;
  let summaryLoading = false;
  let ordersLoading = false;
  let users = [];
  let categoryTree = [];
  let summary = [];
  let orders = [];
  let orderTotal = 0;
  let orderPage = 1;
  let orderLimit = 25;
  let orderTotalPages = 0;
  let statusBreakdown = [];
  let woStats = { woCount: 0, woValue: 0, qtyLabel: "" };
  let ready = false;

  let filter = "all";
  let customStart = "";
  let customEnd = "";
  let status = "";
  let subRole = "";
  let byUserId = "";
  let mainCategory = "";
  let category = "";
  let search = "";
  let searchTimer;
  let hidePrices = true;
  const HIDE_PRICES_KEY = "cs-hide-prices-v2";

  const ORDER_COL_STORAGE_KEY = "cs-order-col-vis-v5";
  const ORDER_COLUMNS = [
    { key: "sn", label: "S.N." },
    { key: "order", label: "Order" },
    { key: "title", label: "Title" },
    { key: "category", label: "Category" },
    { key: "wo", label: "WO" },
    { key: "assigned", label: "Assigned" },
    { key: "attributes", label: "Attributes" },
    { key: "value", label: "Value" },
    { key: "date", label: "Date" },
  ];
  const DEFAULT_ORDER_COL_VIS = {
    sn: true,
    order: true,
    title: true,
    category: true,
    wo: true,
    assigned: false,
    attributes: false,
    value: false,
    date: false,
  };

  let orderColVis = { ...DEFAULT_ORDER_COL_VIS };
  let orderColPanelOpen = false;

  function loadOrderColVis() {
    try {
      const raw = localStorage.getItem(ORDER_COL_STORAGE_KEY);
      if (raw) return { ...DEFAULT_ORDER_COL_VIS, ...JSON.parse(raw) };
    } catch (_) {}
    return { ...DEFAULT_ORDER_COL_VIS };
  }

  function saveOrderColVis() {
    try {
      localStorage.setItem(ORDER_COL_STORAGE_KEY, JSON.stringify(orderColVis));
    } catch (_) {}
  }

  function toggleOrderCol(key) {
    const currentlyVisible = orderColVis[key] !== false;
    if (currentlyVisible && visibleOrderColCount <= 1) return;
    orderColVis = { ...orderColVis, [key]: !currentlyVisible };
    saveOrderColVis();
  }

  function resetOrderColVis() {
    orderColVis = { ...DEFAULT_ORDER_COL_VIS };
    saveOrderColVis();
    orderColPanelOpen = false;
  }

  $: hiddenOrderColCount = ORDER_COLUMNS.filter((col) => orderColVis[col.key] === false).length;
  $: visibleOrderColCount = ORDER_COLUMNS.length - hiddenOrderColCount;

  let statusPop = null;
  let woQuickOpen = false;
  let woQuick = null;

  function showStatusPop(event, row) {
    if (!row.statusBreakdown || row.statusBreakdown.length <= 3) return;
    const rect = event.currentTarget.getBoundingClientRect();
    const popHeight = 36 + row.statusBreakdown.length * 22;
    const openUp = rect.bottom + popHeight > window.innerHeight - 12;
    statusPop = {
      category: row.category,
      items: row.statusBreakdown,
      x: Math.min(rect.left, window.innerWidth - 240),
      y: openUp ? Math.max(12, rect.top - popHeight - 6) : rect.bottom + 6,
    };
  }

  function hideStatusPop() {
    statusPop = null;
  }

  $: statusLabel = (key) => $statusNamesStore[key]?.name ?? key;
  function statusBadgeStyle(status) {
    const colors = STATUS_COLORS[status] || { bg: "#f1f3f5", color: "#495057" };
    return `background:${colors.bg};color:${colors.color};`;
  }
  $: statusOptions = [...new Set([...STATUSES, ...statusBreakdown.map((item) => item.status)])];
  $: mainOptions = categoryTree.map((node) => node.name);
  $: subOptions = (() => {
    const parent = categoryTree.find((node) => node.name === mainCategory);
    return parent?.children || [];
  })();
  $: totalOrders = summary.reduce((sum, row) => sum + row.orderCount, 0);
  $: totalValue = summary.reduce((sum, row) => sum + row.totalValue, 0);
  $: totalWoCount = summary.reduce((sum, row) => sum + Number(row.woCount || 0), 0);
  $: totalWoValue = summary.reduce((sum, row) => sum + Number(row.woValue || 0), 0);
  $: totalWoQtyLabel = (() => {
    const qtyMap = new Map();
    for (const row of summary) {
      for (const item of row.qtyByUnit || []) {
        qtyMap.set(item.unit, (qtyMap.get(item.unit) || 0) + Number(item.qty || 0));
      }
    }
    return [...qtyMap.entries()]
      .sort((a, b) => b[1] - a[1] || String(a[0]).localeCompare(String(b[0])))
      .map(([unit, qty]) => `${Number(qty).toLocaleString("en-IN")} ${unit}`)
      .join(" + ");
  })();
  $: filteredUsers = users.filter((u) => u.role === "user" && (!subRole || u.subRole === subRole));

  function loadHidePrices() {
    try {
      const saved = localStorage.getItem(HIDE_PRICES_KEY);
      if (saved === "0") return false;
      return true;
    } catch (_) {
      return true;
    }
  }

  function toggleHidePrices() {
    hidePrices = !hidePrices;
    try {
      localStorage.setItem(HIDE_PRICES_KEY, hidePrices ? "1" : "0");
    } catch (_) {}
  }

  function fmtINR(val) {
    if (!val && val !== 0) return "—";
    return "₹" + Number(val).toLocaleString("en-IN", { maximumFractionDigits: 0 });
  }

  function fmtWoAmount(val) {
    const amount = Number(val || 0);
    if (!amount) return "";
    return `${amount.toLocaleString("en-IN", { maximumFractionDigits: 0 })} ₹`;
  }

  function priceText(val, hidden) {
    return hidden ? "—" : fmtINR(val);
  }

  function woLines(order) {
    const rows = Array.isArray(order?.workOrders) ? order.workOrders : [];
    if (!rows.length) return [];
    const amount = fmtWoAmount(order?.piTotal);
    return rows.map((wo, index) => ({
      id: wo.id,
      workOrderNo: wo.workOrderNo || "WO",
      status: wo.status || "",
      qtyLabel: wo.qtyLabel || "",
      items: Array.isArray(wo.items) ? wo.items : [],
      amount: amount && (rows.length === 1 || index === rows.length - 1) ? amount : "",
    }));
  }

  function itemNameKey(value) {
    return String(value || "").trim().toLowerCase().replace(/\s+/g, " ");
  }

  function sameItemName(a, b) {
    const left = itemNameKey(a);
    const right = itemNameKey(b);
    if (!left || !right) return false;
    return left === right || left.includes(right) || right.includes(left);
  }

  function quickViewRows(order, line) {
    const piLines = Array.isArray(order?.piLines) ? order.piLines : [];
    const used = new Set();
    const rows = (Array.isArray(line?.items) ? line.items : []).map((item) => {
      const matchIndex = piLines.findIndex(
        (pi, index) => !used.has(index) && pi.kind !== "extra" && sameItemName(pi.item, item.item),
      );
      if (matchIndex >= 0) used.add(matchIndex);
      const matched = matchIndex >= 0 ? piLines[matchIndex] : null;
      return {
        ...item,
        total: matched?.total ?? item?.total ?? null,
      };
    });
    rows.forEach((row) => {
      if (row.total != null) return;
      const nextIndex = piLines.findIndex(
        (pi, index) => !used.has(index) && pi.kind !== "extra",
      );
      if (nextIndex < 0) return;
      used.add(nextIndex);
      row.total = piLines[nextIndex].total ?? null;
    });
    piLines.forEach((pi, index) => {
      if (used.has(index) || pi.kind !== "extra") return;
      rows.push({
        item: pi.item || "Extra",
        quantity: "",
        unit: "",
        total: pi.total ?? null,
      });
    });
    return rows;
  }

  function openWoQuickView(order, line) {
    woQuick = {
      ...line,
      items: quickViewRows(order, line),
      amount: line.amount || fmtWoAmount(order?.piTotal),
      piTotal: Number(order?.piTotal || 0),
      piTax: Number(order?.piTax || 0),
      orderPId: order?.pId,
      orderTitle: order?.title || "",
    };
    woQuickOpen = true;
  }

  function closeWoQuickView() {
    woQuickOpen = false;
    woQuick = null;
  }

  function fmtDate(value) {
    if (!value) return "—";
    return new Date(value).toLocaleDateString("en-IN", {
      day: "2-digit",
      month: "short",
      year: "numeric",
    });
  }

  function buildDateRange() {
    const today = new Date();
    const fmt = (d) => d.toLocaleDateString("en-CA");
    if (filter === "today") return { startDate: fmt(today), endDate: fmt(today) };
    if (filter === "yesterday") {
      const y = new Date(today);
      y.setDate(y.getDate() - 1);
      return { startDate: fmt(y), endDate: fmt(y) };
    }
    if (filter === "last7days") {
      const d = new Date(today);
      d.setDate(d.getDate() - 6);
      return { startDate: fmt(d), endDate: fmt(today) };
    }
    if (filter === "last30days") {
      const d = new Date(today);
      d.setDate(d.getDate() - 29);
      return { startDate: fmt(d), endDate: fmt(today) };
    }
    if (filter === "custom" && customStart && customEnd) {
      return { startDate: customStart, endDate: customEnd };
    }
    return {};
  }

  function queryParams(extra = {}) {
    const { startDate, endDate } = buildDateRange();
    const q = new URLSearchParams();
    if (startDate) q.set("startDate", startDate);
    if (endDate) q.set("endDate", endDate);
    if (status) q.set("status", status);
    if (byUserId) q.set("byUserId", byUserId);
    else if (subRole) q.set("subRole", subRole);
    if (category) q.set("category", category);
    else if (mainCategory) q.set("mainCategory", mainCategory);
    if (search.trim()) q.set("search", search.trim());
    for (const [key, value] of Object.entries(extra)) {
      if (value !== undefined && value !== null && value !== "") q.set(key, String(value));
    }
    return q;
  }

  function syncUrl() {
    const q = new URLSearchParams();
    if (filter && filter !== "all") q.set("filter", filter);
    if (customStart) q.set("start", customStart);
    if (customEnd) q.set("end", customEnd);
    if (status) q.set("status", status);
    if (subRole) q.set("subRole", subRole);
    if (byUserId) q.set("byUserId", byUserId);
    if (mainCategory) q.set("mainCategory", mainCategory);
    if (category) q.set("category", category);
    if (search.trim()) q.set("search", search.trim());
    const next = q.toString();
    const current = $page.url.searchParams.toString();
    if (next !== current) {
      goto(`/admin/reports/category-sales${next ? `?${next}` : ""}`, {
        replaceState: true,
        keepFocus: true,
        noScroll: true,
      });
    }
  }

  async function fetchSummary() {
    if (filter === "custom" && (!customStart || !customEnd)) return;
    summaryLoading = true;
    try {
      summary = await authApiFetch(`${API_ROUTES.ORDER}/category-sales?${queryParams()}`);
    } catch (e) {
      errorHandle(e);
    } finally {
      summaryLoading = false;
    }
  }

  async function fetchOrders() {
    if (filter === "custom" && (!customStart || !customEnd)) return;
    ordersLoading = true;
    try {
      const res = await authApiFetch(
        `${API_ROUTES.ORDER}/category-sales/orders?${queryParams({ page: orderPage, limit: orderLimit })}`,
      );
      orders = res.data ?? [];
      orderTotal = res.total ?? 0;
      orderTotalPages = res.totalPages ?? 0;
      statusBreakdown = res.statusBreakdown ?? [];
      woStats = res.woStats ?? { woCount: 0, woValue: 0, qtyLabel: "" };
    } catch (e) {
      errorHandle(e);
    } finally {
      ordersLoading = false;
    }
  }

  async function reload(resetPage = true) {
    if (resetPage) orderPage = 1;
    syncUrl();
    await Promise.all([fetchSummary(), fetchOrders()]);
  }

  function selectCategory(row) {
    category = row.category;
    const parts = String(row.category || "").split(" > ");
    mainCategory = parts[0] === "(No Category)" ? "" : parts[0] || "";
    reload();
  }

  function clearCategory() {
    category = "";
    reload();
  }

  function onSearchInput() {
    clearTimeout(searchTimer);
    searchTimer = setTimeout(() => reload(), 300);
  }

  function readUrl() {
    const q = $page.url.searchParams;
    filter = q.get("filter") || "all";
    customStart = q.get("start") || "";
    customEnd = q.get("end") || "";
    status = q.get("status") || "";
    subRole = q.get("subRole") || "";
    byUserId = q.get("byUserId") || "";
    mainCategory = q.get("mainCategory") || "";
    category = q.get("category") || "";
    search = q.get("search") || "";
    if (category && !mainCategory && category !== "(No Category)") {
      mainCategory = category.split(" > ")[0] || "";
    }
  }

  onMount(async () => {
    currentUser = checkAuth();
    if (currentUser?.role !== "master") {
      goto("/admin/dashboard");
      return;
    }
    orderColVis = loadOrderColVis();
    hidePrices = loadHidePrices();
    readUrl();
    const cached = get(usersAllStore);
    if (cached?.length) users = cached;
    else {
      try {
        users = await authApiFetch(API_ROUTES.USER + "/all");
        usersAllStore.set(users);
      } catch (_) {}
    }
    try {
      categoryTree = await authApiFetch(`${API_ROUTES.CATEGORY}/all`);
    } catch (_) {
      categoryTree = [];
    }
    await reload(false);
    loading = false;
    ready = true;
  });

  $: if (ready) {
    filter; customStart; customEnd; status; subRole; byUserId; mainCategory; category;
    reload();
  }
  $: if (ready) {
    orderPage;
    fetchOrders();
  }
</script>

{#if loading}
  <Loader />
{/if}

<div class="page-wrapper">
  <div class="content cs-page">
    <div class="cs-head">
      <div>
        <h4 class="mb-0">Category-wise Sales</h4>
        <p class="cs-sub mb-0">Filter by category, then open the orders and their current status.</p>
      </div>
      <div class="cs-head-actions">
        <button
          type="button"
          class="btn btn-sm {hidePrices ? 'btn-outline-secondary' : 'btn-outline-primary'}"
          on:click={toggleHidePrices}
          title={hidePrices ? "Show prices" : "Hide prices"}
        >
          <i class="ti {hidePrices ? 'ti-eye-off' : 'ti-eye'} me-1"></i>
          {hidePrices ? "Show prices" : "Hide prices"}
        </button>
        <a class="btn btn-sm btn-outline-secondary" href="/admin/admin-dashboard">Back to dashboard</a>
      </div>
    </div>

    <div class="cs-filters">
      <div class="cs-role-tabs">
        {#each ROLE_TABS as tab}
          <button
            type="button"
            class="cs-role-btn"
            class:active={subRole === tab.val}
            on:click={() => { subRole = tab.val; byUserId = ""; }}
          >{tab.label}</button>
        {/each}
      </div>
      <select bind:value={byUserId} class="form-select form-select-sm">
        <option value="">All Users</option>
        {#each filteredUsers as user}
          <option value={user.id}>{user.name}</option>
        {/each}
      </select>
      <select bind:value={filter} class="form-select form-select-sm">
        <option value="all">All Time</option>
        <option value="today">Today</option>
        <option value="yesterday">Yesterday</option>
        <option value="last7days">Last 7 Days</option>
        <option value="last30days">Last 30 Days</option>
        <option value="custom">Custom</option>
      </select>
      {#if filter === "custom"}
        <input type="date" bind:value={customStart} class="form-control form-control-sm" />
        <input type="date" bind:value={customEnd} class="form-control form-control-sm" />
      {/if}
      <select bind:value={status} class="form-select form-select-sm">
        <option value="">All Statuses</option>
        {#each statusOptions as st}
          <option value={st}>{statusLabel(st)}</option>
        {/each}
      </select>
      <select
        bind:value={mainCategory}
        class="form-select form-select-sm"
        on:change={() => { category = ""; }}
      >
        <option value="">All Main Categories</option>
        {#each mainOptions as name}
          <option value={name}>{name}</option>
        {/each}
      </select>
      <select bind:value={category} class="form-select form-select-sm" disabled={!mainCategory}>
        <option value="">All Sub Categories</option>
        {#each subOptions as child}
          <option value={child.path}>{child.name}</option>
        {/each}
      </select>
      <input
        class="form-control form-control-sm cs-search"
        placeholder="Search order, title, category, WO"
        bind:value={search}
        on:input={onSearchInput}
      />
    </div>

    <div class="cs-chips">
      <div class="cs-chip">
        <span>{totalOrders}</span>
        <small>Orders</small>
      </div>
      <div class="cs-chip">
        <span>{priceText(totalValue, hidePrices)}</span>
        <small>Total Value</small>
      </div>
      <div class="cs-chip">
        <span>{summary.length}</span>
        <small>Categories</small>
      </div>
      <div class="cs-chip">
        <span>{totalWoCount}</span>
        <small>WO</small>
      </div>
      <div class="cs-chip">
        <span class="cs-chip-qty">{totalWoQtyLabel || "—"}</span>
        <small>WO Qty</small>
      </div>
      <div class="cs-chip">
        <span>{priceText(totalWoValue, hidePrices)}</span>
        <small>WO Value</small>
      </div>
    </div>

    <div class="cs-grid">
    <section class="cs-card">
      <div class="cs-card-head">
        <strong>Categories</strong>
        {#if category || mainCategory}
          <button type="button" class="btn btn-sm btn-link p-0" on:click={() => { category = ""; mainCategory = ""; }}>
            Clear category
          </button>
        {/if}
      </div>
      <div class="cs-table-wrap cs-category-wrap" on:scroll={hideStatusPop}>
        <table class="table table-sm table-bordered mb-0 cs-table cs-category-table">
          <thead>
            <tr>
              <th>Category</th>
              <th class="text-center">Orders</th>
              <th class="text-end">Value</th>
              <th class="text-end">Share</th>
            </tr>
          </thead>
          <tbody>
            {#if summaryLoading && summary.length === 0}
              <tr><td colspan="4" class="text-muted">Loading categories...</td></tr>
            {:else if summary.length === 0}
              <tr><td colspan="4" class="text-muted">No category sales found</td></tr>
            {:else}
              {#each summary as row}
                {@const pct = totalOrders > 0 ? Math.round((row.orderCount / totalOrders) * 100) : 0}
                <tr
                  class="cs-cat-row"
                  class:active={category === row.category}
                  on:click={() => selectCategory(row)}
                >
                  <td>
                    <div class="fw-medium">{row.category}</div>
                    {#if row.woCount}
                      <div class="cs-wo-stats">
                        WO {row.woCount}
                        {#if row.qtyLabel} · {row.qtyLabel}{/if}
                        {#if row.woValue} · {priceText(row.woValue, hidePrices)}{/if}
                      </div>
                    {/if}
                    {#if row.statusBreakdown?.length}
                      <div
                        class="cs-status-mini"
                        on:mouseenter={(event) => showStatusPop(event, row)}
                        on:mouseleave={hideStatusPop}
                      >
                        {#each row.statusBreakdown.slice(0, 3) as item}
                          <span class="cs-status-badge" style={statusBadgeStyle(item.status)}>
                            {statusLabel(item.status)} <b>{item.count}</b>
                          </span>
                        {/each}
                        {#if row.statusBreakdown.length > 3}
                          <span class="cs-status-more">+{row.statusBreakdown.length - 3} more</span>
                        {/if}
                      </div>
                    {/if}
                  </td>
                  <td class="text-center cs-fit">{row.orderCount}</td>
                  <td class="text-end cs-fit">{priceText(row.totalValue, hidePrices)}</td>
                  <td class="text-end cs-fit">{pct}%</td>
                </tr>
              {/each}
            {/if}
          </tbody>
        </table>
      </div>
    </section>

    <section class="cs-card">
      <div class="cs-card-head">
        <div>
          <strong>Orders</strong>
          <div class="cs-sub">
            {category || mainCategory || "All categories"}
            {#if status} · {statusLabel(status)}{/if}
          </div>
          <div class="cs-wo-stats cs-wo-stats-head">
            WO {woStats.woCount || 0}
            · Qty {woStats.qtyLabel || "—"}
            · Value {priceText(woStats.woValue || 0, hidePrices)}
          </div>
        </div>
        <div class="cs-card-actions">
          {#if category}
            <button type="button" class="btn btn-sm btn-outline-secondary" on:click={clearCategory}>Show all</button>
          {/if}
          <div class="cs-col-panel-wrap">
            <button
              type="button"
              class="btn btn-sm btn-outline-secondary"
              on:click={() => (orderColPanelOpen = !orderColPanelOpen)}
              title="Show / hide columns"
            >
              <i class="ti ti-columns me-1"></i>Columns
              {#if hiddenOrderColCount > 0}
                <span class="badge bg-warning text-dark ms-1">{hiddenOrderColCount}</span>
              {/if}
            </button>
            {#if orderColPanelOpen}
              <div class="cs-col-panel-backdrop" on:click={() => (orderColPanelOpen = false)}></div>
              <div class="cs-col-panel" role="dialog" aria-label="Column visibility">
                <div class="cs-col-panel-head">
                  <span>Columns</span>
                  <button type="button" class="btn btn-link btn-sm p-0" on:click={resetOrderColVis}>Reset</button>
                </div>
                <div class="cs-col-panel-body">
                  {#each ORDER_COLUMNS as col}
                    <label class="cs-col-item">
                      <input
                        type="checkbox"
                        class="form-check-input m-0"
                      checked={orderColVis[col.key] !== false}
                      disabled={orderColVis[col.key] !== false && visibleOrderColCount <= 1}
                      on:change={() => toggleOrderCol(col.key)}
                      />
                      <span class:cs-col-item--off={orderColVis[col.key] === false}>{col.label}</span>
                    </label>
                  {/each}
                </div>
              </div>
            {/if}
          </div>
        </div>
      </div>

      <div class="cs-table-wrap cs-orders-wrap">
        <table class="table table-sm table-bordered table-hover mb-0 cs-table cs-orders-table">
          <thead>
            <tr>
              {#if orderColVis.sn !== false}<th class="cs-sn cs-col-sn">S.N.</th>{/if}
              {#if orderColVis.order !== false}<th class="cs-col-order">Order</th>{/if}
              {#if orderColVis.title !== false}<th>Title</th>{/if}
              {#if orderColVis.category !== false}<th>Category</th>{/if}
              {#if orderColVis.wo !== false}<th class="cs-col-wo">WO</th>{/if}
              {#if orderColVis.assigned !== false}<th>Assigned</th>{/if}
              {#if orderColVis.attributes !== false}<th>Attributes</th>{/if}
              {#if orderColVis.value !== false}<th class="text-end cs-col-value">Value</th>{/if}
              {#if orderColVis.date !== false}<th class="cs-col-date">Date</th>{/if}
            </tr>
          </thead>
          <tbody>
            {#if ordersLoading && orders.length === 0}
              <tr><td colspan={visibleOrderColCount} class="text-muted">Loading orders...</td></tr>
            {:else if orders.length === 0}
              <tr><td colspan={visibleOrderColCount} class="text-muted">No orders found for this filter</td></tr>
            {:else}
              {#each orders as order, i}
                <tr>
                  {#if orderColVis.sn !== false}
                    <td class="cs-sn cs-col-sn">{(orderPage - 1) * orderLimit + i + 1}</td>
                  {/if}
                  {#if orderColVis.order !== false}
                    <td class="cs-col-order">
                      <a href="/admin/order/{order.id}" class="fw-semibold text-decoration-none">
                        #{order.pId}
                      </a>
                    </td>
                  {/if}
                  {#if orderColVis.title !== false}
                    <td class="cs-title-cell">
                      <div class="cs-title-text" title={order.title || ""}>{order.title || "—"}</div>
                      <span class="cs-status" style={statusBadgeStyle(order.status)}>{statusLabel(order.status)}</span>
                    </td>
                  {/if}
                  {#if orderColVis.category !== false}
                    <td>{order.category}</td>
                  {/if}
                  {#if orderColVis.wo !== false}
                    <td class="cs-col-wo">
                      {#if woLines(order).length}
                        {#each woLines(order) as line}
                          <div class="cs-wo-line">
                            <button
                              type="button"
                              class="cs-wo-open"
                              title="Work order quick view — {line.workOrderNo}"
                              on:click={() => openWoQuickView(order, line)}
                            >
                              {line.workOrderNo}
                            </button>
                            {#if line.status}<span> / {line.status}</span>{/if}
                            {#if line.qtyLabel}<span> · </span><span class="cs-wo-qty">{line.qtyLabel}</span>{/if}
                            {#if hidePrices && line.amount}<span> · —</span>{:else if line.amount}<span> · {line.amount}</span>{/if}
                          </div>
                        {/each}
                      {:else}
                        —
                      {/if}
                    </td>
                  {/if}
                  {#if orderColVis.assigned !== false}
                    <td>{order.assignedUsers?.map((u) => u.name).join(", ") || "—"}</td>
                  {/if}
                  {#if orderColVis.attributes !== false}
                    <td>
                      {#if order.attributes?.length}
                        {order.attributes.map((attr) => `${attr.name}: ${attr.value || "—"}`).join(", ")}
                      {:else}
                        —
                      {/if}
                    </td>
                  {/if}
                  {#if orderColVis.value !== false}
                    <td class="text-end cs-col-value">{priceText(order.price, hidePrices)}</td>
                  {/if}
                  {#if orderColVis.date !== false}
                    <td class="text-nowrap cs-col-date">{fmtDate(order.createdAt)}</td>
                  {/if}
                </tr>
              {/each}
            {/if}
          </tbody>
        </table>
      </div>

      {#if orderTotalPages > 1}
        <div class="cs-pager">
          <span>{orderTotal} orders</span>
          <div>
            <button type="button" class="btn btn-sm btn-outline-secondary" disabled={orderPage <= 1} on:click={() => orderPage--}>Prev</button>
            <span>{orderPage} / {orderTotalPages}</span>
            <button type="button" class="btn btn-sm btn-outline-secondary" disabled={orderPage >= orderTotalPages} on:click={() => orderPage++}>Next</button>
          </div>
        </div>
      {/if}
    </section>
    </div>
  </div>
</div>

{#if statusPop}
  <div class="cs-status-pop" style="left:{statusPop.x}px;top:{statusPop.y}px">
    <div class="cs-status-pop-title">{statusPop.category}</div>
    <div class="cs-status-mini">
      {#each statusPop.items as item}
        <span class="cs-status-badge" style={statusBadgeStyle(item.status)}>
          {statusLabel(item.status)} <b>{item.count}</b>
        </span>
      {/each}
    </div>
  </div>
{/if}

<WorkOrderQuickView
  open={woQuickOpen}
  workOrder={woQuick}
  {hidePrices}
  on:close={closeWoQuickView}
/>

<style>
  .cs-page { padding-bottom: 24px; }
  .cs-head {
    display: flex;
    justify-content: space-between;
    align-items: flex-start;
    gap: 12px;
    margin-bottom: 14px;
  }
  .cs-head h4 { font-size: 16px; font-weight: 650; }
  .cs-head-actions {
    display: flex;
    align-items: center;
    gap: 8px;
    flex-shrink: 0;
  }
  .cs-sub { font-size: 12px; color: #868e96; }
  .cs-filters {
    display: flex;
    flex-wrap: wrap;
    gap: 8px;
    margin-bottom: 12px;
  }
  .cs-filters .form-select,
  .cs-filters .form-control { width: auto; min-width: 140px; }
  .cs-search { min-width: 220px !important; flex: 1; }
  .cs-role-tabs { display: flex; gap: 4px; }
  .cs-role-btn {
    border: 1px solid #dee2e6;
    background: #fff;
    border-radius: 6px;
    font-size: 12px;
    padding: 4px 10px;
  }
  .cs-role-btn.active { background: #212529; color: #fff; border-color: #212529; }
  .cs-chips {
    display: grid;
    grid-template-columns: repeat(6, minmax(0, 1fr));
    gap: 10px;
    margin-bottom: 12px;
  }
  .cs-chip {
    background: #fff;
    border: 1px solid #e9ecef;
    border-radius: 8px;
    padding: 10px 12px;
  }
  .cs-chip span { display: block; font-size: 16px; font-weight: 700; }
  .cs-chip-qty { font-size: 13px !important; line-height: 1.3; }
  .cs-chip small { color: #868e96; font-size: 11px; }
  .cs-wo-stats {
    margin-top: 4px;
    font-size: 11px;
    color: #9a3412;
    font-weight: 600;
  }
  .cs-wo-stats-head {
    margin-top: 3px;
    font-size: 12px;
  }
  .cs-grid {
    display: grid;
    grid-template-columns: minmax(280px, 0.85fr) minmax(0, 1.35fr);
    gap: 12px;
    align-items: stretch;
  }
  .cs-card {
    background: #fff;
    border: 1px solid #e9ecef;
    border-radius: 8px;
    min-width: 0;
    display: flex;
    flex-direction: column;
    min-height: 0;
    overflow: visible;
  }
  .cs-card-head {
    display: flex;
    justify-content: space-between;
    align-items: center;
    gap: 8px;
    padding: 10px 12px;
    border-bottom: 1px solid #f1f3f5;
  }
  .cs-card-actions {
    display: flex;
    align-items: center;
    gap: 8px;
    margin-left: auto;
  }
  .cs-col-panel-wrap { position: relative; }
  .cs-col-panel-backdrop {
    position: fixed;
    inset: 0;
    z-index: 98;
  }
  .cs-col-panel {
    position: absolute;
    top: calc(100% + 6px);
    right: 0;
    z-index: 99;
    width: 200px;
    background: #fff;
    border: 1px solid #e9ecef;
    border-radius: 8px;
    box-shadow: 0 8px 24px rgba(0, 0, 0, 0.12);
  }
  .cs-col-panel-head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    padding: 8px 12px;
    border-bottom: 1px solid #f1f3f5;
    font-size: 12px;
    font-weight: 600;
    color: #495057;
  }
  .cs-col-panel-body { padding: 4px 0; }
  .cs-col-item {
    display: flex;
    align-items: center;
    gap: 8px;
    padding: 6px 12px;
    margin: 0;
    cursor: pointer;
    font-size: 12px;
    color: #343a40;
  }
  .cs-col-item:hover { background: #f8f9fa; }
  .cs-col-item--off { opacity: 0.45; }
  .cs-table-wrap {
    overflow: auto;
    flex: 1;
    min-height: 0;
  }
  .cs-category-wrap,
  .cs-orders-wrap { max-height: calc(100vh - 280px); }
  .cs-orders-table { min-width: 860px; }
  .cs-table {
    width: 100%;
    table-layout: auto;
  }
  .cs-category-table .cs-fit,
  .cs-category-table th:nth-child(n+2) {
    width: 1%;
    white-space: nowrap;
  }
  .cs-category-table th:first-child,
  .cs-category-table td:first-child {
    width: auto;
  }
  .cs-table-wrap thead th {
    position: sticky;
    top: 0;
    background: #f8f9fa;
    z-index: 1;
    font-size: 11px;
    text-transform: uppercase;
    color: #868e96;
    white-space: nowrap;
    border-color: #e9ecef;
  }
  .cs-table td {
    font-size: 12px;
    vertical-align: middle;
    border-color: #e9ecef;
  }
  .cs-orders-table .cs-col-sn,
  .cs-orders-table .cs-col-order,
  .cs-orders-table .cs-col-value,
  .cs-orders-table .cs-col-date {
    width: 1%;
    white-space: nowrap;
  }
  .cs-orders-table .cs-col-wo {
    min-width: 240px;
  }
  .cs-wo-line {
    line-height: 1.35;
  }
  .cs-wo-open {
    border: 0;
    background: none;
    padding: 0;
    color: #0d6efd;
    font-weight: 650;
    text-decoration: none;
  }
  .cs-wo-open:hover {
    text-decoration: underline;
  }
  .cs-wo-line + .cs-wo-line {
    margin-top: 3px;
  }
  .cs-wo-qty {
    display: inline-block;
    font-size: 14px;
    font-weight: 700;
    color: #111827;
    background: #fff7ed;
    border-radius: 4px;
    padding: 0 5px;
    line-height: 1.35;
  }
  .cs-sn {
    text-align: center;
    color: #868e96;
    white-space: nowrap;
  }
  .cs-cat-row { cursor: pointer; }
  .cs-cat-row:hover td, .cs-cat-row.active td { background: #f4fbf6; }
  .cs-status-mini {
    display: flex;
    flex-wrap: wrap;
    gap: 4px;
    margin-top: 5px;
  }
  .cs-status-badge {
    display: inline-flex;
    align-items: center;
    gap: 4px;
    border-radius: 999px;
    padding: 1px 7px;
    font-size: 10px;
    line-height: 1.5;
    white-space: nowrap;
  }
  .cs-status-badge b { font-weight: 700; }
  .cs-status-more {
    display: inline-flex;
    align-items: center;
    border-radius: 999px;
    padding: 1px 7px;
    font-size: 10px;
    line-height: 1.5;
    color: #495057;
    background: #f1f3f5;
    white-space: nowrap;
  }
  .cs-status-pop {
    position: fixed;
    z-index: 120;
    width: 230px;
    padding: 8px;
    background: #fff;
    border: 1px solid #e9ecef;
    border-radius: 8px;
    box-shadow: 0 8px 24px rgba(0, 0, 0, 0.12);
    pointer-events: none;
  }
  .cs-status-pop-title {
    font-size: 11px;
    font-weight: 600;
    color: #495057;
    margin-bottom: 6px;
  }
  .cs-status-pop .cs-status-mini { margin-top: 0; }
  .cs-title-cell {
    min-width: 160px;
    max-width: 260px;
  }
  .cs-title-text {
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }
  .cs-status {
    display: inline-block;
    margin-top: 3px;
    border-radius: 999px;
    padding: 0 6px;
    font-size: 10px;
    font-weight: 600;
    line-height: 1.5;
    white-space: nowrap;
  }
  .cs-pager {
    display: flex;
    justify-content: space-between;
    align-items: center;
    padding: 8px 12px;
    border-top: 1px solid #f1f3f5;
    font-size: 12px;
  }
  @media (max-width: 1100px) {
    .cs-grid { grid-template-columns: 1fr; }
    .cs-chips { grid-template-columns: 1fr 1fr; }
    .cs-category-wrap,
    .cs-orders-wrap { max-height: 420px; }
    .cs-orders-table { min-width: 920px; }
  }
</style>
