<script>
  import { onMount } from "svelte";
  import { loadPiItemCategories, piItemCategories } from "$lib/utils/piItemCategories";

  export let categoryId = null;
  export let categoryName = null;
  export let selectClass = "form-select form-select-sm";
  export let fitContent = false;

  onMount(loadPiItemCategories);

  $: selected = categoryId ? Number(categoryId) : null;
  $: missing = selected != null && !$piItemCategories.some((c) => c.id === selected);
  $: orphanName = selected == null && categoryName ? categoryName : null;
  $: label = $piItemCategories.find((c) => c.id === selected)?.path || categoryName || "Select category";
  // Size to the selected label, within limits so long paths don't take over the table
  $: width = fitContent ? `clamp(220px, calc(${label.length}ch + 56px), 380px)` : "100%";

  function onChange(event) {
    const value = event.currentTarget.value;
    if (value === "orphan") return;
    const match = $piItemCategories.find((c) => String(c.id) === value);
    categoryId = match ? match.id : null;
    categoryName = match ? match.path : null;
  }
</script>

<select
  class={selectClass}
  aria-label="Item category"
  title={categoryName || "Select category"}
  style="width:{width};min-width:100%;text-overflow:ellipsis;"
  on:change={onChange}
>
  <option value="" selected={selected == null && !orphanName}>Select category</option>
  {#if missing}
    <option value={String(selected)} selected>{categoryName || `Category ${selected}`}</option>
  {/if}
  {#if orphanName}
    <option value="orphan" selected>{orphanName}</option>
  {/if}
  {#each $piItemCategories as category (category.id)}
    <option value={String(category.id)} selected={category.id === selected}>{category.path}</option>
  {/each}
</select>
