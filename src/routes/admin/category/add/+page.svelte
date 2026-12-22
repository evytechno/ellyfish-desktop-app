<script>
  import { onMount } from "svelte";
  import { goto } from "$app/navigation";
  import { authApiFetch } from "$lib/api/client";
  import { errorHandle } from "$lib/utils/errorHandle";
  import { API_ROUTES } from "$lib/constants/apiRoutes";
  import Swal from "sweetalert2";
  import Loader from "$lib/components/Loader.svelte";
  import { checkAuth } from "$lib/utils/auth";
  import { flattenCategoryTree } from "$lib/utils/categoryTree";
  let loadingData = true;

  let name = "";
  let description = "";
  let parentId = null;
  let parentCategories = [];
  let attributes = [];
  let attributeIds = [];

  let loading = false;
  let errorMessage = "";
  let formErrors = {};

  let currentUser;
  onMount(async () => {
    currentUser = checkAuth();
    loadingData = true;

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

    try {
      const [data, attributeData] = await Promise.all([
        authApiFetch(API_ROUTES.CATEGORY + "/all"),
        authApiFetch(API_ROUTES.ATTRIBUTE + "/all"),
      ]);
      parentCategories = flattenCategoryTree(Array.isArray(data) ? data : []);
      attributes = Array.isArray(attributeData) ? attributeData : [];
    } catch (err) {
    } finally {
      setTimeout(() => {
        loadingData = false;
      }, 500);
    }
  });

  async function handleSubmit(e) {
    e.preventDefault();
    errorMessage = "";
    loading = true;
    formErrors = {};

    const categoryPayload = {
      name,
      description: description || undefined,
      parentId: parentId ? Number(parentId) : undefined,
    };

    try {
      const data = await authApiFetch(API_ROUTES.CATEGORY, {
        method: "POST",
        data: categoryPayload,
      });

      if (data?.data?.id) {
        await authApiFetch(`${API_ROUTES.ATTRIBUTE}/category/${data.data.id}`, {
          method: "PUT",
          data: { attributeIds },
        });
      }

      name = "";
      description = "";
      parentId = null;
      attributeIds = [];
      formErrors = {};

      Swal.fire("Success!", data.message, "success");
      goto("/admin/category");
    } catch (error) {
      const validationErrors = errorHandle(error);
      if (validationErrors && typeof validationErrors === "object") {
        formErrors = validationErrors;
      } else {
        errorMessage = "An unexpected error occurred.";
      }
    } finally {
      loading = false;
    }
  }
</script>

{#if loadingData}
  <Loader />
{/if}
<div class="page-wrapper">
  <div class="content pb-0">
    <div class="mb-4">
      <h4 class="mb-1">Add Category</h4>
      <nav aria-label="breadcrumb">
        <ol class="breadcrumb mb-0 p-0">
          <li class="breadcrumb-item"><a href="/admin/dashboard">Home</a></li>
          <li class="breadcrumb-item">
            <a href="/admin/category">Categories</a>
          </li>
          <li class="breadcrumb-item active" aria-current="page">
            Add Category
          </li>
        </ol>
      </nav>
    </div>

    <div class="card border-0 rounded-0">
      <div class="card-header flex items-center justify-between">
        <h5>Add Category</h5>
        <a href="/admin/category" class="btn btn-primary">
          <i class="ti ti-square-rounded-plus-filled me-1"></i>Category List
        </a>
      </div>

      <div class="card-body">
        <form on:submit={handleSubmit} class="needs-validation" novalidate>
          <div class="grid grid-cols-3 gap-4">
            <div class="col-span-1">
              <label class="form-label" for="name">Name <span class="text-danger">*</span></label>
              <input
                class="form-control"
                class:is-invalid={formErrors.name}
                type="text"
                bind:value={name}
                placeholder="Name"
                id="name"
                required
              />
              {#if formErrors.name}
                <ul class="text-danger mt-1 text-xs capitalize">
                  <li>{formErrors.name[0]}</li>
                </ul>
              {/if}
            </div>

            <div class="col-span-1">
              <label class="form-label" for="parentId">Parent Category</label>
              <select
                class="form-control"
                id="parentId"
                bind:value={parentId}
              >
                <option value={null}>— None (Main category) —</option>
                {#each parentCategories as cat}
                  <option value={cat.id}>{cat.label}</option>
                {/each}
              </select>
              <small class="text-muted">Choose a main category to add a sub category, or choose a sub category to add size / type.</small>
            </div>

            <div class="col-span-1">
              <label class="form-label" for="description">Description</label>
              <input
                class="form-control"
                type="text"
                bind:value={description}
                placeholder="Description (optional)"
                id="description"
              />
            </div>
          </div>

          <div class="mt-3">
            <label class="form-label">Attributes for this category</label>
            <p class="text-muted mb-2">Select attributes that belong to this category or sub category. Example: Size, Type, Mesh.</p>
            {#if attributes.length}
              <div class="border rounded p-3" style="max-height: 220px; overflow:auto;">
                {#each attributes as attr}
                  <label class="d-flex align-items-center gap-2 mb-1">
                    <input
                      type="checkbox"
                      checked={attributeIds.includes(Number(attr.id))}
                      on:change={() => {
                        const id = Number(attr.id);
                        attributeIds = attributeIds.includes(id)
                          ? attributeIds.filter((item) => item !== id)
                          : [...attributeIds, id];
                      }}
                    />
                    <span>{attr.name}{#if attr.values?.length} ({attr.values.join(", ")}){/if}</span>
                  </label>
                {/each}
              </div>
            {:else}
              <p class="mb-0 text-muted">No attributes yet. Create them first in Attributes.</p>
            {/if}
          </div>

          <div class="flex justify-end mt-4">
            <button class="btn btn-primary" type="submit" disabled={loading}>
              {loading ? "Submitting..." : "Submit"}
            </button>
          </div>
        </form>
      </div>
    </div>
  </div>
</div>
