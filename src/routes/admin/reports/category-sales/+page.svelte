<script>
  import { onMount, onDestroy } from "svelte";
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
  let piModalOpen = false;
  let piModalLoading = false;
  let piModal = null;
  let piModalSeq = 0;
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
      let current = selectedKey && report.categories.find((n) => n.key === selectedKey);
      if (!current && report.categories.length === 1) {
        selectedKey = report.categories[0].key;
        current = report.categories[0];
      }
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
  }

  async function openPiQuickView(piId) {
    if (!piId) return;
    const seq = ++piModalSeq;
    piModalOpen = true;
    piModalLoading = true;
    piModal = null;
    try {
      const data = await authApiFetch(`${API_ROUTES.ORDER_PAYMENT}/${piId}`);
      if (seq !== piModalSeq) return;
      piModal = data;
    } catch (e) {
      if (seq !== piModalSeq) return;
      errorHandle(e);
      piModalOpen = false;
    } finally {
      if (seq === piModalSeq) piModalLoading = false;
    }
  }

  function closePiQuickView() {
    piModalSeq++;
    piModalOpen = false;
    piModalLoading = false;
    piModal = null;
  }

  function piItemTotal(pi) {
    return (pi?.items || []).reduce((sum, item) => sum + Number(item?.total || 0), 0);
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

  function statusBadge(value) {
    if (value === "Paid") return "bg-success";
    if (value === "Partially Paid") return "bg-warning text-dark";
    if (value === "To Pay" || value === "COD") return "bg-info";
    if (value === "Unpaid") return "bg-danger";
    return "bg-secondary";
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

    <div class="cs-split">
    <div class="card border-0 shadow-sm cs-categories">
      <div class="card-header bg-white d-flex align-items-center gap-2">
        <strong>Sales by {levelLabel.toLowerCase()}</strong>
        <span class="text-muted small">PI item totals before discount and GST</span>
      </div>
      <div class="cs-fit">
        <table class="table table-hover align-middle mb-0 cs-table cs-table--fit cs-table--cats" class:cs-table--parent={level > 1}>
          <colgroup>
            <col class="cs-col-name" />
            {#if level > 1}
              <col class="cs-col-parent" />
            {/if}
            <col class="cs-col-pis" />
            <col class="cs-col-qty" />
            <col class="cs-col-sales" />
            <col class="cs-col-share" />
          </colgroup>
          <thead>
            <tr>
              <th>{levelLabel}</th>
              {#if level > 1}
                <th>Parent</th>
              {/if}
              <th class="text-center">PIs</th>
              <th>Quantity</th>
              <th class="text-end">Sales</th>
              <th class="text-end">Share</th>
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
                <td class="cs-qty-cell">
                  {#each node.quantities as q}
                    <div class="cs-qty-line">{qty(q.qty, q.unit)}</div>
                  {:else}
                    —
                  {/each}
                </td>
                <td class="text-end text-nowrap">{money(node.sales, hidePrices, report.currency)}</td>
                <td class="text-end">
                  <div class="cs-share">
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
                <td class="text-end">100%</td>
              </tr>
            </tfoot>
          {/if}
        </table>
      </div>
    </div>

      <div class="card border-0 shadow-sm">
        <div class="card-header bg-white d-flex align-items-center gap-2">
          {#if selectedNode}
            <strong>{selectedNode.path}</strong>
            <span class="text-muted small text-nowrap">
              {itemsTotal} items · {money(itemsSales, hidePrices, report.currency)}
            </span>
            <button
              type="button"
              class="btn-close ms-auto"
              aria-label="Close"
              on:click={() => {
                closeItems();
                saveFilters();
              }}
            ></button>
          {:else}
            <strong>PI items</strong>
          {/if}
        </div>
        {#if !selectedNode}
          <div class="text-muted text-center py-5 px-3">Select a category to view its PI items.</div>
        {:else}
        <div class="cs-fit">
          <table class="table table-hover align-middle mb-0 cs-table cs-table--fit cs-table--pis">
            <colgroup>
              <col class="cs-col-pi" />
              <col class="cs-col-client" />
              <col class="cs-col-item" />
              <col class="cs-col-piqty" />
            </colgroup>
            <thead>
              <tr>
                <th>PI</th>
                <th>Client</th>
                <th>Item</th>
                <th class="text-end">Quantity</th>
              </tr>
            </thead>
            <tbody>
              {#if itemsLoading && !items.length}
                <tr><td colspan="4" class="text-center text-muted py-4">Loading...</td></tr>
              {:else}
                {#each items as row (row.id)}
                  <tr>
                    <td class="cs-pi-cell">
                      <button type="button" class="cs-pi-link" on:click={() => openPiQuickView(row.piId)}>
                        #{piNo(row.invoiceNo)}
                      </button>
                      <div class="text-muted small">{fmtDate(row.createdAt)}</div>
                      <span class="badge cs-status-badge {statusBadge(row.status)}">{row.status || "—"}</span>
                    </td>
                    <td class="cs-client">{row.clientName || "—"}</td>
                    <td class="cs-item">
                      {row.item || "—"}
                      {#if showItemCategory}
                        <div class="cs-category">{row.categoryName || "—"}</div>
                      {/if}
                    </td>
                    <td class="text-end cs-piqty">
                      <div>{qty(row.quantity, row.unit)}</div>
                      {#if !hidePrices}
                        <div class="text-muted small">{money(row.unitPrice, false, report.currency)}</div>
                        <div class="small">{money(row.total, false, report.currency)}</div>
                      {/if}
                    </td>
                  </tr>
                {:else}
                  <tr><td colspan="4" class="text-center text-muted py-4">No items found.</td></tr>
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
        {/if}
      </div>
    </div>
  </div>
</div>

{#if piModalOpen}
  <div class="cs-modal-backdrop" on:click={closePiQuickView} role="presentation">
    <div class="cs-modal" role="dialog" aria-modal="true" aria-label="PI quick view" on:click|stopPropagation>
      <div class="d-flex align-items-center gap-2 border-bottom px-3 py-2">
        <strong>PI #{piNo(piModal?.invoiceNo)}</strong>
        {#if piModal}
          <a class="small ms-auto" href="/admin/invoice/{piModal.id}">Open PI</a>
        {/if}
        <button type="button" class="btn-close {piModal ? '' : 'ms-auto'}" aria-label="Close" on:click={closePiQuickView}></button>
      </div>
      <div class="p-3">
        {#if piModalLoading}
          <div class="text-muted text-center py-4">Loading...</div>
        {:else if piModal}
          <div class="cs-modal-meta mb-3">
            <div><div class="text-muted small">Date</div><div>{fmtDate(piModal.invoiceDate || piModal.createdAt)}</div></div>
            <div><div class="text-muted small">Client</div><div>{piModal.billToName || "—"}</div></div>
            <div><div class="text-muted small">Status</div><span class="badge cs-status-badge {statusBadge(piModal.status)}">{piModal.status || "—"}</span></div>
            <div><div class="text-muted small">Currency</div><div>{piModal.currency || "INR"}</div></div>
          </div>
          {#if piModal.title}
            <div class="mb-3"><div class="text-muted small">Title</div><div>{piModal.title}</div></div>
          {/if}
          <div class="table-responsive">
            <table class="table table-sm align-middle mb-0">
              <thead>
                <tr>
                  <th>Item</th>
                  <th class="text-end">Qty</th>
                  {#if !hidePrices}
                    <th class="text-end">Price</th>
                    <th class="text-end">Amount</th>
                  {/if}
                </tr>
              </thead>
              <tbody>
                {#each piModal.items || [] as item, i}
                  <tr>
                    <td>
                      {item.item || "—"}
                      {#if item.categoryName}
                        <div class="text-muted small">{item.categoryName}</div>
                      {/if}
                    </td>
                    <td class="text-end text-nowrap">{qty(item.quantity, item.unit)}</td>
                    {#if !hidePrices}
                      <td class="text-end text-nowrap">{money(item.unitPrice ?? item.price, false, piModal.currency || "INR")}</td>
                      <td class="text-end text-nowrap">{money(item.total, false, piModal.currency || "INR")}</td>
                    {/if}
                  </tr>
                {:else}
                  <tr><td colspan={hidePrices ? 2 : 4} class="text-center text-muted">No items</td></tr>
                {/each}
              </tbody>
              {#if !hidePrices}
                <tfoot>
                  <tr class="fw-semibold">
                    <td colspan="3">Item total</td>
                    <td class="text-end">{money(piItemTotal(piModal), false, piModal.currency || "INR")}</td>
                  </tr>
                </tfoot>
              {/if}
            </table>
          </div>
        {/if}
      </div>
    </div>
  </div>
{/if}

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
  .cs-split {
    display: grid;
    grid-template-columns: minmax(0, 0.9fr) minmax(0, 1.1fr);
    gap: 12px;
    align-items: start;
  }
  .cs-categories {
    position: sticky;
    top: 80px;
    max-height: calc(100vh - 96px);
    overflow: auto;
  }
  .cs-categories .cs-fit {
    overflow: visible;
  }
  .cs-categories .card-header {
    position: sticky;
    top: 0;
    z-index: 2;
    background: #fff;
  }
  @media (max-width: 1100px) {
    .cs-split {
      grid-template-columns: 1fr;
    }
    .cs-categories {
      position: static;
      max-height: none;
      overflow: visible;
    }
    .cs-categories .card-header {
      position: static;
    }
  }
  .cs-fit {
    overflow-x: hidden;
  }
  .cs-table {
    width: 100%;
    table-layout: fixed;
    border: 0 !important;
    border-collapse: collapse;
    border-spacing: 0;
  }
  .cs-table th,
  .cs-table td {
    box-shadow: none !important;
    vertical-align: top;
    border-left: 0 !important;
    border-right: 0 !important;
    border-top: 0 !important;
  }
  .cs-table th {
    font-size: 12px;
    font-weight: 600;
    text-transform: uppercase;
    color: #6c757d;
    white-space: nowrap !important;
    background: #f8f9fa;
    border-bottom: 1px solid #e5e7eb !important;
    padding: 8px 10px !important;
  }
  .cs-table td {
    font-size: 13px;
    white-space: normal !important;
    border-bottom: 1px solid #eef1f4 !important;
    padding: 8px 10px !important;
    background: #fff;
  }
  .cs-table tbody tr:hover td {
    background: #f8f9fa;
  }
  .cs-table tfoot td {
    background: #f8f9fa;
    border-bottom: 0 !important;
    font-weight: 600;
  }
  .cs-table td.text-nowrap,
  .cs-table td.cs-piqty {
    white-space: nowrap !important;
  }
  .cs-table--cats .cs-col-name { width: 22%; }
  .cs-table--cats .cs-col-pis { width: 9%; }
  .cs-table--cats .cs-col-qty { width: 27%; }
  .cs-table--cats .cs-col-sales { width: 24%; }
  .cs-table--cats .cs-col-share { width: 18%; }
  .cs-table--parent .cs-col-name { width: 18%; }
  .cs-table--parent .cs-col-parent { width: 16%; }
  .cs-table--parent .cs-col-pis { width: 8%; }
  .cs-table--parent .cs-col-qty { width: 24%; }
  .cs-table--parent .cs-col-sales { width: 20%; }
  .cs-table--parent .cs-col-share { width: 14%; }
  .cs-table--pis .cs-col-pi { width: 20%; }
  .cs-table--pis .cs-col-client { width: 26%; }
  .cs-table--pis .cs-col-item { width: 36%; }
  .cs-table--pis .cs-col-piqty { width: 18%; }
  .cs-qty-cell {
    white-space: normal !important;
  }
  .cs-qty-line {
    line-height: 1.35;
    white-space: nowrap;
  }
  .cs-share {
    display: flex;
    align-items: center;
    justify-content: flex-end;
    gap: 6px;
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
  .cs-selected > td,
  .cs-table tbody tr.cs-selected:hover td {
    background: #eef4ff;
  }
  .cs-none .cs-name {
    color: #6c757d;
    font-style: italic;
  }
  .cs-bar {
    flex: 1 1 36px;
    min-width: 28px;
    max-width: 56px;
    height: 6px;
    border-radius: 3px;
    background: #e9ecef;
    overflow: hidden;
  }
  .cs-bar > div {
    height: 100%;
    background: #0d6efd;
  }
  .cs-client,
  .cs-item {
    overflow-wrap: anywhere;
  }
  .cs-pi-cell {
    white-space: nowrap !important;
  }
  .cs-status-badge {
    display: inline-block;
    margin-top: 4px;
    padding: 2px 7px;
    border-radius: 999px;
    font-size: 11px;
    font-weight: 600;
    line-height: 1.3;
  }
  .cs-piqty {
    white-space: nowrap !important;
  }
  .cs-pi-link {
    border: 0;
    background: none;
    padding: 0;
    color: #0d6efd;
  }
  .cs-modal-backdrop {
    position: fixed;
    inset: 0;
    background: rgba(15, 23, 42, 0.45);
    z-index: 1080;
    display: flex;
    align-items: center;
    justify-content: center;
    padding: 16px;
  }
  .cs-modal {
    width: min(760px, 100%);
    max-height: calc(100vh - 32px);
    overflow: auto;
    background: #fff;
    border-radius: 10px;
    box-shadow: 0 16px 40px rgba(15, 23, 42, 0.2);
  }
  .cs-modal-meta {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 10px 16px;
  }
  .cs-item {
    white-space: pre-line;
    overflow-wrap: anywhere;
  }
  .cs-category {
    margin-top: 2px;
    color: #6c757d;
    font-size: 12px;
    white-space: normal;
    overflow-wrap: anywhere;
  }
</style>
