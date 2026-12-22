<script>
  import { createEventDispatcher } from "svelte";

  export let node;
  export let selectedIds = [];
  export let expandedMap = {};
  export let forceExpand = false;
  export let depth = 0;

  const dispatch = createEventDispatcher();

  $: selected = selectedIds.includes(Number(node.id));
  $: hasChildren = !!(node.children && node.children.length);
  $: expanded = forceExpand || expandedMap[node.id] === true;

  function toggle() {
    dispatch("toggle", node.id);
  }

  function onCheckboxClick(event) {
    event.preventDefault();
    toggle();
  }
</script>

<div class="mb-1" style="margin-left: {depth ? 18 : 0}px;">
  <div class="d-flex align-items-center gap-2 flex-wrap">
    {#if hasChildren}
      <button
        type="button"
        class="btn btn-sm btn-light py-0 px-1"
        on:click={() => dispatch("expand", node.id)}
        aria-label="Toggle {node.name}"
      >
        <i class="ti {expanded ? 'ti-chevron-down' : 'ti-chevron-right'}"></i>
      </button>
    {:else}
      <span style="width: 22px; display:inline-block;"></span>
    {/if}

    <input
      type="checkbox"
      checked={selected}
      on:click={onCheckboxClick}
      aria-label={node.path || node.name}
    />

    <button
      type="button"
      class="btn btn-link p-0 text-dark text-decoration-none {depth === 0 ? 'fw-semibold' : ''}"
      on:click={toggle}
    >
      {node.name}
    </button>

    {#if hasChildren}
      <button type="button" class="btn btn-sm btn-light" on:click={() => dispatch("selectAll", node.id)}>
        Select all
      </button>
      <button type="button" class="btn btn-sm btn-light" on:click={() => dispatch("clear", node.id)}>
        Clear
      </button>
    {/if}
  </div>

  {#if hasChildren && expanded}
    {#each node.children as child (child.id)}
      <svelte:self
        node={child}
        {selectedIds}
        {expandedMap}
        {forceExpand}
        depth={depth + 1}
        on:toggle
        on:expand
        on:selectAll
        on:clear
      />
    {/each}
  {/if}
</div>
