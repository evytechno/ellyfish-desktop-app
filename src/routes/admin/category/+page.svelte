<script>
  import DynamicDataTable from "$lib/components/DynamicDataTable.svelte";
  import { goto } from "$app/navigation";
  import { authApiFetch } from "$lib/api/client";
  import { API_ROUTES } from "$lib/constants/apiRoutes";
  import Swal from "sweetalert2";
  import { errorHandle } from "$lib/utils/errorHandle";
  import Loader from "$lib/components/Loader.svelte";
  import { checkAuth } from "$lib/utils/auth";
  import { categoryLevelLabel, flattenCategoryTree } from "$lib/utils/categoryTree";
  import { onMount } from "svelte";
  let loadingData = true;

  let firstLoad = false;
  let currentUser;
  onMount(() => {
    currentUser = checkAuth();
    if (currentUser?.role === "user") {
      loadingData = false;
      loading = false;
      Swal.fire({
        icon: "warning",
        title: "Access Denied",
        text: "You are not authorized to view this page.",
        confirmButtonText: "Go Back",
      }).then(() => {
        window.history.back();
      });
      return;
    }
    fetchCategories();
    loadFilterOptions();
    setTimeout(() => {
      firstLoad = true;
    }, 500);
  });

  let refresh = false;
  let debounceRefreshTimeout;
  async function refreshPage() {
    if (debounceRefreshTimeout) clearTimeout(debounceRefreshTimeout);
    debounceRefreshTimeout = setTimeout(async () => {
      refresh = true;
      try {
        await Promise.all([fetchCategories(), loadFilterOptions()]);
      } catch (error) {
      } finally {
        refresh = false;
      }
    }, 200);
  }

  let loading;

  let trashBin = false;

  let categories = [];
  let currentPage = 1;
  let rowsPerPage = 10;
  let totalItems = 0;
  let searchTerm = "";
  let levelFilter = "";
  let parentFilter = "";
  let parentOptions = [];
  let levelOptions = [1, 2, 3];

  async function loadFilterOptions() {
    try {
      const tree = await authApiFetch(`${API_ROUTES.CATEGORY}/all`);
      const rows = flattenCategoryTree(Array.isArray(tree) ? tree : []);
      const withChildren = new Set();
      const walk = (nodes) => {
        for (const node of nodes || []) {
          if (node.children?.length) {
            withChildren.add(node.id);
            walk(node.children);
          }
        }
      };
      walk(Array.isArray(tree) ? tree : []);
      parentOptions = rows.filter((r) => withChildren.has(r.id));
      const maxLevel = Math.max(3, ...rows.map((r) => r.level));
      levelOptions = Array.from({ length: maxLevel }, (_, i) => i + 1);
    } catch (_) {}
  }

  function applyFilters() {
    currentPage = 1;
  }

  function clearFilters() {
    levelFilter = "";
    parentFilter = "";
    currentPage = 1;
  }
  let columns = [
    {
      key: "name",
      label: "Name",
      render: (val, row) => {
        return `<a href="/admin/category/${row.id}" class="flex items-center gap-1 text-danger">${row.name}</a>`;
      },
    },
    {
      key: "level",
      label: "Level",
      render: (val, row) => categoryLevelLabel(row.level),
    },
    {
      key: "parent",
      label: "Parent",
      render: (val, row) => row.parent?.name || "—",
    },
    {
      key: "path",
      label: "Path",
      render: (val, row) => row.path || row.name || "—",
    },
    {
      key: "createdAt",
      label: "Created At",
      render: (val, row) => {
        const d = new Date(row.createdAt);
        return `${String(d.getDate()).padStart(2, "0")}-${String(d.getMonth() + 1).padStart(2, "0")}-${d.getFullYear()} ${String(d.getHours() % 12 || 12).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")} ${d.getHours() >= 12 ? "PM" : "AM"}`;
      },
    },
  ];

  let actions = [
    {
      label: "Edit",
      icon: "ti ti-edit",
      onClick: (id) => editRecord(id),
      color: "btn-soft-info",
    },
    {
      label: "Delete",
      icon: "ti ti-trash",
      onClick: (id) => deleteRecord(id),
      color: "btn-soft-danger",
    },
  ];
  async function fetchCategories() {
    loadingData = true;
    try {
      const query = new URLSearchParams({
        page: currentPage.toString(),
        limit: rowsPerPage.toString(),
        search: searchTerm || "",
      });
      if (trashBin) {
        query.append("withDeleted", trashBin);
      }
      if (levelFilter) query.append("level", levelFilter);
      if (parentFilter) query.append("parentId", parentFilter);

      const data = await authApiFetch(
        `${API_ROUTES.CATEGORY}?${query.toString()}`,
        {
          method: "GET",
        }
      );

      categories = data.data;
      totalItems = data.total;
    } catch (error) {
      loading = false;
      const validationErrors = errorHandle(error);
    } finally {
      loading = false;
      setTimeout(() => {
        loadingData = false;
      }, 500);
    }
  }

  const editRecord = async (id) => {
    goto("/admin/category/edit/" + id);
  };

  async function deleteRecord(id) {
    Swal.fire({
      title: "Delete Confirmation",
      text: "Are you sure you want to delete this record?",
      icon: "warning",
      showCancelButton: true,
      confirmButtonText: "Yes, delete it!",
    }).then(async (result) => {
      if (result.isConfirmed) {
        try {
          const data = await authApiFetch(`${API_ROUTES.CATEGORY}/${id}`, {
            method: "DELETE",
          });
          categories = categories.filter((category) => category.id !== id); // Remove from local list
          Swal.fire("Deleted!", data.message, "success");
          goto("/admin/category");
        } catch (err) {
          const validationErrors = errorHandle(err);
        }
      }
    });
  }

  $: [searchTerm, currentPage, rowsPerPage, trashBin, levelFilter, parentFilter], checkFetchRecord();

  function checkFetchRecord() {
    if (firstLoad) {
      fetchCategories();
    }
  }
