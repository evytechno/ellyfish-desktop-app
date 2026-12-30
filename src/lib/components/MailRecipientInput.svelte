<script>
  import { onDestroy } from "svelte";
  import { mailFetch } from "$lib/utils/mailApi";

  export let value = "";
  export let placeholder = "";
  export let label = "";

  let suggestions = [];
  let active = 0;
  let timer;
  let request = 0;

  // Suggestions apply to the address being typed, which is the one after the last comma.
  function splitLast() {
    const at = Math.max(value.lastIndexOf(","), value.lastIndexOf(";")) + 1;
    return [value.slice(0, at), value.slice(at).trim()];
  }

  function onInput() {
    clearTimeout(timer);
    const id = ++request;
    const [, term] = splitLast();
    if (term.length < 2) {
      suggestions = [];
      return;
    }
    timer = setTimeout(async () => {
      try {
        const found = await mailFetch(`/recipients?q=${encodeURIComponent(term)}`);
        if (id !== request) return;
        const used = value.toLowerCase();
        suggestions = (found || []).filter((row) => row.email === term.toLowerCase() || !used.includes(row.email));
        active = 0;
      } catch {
        if (id === request) suggestions = [];
      }
    }, 250);
  }

  function pick(row) {
    const [before] = splitLast();
    value = `${before ? `${before} ` : ""}${row.email}, `;
    close();
  }

  function close() {
    clearTimeout(timer);
    request += 1;
    suggestions = [];
  }

  function onKeydown(event) {
    if (!suggestions.length) return;
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      const step = event.key === "ArrowDown" ? 1 : -1;
      active = (active + step + suggestions.length) % suggestions.length;
    } else if (event.key === "Enter" || event.key === "Tab") {
      event.preventDefault();
      pick(suggestions[active]);
    } else if (event.key === "Escape") {
      event.stopPropagation();
      close();
    }
  }

  onDestroy(() => clearTimeout(timer));
</script>

<div class="recipient-input">
  <input
    bind:value
    {placeholder}
    aria-label={label}
    autocomplete="off"
    on:input={onInput}
    on:keydown={onKeydown}
    on:blur={close}
  />
  {#if suggestions.length}
    <ul>
      {#each suggestions as row, index (row.email)}
        <li>
          <button
            type="button"
            tabindex="-1"
            class:active={index === active}
            on:mousedown|preventDefault={() => pick(row)}
          >
            <strong>{row.name || row.email}</strong>
            <small>{row.name ? `${row.email} · ${row.detail}` : row.detail}</small>
          </button>
        </li>
      {/each}
    </ul>
  {/if}
</div>

<style>
  .recipient-input {
    position: relative;
    flex: 1;
    min-width: 0;
  }
  input {
    width: 100%;
    border: 0;
    outline: 0;
    font-size: 14px;
  }
  ul {
    position: absolute;
    top: calc(100% + 6px);
    left: 0;
    right: 0;
    z-index: 5;
    margin: 0;
    padding: 4px;
    list-style: none;
    max-height: 240px;
    overflow: auto;
    background: #fff;
    border: 1px solid #e6eaf0;
    border-radius: 10px;
    box-shadow: 0 12px 30px rgba(15, 23, 42, 0.14);
  }
  button {
    display: block;
    width: 100%;
    border: 0;
    border-radius: 8px;
    background: transparent;
    padding: 7px 10px;
    text-align: left;
  }
  button.active,
  button:hover {
    background: #fff5f3;
  }
  strong,
  small {
    display: block;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  strong {
    font-size: 13px;
    font-weight: 600;
  }
  small {
    color: #8b95a5;
    font-size: 11px;
  }
</style>
