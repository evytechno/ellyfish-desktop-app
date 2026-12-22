<script>
  import { createEventDispatcher, onMount } from "svelte";
  import { authApiFetch } from "$lib/api/client";
  import { API_ROUTES } from "$lib/constants/apiRoutes";
  import {
    categoryLevelLabel,
    findCategoryInTree,
  } from "$lib/utils/categoryTree";

  export let categoryId = null;
  export let category = "";
  export let categoryPath = "";
  export let attributeValues = [];
  export let idPrefix = "order";
  export let disabled = false;
  export let formErrors = {};

  const dispatch = createEventDispatcher();

  let tree = [];
  let loadingTree = false;
  let loadingAttrs = false;
  let selectedIds = [];
  let attributes = [];
  let valuesById = {};
  let unmatchedCategory = "";
  let lastHydrateKey = "";
  let ready = false;

  function childrenOf(id) {
    if (id == null || id === "") return tree;
    return findCategoryInTree(tree, id)?.children || [];
  }

  function selectedChain() {
    return (selectedIds || []).filter((id) => id != null && id !== "");
  }

  function pathFromIds(ids) {
    const names = [];
    let nodes = tree;
    for (const id of ids) {
      const node = (nodes || []).find((item) => Number(item.id) === Number(id));
      if (!node) break;
      names.push(node.name);
      nodes = node.children || [];
    }
    return names.join(" > ");
  }

  function findChainById(id) {
    const chain = [];
    function walk(nodes, trail) {
      for (const node of nodes || []) {
        const next = [...trail, Number(node.id)];
        if (Number(node.id) === Number(id)) {
          chain.push(...next);
          return true;
        }
        if (walk(node.children, next)) return true;
      }
      return false;
    }
    walk(tree, []);
    return chain;
  }

  function findChainByPath(path) {
    const parts = String(path || "")
      .split(">")
      .map((part) => part.trim())
      .filter(Boolean);
    if (!parts.length) return [];
    const ids = [];
    let nodes = tree;
    for (const name of parts) {
      const node = (nodes || []).find(
        (item) => String(item.name).toLowerCase() === name.toLowerCase(),
      );
      if (!node) return [];
      ids.push(Number(node.id));
      nodes = node.children || [];
    }
    return ids;
  }

  function findChainByName(name) {
    const target = String(name || "").trim().toLowerCase();
    if (!target) return [];
    const matches = [];
    function walk(nodes, trail) {
      for (const node of nodes || []) {
        const next = [...trail, Number(node.id)];
        if (String(node.name).toLowerCase() === target) matches.push(next);
        walk(node.children, next);
      }
    }
    walk(tree, []);
    return matches.length === 1 ? matches[0] : [];
  }

  function currentPayload() {
    const ids = selectedChain();
    const deepest = ids.length ? ids[ids.length - 1] : null;
    const path = deepest ? pathFromIds(ids) : unmatchedCategory || category || "";
    return {
      categoryId: deepest,
      category: path,
      categoryPath: path,
      attributeValues: attributes
        .map((attr) => ({
          attributeId: attr.id,
          name: attr.name,
          value: String(valuesById[attr.id] || "").trim(),
        }))
        .filter((row) => row.value),
    };
  }

  function emitChange() {
    const payload = currentPayload();
    categoryId = payload.categoryId;
    category = payload.category;
    categoryPath = payload.categoryPath;
    attributeValues = payload.attributeValues;
    lastHydrateKey = hydrateKey();
    dispatch("change", payload);
  }

  function hydrateKey() {
    const values = (attributeValues || [])
      .map((row) => `${row.attributeId}:${row.value || ""}`)
      .join(",");
    return `${categoryId || ""}|${categoryPath || category || ""}|${values}`;
  }

  async function loadAttributes(id, keepValues = true) {
    if (!id) {
      attributes = [];
      return;
    }
    loadingAttrs = true;
    try {
      const res = await authApiFetch(`${API_ROUTES.ATTRIBUTE}/by-category/${id}`);
      attributes = res?.attributes || res?.data?.attributes || [];
      const next = {};
      const existing = {};
      if (keepValues) {
        for (const row of attributeValues || []) {
          existing[Number(row.attributeId)] = row.value || "";
        }
      }
      for (const attr of attributes) {
        next[attr.id] = keepValues
          ? valuesById[attr.id] ?? existing[attr.id] ?? ""
          : "";
      }
      valuesById = next;
    } catch (_) {
      attributes = [];
    } finally {
      loadingAttrs = false;
    }
  }

  async function hydrateFromProps() {
    unmatchedCategory = "";
    let chain = [];
    if (categoryId) chain = findChainById(categoryId);
    if (!chain.length && (categoryPath || category)) {
      chain = findChainByPath(categoryPath || category);
    }
    if (!chain.length && (categoryPath || category)) {
      chain = findChainByName(categoryPath || category);
    }
    selectedIds = chain;
    if (!chain.length && (categoryPath || category)) {
      unmatchedCategory = categoryPath || category;
      attributes = [];
      valuesById = {};
      return;
    }
    const deepest = chain.length ? chain[chain.length - 1] : null;
    await loadAttributes(deepest, true);
  }

  async function onLevelChange(level, rawValue) {
    const value = rawValue ? Number(rawValue) : null;
    const next = selectedIds.slice(0, level);
    if (value) next[level] = value;
    selectedIds = next;
    unmatchedCategory = "";
    const deepest = selectedChain().slice(-1)[0] || null;
    await loadAttributes(deepest, false);
    emitChange();
  }

  function onAttributeInput(attributeId, value) {
    valuesById = { ...valuesById, [attributeId]: value };
    emitChange();
  }

  $: levelCount = (() => {
    selectedIds;
    tree;
    let count = 1;
    const ids = selectedChain();
    for (let i = 0; i < ids.length; i += 1) {
      if (childrenOf(ids[i]).length) count = i + 2;
      else break;
    }
    return count;
  })();

  $: hydrateSource = [
    ready,
    tree,
    categoryId,
    category,
    categoryPath,
    attributeValues,
  ];

  $: if (hydrateSource && ready && tree.length) {
    const key = hydrateKey();
    if (key !== lastHydrateKey) {
      lastHydrateKey = key;
      hydrateFromProps();
    }
  }

  onMount(async () => {
    loadingTree = true;
    try {
      const data = await authApiFetch(`${API_ROUTES.CATEGORY}/all`);
      tree = Array.isArray(data) ? data : data?.data || [];
    } catch (_) {
      tree = [];
    } finally {
      loadingTree = false;
      ready = true;
      lastHydrateKey = "";
    }
  });
