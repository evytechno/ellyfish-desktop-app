<script>
  import { onMount } from "svelte";
  import { goto } from "$app/navigation";
  import { page } from "$app/stores";
  import { authApiFetch } from "$lib/api/client";
  import { errorHandle } from "$lib/utils/errorHandle";
  import { API_ROUTES } from "$lib/constants/apiRoutes";
  import Swal from "sweetalert2";
  import Loader from "$lib/components/Loader.svelte";
  import { checkAuth } from "$lib/utils/auth";
  import AttributeValuesInput from "$lib/components/AttributeValuesInput.svelte";
  import AttributeCategoryPicker from "$lib/components/AttributeCategoryPicker.svelte";

  let loadingData = true;
  let loading = false;
  let errorMessage = "";
  let formErrors = {};
  let currentUser;
  let attributeId;
  $: attributeId = $page.params.id;

  let name = "";
  let description = "";
  let inputType = "select";
  let values = [];
  let valuesInput;
  let categoryIds = [];
  let categoryTree = [];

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
      const [attribute, tree] = await Promise.all([
        authApiFetch(`${API_ROUTES.ATTRIBUTE}/${attributeId}`),
        authApiFetch(API_ROUTES.CATEGORY + "/all"),
      ]);
      name = attribute.name || "";
      description = attribute.description || "";
      inputType = attribute.inputType || "select";
      values = [...(attribute.values || [])];
      categoryIds = (attribute.categoryIds || []).map(Number);
      categoryTree = Array.isArray(tree) ? tree : [];
    } catch (error) {
      errorMessage = "Failed to load attribute data.";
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
    if (inputType === "select") {
      valuesInput?.flushDraft();
      if (!values.length) {
        loading = false;
        errorMessage = "Add at least one value for a dropdown attribute.";
        return;
      }
    }
    try {
      const data = await authApiFetch(`${API_ROUTES.ATTRIBUTE}/${attributeId}`, {
        method: "PUT",
        data: {
          name,
          description: description || undefined,
          inputType,
          values: inputType === "select" ? values : [],
          categoryIds,
        },
      });
      Swal.fire("Success!", data.message, "success");
      goto("/admin/attribute");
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
      <h4 class="mb-1">Edit Attribute</h4>
      <nav aria-label="breadcrumb">
        <ol class="breadcrumb mb-0 p-0">
          <li class="breadcrumb-item"><a href="/admin/dashboard">Home</a></li>
          <li class="breadcrumb-item"><a href="/admin/attribute">Attributes</a></li>
          <li class="breadcrumb-item active" aria-current="page">Edit Attribute</li>
        </ol>
      </nav>
    </div>

    <div class="card border-0 rounded-0">
      <div class="card-header flex items-center justify-between">
        <h5>Edit Attribute</h5>
        <a href="/admin/attribute" class="btn btn-primary">Attribute List</a>
      </div>
      <div class="card-body">
        <form on:submit={handleSubmit}>
          <div class="grid grid-cols-3 gap-4">
            <div>
              <label class="form-label" for="name">Name <span class="text-danger">*</span></label>
              <input id="name" class="form-control" bind:value={name} required />
            </div>
            <div>
              <label class="form-label" for="inputType">Input type</label>
              <select id="inputType" class="form-control" bind:value={inputType}>
                <option value="select">Dropdown</option>
                <option value="text">Text</option>
                <option value="number">Number</option>
              </select>
            </div>
            <div>
              <label class="form-label" for="description">Description</label>
              <input id="description" class="form-control" bind:value={description} />
            </div>
          </div>

          {#if inputType === "select"}
            <div class="mt-3">
              <AttributeValuesInput bind:this={valuesInput} bind:values />
            </div>
          {/if}

          <div class="mt-3">
            <AttributeCategoryPicker tree={categoryTree} bind:categoryIds />
          </div>

          {#if errorMessage}<div class="alert alert-danger mt-3">{errorMessage}</div>{/if}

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
