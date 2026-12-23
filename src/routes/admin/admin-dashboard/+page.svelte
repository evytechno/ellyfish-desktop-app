<script>
  import { onMount } from "svelte";
  import { checkAuth } from "$lib/utils/auth";
  import { authApiFetch } from "$lib/api/client";
  import { API_ROUTES } from "$lib/constants/apiRoutes";
  import { errorHandle } from "$lib/utils/errorHandle";
  import { usersAllStore } from "$lib/stores/dataStores";
  import { get } from "svelte/store";
  import { setUser } from "../../../stores/userStore";
  import { statusNamesStore } from "$lib/stores/statusNames";
  import Loader from "$lib/components/Loader.svelte";
  import Swal from "sweetalert2";
  import { goto } from "$app/navigation";

  function goToActivity(params) {
    const q = new URLSearchParams({ tab: "order" });
    if (params.chatType) q.set("chatType", params.chatType);
    if (params.userId)   q.set("byUserId", params.userId);
    if (s3Filter)        q.set("filter", s3Filter);
    if (s3CustomStart)   q.set("start", s3CustomStart);
    if (s3CustomEnd)     q.set("end", s3CustomEnd);
    goto(`/admin/history?${q.toString()}`);
  }

  let currentUser;
  let loadingData = true;
  let users = [];
  let mounted = false;

  const LS_KEY = "admin_dashboard_filters";

  function loadFilters() {
    try {
      const saved = localStorage.getItem(LS_KEY);
      return saved ? JSON.parse(saved) : {};
    } catch { return {}; }
  }

  function saveFilters() {
    try {
      localStorage.setItem(LS_KEY, JSON.stringify({
        s1SubRole, s1Filter, s1CustomStart, s1CustomEnd, s1ByUserId,
        s2Filter, s2CustomStart, s2CustomEnd, s2Status, s2SubRole, s2ByUserId,
        s3Filter, s3CustomStart, s3CustomEnd, s3SubRole, s3ByUserId,
        s4Filter, s4CustomStart, s4CustomEnd, s4SubRole, s4ByUserId,
        s5Filter, s5CustomStart, s5CustomEnd, s5SubRole, s5ByUserId,
      }));
    } catch {}
  }

  const _f = loadFilters();

  // Section 1 — Role-wise sales
  let s1SubRole = _f.s1SubRole ?? "telecaller";
  let s1Filter = _f.s1Filter ?? "today";
  let s1CustomStart = _f.s1CustomStart ?? "";
  let s1CustomEnd = _f.s1CustomEnd ?? "";
  let s1ByUserId = _f.s1ByUserId ?? "";
  let s1Data = [];
  let s1Loading = false;

  // Section 2 — Category-wise sales
  let s2Filter = _f.s2Filter ?? "last7days";
  let s2CustomStart = _f.s2CustomStart ?? "";
  let s2CustomEnd = _f.s2CustomEnd ?? "";
  let s2Status = _f.s2Status ?? "";
  let s2SubRole = _f.s2SubRole ?? "";
  let s2ByUserId = _f.s2ByUserId ?? "";
  let s2Data = [];
  let s2Loading = false;

  // Section 3 — Contact report
  let s3Filter = _f.s3Filter ?? "last7days";
  let s3CustomStart = _f.s3CustomStart ?? "";
  let s3CustomEnd = _f.s3CustomEnd ?? "";
  let s3SubRole = _f.s3SubRole ?? "";
  let s3ByUserId = _f.s3ByUserId ?? "";
  let s3Data = [];
  let s3Loading = false;

  // Section 4 — Last activity
  let s4Filter = _f.s4Filter ?? "today";
  let s4CustomStart = _f.s4CustomStart ?? "";
  let s4CustomEnd = _f.s4CustomEnd ?? "";
  let s4SubRole = _f.s4SubRole ?? "";
  let s4ByUserId = _f.s4ByUserId ?? "";
  let s4Data = [];
  let s4Total = 0;
  let s4Page = 1;
  let s4Limit = 10;
  let s4TotalPages = 0;
  let s4Loading = false;

  // Section 5 — Category × Status breakdown
  let s5Filter = _f.s5Filter ?? "last7days";
  let s5CustomStart = _f.s5CustomStart ?? "";
  let s5CustomEnd = _f.s5CustomEnd ?? "";
  let s5SubRole = _f.s5SubRole ?? "";
  let s5ByUserId = _f.s5ByUserId ?? "";
  let s5Data = [];
  let s5Loading = false;

  // Section 6 — Customer Feedback Stats
  let s6Filter = "last30days";
  let s6CustomStart = "";
  let s6CustomEnd = "";
  let s6Data = null;
  let s6Loading = false;

  const ROLE_TABS = [
    { val: "telecaller",  label: "Telecaller", color: "#3b5bdb" },
    { val: "tech",        label: "Tech",        color: "#0ca678" },
    { val: "tech_helper", label: "Sr. Tech",    color: "#7950f2" },
  ];

  const STATUSES = [
    "New Lead","Contacted","Follow Up","Needs Assessment","Quotation Sent",
    "Qualified","Negotiation In Progress","Deal Won","Unqualified","Deal Lost",
    "Dispatched","Completed",
  ];

  const statusCls = {
    "New Lead":                "dsb--primary",
    "Contacted":               "dsb--info",
    "Follow Up":               "dsb--secondary",
    "Needs Assessment":        "dsb--warning",
    "Quotation Sent":          "dsb--warning",
    "Qualified":               "dsb--success",
    "Negotiation In Progress": "dsb--dark",
    "Deal Won":                "dsb--success",
    "Unqualified":             "dsb--danger",
    "Deal Lost":               "dsb--danger",
    "Dispatched":              "dsb--info",
    "Completed":               "dsb--success",
  };

  // Derive display name from store (respects admin renames), fall back to key
  $: statusLabel = (key) => $statusNamesStore[key]?.name ?? key;

  // ── helpers ───────────────────────────────────────────────────────────────
  function buildDateRange(filter, customStart, customEnd) {
    const today = new Date();
    const fmt = (d) => d.toLocaleDateString("en-CA");
    if (filter === "today") return { startDate: fmt(today), endDate: fmt(today) };
    if (filter === "yesterday") {
      const y = new Date(today); y.setDate(y.getDate() - 1);
      return { startDate: fmt(y), endDate: fmt(y) };
    }
    if (filter === "last7days") {
      const d = new Date(today); d.setDate(d.getDate() - 6);
      return { startDate: fmt(d), endDate: fmt(today) };
    }
    if (filter === "last30days") {
      const d = new Date(today); d.setDate(d.getDate() - 29);
      return { startDate: fmt(d), endDate: fmt(today) };
    }
    if (filter === "custom" && customStart && customEnd)
      return { startDate: customStart, endDate: customEnd };
    return {};
  }

  function filterLabel(filter, customStart, customEnd) {
    if (filter === "today") return "Today";
    if (filter === "yesterday") return "Yesterday";
    if (filter === "last7days") return "Last 7 Days";
    if (filter === "last30days") return "Last 30 Days";
    if (filter === "custom" && customStart && customEnd) return `${customStart} → ${customEnd}`;
    return "All Time";
  }

  function fmtINR(val) {
    if (!val && val !== 0) return "—";
    return "₹" + Number(val).toLocaleString("en-IN", { maximumFractionDigits: 0 });
  }

  function categorySalesHref(categoryName = "") {
    const q = new URLSearchParams();
    if (s2Filter && s2Filter !== "all") q.set("filter", s2Filter);
    if (s2CustomStart) q.set("start", s2CustomStart);
    if (s2CustomEnd) q.set("end", s2CustomEnd);
    if (s2Status) q.set("status", s2Status);
    if (s2SubRole) q.set("subRole", s2SubRole);
    if (s2ByUserId) q.set("byUserId", s2ByUserId);
    if (categoryName) {
      q.set("category", categoryName);
      if (categoryName !== "(No Category)") q.set("mainCategory", categoryName.split(" > ")[0]);
    }
    const next = q.toString();
    return `/admin/reports/category-sales${next ? `?${next}` : ""}`;
  }

  function isStale(order) {
    const acts = order.orderActivities ?? [];
    if (!acts.length) return true;
    return Date.now() - new Date(acts[0].createdAt).getTime() > 2 * 86400000;
  }

  function timeAgo(order) {
    const acts = order.orderActivities ?? [];
    if (!acts.length) return null;
    const diff = Math.floor((Date.now() - new Date(acts[0].createdAt).getTime()) / 1000);
    if (diff < 60) return `${diff}s ago`;
    if (diff < 3600) return `${Math.floor(diff / 60)}m ago`;
    if (diff < 86400) return `${Math.floor(diff / 3600)}h ago`;
    return `${Math.floor(diff / 86400)}d ago`;
  }

  // ── fetch ─────────────────────────────────────────────────────────────────
  async function fetchS1() {
    if (s1Filter === "custom" && (!s1CustomStart || !s1CustomEnd)) return;
    s1Loading = true;
    try {
      const { startDate, endDate } = buildDateRange(s1Filter, s1CustomStart, s1CustomEnd);
      const q = new URLSearchParams({ subRole: s1SubRole });
      if (startDate) q.set("startDate", startDate);
      if (endDate) q.set("endDate", endDate);
      if (s1ByUserId) q.set("byUserId", s1ByUserId);
      s1Data = await authApiFetch(`${API_ROUTES.ORDER}/role-sales?${q}`);
    } catch (e) { errorHandle(e); }
    finally { s1Loading = false; }
  }

  async function fetchS2() {
    if (s2Filter === "custom" && (!s2CustomStart || !s2CustomEnd)) return;
    s2Loading = true;
    try {
      const { startDate, endDate } = buildDateRange(s2Filter, s2CustomStart, s2CustomEnd);
      const q = new URLSearchParams();
      if (startDate) q.set("startDate", startDate);
      if (endDate) q.set("endDate", endDate);
      if (s2Status) q.set("status", s2Status);
      if (s2ByUserId) q.set("byUserId", s2ByUserId);
      else if (s2SubRole) q.set("subRole", s2SubRole);
      s2Data = await authApiFetch(`${API_ROUTES.ORDER}/category-sales?${q}`);
    } catch (e) { errorHandle(e); }
    finally { s2Loading = false; }
  }

  async function fetchS3() {
    if (s3Filter === "custom" && (!s3CustomStart || !s3CustomEnd)) return;
    s3Loading = true;
    try {
      const { startDate, endDate } = buildDateRange(s3Filter, s3CustomStart, s3CustomEnd);
      const q = new URLSearchParams();
      if (startDate) q.set("startDate", startDate);
      if (endDate) q.set("endDate", endDate);
      if (s3ByUserId) q.set("byUserId", s3ByUserId);
      else if (s3SubRole) q.set("subRole", s3SubRole);
      s3Data = await authApiFetch(`${API_ROUTES.ORDER_CHAT}/contact-report?${q}`);
    } catch (e) { errorHandle(e); }
    finally { s3Loading = false; }
  }

  async function fetchS4() {
    if (s4Filter === "custom" && (!s4CustomStart || !s4CustomEnd)) return;
    s4Loading = true;
    try {
      const { startDate, endDate } = buildDateRange(s4Filter, s4CustomStart, s4CustomEnd);
      const q = new URLSearchParams({ limit: String(s4Limit), page: String(s4Page) });
      if (startDate) q.set("startDate", startDate);
      if (endDate) q.set("endDate", endDate);
      if (s4ByUserId) q.set("byUserId", s4ByUserId);
      else if (s4SubRole) q.set("subRole", s4SubRole);
      const res = await authApiFetch(`${API_ROUTES.ORDER}/last-activity?${q}`);
      s4Data = res.data ?? [];
      s4Total = res.total ?? 0;
      s4TotalPages = res.totalPages ?? 0;
    } catch (e) { errorHandle(e); }
    finally { s4Loading = false; }
  }

  async function fetchS5() {
    if (s5Filter === "custom" && (!s5CustomStart || !s5CustomEnd)) return;
    s5Loading = true;
    try {
      const { startDate, endDate } = buildDateRange(s5Filter, s5CustomStart, s5CustomEnd);
      const q = new URLSearchParams();
      if (startDate) q.set("startDate", startDate);
      if (endDate) q.set("endDate", endDate);
      if (s5ByUserId) q.set("byUserId", s5ByUserId);
      else if (s5SubRole) q.set("subRole", s5SubRole);
      s5Data = await authApiFetch(`${API_ROUTES.ORDER}/category-stats?${q}`);
    } catch (e) { errorHandle(e); }
    finally { s5Loading = false; }
  }

  async function fetchS6() {
    if (s6Filter === "custom" && (!s6CustomStart || !s6CustomEnd)) return;
    s6Loading = true;
    try {
      const { startDate, endDate } = buildDateRange(s6Filter, s6CustomStart, s6CustomEnd);
      const q = new URLSearchParams();
      if (startDate) q.set("startDate", startDate);
      if (endDate) q.set("endDate", endDate);
      const res = await authApiFetch(`${API_ROUTES.ORDER_FEEDBACK}/stats?${q}`);
      s6Data = res?.data ?? null;
    } catch (_) {}
    finally { s6Loading = false; }
  }

  // ── mount ─────────────────────────────────────────────────────────────────
  onMount(async () => {
    currentUser = checkAuth();
    if (currentUser) {
      setUser(currentUser);
      if (currentUser.role === "user") {
        loadingData = false;
        Swal.fire({
          icon: "warning", title: "Access Denied",
          text: "You are not authorized to view this page.",
          confirmButtonText: "Go Back",
        }).then(() => window.history.back());
        return;
      }
    }
    const cached = get(usersAllStore);
    if (cached?.length > 0) {
      users = cached;
    } else {
      try {
        const data = await authApiFetch(API_ROUTES.USER + "/all");
        users = data;
        usersAllStore.set(data);
      } catch (_) {}
    }
    await Promise.all([fetchS1(), fetchS2(), fetchS3(), fetchS4(), fetchS5(), fetchS6()]);
    loadingData = false;
    mounted = true;
  });

  // ── reactivity ────────────────────────────────────────────────────────────
  $: if (mounted) { s1SubRole; s1Filter; s1CustomStart; s1CustomEnd; s1ByUserId; saveFilters(); fetchS1(); }
  $: if (mounted) { s2SubRole; s2ByUserId; s2Filter; s2CustomStart; s2CustomEnd; s2Status; saveFilters(); fetchS2(); }
  $: if (mounted) { s3SubRole; s3ByUserId; s3Filter; s3CustomStart; s3CustomEnd; saveFilters(); fetchS3(); }
  $: if (mounted) { s4SubRole; s4ByUserId; s4Filter; s4CustomStart; s4CustomEnd; s4Page; saveFilters(); fetchS4(); }
  $: if (mounted) { s5SubRole; s5ByUserId; s5Filter; s5CustomStart; s5CustomEnd; saveFilters(); fetchS5(); }
  $: if (mounted) { s6Filter; s6CustomStart; s6CustomEnd; fetchS6(); }

  // ── computed ──────────────────────────────────────────────────────────────
  $: s1Total      = s1Data.reduce((s, r) => s + r.orderCount, 0);
  $: s1TotalValue = s1Data.reduce((s, r) => s + r.totalValue, 0);
  $: s2TotalOrders = s2Data.reduce((s, r) => s + r.orderCount, 0);
  $: s2TotalValue  = s2Data.reduce((s, r) => s + r.totalValue, 0);
  $: s3GrandTotal  = s3Data.reduce((s, r) => s + r.total, 0);
  $: s4StaleCount  = s4Data.filter(isStale).length;
  $: s5GrandTotal = s5Data.reduce((s, r) => s + r.total, 0);
  function s5ColTotal(status) {
    return s5Data.reduce((sum, r) => {
      const f = r.statusBreakdown.find((s) => s.status === status);
      return sum + (f ? f.count : 0);
    }, 0);
  }
