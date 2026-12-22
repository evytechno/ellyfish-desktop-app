<script>
  import Swal from "sweetalert2";

  export let values = [];

  let draft = "";
  let search = "";
  let localError = "";
  let editingIndex = -1;
  let editingValue = "";

  $: filteredRows = values
    .map((value, index) => ({ value, index }))
    .filter((row) =>
      !search.trim()
        ? true
        : String(row.value).toLowerCase().includes(search.trim().toLowerCase()),
    );

  function isDuplicate(value, ignoreIndex = -1) {
    return values.some(
      (item, index) =>
        index !== ignoreIndex &&
        String(item).trim().toLowerCase() === value.toLowerCase(),
    );
  }

  function addValue() {
    const value = (draft || "").trim();
    localError = "";
    if (!value) {
      localError = "Enter a value first.";
      return;
    }
    if (isDuplicate(value)) {
      localError = "This value is already added.";
      return;
    }
    values = [...values, value];
    draft = "";
  }

  function startEdit(index) {
    editingIndex = index;
    editingValue = values[index];
    localError = "";
  }

  function cancelEdit() {
    editingIndex = -1;
    editingValue = "";
  }

  function saveEdit() {
    const value = (editingValue || "").trim();
    localError = "";
    if (!value) {
      localError = "Value cannot be empty.";
      return false;
    }
    if (isDuplicate(value, editingIndex)) {
      localError = "This value is already added.";
      return false;
    }
    values = values.map((item, index) => (index === editingIndex ? value : item));
    cancelEdit();
    return true;
  }

  async function removeValue(index) {
    const result = await Swal.fire({
      title: "Remove value?",
      text: `Remove "${values[index]}" from this attribute?`,
      icon: "warning",
      showCancelButton: true,
      confirmButtonText: "Yes, remove",
    });
    if (!result.isConfirmed) return;
    if (editingIndex === index) cancelEdit();
    values = values.filter((_, i) => i !== index);
  }

  function moveValue(index, direction) {
    const nextIndex = index + direction;
    if (nextIndex < 0 || nextIndex >= values.length) return;
    const next = [...values];
    const current = next[index];
    next[index] = next[nextIndex];
    next[nextIndex] = current;
    values = next;
    if (editingIndex === index) editingIndex = nextIndex;
    else if (editingIndex === nextIndex) editingIndex = index;
  }

  function handleKeydown(event) {
    if (event.key === "Enter") {
      event.preventDefault();
      addValue();
    }
  }

  function handleEditKeydown(event) {
    if (event.key === "Enter") {
      event.preventDefault();
      saveEdit();
    }
    if (event.key === "Escape") {
      event.preventDefault();
      cancelEdit();
    }
  }

  export function flushDraft() {
    if (editingIndex !== -1) saveEdit();
    if ((draft || "").trim()) addValue();
    return values;
  }
</script>

<div>
  <div class="d-flex align-items-center justify-content-between">
    <label class="form-label mb-0" for="attribute-value-input">
      Values <span class="text-danger">*</span>
    </label>
    <span class="text-muted text-xs">{values.length} value{values.length === 1 ? "" : "s"}</span>
  </div>

  <div class="d-flex gap-2 mt-2">
    <input
      id="attribute-value-input"
      class="form-control"
      bind:value={draft}
      placeholder="e.g. 5 HP"
      on:keydown={handleKeydown}
    />
    <button type="button" class="btn btn-primary" on:click={addValue}>Add</button>
  </div>
  <small class="text-muted">Type a value and click Add, or press Enter.</small>
  {#if localError}
    <div class="text-danger mt-1 text-xs">{localError}</div>
  {/if}

  {#if values.length >= 6}
    <input
      class="form-control mt-2"
      bind:value={search}
      placeholder="Search values…"
    />
  {/if}

  {#if values.length}
    <div class="border rounded mt-2">
      {#each filteredRows as row (row.index + "-" + row.value)}
        <div class="d-flex align-items-center justify-content-between gap-2 px-3 py-2 border-bottom">
          <div class="d-flex align-items-center gap-1">
            <button
              type="button"
              class="btn btn-sm btn-light"
              disabled={!!search.trim() || row.index === 0}
              on:click={() => moveValue(row.index, -1)}
              aria-label="Move up"
            >
              <i class="ti ti-arrow-up"></i>
            </button>
            <button
              type="button"
              class="btn btn-sm btn-light"
              disabled={!!search.trim() || row.index === values.length - 1}
              on:click={() => moveValue(row.index, 1)}
              aria-label="Move down"
            >
              <i class="ti ti-arrow-down"></i>
            </button>
          </div>

          {#if editingIndex === row.index}
            <input
              class="form-control form-control-sm"
              bind:value={editingValue}
              on:keydown={handleEditKeydown}
            />
            <div class="d-flex gap-1">
              <button type="button" class="btn btn-sm btn-primary" on:click={saveEdit}>Save</button>
              <button type="button" class="btn btn-sm btn-light" on:click={cancelEdit}>Cancel</button>
            </div>
          {:else}
            <span class="flex-grow-1">{row.value}</span>
            <div class="d-flex gap-1">
              <button
                type="button"
                class="btn btn-sm text-primary"
                on:click={() => startEdit(row.index)}
                aria-label="Edit {row.value}"
              >
                <i class="ti ti-edit"></i>
              </button>
              <button
                type="button"
                class="btn btn-sm text-danger"
                on:click={() => removeValue(row.index)}
                aria-label="Remove {row.value}"
              >
                <i class="ti ti-x"></i>
              </button>
            </div>
          {/if}
        </div>
      {/each}
      {#if search.trim() && !filteredRows.length}
        <div class="px-3 py-2 text-muted">No matching values.</div>
      {/if}
    </div>
  {:else}
    <p class="text-muted mt-2 mb-0">No values added yet.</p>
  {/if}
</div>
