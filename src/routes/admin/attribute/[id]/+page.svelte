<script>
  import { onMount } from "svelte";
  import { page } from "$app/stores";
  import { authApiFetch } from "$lib/api/client";
  import { API_ROUTES } from "$lib/constants/apiRoutes";
  import Loader from "$lib/components/Loader.svelte";
  import { checkAuth } from "$lib/utils/auth";
  import Swal from "sweetalert2";

  let loadingData = true;
  let errorMessage = "";
  let attribute = null;
  let attributeId;
  $: attributeId = $page.params.id;
  let currentUser;

  onMount(async () => {
    currentUser = checkAuth();
    if (currentUser?.role === "user") {
      loadingData = false;
      Swal.fire({
        icon: "warning",
        title: "Access Denied",
        text: "You are not authorized to view this page.",
        confirmButtonText: "Go Back",
      }).then(() => window.history.back());
      return;
    }
    try {
      attribute = await authApiFetch(`${API_ROUTES.ATTRIBUTE}/${attributeId}`);
    } catch (err) {
      errorMessage = "Failed to load attribute data.";
    } finally {
      setTimeout(() => {
        loadingData = false;
      }, 500);
    }
  });
</script>

{#if loadingData}
  <Loader />
{/if}
<div class="page-wrapper">
  <div class="content pb-0">
    <div class="d-flex align-items-center justify-content-between gap-2 mb-4 flex-wrap">
      <div class="d-flex align-items-center gap-3">
        <button class="btn btn-warning btn-sm" on:click={() => history.length > 2 ? history.back() : window.location.href='/admin/attribute'}>
          <i class="ti ti-arrow-left me-1"></i>Back
        </button>
        <div>
          <h4 class="mb-1">Attribute</h4>
          <nav aria-label="breadcrumb">
            <ol class="breadcrumb mb-0 p-0">
              <li class="breadcrumb-item"><a href="/admin/dashboard">Home</a></li>
              <li class="breadcrumb-item"><a href="/admin/attribute">Attributes</a></li>
              <li class="breadcrumb-item active" aria-current="page">Attribute</li>
            </ol>
          </nav>
        </div>
      </div>
      <a href="/admin/attribute/edit/{attributeId}" class="btn btn-primary">
        <i class="ti ti-edit me-1"></i>Edit
      </a>
    </div>

    {#if attribute}
      <div class="row">
        <div class="col-xl-6">
          <div class="card">
            <div class="card-body p-3">
              <h6 class="mb-3 fw-semibold">Attribute Details</h6>
              <div class="mb-3">
                <span class="text-muted text-xs">Name</span>
                <p class="mb-0 fw-semibold fs-5">{attribute.name}</p>
              </div>
              <div class="mb-3">
                <span class="text-muted text-xs">Input type</span>
                <p class="mb-0">{attribute.inputType}</p>
              </div>
              <div class="mb-3">
                <span class="text-muted text-xs">Values</span>
                {#if attribute.values?.length}
                  <ul class="mb-0 ps-3">
                    {#each attribute.values as value}
                      <li>{value}</li>
                    {/each}
                  </ul>
                {:else}
                  <p class="mb-0 text-muted">None</p>
                {/if}
              </div>
              <div class="mb-3">
                <span class="text-muted text-xs">Assigned categories</span>
                {#if attribute.categories?.length}
                  <ul class="mb-0 ps-3">
                    {#each attribute.categories as cat}
                      <li>
                        <a href="/admin/category/{cat.id}" class="text-danger">{cat.name}</a>
                      </li>
                    {/each}
                  </ul>
                {:else}
                  <p class="mb-0 text-muted">Not assigned to any category yet</p>
                {/if}
              </div>
              {#if attribute.description}
                <div class="mb-0">
                  <span class="text-muted text-xs">Description</span>
                  <p class="mb-0">{attribute.description}</p>
                </div>
              {/if}
            </div>
          </div>
        </div>
      </div>
    {:else if errorMessage}
      <div class="alert alert-danger">{errorMessage}</div>
    {/if}
  </div>
</div>
