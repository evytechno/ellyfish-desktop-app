import { goto } from "$app/navigation";
import { fileToBase64, stashMailCompose } from "$lib/utils/mailApi";

/** Renders a printable element to PDF, then opens mail compose with it attached. */
export async function emailDocument({ elementId = "printInvoice", filename, replaceState = false, ...prefill }) {
  const el = document.getElementById(elementId);
  if (!el) throw new Error("The document has not finished loading.");
  const hidden = [...el.querySelectorAll(".no-print")].map((node) => [node, node.style.display]);
  hidden.forEach(([node]) => {
    node.style.display = "none";
  });
  try {
    const { default: html2pdf } = await import("html2pdf.js");
    const blob = await html2pdf()
      .set({
        margin: 8,
        filename,
        image: { type: "jpeg", quality: 0.95 },
        html2canvas: { scale: 2, useCORS: true },
        jsPDF: { unit: "mm", format: "a4", orientation: "portrait" },
      })
      .from(el)
      .outputPdf("blob");
    stashMailCompose({
      ...prefill,
      attachments: [
        { filename, contentType: "application/pdf", contentBase64: await fileToBase64(blob) },
      ],
    });
  } finally {
    hidden.forEach(([node, display]) => {
      node.style.display = display;
    });
  }
  await goto("/admin/mail?compose=1", { replaceState });
}
