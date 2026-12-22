<script>
  import { flattenCategoryTree } from "$lib/utils/categoryTree";
  import AttributeCategoryPickerNode from "$lib/components/AttributeCategoryPickerNode.svelte";

  export let tree = [];
  export let categoryIds = [];

  let search = "";
  let expanded = {};
  let lastExpandKey = "";

  $: normalizedIds = (categoryIds || []).map(Number).filter(Boolean);
  $: flatCategories = flattenCategoryTree(tree);
  $: selectedItems = flatCategories.filter((item) =>
    normalizedIds.includes(Number(item.id)),
  );
  $: visibleTree = filterTree(tree, search.trim().toLowerCase());
  $: expandSelectedPaths(tree, normalizedIds);

  function filterTree(nodes, term) {
    if (!term) return nodes || [];
    const next = [];
    for (const node of nodes || []) {
      const children = filterTree(node.children || [], term);
      const haystack = `${node.name || ""} ${node.path || ""}`.toLowerCase();
      if (haystack.includes(term) || children.length) {
        next.push({ ...node, children });
      }
    }
    return next;
  }

  function setIds(nextIds) {
    categoryIds = [...new Set((nextIds || []).map(Number).filter(Boolean))];
  }

  function toggleCategory(id) {
    const value = Number(id);
    if (normalizedIds.includes(value)) {
      setIds(normalizedIds.filter((item) => item !== value));
    } else {
      setIds([...normalizedIds, value]);
    }
  }

  function findNode(nodes, id) {
    for (const node of nodes || []) {
      if (Number(node.id) === Number(id)) return node;
      const found = findNode(node.children || [], id);
      if (found) return found;
    }
    return null;
  }

  function collectIds(node) {
    const ids = [Number(node.id)];
    for (const child of node.children || []) {
      ids.push(...collectIds(child));
    }
    return ids;
  }

  function selectBranch(id) {
    const node = findNode(tree, id);
    if (!node) return;
    setIds([...normalizedIds, ...collectIds(node)]);
    expanded = { ...expanded, [node.id]: true };
  }

  function clearBranch(id) {
    const node = findNode(tree, id);
    if (!node) return;
    const ids = new Set(collectIds(node));
    setIds(normalizedIds.filter((item) => !ids.has(item)));
  }

  function toggleExpand(id) {
    expanded = { ...expanded, [id]: !isExpanded(id) };
  }

  function isExpanded(id) {
    if (search.trim()) return true;
    return expanded[id] === true;
  }

  function findParentId(nodes, id, parentId = null) {
    for (const node of nodes || []) {
      if (Number(node.id) === Number(id)) return parentId;
      const found = findParentId(node.children || [], id, Number(node.id));
      if (found !== undefined) return found;
    }
    return undefined;
  }

  function expandSelectedPaths(nodes, ids) {
    if (!nodes?.length) return;
    const key = `${nodes.length}:${(ids || []).slice().sort((a, b) => a - b).join(",")}`;
    if (key === lastExpandKey) return;
    lastExpandKey = key;
    if (!ids?.length) return;

    const next = { ...expanded };
    for (const id of ids) {
      next[id] = true;
      let parentId = findParentId(nodes, id);
      while (parentId) {
        next[parentId] = true;
        parentId = findParentId(nodes, parentId);
      }
    }
    expanded = next;
  }

  function expandAll() {
    const next = {};
    for (const item of flatCategories) next[item.id] = true;
    expanded = next;
  }

  function collapseAll() {
    const next = {};
    for (const item of flatCategories) next[item.id] = false;
    expanded = next;
  }
</script>

<div>
  <div class="d-flex align-items-center justify-content-between gap-2 flex-wrap">
    <div>
      <label class="form-label mb-0">Assign to category / sub category</label>
      <p class="text-muted mb-0">Attributes are used according to category. Select where this attribute should appear.</p>
    </div>
    <span class="text-muted text-xs">{selectedItems.length} selected</span>
  </div>

  <div class="d-flex gap-2 mt-2 flex-wrap">
    <input
      class="form-control"
      style="max-width: 280px;"
      bind:value={search}
      placeholder="Search category…"
    />
    <button type="button" class="btn btn-light btn-sm" on:click={expandAll}>Expand all</button>
    <button type="button" class="btn btn-light btn-sm" on:click={collapseAll}>Collapse all</button>
  </div>

  {#if selectedItems.length}
    <div class="d-flex flex-wrap gap-1 mt-2">
      {#each selectedItems as item (item.id)}
        <span class="badge bg-light text-dark border">
          {item.path}
          <button
            type="button"
            class="btn btn-sm p-0 ms-1 text-danger"
            on:click={() => toggleCategory(item.id)}
            aria-label="Remove {item.path}"
          >×</button>
        </span>
      {/each}
    </div>
  {/if}

  <div class="border rounded p-3 mt-2" style="max-height: 320px; overflow:auto;">
    {#if visibleTree.length}
      {#each visibleTree as node (node.id)}
        <AttributeCategoryPickerNode
          {node}
          selectedIds={normalizedIds}
          expandedMap={expanded}
          forceExpand={!!search.trim()}
          on:toggle={(e) => toggleCategory(e.detail)}
          on:expand={(e) => toggleExpand(e.detail)}
          on:selectAll={(e) => selectBranch(e.detail)}
          on:clear={(e) => clearBranch(e.detail)}
        />
      {/each}
    {:else}
      <p class="text-muted mb-0">No matching categories.</p>
    {/if}
  </div>
</div>
