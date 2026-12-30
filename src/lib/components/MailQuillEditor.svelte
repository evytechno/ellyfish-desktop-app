<script>
  import { createEventDispatcher, onDestroy, onMount } from "svelte";
  import DOMPurify from "dompurify";

  const dispatch = createEventDispatcher();

  export let html = "";
  export let placeholder = "Write your message";

  let el;
  let quill;
  let destroyed = false;
  let current = null;

  onMount(async () => {
    const [{ default: Quill }] = await Promise.all([
      import("quill"),
      import("quill/dist/quill.snow.css"),
    ]);
    if (destroyed) return;
    const editor = new Quill(el, {
      theme: "snow",
      placeholder,
      modules: {
        toolbar: [
          ["bold", "italic", "underline"],
          [{ list: "ordered" }, { list: "bullet" }],
          ["link"],
          ["clean"],
        ],
      },
    });
    editor.on("text-change", () => {
      current = editor.root.innerHTML;
      html = current;
    });
    quill = editor;
  });

  // Quoted mail comes from outside senders, so it is sanitized before it reaches the page.
  function load(value) {
    const safe = DOMPurify.sanitize(value || "", { USE_PROFILES: { html: true } });
    quill.setContents(quill.clipboard.convert({ html: safe }), "api");
    current = quill.root.innerHTML;
    html = current;
    dispatch("loaded", current);
  }

  $: if (quill && html !== current) load(html);

  onDestroy(() => {
    destroyed = true;
    quill = null;
  });
</script>

<div class="mail-quill">
  <div bind:this={el}></div>
</div>

<style>
  .mail-quill {
    margin-top: 8px;
    border: 1px solid #e6eaf0;
    border-radius: 10px;
    overflow: hidden;
    background: #fff;
  }
  .mail-quill :global(.ql-toolbar) {
    border: 0;
    border-bottom: 1px solid #eef2f6;
  }
  .mail-quill :global(.ql-container) {
    border: 0;
    min-height: 180px;
    font-size: 14px;
  }
  .mail-quill :global(.ql-editor) {
    min-height: 180px;
  }
</style>