</script>

{#if loadingData}
  <Loader />
{/if}

<div class="page-wrapper">
  <div class="content db-layout pb-4">

    <div class="db-main">
    <!-- ── Page Title ──────────────────────────────────────────────────── -->
    <div class="db-title-bar mb-3">
      <div>
        <h4 class="mb-0">Admin Dashboard</h4>
        <p class="db-page-sub mb-0">Sales &amp; activity overview</p>
      </div>
    </div>

    <!-- ── ROW 1: Section 1 + Section 2 ───────────────────────────────── -->
    <div class="db-grid-2 mb-3">

      <!-- ── SECTION 1: Role-wise Sales ─────────────────────────────── -->
      <div class="db-card">
        <!-- header -->
        <div class="db-card-head">
          <div class="db-card-title-block">
            <span class="db-section-icon bg-primary-soft text-primary">
              <i class="ti ti-users"></i>
            </span>
            <div>
              <div class="db-card-title">Role-wise Sales</div>
              <div class="db-card-subtitle">{filterLabel(s1Filter, s1CustomStart, s1CustomEnd)}</div>
            </div>
          </div>
          <!-- filters row -->
          <div class="db-filters">
            <div class="db-role-tabs">
              {#each [["telecaller","Telecaller","#3b5bdb"],["tech","Tech","#0ca678"],["tech_helper","Sr. Tech","#7950f2"]] as [val, label, color]}
                <button
                  class="db-role-btn"
                  class:active={s1SubRole === val}
                  style="--rc:{color}"
                  on:click={() => { s1SubRole = val; s1ByUserId = ""; }}
                >{label}</button>
              {/each}
            </div>
            <select bind:value={s1Filter} class="db-select">
              <option value="today">Today</option>
              <option value="yesterday">Yesterday</option>
              <option value="last7days">Last 7 Days</option>
              <option value="last30days">Last 30 Days</option>
              <option value="custom">Custom</option>
            </select>
            {#if s1Filter === "custom"}
              <input type="date" bind:value={s1CustomStart} class="db-date" />
              <input type="date" bind:value={s1CustomEnd} class="db-date" />
            {/if}
            <select bind:value={s1ByUserId} class="db-select">
              <option value="">All Users</option>
              {#each users.filter(u => u.subRole === s1SubRole) as u}
                <option value={u.id}>{u.name}</option>
              {/each}
            </select>
            <button type="button" class="db-refresh-btn" title="Refresh" on:click={fetchS1} disabled={s1Loading}>
              <i class="ti ti-refresh" class:spin={s1Loading}></i>
            </button>
          </div>
        </div>
        <!-- summary chips -->
        <div class="db-chips">
          <div class="db-chip db-chip--blue">
            <span class="db-chip-val">{s1Total}</span>
            <span class="db-chip-lbl">Orders</span>
          </div>
          <div class="db-chip db-chip--green">
            <span class="db-chip-val">{fmtINR(s1TotalValue)}</span>
            <span class="db-chip-lbl">Total Value</span>
          </div>
        </div>
        <!-- body -->
        <div class="db-card-body" class:db-card-body--refreshing={s1Loading && s1Data.length > 0}>
          {#if s1Loading && s1Data.length === 0}
            <table class="db-table">
              <thead><tr><th>User</th><th class="text-center">Orders</th><th class="text-end">Value</th><th class="text-end">Share</th></tr></thead>
              <tbody>
                {#each Array(4) as _}
                  <tr>
                    <td><div class="skel-line" style="width:70%"></div></td>
                    <td><div class="skel-line mx-auto" style="width:30px"></div></td>
                    <td><div class="skel-line ms-auto" style="width:60px"></div></td>
                    <td><div class="skel-line ms-auto" style="width:80px"></div></td>
                  </tr>
                {/each}
              </tbody>
            </table>
          {:else if s1Data.length === 0}
            <div class="db-empty"><i class="ti ti-mood-empty"></i> No data found</div>
          {:else}
            <table class="db-table">
              <thead>
                <tr>
                  <th>User</th>
                  <th class="text-center">Orders</th>
                  <th class="text-end">Value</th>
                  <th class="text-end">Share</th>
                </tr>
              </thead>
              <tbody>
                {#each s1Data as row}
                  {@const pct = s1Total > 0 ? Math.round((row.orderCount / s1Total) * 100) : 0}
                  <tr>
                    <td class="fw-medium">{row.userName}</td>
                    <td class="text-center">
                      <span class="db-badge db-badge--blue">{row.orderCount}</span>
                    </td>
                    <td class="text-end text-muted">{fmtINR(row.totalValue)}</td>
                    <td class="text-end">
                      <div class="db-bar-cell">
                        <div class="db-bar"><div class="db-bar-fill bg-primary" style="width:{pct}%"></div></div>
                        <span class="db-bar-pct">{pct}%</span>
                      </div>
                    </td>
                  </tr>
                {/each}
              </tbody>
              <tfoot>
                <tr>
                  <td class="fw-bold">Total</td>
                  <td class="text-center fw-bold">{s1Total}</td>
                  <td class="text-end fw-bold">{fmtINR(s1TotalValue)}</td>
                  <td></td>
                </tr>
              </tfoot>
            </table>
          {/if}
        </div>
      </div>

      <!-- ── SECTION 2: Category-wise Sales ─────────────────────────── -->
      <div class="db-card">
        <div class="db-card-head">
          <div class="db-card-title-block">
            <span class="db-section-icon bg-success-soft text-success">
              <i class="ti ti-category"></i>
            </span>
            <div>
              <div class="db-card-title">Category-wise Sales</div>
              <div class="db-card-subtitle">{filterLabel(s2Filter, s2CustomStart, s2CustomEnd)}</div>
            </div>
          </div>
          <div class="db-filters">
            <div class="db-role-tabs">
              <button class="db-role-btn" class:active={s2SubRole === ""} style="--rc:#6c757d" on:click={() => { s2SubRole = ""; s2ByUserId = ""; }}>All</button>
              {#each ROLE_TABS as rt}
                <button class="db-role-btn" class:active={s2SubRole === rt.val} style="--rc:{rt.color}" on:click={() => { s2SubRole = rt.val; s2ByUserId = ""; }}>{rt.label}</button>
              {/each}
            </div>
            <select bind:value={s2ByUserId} class="db-select">
              <option value="">All Users</option>
              {#each users.filter(u => u.role === "user" && (!s2SubRole || u.subRole === s2SubRole)) as u}
                <option value={u.id}>{u.name}</option>
              {/each}
            </select>
            <select bind:value={s2Filter} class="db-select">
              <option value="all">All Time</option>
              <option value="today">Today</option>
              <option value="yesterday">Yesterday</option>
              <option value="last7days">Last 7 Days</option>
              <option value="last30days">Last 30 Days</option>
              <option value="custom">Custom</option>
            </select>
            {#if s2Filter === "custom"}
              <input type="date" bind:value={s2CustomStart} class="db-date" />
              <input type="date" bind:value={s2CustomEnd} class="db-date" />
            {/if}
            <select bind:value={s2Status} class="db-select">
              <option value="">All Statuses</option>
              {#each STATUSES as st}<option value={st}>{statusLabel(st)}</option>{/each}
            </select>
            <a class="db-refresh-btn" title="Open full page" href={categorySalesHref()}>
              <i class="ti ti-external-link"></i>
            </a>
            <button type="button" class="db-refresh-btn" title="Refresh" on:click={fetchS2} disabled={s2Loading}>
              <i class="ti ti-refresh" class:spin={s2Loading}></i>
            </button>
          </div>
        </div>
        <div class="db-chips">
          <div class="db-chip db-chip--green">
            <span class="db-chip-val">{s2TotalOrders}</span>
            <span class="db-chip-lbl">Orders</span>
          </div>
          <div class="db-chip db-chip--teal">
            <span class="db-chip-val">{fmtINR(s2TotalValue)}</span>
            <span class="db-chip-lbl">Total Value</span>
          </div>
          <div class="db-chip db-chip--purple">
            <span class="db-chip-val">{s2Data.length}</span>
            <span class="db-chip-lbl">Categories</span>
          </div>
        </div>
        <div class="db-card-body" class:db-card-body--refreshing={s2Loading && s2Data.length > 0}>
          {#if s2Loading && s2Data.length === 0}
            <table class="db-table">
              <thead><tr><th>Category</th><th class="text-center">Orders</th><th class="text-end">Value</th><th class="text-end">Share</th></tr></thead>
              <tbody>
                {#each Array(4) as _}
                  <tr>
                    <td><div class="skel-line" style="width:65%"></div></td>
                    <td><div class="skel-line mx-auto" style="width:30px"></div></td>
                    <td><div class="skel-line ms-auto" style="width:60px"></div></td>
                    <td><div class="skel-line ms-auto" style="width:80px"></div></td>
                  </tr>
                {/each}
              </tbody>
            </table>
          {:else if s2Data.length === 0}
            <div class="db-empty"><i class="ti ti-mood-empty"></i> No data found</div>
          {:else}
            <table class="db-table">
              <thead>
                <tr>
                  <th>Category</th>
                  <th class="text-center">Orders</th>
                  <th class="text-end">Value</th>
                  <th class="text-end">Share</th>
                </tr>
              </thead>
              <tbody>
                {#each s2Data as row}
                  {@const pct = s2TotalOrders > 0 ? Math.round((row.orderCount / s2TotalOrders) * 100) : 0}
                  <tr>
                    <td class="fw-medium">
                      {#if currentUser?.role === "master"}
                        <a class="text-decoration-none text-dark" href={categorySalesHref(row.category)}>{row.category}</a>
                      {:else}
                        {row.category}
                      {/if}
                    </td>
                    <td class="text-center">
                      <span class="db-badge db-badge--green">{row.orderCount}</span>
                    </td>
                    <td class="text-end text-muted">{fmtINR(row.totalValue)}</td>
                    <td class="text-end">
                      <div class="db-bar-cell">
                        <div class="db-bar"><div class="db-bar-fill bg-success" style="width:{pct}%"></div></div>
                        <span class="db-bar-pct">{pct}%</span>
                      </div>
                    </td>
                  </tr>
                {/each}
              </tbody>
              <tfoot>
                <tr>
                  <td class="fw-bold">Total</td>
                  <td class="text-center fw-bold">{s2TotalOrders}</td>
                  <td class="text-end fw-bold">{fmtINR(s2TotalValue)}</td>
                  <td></td>
                </tr>
              </tfoot>
            </table>
          {/if}
        </div>
      </div>

    </div>
    <!-- end row 1 -->

    <!-- ── ROW 2: Section 3 + Section 5 ───────────────────────────────── -->
    <div class="db-grid-2 mb-3">

      <!-- ── SECTION 3: Contact Report ──────────────────────────────── -->
      <div class="db-card">
        <div class="db-card-head">
          <div class="db-card-title-block">
            <span class="db-section-icon bg-warning-soft text-warning">
              <i class="ti ti-phone-call"></i>
            </span>
            <div>
              <div class="db-card-title">Contact Report</div>
              <div class="db-card-subtitle">{filterLabel(s3Filter, s3CustomStart, s3CustomEnd)}</div>
            </div>
          </div>
          <div class="db-filters">
            <div class="db-role-tabs">
              <button class="db-role-btn" class:active={s3SubRole === ""} style="--rc:#6c757d" on:click={() => { s3SubRole = ""; s3ByUserId = ""; }}>All</button>
              {#each ROLE_TABS as rt}
                <button class="db-role-btn" class:active={s3SubRole === rt.val} style="--rc:{rt.color}" on:click={() => { s3SubRole = rt.val; s3ByUserId = ""; }}>{rt.label}</button>
              {/each}
            </div>
            <select bind:value={s3ByUserId} class="db-select">
              <option value="">All Users</option>
              {#each users.filter(u => u.role === "user" && (!s3SubRole || u.subRole === s3SubRole)) as u}
                <option value={u.id}>{u.name}</option>
              {/each}
            </select>
            <select bind:value={s3Filter} class="db-select">
              <option value="today">Today</option>
              <option value="yesterday">Yesterday</option>
              <option value="last7days">Last 7 Days</option>
              <option value="last30days">Last 30 Days</option>
              <option value="custom">Custom</option>
            </select>
            {#if s3Filter === "custom"}
              <input type="date" bind:value={s3CustomStart} class="db-date" />
              <input type="date" bind:value={s3CustomEnd} class="db-date" />
            {/if}
            <button type="button" class="db-refresh-btn" title="Refresh" on:click={fetchS3} disabled={s3Loading}>
              <i class="ti ti-refresh" class:spin={s3Loading}></i>
            </button>
          </div>
        </div>
        <div class="db-chips">
          <div class="db-chip db-chip--green">
            <span class="db-chip-val">{s3Data.reduce((s,r)=>s+r.call,0)}</span>
            <span class="db-chip-lbl"><i class="ti ti-phone me-1"></i>Calls</span>
          </div>
          <div class="db-chip db-chip--teal">
            <span class="db-chip-val">{s3Data.reduce((s,r)=>s+r.whatsapp,0)}</span>
            <span class="db-chip-lbl"><i class="ti ti-brand-whatsapp me-1"></i>WhatsApp</span>
          </div>
          <div class="db-chip db-chip--blue">
            <span class="db-chip-val">{s3Data.reduce((s,r)=>s+r.email,0)}</span>
            <span class="db-chip-lbl"><i class="ti ti-mail me-1"></i>Email</span>
          </div>
          <div class="db-chip db-chip--purple">
            <span class="db-chip-val">{s3GrandTotal}</span>
            <span class="db-chip-lbl">Total</span>
          </div>
        </div>
        <div class="db-card-body" class:db-card-body--refreshing={s3Loading && s3Data.length > 0}>
          {#if s3Loading && s3Data.length === 0}
            <table class="db-table">
              <thead><tr><th>User</th><th class="text-center">📞</th><th class="text-center">WA</th><th class="text-center">✉️</th><th class="text-center">All</th><th class="text-center">Total</th></tr></thead>
              <tbody>
                {#each Array(4) as _}
                  <tr>
                    <td><div class="skel-line" style="width:65%"></div></td>
                    <td><div class="skel-line mx-auto" style="width:24px"></div></td>
                    <td><div class="skel-line mx-auto" style="width:24px"></div></td>
                    <td><div class="skel-line mx-auto" style="width:24px"></div></td>
                    <td><div class="skel-line mx-auto" style="width:24px"></div></td>
                    <td><div class="skel-line mx-auto" style="width:28px"></div></td>
                  </tr>
                {/each}
              </tbody>
            </table>
          {:else if s3Data.length === 0}
            <div class="db-empty"><i class="ti ti-mood-empty"></i> No contact data found</div>
          {:else}
            <table class="db-table">
              <thead>
                <tr>
                  <th>User</th>
                  <th class="text-center"><i class="ti ti-phone text-success"></i></th>
                  <th class="text-center"><i class="ti ti-brand-whatsapp text-success"></i></th>
                  <th class="text-center"><i class="ti ti-mail text-primary"></i></th>
                  <th class="text-center"><i class="ti ti-message text-secondary"></i></th>
                  <th class="text-center">Total</th>
                  <th class="text-center"><i class="ti ti-shopping-cart text-warning"></i> Orders</th>
                </tr>
              </thead>
              <tbody>
                {#each s3Data as row}
                  <tr>
                    <td class="fw-medium">{row.userName}</td>
                    <td class="text-center">{#if row.call > 0}<button class="db-badge db-badge--green border-0 cursor-pointer" on:click={() => goToActivity({ chatType: 'Call', userId: row.userId })}>{row.call}</button>{:else}<span class="text-muted">—</span>{/if}</td>
                    <td class="text-center">{#if row.whatsapp > 0}<button class="db-badge db-badge--teal border-0 cursor-pointer" on:click={() => goToActivity({ chatType: 'WhatsApp', userId: row.userId })}>{row.whatsapp}</button>{:else}<span class="text-muted">—</span>{/if}</td>
                    <td class="text-center">{#if row.email > 0}<button class="db-badge db-badge--blue border-0 cursor-pointer" on:click={() => goToActivity({ chatType: 'Email', userId: row.userId })}>{row.email}</button>{:else}<span class="text-muted">—</span>{/if}</td>
                    <td class="text-center">{#if row.all > 0}<button class="db-badge db-badge--gray border-0 cursor-pointer" on:click={() => goToActivity({ userId: row.userId })}>{row.all}</button>{:else}<span class="text-muted">—</span>{/if}</td>
                    <td class="text-center"><button class="db-badge db-badge--purple border-0 cursor-pointer" on:click={() => goToActivity({ userId: row.userId })}>{row.total}</button></td>
                    <td class="text-center">{#if row.orderCount > 0}<span class="db-badge db-badge--orange">{row.orderCount}</span>{:else}<span class="text-muted">—</span>{/if}</td>
                  </tr>
                {/each}
              </tbody>
              <tfoot>
                <tr>
                  <td class="fw-bold">Total</td>
                  <td class="text-center fw-bold">{s3Data.reduce((s,r)=>s+r.call,0)||"—"}</td>
                  <td class="text-center fw-bold">{s3Data.reduce((s,r)=>s+r.whatsapp,0)||"—"}</td>
                  <td class="text-center fw-bold">{s3Data.reduce((s,r)=>s+r.email,0)||"—"}</td>
                  <td class="text-center fw-bold">{s3Data.reduce((s,r)=>s+r.all,0)||"—"}</td>
                  <td class="text-center"><span class="db-badge db-badge--purple">{s3GrandTotal}</span></td>
                  <td class="text-center fw-bold">{s3Data.reduce((s,r)=>s+(r.orderCount||0),0)||"—"}</td>
                </tr>
              </tfoot>
            </table>
          {/if}
        </div>
      </div>

      <!-- ── SECTION 5: Category × Status Breakdown ────────────────── -->
      <div class="db-card">
        <div class="db-card-head">
          <div class="db-card-title-block">
            <span class="db-section-icon bg-purple-soft text-purple">
              <i class="ti ti-layout-columns"></i>
            </span>
            <div>
              <div class="db-card-title">Category Status Breakdown</div>
              <div class="db-card-subtitle">{filterLabel(s5Filter, s5CustomStart, s5CustomEnd)}</div>
            </div>
          </div>
          <div class="db-filters">
            <div class="db-role-tabs">
              <button class="db-role-btn" class:active={s5SubRole === ""} style="--rc:#6c757d" on:click={() => { s5SubRole = ""; s5ByUserId = ""; }}>All</button>
              {#each ROLE_TABS as rt}
                <button class="db-role-btn" class:active={s5SubRole === rt.val} style="--rc:{rt.color}" on:click={() => { s5SubRole = rt.val; s5ByUserId = ""; }}>{rt.label}</button>
              {/each}
            </div>
            <select bind:value={s5ByUserId} class="db-select">
              <option value="">All Users</option>
              {#each users.filter(u => u.role === "user" && (!s5SubRole || u.subRole === s5SubRole)) as u}
                <option value={u.id}>{u.name}</option>
              {/each}
            </select>
            <select bind:value={s5Filter} class="db-select">
              <option value="all">All Time</option>
              <option value="today">Today</option>
              <option value="yesterday">Yesterday</option>
              <option value="last7days">Last 7 Days</option>
              <option value="last30days">Last 30 Days</option>
              <option value="custom">Custom</option>
            </select>
            {#if s5Filter === "custom"}
              <input type="date" bind:value={s5CustomStart} class="db-date" />
              <input type="date" bind:value={s5CustomEnd} class="db-date" />
            {/if}
            <button type="button" class="db-refresh-btn" title="Refresh" on:click={fetchS5} disabled={s5Loading}>
              <i class="ti ti-refresh" class:spin={s5Loading}></i>
            </button>
          </div>
        </div>
        <div class="db-chips">
          <div class="db-chip db-chip--purple">
            <span class="db-chip-val">{s5GrandTotal}</span>
            <span class="db-chip-lbl">Total Orders</span>
          </div>
          <div class="db-chip db-chip--blue">
            <span class="db-chip-val">{s5Data.length}</span>
            <span class="db-chip-lbl">Categories</span>
          </div>
          <div class="db-chip db-chip--green">
            <span class="db-chip-val">{s5ColTotal("Deal Won")}</span>
            <span class="db-chip-lbl">Deal Won</span>
          </div>
          <div class="db-chip db-chip--red">
            <span class="db-chip-val">{s5ColTotal("Deal Lost")}</span>
            <span class="db-chip-lbl">Deal Lost</span>
          </div>
        </div>
        <div class="db-card-body" class:db-card-body--refreshing={s5Loading && s5Data.length > 0}>
          {#if s5Loading && s5Data.length === 0}
            <table class="db-table" style="min-width:700px;">
              <thead>
                <tr>
                  <th style="min-width:140px;">Category</th>
                  <th class="text-center">Total</th>
                  {#each Array(6) as _}<th class="text-center"><div class="skel-line mx-auto" style="width:50px;height:10px;"></div></th>{/each}
                </tr>
              </thead>
              <tbody>
                {#each Array(4) as _}
                  <tr>
                    <td><div class="skel-line" style="width:70%"></div></td>
                    <td><div class="skel-line mx-auto" style="width:28px"></div></td>
                    {#each Array(6) as _}<td><div class="skel-line mx-auto" style="width:24px"></div></td>{/each}
                  </tr>
                {/each}
              </tbody>
            </table>
          {:else if s5Data.length === 0}
            <div class="db-empty"><i class="ti ti-mood-empty"></i> No data found</div>
          {:else}
            <table class="db-table" style="min-width:700px;">
              <thead>
                <tr>
                  <th style="position:sticky;left:0;background:#f8f9fa;z-index:2;white-space:nowrap;min-width:140px;">Category</th>
                  <th class="text-center">Total</th>
                  {#each STATUSES as st}
                    <th class="text-center" title={st} style="white-space:nowrap;min-width:80px;">
                      {statusLabel(st)}
                    </th>
                  {/each}
                </tr>
              </thead>
              <tbody>
                {#each s5Data as row}
                  {@const barPct = s5GrandTotal > 0 ? Math.round((row.total / s5GrandTotal) * 100) : 0}
                  <tr>
                    <td class="fw-medium" style="position:sticky;left:0;background:#fff;z-index:1;white-space:nowrap;min-width:140px;">
                      {row.category}
                    </td>
                    <td class="text-center">
                      <span class="db-badge db-badge--purple">{row.total}</span>
                      <div class="db-bar mt-1 mx-auto" style="max-width:50px;">
                        <div class="db-bar-fill" style="width:{barPct}%;background:#495057;"></div>
                      </div>
                    </td>
                    {#each STATUSES as st}
                      {@const found = row.statusBreakdown.find(s => s.status === st)}
                      {@const count = found ? found.count : 0}
                      <td class="text-center">
                        {#if count > 0}
                          <span class="db-status-badge {statusCls[st] ?? ''}">{count}</span>
                        {:else}
                          <span class="text-muted">—</span>
                        {/if}
                      </td>
                    {/each}
                  </tr>
                {/each}
              </tbody>
              <tfoot>
                <tr>
                  <td class="fw-bold" style="position:sticky;left:0;background:#f8f9fa;z-index:1;white-space:nowrap;min-width:140px;">Grand Total</td>
                  <td class="text-center fw-bold">{s5GrandTotal}</td>
                  {#each STATUSES as st}
                    {@const col = s5ColTotal(st)}
                    <td class="text-center">
                      {#if col > 0}
                        <span class="db-status-badge {statusCls[st] ?? ''}">{col}</span>
                      {:else}
                        <span class="text-muted">—</span>
                      {/if}
                    </td>
                  {/each}
                </tr>
              </tfoot>
            </table>
          {/if}
        </div>
      </div>

    </div>
    <!-- end row 2 -->

    <!-- ── ROW 3: Section 4 — Order Activity Status (full width) ──────── -->
    <div class="db-card mb-3">
      <div class="db-card-head">
        <div class="db-card-title-block">
          <span class="db-section-icon bg-danger-soft text-danger">
            <i class="ti ti-clock-exclamation"></i>
          </span>
          <div>
            <div class="db-card-title">Order Activity Status</div>
            <div class="db-card-subtitle">{filterLabel(s4Filter, s4CustomStart, s4CustomEnd)} · Orders created in range · No activity 2+ days flagged red</div>
          </div>
        </div>
        <div class="db-filters">
          <div class="db-role-tabs">
            <button class="db-role-btn" class:active={s4SubRole === ""} style="--rc:#6c757d" on:click={() => { s4SubRole = ""; s4ByUserId = ""; }}>All</button>
            {#each ROLE_TABS as rt}
              <button class="db-role-btn" class:active={s4SubRole === rt.val} style="--rc:{rt.color}" on:click={() => { s4SubRole = rt.val; s4ByUserId = ""; }}>{rt.label}</button>
            {/each}
          </div>
          <select bind:value={s4ByUserId} class="db-select">
            <option value="">All Users</option>
            {#each users.filter(u => u.role === "user" && (!s4SubRole || u.subRole === s4SubRole)) as u}
              <option value={u.id}>{u.name}</option>
            {/each}
          </select>
          <select bind:value={s4Filter} class="db-select">
            <option value="today">Today</option>
            <option value="yesterday">Yesterday</option>
            <option value="last7days">Last 7 Days</option>
            <option value="last30days">Last 30 Days</option>
            <option value="custom">Custom</option>
          </select>
          {#if s4Filter === "custom"}
            <input type="date" bind:value={s4CustomStart} class="db-date" />
            <input type="date" bind:value={s4CustomEnd} class="db-date" />
          {/if}
          <button type="button" class="db-refresh-btn" title="Refresh" on:click={fetchS4} disabled={s4Loading}>
            <i class="ti ti-refresh" class:spin={s4Loading}></i>
          </button>
        </div>
      </div>
      <!-- chips -->
      <div class="db-chips">
        <div class="db-chip db-chip--blue">
          <span class="db-chip-val">{s4Total}</span>
          <span class="db-chip-lbl">Total Orders</span>
        </div>
        <div class="db-chip db-chip--red">
          <span class="db-chip-val">{s4StaleCount}</span>
          <span class="db-chip-lbl">No Activity</span>
        </div>
        <div class="db-chip db-chip--green">
          <span class="db-chip-val">{s4Data.length - s4StaleCount}</span>
          <span class="db-chip-lbl">Active</span>
        </div>
      </div>
      <div class="db-card-body" class:db-card-body--refreshing={s4Loading && s4Data.length > 0}>
        {#if s4Loading && s4Data.length === 0}
          <div class="table-responsive">
            <table class="db-table">
              <thead>
                <tr>
                  <th class="db-sn">S.N.</th>
                  <th>Order</th><th>Status</th><th>Assigned To</th>
                  <th class="text-center">Last Activity</th><th class="text-center">Flag</th>
                </tr>
              </thead>
              <tbody>
                {#each Array(6) as _}
                  <tr>
                    <td class="db-sn"><div class="skel-line mx-auto" style="width:16px"></div></td>
                  </tr>
                {/each}
              </tbody>
            </table>
          </div>
        {:else if s4Data.length === 0}
          <div class="db-empty"><i class="ti ti-mood-empty"></i> No orders found</div>
        {:else}
          <div class="table-responsive">
            <table class="db-table">
              <thead>
                <tr>
                  <th class="db-sn">S.N.</th>
                  <th>Order</th>
                  <th>Status</th>
                  <th>Assigned To</th>
                  <th class="text-center">Last Activity</th>
                  <th class="text-center">Flag</th>
                </tr>
              </thead>
              <tbody>
                {#each s4Data as order, i}
                  {@const stale = isStale(order)}
                  {@const ago = timeAgo(order)}
                  <tr class:db-row-stale={stale}>
                    <td class="db-sn text-muted small">{(s4Page-1)*s4Limit+i+1}</td>
                    <td>
                      <a href="/admin/order/{order.id}" class="fw-semibold text-primary text-decoration-none">
                        #{order.pId}{order.title ? ` — ${order.title}` : ""}
                      </a>
                    </td>
                    <td>
                      <span class="db-status-pill">{order.status ? statusLabel(order.status) : "—"}</span>
                    </td>
                    <td class="text-muted small">
                      {order.assignedUsers?.map(u => u.name).join(", ") || "—"}
                    </td>
                    <td class="text-center small">
                      {#if ago}{ago}{:else}<span class="text-muted">—</span>{/if}
                    </td>
                    <td class="text-center">
                      {#if stale}
                        <span class="db-flag db-flag--red"><i class="ti ti-alert-circle me-1"></i>No Activity</span>
                      {:else}
                        <span class="db-flag db-flag--green"><i class="ti ti-check me-1"></i>Active</span>
                      {/if}
                    </td>
                  </tr>
                {/each}
              </tbody>
            </table>
          </div>
        {/if}
      </div>
      {#if s4Data.length > 0 && s4TotalPages > 1}
        <div class="db-pagination">
          <span class="text-muted small">{s4Total} orders</span>
          <div class="d-flex gap-1 align-items-center">
            <button class="db-page-btn" disabled={s4Page <= 1} on:click={() => s4Page--}>‹</button>
            <span class="db-page-info">{s4Page} / {s4TotalPages}</span>
            <button class="db-page-btn" disabled={s4Page >= s4TotalPages} on:click={() => s4Page++}>›</button>
          </div>
        </div>
      {/if}
    </div>

    </div><!-- /.db-main -->

    <!-- ── Fixed rightbar: Customer Feedback ─────────────────────────── -->
    <aside class="db-rightbar" aria-label="Customer Feedback">
      <div class="db-card db-rightbar-card">
        <div class="fb-head">
          <div class="fb-head-top">
            <div class="fb-head-title">
              <span class="db-section-icon bg-success-soft text-success">
                <i class="ti ti-message-star"></i>
              </span>
              <div>
                <div class="db-card-title">Customer Feedback</div>
                <div class="db-card-subtitle">Satisfaction overview</div>
              </div>
            </div>
            <button type="button" class="db-refresh-btn" title="Refresh" on:click={fetchS6} disabled={s6Loading}>
              <i class="ti ti-refresh" class:spin={s6Loading}></i>
            </button>
          </div>
          <div class="fb-period" role="tablist" aria-label="Period">
            {#each [["today","Today"],["last7days","7d"],["last30days","30d"],["custom","Custom"]] as [val, label]}
              <button
                type="button"
                class="fb-period-btn"
                class:active={s6Filter === val}
                on:click={() => (s6Filter = val)}
              >{label}</button>
            {/each}
          </div>
          {#if s6Filter === "custom"}
            <div class="fb-custom-dates">
              <input type="date" class="db-date db-rightbar-date" bind:value={s6CustomStart} />
              <span class="fb-date-sep">–</span>
              <input type="date" class="db-date db-rightbar-date" bind:value={s6CustomEnd} />
            </div>
          {/if}
        </div>

        <div class="db-rightbar-body" class:db-rightbar-body--refreshing={s6Loading && !!s6Data}>
          {#if s6Loading && !s6Data}
            <div class="db-empty"><span class="spinner-border spinner-border-sm"></span></div>
          {:else if !s6Data || s6Data.total === 0}
            <div class="db-empty fb-empty">
              <i class="ti ti-mood-empty"></i>
              <span>No feedback for this period</span>
            </div>
          {:else}
            {@const sat = s6Data.satisfactionCounts?.SATISFIED ?? 0}
            {@const neu = s6Data.satisfactionCounts?.NEUTRAL ?? 0}
            {@const dis = s6Data.satisfactionCounts?.DISSATISFIED ?? 0}
            {@const total = s6Data.total || 1}
            {@const satPct = Math.round((sat / total) * 100)}
            {@const neuPct = Math.round((neu / total) * 100)}
            {@const disPct = Math.round((dis / total) * 100)}

            <div class="fb-score">
              <div class="fb-score-col">
                <div class="fb-score-ring" style="--pct:{satPct}">
                  <span class="fb-score-num">{satPct}<small>%</small></span>
                </div>
                <span class="fb-score-lbl">Satisfied</span>
              </div>
              <div class="fb-score-meta">
                <div class="fb-score-total">{s6Data.total} <span>responses</span></div>
                <div class="fb-seg" title="Satisfied / Neutral / Dissatisfied">
                  <span class="fb-seg-sat" style="width:{satPct}%"></span>
                  <span class="fb-seg-neu" style="width:{neuPct}%"></span>
                  <span class="fb-seg-dis" style="width:{disPct}%"></span>
                </div>
                <div class="fb-seg-legend">
                  <span><i class="dot sat"></i>{sat} sat</span>
                  <span><i class="dot neu"></i>{neu} neu</span>
                  <span><i class="dot dis"></i>{dis} dis</span>
                </div>
              </div>
            </div>

            <div class="fb-stats">
              <div class="fb-stat fb-stat--green">
                <i class="ti ti-mood-smile"></i>
                <div>
                  <strong>{sat}</strong>
                  <span>Satisfied</span>
                </div>
              </div>
              <div class="fb-stat fb-stat--yellow">
                <i class="ti ti-mood-empty"></i>
                <div>
                  <strong>{neu}</strong>
                  <span>Neutral</span>
                </div>
              </div>
              <div class="fb-stat fb-stat--red">
                <i class="ti ti-mood-sad"></i>
                <div>
                  <strong>{dis}</strong>
                  <span>Dissatisfied</span>
                </div>
              </div>
            </div>

            {#if s6Data.topReasons?.length > 0}
              <div class="fb-reasons">
                <div class="fb-reasons-head">
                  <span>Top reasons</span>
                  <span class="fb-reasons-count">{s6Data.topReasons.length}</span>
                </div>
                <div class="fb-reason-list">
                  {#each s6Data.topReasons as item, i}
                    {@const LABELS = {
                      CALL_NOT_PICKED: "Call Not Pick",
                      TRANSPORTATION_ISSUE: "Transportation Issue",
                      DAMAGED_POOR_QUALITY_MATERIAL: "Damaged / Poor Quality Material",
                      DELAY_MACHINE_MATERIAL: "Delay Machine / Material",
                      SATISFIED: "Satisfied",
                      DOCUMENTATION_ISSUE: "Documentation Issue",
                      WRONG_MATERIAL_DISPATCH: "Wrong Material Dispatch",
                      TIMELY_INSTALLATION_PENDING: "Timely Installation Pending",
                      OTHER: "Other",
                    }}
                    {@const maxCount = s6Data.topReasons[0]?.count ?? 1}
                    {@const pct = Math.round((item.count / maxCount) * 100)}
                    <div class="fb-reason">
                      <span class="fb-reason-rank">{i + 1}</span>
                      <div class="fb-reason-main">
                        <div class="fb-reason-top">
                          <span class="fb-reason-label" title={LABELS[item.reason] ?? item.reason}>
                            {LABELS[item.reason] ?? item.reason}
                          </span>
                          <span class="fb-reason-count">{item.count}</span>
                        </div>
                        <div class="fb-reason-bar">
                          <div class="fb-reason-fill" style="width:{pct}%"></div>
                        </div>
                      </div>
                    </div>
                  {/each}
                </div>
              </div>
            {/if}
          {/if}
        </div>
      </div>
    </aside>

  </div>
</div>

<style>
  /* Small, clean, clear — 12px base */
  .page-wrapper,
  .content {
    font-size: 12px !important;
    line-height: 1.45;
    -webkit-font-smoothing: antialiased;
  }

  /* ── Layout ── */
  .db-layout {
    --db-rightbar-w: 300px;
    --db-rightbar-gap: 16px;
    position: relative;
    padding-right: 0 !important;
  }
  .db-main {
    min-width: 0;
    padding-right: calc(var(--db-rightbar-w) + var(--db-rightbar-gap));
  }
  .db-rightbar {
    position: fixed;
    top: var(--crms-topbar-height, 56px);
    right: 0;
    bottom: 0;
    width: var(--db-rightbar-w);
    height: calc(100vh - var(--crms-topbar-height, 56px));
    z-index: 40;
    display: flex;
    flex-direction: column;
  }
  .db-rightbar-card {
    height: 100%;
    max-height: 100%;
    display: flex;
    flex-direction: column;
    min-height: 0;
    border-radius: 0 !important;
    border-top: none;
    border-right: none;
    border-bottom: none;
  }
  .db-rightbar-body {
    padding: 12px;
    overflow-y: auto;
    flex: 1;
    min-height: 0;
  }
  .db-rightbar-date {
    width: 0;
    min-width: 0;
    flex: 1;
  }

  /* ── Feedback panel ── */
  .fb-head {
    padding: 12px 12px 10px;
    border-bottom: 1px solid #f1f3f5;
    background: #fcfcfd;
    flex-shrink: 0;
  }
  .fb-head-top {
    display: flex;
    align-items: flex-start;
    justify-content: space-between;
    gap: 8px;
    margin-bottom: 10px;
  }
  .fb-head-title {
    display: flex;
    align-items: center;
    gap: 8px;
  }
  .fb-period {
    display: grid;
    grid-template-columns: repeat(4, 1fr);
    gap: 3px;
    padding: 3px;
    background: #f1f3f5;
    border-radius: 6px;
  }
  .fb-period-btn {
    height: 24px;
    border: none;
    border-radius: 4px;
    background: transparent;
    color: #868e96;
    font-size: 10.5px;
    font-weight: 600;
    cursor: pointer;
    padding: 0;
    transition: background 0.12s, color 0.12s;
  }
  .fb-period-btn:hover { color: #495057; }
  .fb-period-btn.active {
    background: #fff;
    color: #212529;
    box-shadow: 0 1px 2px rgba(33, 37, 41, 0.08);
  }
  .fb-custom-dates {
    display: flex;
    align-items: center;
    gap: 4px;
    margin-top: 8px;
  }
  .fb-date-sep { color: #adb5bd; font-size: 11px; }

  .fb-empty { padding: 36px 12px; }

  .fb-score {
    display: flex;
    align-items: center;
    gap: 12px;
    padding: 10px 10px 12px;
    margin-bottom: 10px;
    background: linear-gradient(180deg, #f8f9fa 0%, #fff 100%);
    border: 1px solid #f1f3f5;
    border-radius: 8px;
  }
  .fb-score-col {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 5px;
    flex-shrink: 0;
    width: 68px;
  }
  .fb-score-ring {
    --pct: 0;
    width: 58px;
    height: 58px;
    border-radius: 50%;
    display: flex;
    align-items: center;
    justify-content: center;
    background:
      radial-gradient(circle at center, #fff 58%, transparent 59%),
      conic-gradient(#2b8a3e calc(var(--pct) * 1%), #e9ecef 0);
  }
  .fb-score-num {
    font-size: 15px;
    font-weight: 700;
    color: #212529;
    line-height: 1;
    font-variant-numeric: tabular-nums;
  }
  .fb-score-num small {
    font-size: 9px;
    font-weight: 650;
    margin-left: 1px;
    color: #868e96;
  }
  .fb-score-lbl {
    font-size: 9.5px;
    color: #868e96;
    font-weight: 600;
    text-align: center;
    line-height: 1.1;
    letter-spacing: 0.01em;
  }
  .fb-score-meta { flex: 1; min-width: 0; }
  .fb-score-total {
    font-size: 13px;
    font-weight: 700;
    color: #212529;
    margin-bottom: 8px;
    font-variant-numeric: tabular-nums;
  }
  .fb-score-total span {
    font-weight: 500;
    color: #868e96;
    font-size: 11px;
  }
  .fb-seg {
    display: flex;
    height: 6px;
    border-radius: 99px;
    overflow: hidden;
    background: #e9ecef;
    margin-bottom: 6px;
  }
  .fb-seg-sat { background: #2b8a3e; }
  .fb-seg-neu { background: #e67700; }
  .fb-seg-dis { background: #c92a2a; }
  .fb-seg-legend {
    display: flex;
    flex-wrap: wrap;
    gap: 6px 10px;
    font-size: 10px;
    color: #868e96;
    font-variant-numeric: tabular-nums;
  }
  .fb-seg-legend .dot {
    display: inline-block;
    width: 6px;
    height: 6px;
    border-radius: 50%;
    margin-right: 3px;
    vertical-align: 1px;
  }
  .fb-seg-legend .dot.sat { background: #2b8a3e; }
  .fb-seg-legend .dot.neu { background: #e67700; }
  .fb-seg-legend .dot.dis { background: #c92a2a; }

  .fb-stats {
    display: grid;
    grid-template-columns: 1fr;
    gap: 6px;
    margin-bottom: 14px;
  }
  .fb-stat {
    display: flex;
    align-items: center;
    gap: 8px;
    padding: 7px 9px;
    border-radius: 6px;
    border: 1px solid transparent;
  }
  .fb-stat i { font-size: 16px; flex-shrink: 0; }
  .fb-stat strong {
    display: block;
    font-size: 13px;
    font-weight: 700;
    line-height: 1.15;
    font-variant-numeric: tabular-nums;
  }
  .fb-stat span {
    display: block;
    font-size: 10px;
    color: #868e96;
    font-weight: 500;
  }
  .fb-stat--green { background: #ebfbee; border-color: #d3f9d8; color: #2b8a3e; }
  .fb-stat--green strong { color: #2b8a3e; }
  .fb-stat--yellow { background: #fff9db; border-color: #ffec99; color: #e67700; }
  .fb-stat--yellow strong { color: #e67700; }
  .fb-stat--red { background: #fff5f5; border-color: #ffc9c9; color: #c92a2a; }
  .fb-stat--red strong { color: #c92a2a; }

  .fb-reasons-head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    margin-bottom: 8px;
    font-size: 11px;
    font-weight: 650;
    color: #495057;
  }
  .fb-reasons-count {
    min-width: 18px;
    height: 18px;
    padding: 0 5px;
    border-radius: 99px;
    background: #f1f3f5;
    color: #868e96;
    font-size: 10px;
    font-weight: 650;
    display: inline-flex;
    align-items: center;
    justify-content: center;
  }
  .fb-reason-list {
    display: flex;
    flex-direction: column;
    gap: 8px;
  }
  .fb-reason {
    display: flex;
    align-items: flex-start;
    gap: 8px;
  }
  .fb-reason-rank {
    width: 18px;
    height: 18px;
    border-radius: 4px;
    background: #f1f3f5;
    color: #868e96;
    font-size: 10px;
    font-weight: 700;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    flex-shrink: 0;
    margin-top: 1px;
    font-variant-numeric: tabular-nums;
  }
  .fb-reason-main { flex: 1; min-width: 0; }
  .fb-reason-top {
    display: flex;
    align-items: baseline;
    justify-content: space-between;
    gap: 8px;
    margin-bottom: 4px;
  }
  .fb-reason-label {
    font-size: 11.5px;
    color: #343a40;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    min-width: 0;
  }
  .fb-reason-count {
    font-size: 11px;
    font-weight: 700;
    color: #212529;
    font-variant-numeric: tabular-nums;
    flex-shrink: 0;
  }
  .fb-reason-bar {
    height: 4px;
    background: #f1f3f5;
    border-radius: 99px;
    overflow: hidden;
  }
  .fb-reason-fill {
    height: 100%;
    background: #495057;
    border-radius: 99px;
    transition: width 0.25s ease;
  }

  @media (max-width: 1100px) {
    .db-layout { padding-right: 1.25rem !important; }
    .db-main { padding-right: 0; }
    .db-rightbar {
      position: static;
      width: 100%;
      height: auto;
      margin-top: 14px;
    }
    .db-rightbar-card {
      max-height: none;
      height: auto;
      border-radius: 0 !important;
      border: 1px solid #e9ecef;
    }
    .fb-stats { grid-template-columns: repeat(3, 1fr); }
  }

  .db-title-bar { display: flex; align-items: center; justify-content: space-between; }
  .db-title-bar h4 {
    font-size: 15px !important;
    font-weight: 650;
    letter-spacing: -0.01em;
    color: #212529;
  }
  .db-page-sub {
    font-size: 11px;
    color: #868e96;
    margin-top: 2px;
  }
  .db-grid-2 {
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: 14px;
  }
  @media (max-width: 1100px) {
    .db-grid-2 { grid-template-columns: 1fr; }
  }

  /* ── Card ── */
  .db-card {
    background: #fff;
    border-radius: 8px;
    border: 1px solid #e9ecef;
    box-shadow: none;
    overflow: hidden;
    font-size: 12px;
    display: flex;
    flex-direction: column;
    min-height: 0;
  }
  .db-main .db-card {
    max-height: min(460px, calc(100vh - 150px));
  }
  .db-card-head {
    display: flex;
    flex-direction: column;
    align-items: stretch;
    gap: 10px;
    padding: 12px 14px;
    border-bottom: 1px solid #f1f3f5;
    background: #fcfcfd;
    flex-shrink: 0;
  }
  .db-card-title-block {
    display: flex;
    align-items: center;
    gap: 8px;
    min-width: 0;
  }
  .db-section-icon {
    width: 28px;
    height: 28px;
    border-radius: 6px;
    display: flex;
    align-items: center;
    justify-content: center;
    font-size: 14px;
    flex-shrink: 0;
  }
  .db-card-title {
    font-size: 12.5px;
    font-weight: 650;
    color: #212529;
    line-height: 1.25;
  }
  .db-card-subtitle {
    font-size: 10.5px;
    color: #868e96;
    margin-top: 1px;
  }

  /* ── Filters ── */
  .db-filters {
    display: flex;
    align-items: center;
    gap: 5px;
    flex-wrap: wrap;
  }
  .db-select,
  .db-filter-select {
    font-size: 11.5px !important;
    padding: 3px 24px 3px 8px;
    height: 26px;
    border: 1px solid #dee2e6;
    border-radius: 5px;
    background: #fff url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='12' height='12' viewBox='0 0 16 16'%3E%3Cpath fill='none' stroke='%2368686e' stroke-linecap='round' stroke-linejoin='round' stroke-width='2' d='m2 5 6 6 6-6'/%3E%3C/svg%3E") no-repeat right 6px center;
    background-size: 10px;
    -webkit-appearance: none;
    -moz-appearance: none;
    appearance: none;
    color: #495057;
    min-width: 96px;
    max-width: 148px;
    cursor: pointer;
    outline: none;
  }
  .db-select:focus,
  .db-filter-select:focus,
  .db-date:focus {
    border-color: #868e96;
    box-shadow: 0 0 0 2px rgba(33, 37, 41, 0.06);
  }
  .db-date {
    font-size: 11.5px;
    padding: 3px 6px;
    height: 26px;
    border: 1px solid #dee2e6;
    border-radius: 5px;
    background: #fff;
    color: #495057;
    width: 124px;
  }

  /* ── Role tabs ── */
  .db-role-tabs { display: flex; gap: 3px; flex-wrap: wrap; }
  .db-role-btn {
    font-size: 10.5px;
    font-weight: 600;
    padding: 2px 8px;
    height: 26px;
    border: 1px solid #dee2e6;
    border-radius: 5px;
    background: #fff;
    color: #6c757d;
    cursor: pointer;
    transition: background 0.12s ease, color 0.12s ease, border-color 0.12s ease;
  }
  .db-role-btn.active {
    background: var(--rc);
    border-color: var(--rc);
    color: #fff;
  }
  .db-role-btn:not(.active):hover {
    background: #f8f9fa;
    border-color: #ced4da;
  }

  /* ── Summary chips ── */
  .db-chips {
    display: flex;
    gap: 0;
    border-bottom: 1px solid #f1f3f5;
    background: #fff;
    flex-shrink: 0;
  }
  .db-chip {
    flex: 1;
    padding: 8px 10px;
    text-align: center;
    border-right: 1px solid #f1f3f5;
  }
  .db-chip:last-child { border-right: none; }
  .db-chip-val {
    display: block;
    font-size: 15px;
    font-weight: 700;
    line-height: 1.15;
    font-variant-numeric: tabular-nums;
  }
  .db-chip-lbl {
    display: block;
    font-size: 10px;
    color: #868e96;
    margin-top: 2px;
    font-weight: 500;
  }
  .db-chip--blue  .db-chip-val { color: #364fc7; }
  .db-chip--green .db-chip-val { color: #2b8a3e; }
  .db-chip--teal  .db-chip-val { color: #087f5b; }
  .db-chip--purple .db-chip-val { color: #495057; }
  .db-chip--yellow .db-chip-val { color: #e67700; }
  .db-chip--red   .db-chip-val { color: #c92a2a; }
  .db-chip--gray  .db-chip-val { color: #343a40; }

  /* ── Table ── */
  .db-card-body {
    padding: 0;
    flex: 1;
    min-height: 0;
    overflow: auto;
  }
  .db-card-body .table-responsive {
    overflow: visible;
  }
  .db-table {
    width: 100%;
    border-collapse: separate;
    border-spacing: 0;
    font-size: 12px;
  }
  .db-table thead tr { background: #f8f9fa; }
  .db-table th {
    padding: 6px 12px;
    font-size: 10px;
    font-weight: 650;
    text-transform: uppercase;
    letter-spacing: 0.35px;
    color: #868e96;
    border-bottom: 1px solid #e9ecef;
    white-space: nowrap;
    position: sticky;
    top: 0;
    z-index: 2;
    background: #f8f9fa;
  }
  .db-table td {
    padding: 6px 12px;
    border-bottom: 1px solid #f1f3f5;
    vertical-align: middle;
    color: #343a40;
    font-size: 12px;
  }
  .db-table :global(th.db-sn),
  .db-table :global(td.db-sn) {
    width: 36px;
    max-width: 40px;
    padding-left: 0.25rem !important;
    padding-right: 0.25rem !important;
    text-align: center !important;
    white-space: nowrap;
  }
  .db-table tbody tr:last-child td { border-bottom: none; }
  .db-table tbody tr:hover td { background: #f8f9fa; }
  .db-table tfoot td {
    padding: 7px 12px;
    border-top: 1px solid #e9ecef;
    background: #f8f9fa;
    font-size: 12px;
    position: sticky;
    bottom: 0;
    z-index: 2;
  }
  .db-row-stale td { background: #fff5f5 !important; }
  .db-row-stale:hover td { background: #ffe3e3 !important; }

  /* ── Badges ── */
  .db-badge {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    min-width: 22px;
    padding: 1px 7px;
    border-radius: 4px;
    font-size: 11px;
    font-weight: 650;
    line-height: 1.4;
    font-variant-numeric: tabular-nums;
  }
  .db-badge--blue   { background: #edf2ff; color: #364fc7; }
  .db-badge--green  { background: #ebfbee; color: #2b8a3e; }
  .db-badge--teal   { background: #e6fcf5; color: #087f5b; }
  .db-badge--purple { background: #f1f3f5; color: #343a40; }
  .db-badge--yellow { background: #fff9db; color: #e67700; }
  .db-badge--red    { background: #fff5f5; color: #c92a2a; }
  .db-badge--gray   { background: #f1f3f5; color: #495057; }
  .db-badge--orange { background: #fff4e6; color: #d9480f; }

  /* ── Progress bar ── */
  .db-bar-cell {
    display: flex;
    align-items: center;
    gap: 6px;
    justify-content: flex-end;
  }
  .db-bar {
    flex: 1;
    height: 4px;
    background: #e9ecef;
    border-radius: 99px;
    min-width: 36px;
    max-width: 72px;
    overflow: hidden;
  }
  .db-bar-fill {
    height: 100%;
    border-radius: 99px;
    transition: width 0.25s ease;
  }
  .db-bar-pct {
    font-size: 10.5px;
    color: #868e96;
    min-width: 28px;
    text-align: right;
    font-variant-numeric: tabular-nums;
  }

  /* ── Status pill ── */
  .db-status-pill {
    display: inline-block;
    font-size: 10.5px;
    padding: 2px 7px;
    border-radius: 4px;
    background: #f1f3f5;
    color: #495057;
    border: 1px solid #e9ecef;
  }

  /* ── Flags ── */
  .db-flag {
    display: inline-flex;
    align-items: center;
    font-size: 10.5px;
    font-weight: 600;
    padding: 2px 7px;
    border-radius: 4px;
  }
  .db-flag--red   { background: #fff5f5; color: #c92a2a; }
  .db-flag--green { background: #ebfbee; color: #2b8a3e; }

  /* ── Empty ── */
  .db-empty {
    text-align: center;
    padding: 28px 16px;
    color: #adb5bd;
    font-size: 12px;
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 6px;
  }
  .db-empty i { font-size: 22px; opacity: 0.7; }

  /* ── Skeleton / refresh ── */
  @keyframes spin { to { transform: rotate(360deg); } }
  .spin { animation: spin 0.7s linear infinite; display: inline-block; }
  .db-refresh-btn {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    width: 26px;
    height: 26px;
    padding: 0;
    border: 1px solid #dee2e6;
    border-radius: 5px;
    background: #fff;
    color: #495057;
    font-size: 13px;
    cursor: pointer;
    transition: background 0.12s, color 0.12s;
  }
  .db-refresh-btn:hover:not(:disabled) {
    background: #f8f9fa;
    color: #212529;
  }
  .db-refresh-btn:disabled { opacity: 0.45; cursor: not-allowed; }
  .db-card-body--refreshing,
  .db-rightbar-body--refreshing {
    opacity: 0.55;
    pointer-events: none;
    transition: opacity 0.15s ease;
  }
  @keyframes skel-shimmer {
    0%   { background-position: -400px 0; }
    100% { background-position: 400px 0; }
  }
  .skel-line {
    height: 10px;
    border-radius: 4px;
    background: linear-gradient(90deg, #f1f3f5 25%, #e9ecef 50%, #f1f3f5 75%);
    background-size: 800px 100%;
    animation: skel-shimmer 1.4s infinite linear;
  }

  /* ── Pagination ── */
  .db-pagination {
    display: flex;
    align-items: center;
    justify-content: space-between;
    padding: 8px 12px;
    border-top: 1px solid #f1f3f5;
    flex-shrink: 0;
  }
  .db-page-btn {
    width: 26px;
    height: 26px;
    border: 1px solid #dee2e6;
    background: #fff;
    border-radius: 5px;
    font-size: 13px;
    cursor: pointer;
    display: flex;
    align-items: center;
    justify-content: center;
  }
  .db-page-btn:disabled { opacity: 0.4; cursor: not-allowed; }
  .db-page-info { font-size: 11px; color: #6c757d; padding: 0 4px; }

  /* ── Status badges ── */
  :global(.db-status-badge) {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    min-width: 20px;
    padding: 1px 6px;
    border-radius: 4px;
    font-size: 10.5px;
    font-weight: 650;
    line-height: 1.4;
    border: 1px solid transparent;
  }
  :global(.dsb--primary)   { background: #edf2ff; color: #364fc7; border-color: #bac8ff; }
  :global(.dsb--info)      { background: #e3fafc; color: #0c8599; border-color: #99e9f2; }
  :global(.dsb--secondary) { background: #f1f3f5; color: #495057; border-color: #dee2e6; }
  :global(.dsb--warning)   { background: #fff9db; color: #e67700; border-color: #ffe066; }
  :global(.dsb--success)   { background: #ebfbee; color: #2b8a3e; border-color: #b2f2bb; }
  :global(.dsb--danger)    { background: #fff5f5; color: #c92a2a; border-color: #ffc9c9; }
  :global(.dsb--dark)      { background: #f1f3f5; color: #212529; border-color: #ced4da; }

  :global(.bg-primary-soft) { background: #edf2ff; }
  :global(.bg-success-soft) { background: #ebfbee; }
  :global(.bg-warning-soft) { background: #fff9db; }
  :global(.bg-danger-soft)  { background: #fff5f5; }
  :global(.bg-purple-soft)  { background: #f1f3f5; }
  :global(.text-purple) { color: #495057; }
</style>
