<script>
  import { onMount, onDestroy, tick } from "svelte";
  import { page } from "$app/stores";
  import { goto } from "$app/navigation";
  import { authApiFetch } from "$lib/api/client";
  import { API_ROUTES } from "$lib/constants/apiRoutes";
  import { errorHandle } from "$lib/utils/errorHandle";
  import { checkAuth, canAccess } from "$lib/utils/auth";
  import Loader from "$lib/components/Loader.svelte";

  const FILTER_KEY = "cs-pi-filters";
  const HIDE_PRICES_KEY = "cs-pi-hide-prices";
  const PRESETS = ["fy", "month", "last7", "last30", "today", "yesterday", "all", "custom"];
  const LEGACY_PRESETS = { last7days: "last7", last30days: "last30" };

  let loading = true;
  let ready = false;
  let report = { currency: "INR", categories: [], totals: { sales: 0, piCount: 0, itemCount: 0 } };
  let options = { currencies: ["INR", "USD"], statuses: [], users: [], mainCategories: [] };
  const LEVELS = [
    { value: 1, label: "Main category" },
    { value: 2, label: "Sub category" },
    { value: 3, label: "Size / Type" },
  ];
  let reportSeq = 0;

  let datePreset = "fy";
  let selectedYear = currentFiscalYear();
  let customStartDate = "";
  let customEndDate = "";
  let currency = "INR";
  let status = "";
  let byUserId = "";
  let level = 1;
  let mainCategoryId = "";
  let search = "";
  let searchInput = "";
  let searchTimer;
  let hidePrices = true;

  let selectedKey = "";
  let pendingCategory = "";
  let items = [];
  let itemsLoading = false;
  let itemsPage = 1;
  let itemsTotalPages = 0;
  let itemsTotal = 0;
  let itemsSales = 0;
  let itemsSeq = 0;
  let itemsPanel;

  function currentFiscalYear() {
    const now = new Date();
    return now.getMonth() >= 3 ? now.getFullYear() : now.getFullYear() - 1;
  }

  function fiscalYearLabel(y) {
    return `${y}-${String(Number(y) + 1).slice(2)}`;
  }

  const yearOptions = (() => {
    const years = [];
    for (let y = currentFiscalYear() + 1; y >= 2022; y--) years.push(y);
    return years;
  })();

  function isoDate(d) {
    return d.toLocaleDateString("en-CA");
  }

  function dateRange() {
    const now = new Date();
    const back = (days) => {
      const d = new Date(now);
      d.setDate(d.getDate() - days);
      return isoDate(d);
    };
    switch (datePreset) {
      case "all":
        return {};
      case "today":
        return { startDate: isoDate(now), endDate: isoDate(now) };
      case "yesterday":
        return { startDate: back(1), endDate: back(1) };
      case "last7":
        return { startDate: back(6), endDate: isoDate(now) };
      case "last30":
        return { startDate: back(29), endDate: isoDate(now) };
      case "month":
        return { startDate: isoDate(new Date(now.getFullYear(), now.getMonth(), 1)), endDate: isoDate(now) };
      case "custom":
        return { startDate: customStartDate, endDate: customEndDate };
      default: {
        const y = Number(selectedYear);
        return { startDate: `${y}-04-01`, endDate: `${y + 1}-03-31` };
      }
    }
  }

  $: incompleteRange = datePreset === "custom" && (!customStartDate || !customEndDate);

  function queryParams(extra = {}) {
    const q = new URLSearchParams({ ...dateRange(), currency });
    if (status) q.set("status", status);
    if (byUserId) q.set("byUserId", byUserId);
    q.set("level", String(level));
    if (mainCategoryId) q.set("mainCategoryId", mainCategoryId);
    if (search.trim()) q.set("search", search.trim());
    for (const [k, v] of Object.entries(extra)) q.set(k, String(v));
    return q.toString();
  }

  function saveFilters() {
    try {
      sessionStorage.setItem(
        FILTER_KEY,
        JSON.stringify({ datePreset, selectedYear, customStartDate, customEndDate, currency, status, byUserId, level, mainCategoryId, search, selectedKey }),
      );
    } catch (_) {}
  }

  function restoreFilters() {
    const params = $page.url.searchParams;
    if ([...params.keys()].length) {
      const preset = LEGACY_PRESETS[params.get("filter")] || params.get("filter") || "all";
      datePreset = PRESETS.includes(preset) ? preset : "all";
      customStartDate = params.get("start") || "";
      customEndDate = params.get("end") || "";
      if (datePreset === "custom" && (!customStartDate || !customEndDate)) datePreset = "all";
      pendingCategory = params.get("category") || "";
      if (pendingCategory && pendingCategory !== "(No Category)") {
        level = Math.min(3, pendingCategory.split(" > ").length);
      }
      goto("/admin/reports/category-sales", { replaceState: true, noScroll: true, keepFocus: true });
      return;
    }
    try {
      const saved = JSON.parse(sessionStorage.getItem(FILTER_KEY) || "null");
      if (!saved) return;
      if (PRESETS.includes(saved.datePreset)) datePreset = saved.datePreset;
      if (saved.selectedYear) selectedYear = Number(saved.selectedYear);
      customStartDate = saved.customStartDate || "";
      customEndDate = saved.customEndDate || "";
      currency = saved.currency || "INR";
      status = saved.status || "";
      byUserId = saved.byUserId || "";
      if ([1, 2, 3].includes(saved.level)) level = saved.level;
      mainCategoryId = saved.mainCategoryId || "";
      search = searchInput = saved.search || "";
      selectedKey = saved.selectedKey || "";
    } catch (_) {}
  }

  function toggleHidePrices() {
    hidePrices = !hidePrices;
    try {
      localStorage.setItem(HIDE_PRICES_KEY, hidePrices ? "1" : "0");
    } catch (_) {}
  }

  async function fetchReport() {
    if (datePreset === "custom" && (!customStartDate || !customEndDate)) return;
    const seq = ++reportSeq;
    loading = true;
    try {
      const res = await authApiFetch(`${API_ROUTES.ORDER_PAYMENT}/category-sales?${queryParams()}`);
      if (seq !== reportSeq) return;
      report = {
        currency: res?.currency || currency,
        categories: res?.categories || [],
        totals: res?.totals || { sales: 0, piCount: 0, itemCount: 0 },
      };
      if (res?.options) options = res.options;

      if (pendingCategory) {
        const wanted = pendingCategory;
        pendingCategory = "";
        const match = report.categories.find((n) =>
          wanted === "(No Category)" ? n.key === "none" : n.path === wanted || n.name === wanted,
        );
        selectedKey = match?.key || "";
      }
      const current = selectedKey && report.categories.find((n) => n.key === selectedKey);
      if (current) {
        fetchItems(1);
      } else {
        closeItems();
      }
      saveFilters();
    } catch (e) {
      if (seq !== reportSeq) return;
      errorHandle(e);
      report = { currency, categories: [], totals: { sales: 0, piCount: 0, itemCount: 0 } };
      closeItems();
    } finally {
      if (seq === reportSeq) loading = false;
    }
  }

  async function fetchItems(pageNo = 1) {
    if (!selectedKey) return;
    const seq = ++itemsSeq;
    itemsLoading = true;
    try {
      const res = await authApiFetch(
        `${API_ROUTES.ORDER_PAYMENT}/category-sales/items?${queryParams({ category: selectedKey, page: pageNo, limit: 25 })}`,
      );
      if (seq !== itemsSeq) return;
      items = res?.data || [];
      itemsPage = res?.page || 1;
      itemsTotalPages = res?.totalPages || 0;
      itemsTotal = res?.total || 0;
      itemsSales = res?.totalSales || 0;
    } catch (e) {
      if (seq !== itemsSeq) return;
      errorHandle(e);
      items = [];
    } finally {
      if (seq === itemsSeq) itemsLoading = false;
    }
  }

  async function openItems(node) {
    if (selectedKey === node.key) {
      closeItems();
      saveFilters();
      return;
    }
    selectedKey = node.key;
    items = [];
    saveFilters();
    fetchItems(1);
    await tick();
    itemsPanel?.scrollIntoView({ behavior: "smooth", block: "nearest" });
  }

  function closeItems() {
    itemsSeq++;
    selectedKey = "";
    items = [];
    itemsLoading = false;
  }

  function onSearchInput(e) {
    clearTimeout(searchTimer);
    const value = e.target.value;
    searchTimer = setTimeout(() => (search = value), 300);
  }

  function clearFilters() {
    clearTimeout(searchTimer);
    datePreset = "fy";
    selectedYear = currentFiscalYear();
    customStartDate = "";
    customEndDate = "";
    currency = "INR";
    status = "";
    byUserId = "";
    level = 1;
    mainCategoryId = "";
    search = searchInput = "";
  }

  onMount(() => {
    const currentUser = checkAuth();
    if (!currentUser) {
      goto("/login");
      return;
    }
    if (
      (currentUser.role !== "master" && currentUser.role !== "admin") ||
      !canAccess("pi_sales", "view", currentUser)
    ) {
      goto("/admin/dashboard");
      return;
    }
    try {
      hidePrices = localStorage.getItem(HIDE_PRICES_KEY) !== "0";
    } catch (_) {}
    restoreFilters();
    if (datePreset === "custom" && (!customStartDate || !customEndDate)) datePreset = "fy";
    ready = true;
  });

  onDestroy(() => clearTimeout(searchTimer));

  $: filterSignature = JSON.stringify([datePreset, selectedYear, customStartDate, customEndDate, currency, status, byUserId, level, mainCategoryId, search]);
  let lastSignature = "";
  $: if (ready && filterSignature !== lastSignature) {
    lastSignature = filterSignature;
    fetchReport();
  }

  $: levelLabel = LEVELS.find((l) => l.value === level)?.label || "Category";
  const isDirect = (node) => node.key.startsWith("direct:");
  $: topCategory = report.categories.find((n) => n.key !== "none" && !n.key.startsWith("direct:")) || null;
  $: selectedNode = selectedKey ? report.categories.find((n) => n.key === selectedKey) : null;
  $: showItemCategory = !!selectedNode?.categoryId && !selectedNode.key.startsWith("direct:");
  $: mainList = options.mainCategories || [];
  $: mainOptions =
    mainCategoryId && !mainList.some((c) => String(c.id) === String(mainCategoryId))
      ? [{ id: mainCategoryId, name: `Category #${mainCategoryId}` }, ...mainList]
      : mainList;
  $: statusOptions = status && !options.statuses.includes(status) ? [status, ...options.statuses] : options.statuses;
  $: userOptions =
    byUserId && !options.users.some((u) => String(u.id) === String(byUserId))
      ? [{ id: byUserId, name: `User #${byUserId}` }, ...options.users]
      : options.users;
  $: currencyOptions = options.currencies.includes(currency) ? options.currencies : [currency, ...options.currencies];

  function money(value, hidden, cur) {
    if (hidden) return "—";
    const n = Number(value || 0);
    const amount = n.toLocaleString(cur === "INR" ? "en-IN" : "en-US", {
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    });
    if (cur === "INR") return "₹" + amount;
    if (cur === "USD") return "$" + amount;
    return `${cur} ${amount}`;
  }

  function qty(value, unit) {
    return `${Number(value || 0).toLocaleString("en-IN", { maximumFractionDigits: 2 })} ${unit || ""}`.trim();
  }

  function fmtDate(d) {
    if (!d) return "—";
    return new Date(d).toLocaleDateString("en-IN", { day: "2-digit", month: "short", year: "numeric" });
  }

  function piNo(n) {
    return n == null || n === "" ? "—" : String(n).padStart(6, "0");
  }
