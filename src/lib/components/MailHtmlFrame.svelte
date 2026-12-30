<script>
  import { onDestroy } from "svelte";
  import DOMPurify from "dompurify";

  export let html = "";

  const STYLE = `
    html, body { height: auto !important; }
    body { margin: 0; font: 14px/1.6 system-ui, sans-serif; color: #1f2937; overflow-wrap: anywhere; }
    img { max-width: 100%; height: auto; }
    table { max-width: 100%; }
    a { color: #e41f07; }
  `;

  let frame;
  let height = 120;
  let observer;

  $: clean = DOMPurify.sanitize(html || "", {
    USE_PROFILES: { html: true },
    WHOLE_DOCUMENT: true,
    FORBID_TAGS: ["form", "input", "button", "textarea", "select", "video", "audio"],
  });
  $: srcdoc = buildDocument(clean);

  function buildDocument(source) {
    const doc = new DOMParser().parseFromString(source, "text/html");
    const policy = doc.createElement("meta");
    policy.httpEquiv = "Content-Security-Policy";
    policy.content = "default-src 'none'; style-src 'unsafe-inline'; img-src data: blob: https: http:";
    const style = doc.createElement("style");
    style.textContent = STYLE;
    // Used only where openLink does not run, so links never replace the message.
    const base = doc.createElement("base");
    base.target = "_blank";
    doc.head.prepend(policy, base, style);
    return `<!doctype html>${doc.documentElement.outerHTML}`;
  }

  function onLoad() {
    const doc = frame?.contentDocument;
    if (!doc?.body) return;
    observer?.disconnect();
    const fit = () => {
      height = Math.max(40, doc.documentElement.offsetHeight, doc.body.scrollHeight);
    };
    observer = new ResizeObserver(fit);
    observer.observe(doc.body);
    fit();
    doc.addEventListener("click", openLink);
  }

  // The frame cannot open windows itself, so links go through the app.
  function openLink(event) {
    const link = event.target.closest?.("a[href]");
    if (!link) return;
    event.preventDefault();
    if (!/^(https?|mailto|tel):/i.test(link.href)) return;
    const outside = document.createElement("a");
    outside.href = link.href;
    outside.target = "_blank";
    outside.rel = "noopener noreferrer";
    document.body.append(outside);
    outside.click();
    outside.remove();
  }

  onDestroy(() => observer?.disconnect());
</script>

<!-- No allow-scripts: same-origin access is only for measuring the height and handling links. -->
<iframe
  bind:this={frame}
  title="Mail content"
  sandbox="allow-same-origin allow-popups allow-popups-to-escape-sandbox"
  referrerpolicy="no-referrer"
  {srcdoc}
  style="height: {height}px"
  on:load={onLoad}
></iframe>

<style>
  iframe {
    display: block;
    width: 100%;
    border: 0;
  }
</style>
