<script>
  import DynamicDataTable from "$lib/components/DynamicDataTable.svelte";
  import { goto } from "$app/navigation";
  import { authApiFetch } from "$lib/api/client";
  import { API_ROUTES } from "$lib/constants/apiRoutes";
  import Swal from "sweetalert2";
  import { errorHandle } from "$lib/utils/errorHandle";
  import Loader from "$lib/components/Loader.svelte";
  import { checkAuth } from "$lib/utils/auth";
  import { onMount } from "svelte";

  let loadingData = true;
  let firstLoad = false;
  let currentUser;
  let refresh = false;
  let debounceRefreshTimeout;
  let loading;
  let trashBin = false;
  let attributes = [];
  let currentPage = 1;
  let rowsPerPage = 10;
  let totalItems = 0;
  let searchTerm = "";

  let columns = [
    {
      key: "name",
      label: "Name",
      render: (val, row) => {
        return `<a href="/admin/attribute/${row.id}" class="flex items-center gap-1 text-danger">${row.name}</a>`;
      },
    },
    {
      key: "inputType",
      label: "Input",
      render: (val, row) => row.inputType || "select",
    },
    {
      key: "values",
      label: "Values",
      render: (val, row) =>
        row.values?.length ? row.values.join(", ") : "—",
    },
    {
      key: "categories",
      label: "Categories",
      render: (val, row) =>
        row.categories?.length
          ? row.categories.map((c) => c.name).join(", ")
          : "—",
    },
  ];

  let actions = [
    {
      label: "Edit",
      icon: "ti ti-edit",
      onClick: (id) => goto("/admin/attribute/edit/" + id),
      color: "btn-soft-info",
    },
    {
      label: "Delete",
      icon: "ti ti-trash",
      onClick: (id) => deleteRecord(id),
      color: "btn-soft-danger",
    },
  ];

  onMount(() => {
    currentUser = checkAuth();
    if (currentUser?.role === "user") {
      loadingData = false;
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
    fetchAttributes();
    setTimeout(() => {
      firstLoad = true;
    }, 500);
  });

  async function refreshPage() {
    if (debounceRefreshTimeout) clearTimeout(debounceRefreshTimeout);
    debounceRefreshTimeout = setTimeout(async () => {
      refresh = true;
      try {
        await fetchAttributes();
      } finally {
        refresh = false;
      }
    }, 200);
  }

  async function fetchAttributes() {
    loadingData = true;
    try {
      const query = new URLSearchParams({
        page: currentPage.toString(),
        limit: rowsPerPage.toString(),
        search: searchTerm || "",
      });
      if (trashBin) query.append("withDeleted", trashBin);
      const data = await authApiFetch(`${API_ROUTES.ATTRIBUTE}?${query.toString()}`);
      attributes = data.data;
      totalItems = data.total;
    } catch (error) {
      errorHandle(error);
    } finally {
      loading = false;
      setTimeout(() => {
        loadingData = false;
      }, 500);
    }
  }

  async function deleteRecord(id) {
    Swal.fire({
      title: "Delete Confirmation",
      text: "Are you sure you want to delete this attribute?",
      icon: "warning",
      showCancelButton: true,
      confirmButtonText: "Yes, delete it!",
    }).then(async (result) => {
      if (!result.isConfirmed) return;
      try {
        const data = await authApiFetch(`${API_ROUTES.ATTRIBUTE}/${id}`, {
          method: "DELETE",
        });
        attributes = attributes.filter((item) => item.id !== id);
        Swal.fire("Deleted!", data.message, "success");
      } catch (err) {
        errorHandle(err);
      }
    });
  }

  $: [searchTerm, currentPage, rowsPerPage, trashBin], checkFetchRecord();

  function checkFetchRecord() {
    if (firstLoad) fetchAttributes();
  }
</script>

{#if loadingData}
  <Loader />
{/if}
<div class="page-wrapper">
  <div class="content pb-0">
    <div class="flex items-center justify-between gap-2 mb-4 flex-wrap">
      <div>
        <h4 class="mb-1">Attributes</h4>
        <nav aria-label="breadcrumb">
          <ol class="breadcrumb mb-0 p-0">
            <li class="breadcrumb-item"><a href="/admin/dashboard">Home</a></li>
            <li class="breadcrumb-item active" aria-current="page">Attributes</li>
          </ol>
        </nav>
      </div>
      <div class="gap-2 d-flex align-items-center flex-wrap">
        <a href="#refresh" on:click={refreshPage} class="btn btn-icon btn-outline-light shadow" aria-label="Refresh">
          <i class="ti ti-refresh"></i>
        </a>
      </div>
    </div>

    <div class="card border-0 rounded-0">
      <div class="card-header flex items-center justify-between gap-2 flex-wrap">
        {#if trashBin}
          <div class="pb-2.5">
            <button on:click={() => (trashBin = false)}>
              <i class="ti ti-arrow-narrow-left me-1"></i>Back
            </button>
          </div>
        {:else}
          <div class="input-icon input-icon-start position-relative">
            <h5>Attributes List</h5>
          </div>
          <div class="flex items-center gap-2 flex-wrap">
            {#if currentUser?.role != "user"}
              <div class="d-flex align-items-center shadow p-1 rounded border view-icons bg-white">
                <button
                  on:click={() => (trashBin = true)}
                  class="flex-shrink-0 btn btn-sm p-1 border-0 fs-14 bg-primary text-white"
                >
                  <i class="ti ti-trash"></i>
                </button>
              </div>
            {/if}
            <a href="/admin/attribute/add" class="btn btn-primary">
              <i class="ti ti-square-rounded-plus-filled me-1"></i>Add Attribute
            </a>
          </div>
        {/if}
      </div>
      <div class="card-body">
        <p class="text-muted mb-3">
          Attributes are created here, then assigned to a category or sub category.
          Example: Size for Portable Sand Blasting Machine, Mesh for Glass beads.
        </p>
        <DynamicDataTable
          loading={loadingData}
          {columns}
          {actions}
          data={[...attributes]}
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
  </div>
</div>