</script>

<div class="order-category-fields">
  {#if loadingTree}
    <div class="text-muted" style="font-size:12px;">Loading categories…</div>
  {:else}
    {#each Array(levelCount) as _, level}
      {@const options = level === 0 ? tree : childrenOf(selectedIds[level - 1])}
      {#if options.length}
        <div class="mb-2 order-category-level">
          <label class="form-label" for={`${idPrefix}-category-${level}`}>
            {categoryLevelLabel(level + 1)}
          </label>
          <select
            id={`${idPrefix}-category-${level}`}
            class="form-select"
            {disabled}
            value={selectedIds[level] || ""}
            on:change={(e) => onLevelChange(level, e.currentTarget.value)}
          >
            <option value="">Select {categoryLevelLabel(level + 1).toLowerCase()}</option>
            {#each options as option}
              <option value={option.id}>{option.name}</option>
            {/each}
          </select>
        </div>
      {/if}
    {/each}

    {#if unmatchedCategory}
      <div class="text-muted mb-2" style="font-size:12px;">
        Current category: {unmatchedCategory}
      </div>
    {/if}

    {#if formErrors?.category}
      <ul class="text-danger mt-1 text-xs capitalize">
        <li>{formErrors.category[0]}</li>
      </ul>
    {/if}

    {#if loadingAttrs}
      <div class="text-muted" style="font-size:12px;">Loading attributes…</div>
    {:else if attributes.length}
      <div class="order-attribute-grid">
        {#each attributes as attr}
          <div class="mb-2">
            <label class="form-label" for={`${idPrefix}-attr-${attr.id}`}>
              {attr.name}
              {#if attr.isRequired}<span class="text-danger">*</span>{/if}
            </label>
            {#if attr.inputType === "select" && attr.values?.length}
              <select
                id={`${idPrefix}-attr-${attr.id}`}
                class="form-select"
                {disabled}
                value={valuesById[attr.id] || ""}
                on:change={(e) => onAttributeInput(attr.id, e.currentTarget.value)}
              >
                <option value="">Select {attr.name}</option>
                {#each attr.values as value}
                  <option value={value}>{value}</option>
                {/each}
              </select>
            {:else}
              <input
                id={`${idPrefix}-attr-${attr.id}`}
                class="form-control"
                type={attr.inputType === "number" ? "number" : "text"}
                {disabled}
                value={valuesById[attr.id] || ""}
                placeholder={attr.name}
                on:input={(e) => onAttributeInput(attr.id, e.currentTarget.value)}
              />
            {/if}
          </div>
        {/each}
      </div>
    {/if}
  {/if}
</div>

<style>
  .order-category-fields,
  .order-category-level,
  .order-category-level :global(.form-select) {
    width: 100%;
  }

  .order-attribute-grid {
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: 0.5rem 0.75rem;
    width: 100%;
  }

  .order-attribute-grid :global(.form-select),
  .order-attribute-grid :global(.form-control) {
    width: 100%;
  }
</style>