</script>

{#if loading}
  <Loader />
{/if}

<div class="page-wrapper">
  <div class="content">
    <div class="d-flex flex-wrap justify-content-between align-items-center gap-2 mb-3">
      <div>
        <h4 class="mb-0">Category Sales</h4>
        <nav aria-label="breadcrumb">
          <ol class="breadcrumb mb-0 p-0">
            <li class="breadcrumb-item"><a href="/admin/dashboard">Home</a></li>
            <li class="breadcrumb-item active">Category Sales</li>
          </ol>
        </nav>
      </div>
      <button
        type="button"
        class="btn btn-sm {hidePrices ? 'btn-outline-secondary' : 'btn-outline-primary'}"
        on:click={toggleHidePrices}
      >
        <i class="ti {hidePrices ? 'ti-eye-off' : 'ti-eye'} me-1"></i>
        {hidePrices ? "Show prices" : "Hide prices"}
      </button>
    </div>

    <div class="card border-0 shadow-sm mb-3">
      <div class="card-body py-2 px-3">
        <div class="cs-filters">
          <label class="cs-filter">
            <span>Show by</span>
            <select bind:value={level} class="form-select form-select-sm">
              {#each LEVELS as l}
                <option value={l.value}>{l.label}</option>
              {/each}
            </select>
          </label>
          <label class="cs-filter">
            <span>Main Category</span>
            <select bind:value={mainCategoryId} class="form-select form-select-sm">
              <option value="">All</option>
              {#each mainOptions as c}
                <option value={String(c.id)}>{c.name}</option>
              {/each}
            </select>
          </label>
          <label class="cs-filter">
            <span>Period</span>
            <select bind:value={datePreset} class="form-select form-select-sm">
              <option value="fy">Financial Year</option>
              <option value="month">This Month</option>
              <option value="last7">Last 7 Days</option>
              <option value="last30">Last 30 Days</option>
              <option value="today">Today</option>
              <option value="yesterday">Yesterday</option>
              <option value="all">All Time</option>
              <option value="custom">Custom</option>
            </select>
          </label>
          {#if datePreset === "fy"}
            <label class="cs-filter">
              <span>FY</span>
              <select bind:value={selectedYear} class="form-select form-select-sm">
                {#each yearOptions as y}
                  <option value={y}>{fiscalYearLabel(y)}</option>
                {/each}
              </select>
            </label>
          {/if}
          {#if datePreset === "custom"}
            <label class="cs-filter">
              <span>From</span>
              <input type="date" class="form-control form-control-sm" bind:value={customStartDate} />
            </label>
            <label class="cs-filter">
              <span>To</span>
              <input type="date" class="form-control form-control-sm" bind:value={customEndDate} min={customStartDate} />
            </label>
          {/if}
          <label class="cs-filter cs-filter--sm">
            <span>Currency</span>
            <select bind:value={currency} class="form-select form-select-sm">
              {#each currencyOptions as c}
                <option value={c}>{c}</option>
              {/each}
            </select>
          </label>
          <label class="cs-filter">
            <span>PI Status</span>
            <select bind:value={status} class="form-select form-select-sm">
              <option value="">All</option>
              {#each statusOptions as s}
                <option value={s}>{s}</option>
              {/each}
            </select>
          </label>
          <label class="cs-filter">
            <span>PI Created By</span>
            <select bind:value={byUserId} class="form-select form-select-sm">
              <option value="">All</option>
              {#each userOptions as u}
                <option value={String(u.id)}>{u.name}</option>
              {/each}
            </select>
          </label>
          <label class="cs-filter cs-filter--search">
            <span>Search</span>
            <input
              type="text"
              class="form-control form-control-sm"
              placeholder="PI / Client / Item / Category"
              bind:value={searchInput}
              on:input={onSearchInput}
            />
          </label>
          <div class="d-flex gap-2">
            <button type="button" class="btn btn-sm btn-primary" on:click={fetchReport} disabled={incompleteRange}>
              <i class="ti ti-refresh me-1"></i>Refresh
            </button>
            <button type="button" class="btn btn-sm btn-outline-secondary" on:click={clearFilters}>Clear</button>
          </div>
        </div>
        {#if incompleteRange}
          <div class="text-muted small mt-2">Select both From and To dates.</div>
        {/if}
      </div>
    </div>

    <div class="cs-summary mb-3">
      <div class="cs-card bg-green-50 text-green-700 border-green-200">
        <i class="ti ti-currency-rupee"></i>
        <div>
          <div class="cs-label">Total Sales</div>
          <div class="cs-value">{money(report.totals.sales, hidePrices, report.currency)}</div>
        </div>
      </div>
      <div class="cs-card bg-blue-50 text-blue-700 border-blue-200">
        <i class="ti ti-file-invoice"></i>
        <div>
          <div class="cs-label">PIs</div>
          <div class="cs-value">{report.totals.piCount}</div>
        </div>
      </div>
      <div class="cs-card bg-amber-50 text-amber-800 border-amber-200">
        <i class="ti ti-trophy"></i>
        <div class="min-w-0">
          <div class="cs-label">Top Category</div>
          <div class="cs-value text-truncate" title={topCategory?.name || ""}>{topCategory?.name || "—"}</div>
        </div>
      </div>
    </div>

    <div class="card border-0 shadow-sm mb-3">
      <div class="card-header bg-white d-flex flex-wrap justify-content-between align-items-center gap-2">
        <div>
          <strong>Sales by {levelLabel.toLowerCase()}</strong>
          <span class="text-muted small ms-2">PI item totals before discount and GST</span>
        </div>
      </div>
      <div class="table-responsive">
        <table class="table table-hover align-middle mb-0 cs-table">
          <thead>
            <tr>
              <th>{levelLabel}</th>
              {#if level > 1}
                <th>Parent</th>
              {/if}
              <th class="text-center">PIs</th>
              <th>Quantity</th>
              <th class="text-end">Sales</th>
              <th class="cs-share-col">Share</th>
            </tr>
          </thead>
          <tbody>
            {#each report.categories as node (node.key)}
              <tr class:cs-selected={selectedKey === node.key} class:cs-none={node.key === "none"}>
                <td>
                  <button
                    type="button"
                    class="cs-name fw-semibold"
                    title={`View PI items in ${node.path}`}
                    on:click={() => openItems(node)}
                  >
                    {node.name}
                  </button>
                  {#if isDirect(node)}
                    <span class="badge bg-light text-muted border ms-1">No {levelLabel.toLowerCase()}</span>
                  {/if}
                </td>
                {#if level > 1}
                  <td class="text-muted small">{node.parentPath || "—"}</td>
                {/if}
                <td class="text-center">{node.piCount}</td>
                <td>
                  {#each node.quantities as q}
                    <span class="cs-qty">{qty(q.qty, q.unit)}</span>
                  {:else}
                    —
                  {/each}
                </td>
                <td class="text-end text-nowrap">{money(node.sales, hidePrices, report.currency)}</td>
                <td>
                  <div class="d-flex align-items-center gap-2">
                    <div class="cs-bar"><div style="width: {Math.min(100, Math.max(0, node.share))}%"></div></div>
                    <span class="small text-nowrap">{node.share}%</span>
                  </div>
                </td>
              </tr>
            {:else}
              <tr>
                <td colspan={level > 1 ? 6 : 5} class="text-center text-muted py-4">
                  {loading ? "Loading..." : "No PI items found for these filters."}
                </td>
              </tr>
            {/each}
          </tbody>
          {#if report.categories.length}
            <tfoot>
              <tr class="fw-semibold">
                <td colspan={level > 1 ? 2 : 1}>Total</td>
                <td class="text-center">{report.totals.piCount}</td>
                <td>{report.totals.itemCount} items</td>
                <td class="text-end text-nowrap">{money(report.totals.sales, hidePrices, report.currency)}</td>
                <td></td>
              </tr>
            </tfoot>
          {/if}
        </table>
      </div>
    </div>

    {#if selectedNode}
      <div class="card border-0 shadow-sm" bind:this={itemsPanel}>
        <div class="card-header bg-white d-flex flex-wrap justify-content-between align-items-center gap-2">
          <div>
            <strong>{selectedNode.path}</strong>
            <span class="text-muted small ms-2">
              {itemsTotal} items · {money(itemsSales, hidePrices, report.currency)}
            </span>
          </div>
          <button
            type="button"
            class="btn-close"
            aria-label="Close"
            on:click={() => {
              closeItems();
              saveFilters();
            }}
          ></button>
        </div>
        <div class="table-responsive">
          <table class="table table-sm align-middle mb-0 cs-table">
            <thead>
              <tr>
                <th>PI No.</th>
                <th>Date</th>
                <th>Client</th>
                <th>Item</th>
                {#if showItemCategory}
                  <th>Category</th>
                {/if}
                <th>Status</th>
                <th class="text-end">Quantity</th>
                <th class="text-end">Unit Price</th>
                <th class="text-end">Amount</th>
              </tr>
            </thead>
            <tbody>
              {#if itemsLoading && !items.length}
                <tr><td colspan="9" class="text-center text-muted py-4">Loading...</td></tr>
              {:else}
                {#each items as row (row.id)}
                  <tr>
                    <td class="text-nowrap"><a href="/admin/invoice/{row.piId}">#{piNo(row.invoiceNo)}</a></td>
                    <td class="text-nowrap">{fmtDate(row.createdAt)}</td>
                    <td>{row.clientName || "—"}</td>
                    <td class="cs-item">{row.item || "—"}</td>
                    {#if showItemCategory}
                      <td class="small">{row.categoryName || "—"}</td>
                    {/if}
                    <td class="text-nowrap">{row.status || "—"}</td>
                    <td class="text-end text-nowrap">{qty(row.quantity, row.unit)}</td>
                    <td class="text-end text-nowrap">{money(row.unitPrice, hidePrices, report.currency)}</td>
                    <td class="text-end text-nowrap">{money(row.total, hidePrices, report.currency)}</td>
                  </tr>
                {:else}
                  <tr><td colspan="9" class="text-center text-muted py-4">No items found.</td></tr>
                {/each}
              {/if}
            </tbody>
          </table>
        </div>
        {#if itemsTotalPages > 1}
          <div class="card-footer bg-white d-flex justify-content-end align-items-center gap-2">
            <button
              type="button"
              class="btn btn-sm btn-outline-secondary"
              disabled={itemsPage <= 1 || itemsLoading}
              on:click={() => fetchItems(itemsPage - 1)}>Previous</button
            >
            <span class="small">Page {itemsPage} of {itemsTotalPages}</span>
            <button
              type="button"
              class="btn btn-sm btn-outline-secondary"
              disabled={itemsPage >= itemsTotalPages || itemsLoading}
              on:click={() => fetchItems(itemsPage + 1)}>Next</button
            >
          </div>
        {/if}
      </div>
    {/if}
  </div>
</div>

<style>
  .cs-filters {
    display: flex;
    flex-wrap: wrap;
    align-items: flex-end;
    gap: 10px;
  }
  .cs-filter {
    display: flex;
    flex-direction: column;
    gap: 4px;
    margin: 0;
    min-width: 150px;
  }
  .cs-filter > span {
    font-size: 12px;
    color: #6c757d;
  }
  .cs-filter--sm {
    min-width: 100px;
  }
  .cs-filter--search {
    flex: 1 1 220px;
  }
  .cs-summary {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(220px, 1fr));
    gap: 12px;
  }
  .cs-card {
    display: flex;
    align-items: center;
    gap: 12px;
    padding: 14px 16px;
    border-width: 1px;
    border-style: solid;
    border-radius: 10px;
    min-width: 0;
  }
  .cs-card i {
    font-size: 26px;
  }
  .cs-label {
    font-size: 12px;
    opacity: 0.8;
  }
  .cs-value {
    font-size: 18px;
    font-weight: 600;
  }
  .cs-table th {
    font-size: 12px;
    text-transform: uppercase;
    color: #6c757d;
    white-space: nowrap;
  }
  .cs-name {
    border: 0;
    background: none;
    padding: 0;
    text-align: left;
    color: #1f2937;
  }
  .cs-name:hover {
    color: #0d6efd;
    text-decoration: underline;
  }
  .cs-selected > td {
    background: #eef4ff;
  }
  .cs-none .cs-name {
    color: #6c757d;
    font-style: italic;
  }
  .cs-qty {
    display: inline-block;
    margin: 1px 4px 1px 0;
    padding: 1px 7px;
    border-radius: 10px;
    background: #f1f3f5;
    font-size: 12px;
    white-space: nowrap;
  }
  .cs-share-col {
    width: 180px;
  }
  .cs-bar {
    flex: 1;
    min-width: 60px;
    height: 6px;
    border-radius: 3px;
    background: #e9ecef;
    overflow: hidden;
  }
  .cs-bar > div {
    height: 100%;
    background: #0d6efd;
  }
  .cs-item {
    max-width: 360px;
    white-space: pre-line;
  }
</style>