</script>

{#if loadingData}
  <Loader />
{/if}
<div class="page-wrapper">
  <!-- Start Content -->
  <div class="content pb-0">
    <!-- Page Header -->
    <div class="flex items-center justify-between gap-2 mb-4 flex-wrap">
      <div>
        <h4 class="mb-1">Categories</h4>
        <nav aria-label="breadcrumb">
          <ol class="breadcrumb mb-0 p-0">
            <li class="breadcrumb-item"><a href="/admin/dashboard">Home</a></li>
            <li class="breadcrumb-item active" aria-current="page">
              Categories
            </li>
          </ol>
        </nav>
      </div>
      <div class="gap-2 d-flex align-items-center flex-wrap">
        <a
          href="#refresh"
          on:click={refreshPage}
          class="btn btn-icon btn-outline-light shadow"
          data-bs-toggle="tooltip"
          data-bs-placement="top"
          aria-label="Refresh"
          data-bs-original-title="Refresh"><i class="ti ti-refresh"></i></a
        >
        <a
          href="#collapse-header"
          class="btn btn-icon btn-outline-light shadow"
          data-bs-toggle="tooltip"
          data-bs-placement="top"
          aria-label="Collapse"
          data-bs-original-title="Collapse"
          id="collapse-header"><i class="ti ti-transition-top"></i></a
        >
      </div>
    </div>
    <!-- End Page Header -->

    <!-- card start -->
    <div class="card border-0 rounded-0">
      <div
        class="card-header flex items-center justify-between gap-2 flex-wrap"
      >
        {#if trashBin}
          <div class="pb-2.5">
            <button on:click={() => (trashBin = false)}>
              <i class="ti ti-arrow-narrow-left me-1"></i>Back
            </button>
          </div>
        {:else}
          <div class="input-icon input-icon-start position-relative">
            <h5>Categories List</h5>
          </div>
          <div class="flex items-center gap-2 flex-wrap">
            {#if currentUser?.role != "user"}
              <div
                class="d-flex align-items-center shadow p-1 rounded border view-icons bg-white"
              >
                <button
                  on:click={() => (trashBin = true)}
                  class="flex-shrink-0 btn btn-sm p-1 border-0 fs-14 bg-primary text-white"
                >
                  <i class="ti ti-trash"></i>
                </button>
              </div>
            {/if}
            <a href="/admin/category/add" class="btn btn-primary">
              <i class="ti ti-square-rounded-plus-filled me-1"></i>Add Category
            </a>
          </div>
        {/if}
      </div>
      <div class="card-body">
        <div class="d-flex align-items-end gap-3 flex-wrap mb-3">
          <div style="min-width:180px">
            <label class="form-label small mb-1" for="category-level-filter">Level</label>
            <select id="category-level-filter" class="form-select form-select-sm" bind:value={levelFilter} on:change={applyFilters}>
              <option value="">All levels</option>
              {#each levelOptions as level}
                <option value={String(level)}>{categoryLevelLabel(level)}</option>
              {/each}
            </select>
          </div>
          <div style="min-width:240px">
            <label class="form-label small mb-1" for="category-parent-filter">Parent</label>
            <select id="category-parent-filter" class="form-select form-select-sm" bind:value={parentFilter} on:change={applyFilters}>
              <option value="">All parents</option>
              {#each parentOptions as parent (parent.id)}
                <option value={String(parent.id)}>{parent.path}</option>
              {/each}
            </select>
          </div>
          {#if levelFilter || parentFilter}
            <button type="button" class="btn btn-sm btn-outline-secondary" on:click={clearFilters}>
              <i class="ti ti-x me-1"></i>Clear filters
            </button>
          {/if}
        </div>
        <DynamicDataTable
          loading={loadingData}
          {columns}
          {actions}
          data={[...categories]}
          {currentPage}
          {rowsPerPage}
          {totalItems}
          totalPages={Math.ceil(totalItems / rowsPerPage)}
          serverMode={true}
          on:pageChange={(e) => (currentPage = e.detail)}
          on:rowsPerPageChange={(e) => {
            rowsPerPage = e.detail;
            currentPage = 1;
          }}
          on:search={(e) => {
            searchTerm = e.detail;
            currentPage = 1;
          }}
        />
      </div>
    </div>
    <!-- card end -->
  </div>
  <!-- End Content -->
</div>
