import { authApiFetch } from "$lib/api/client";
import { API_ROUTES } from "$lib/constants/apiRoutes";
import { ATTACHMENT_BASE_URL } from "$lib/constants/constants";

const MAIL_TIMEOUT = 45000;
const MAIL_WRITE_TIMEOUT = 120000;

export function mailFetch(path, options = {}) {
  return authApiFetch(`${API_ROUTES.MAIL}${path}`, {
    timeout: MAIL_TIMEOUT,
    ...options,
  });
}

/** For requests that must run once: a retried send could deliver the same mail twice. */
export function mailPostOnce(path, data) {
  return mailFetch(path, { method: "POST", data, timeout: MAIL_WRITE_TIMEOUT, noRetry: true });
}

export function fileToBase64(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const result = String(reader.result || "");
      const base64 = result.includes(",") ? result.split(",")[1] : result;
      resolve(base64);
    };
    reader.onerror = () => reject(new Error("Failed to read attachment"));
    reader.readAsDataURL(file);
  });
}

export function downloadBase64File(filename, contentType, contentBase64) {
  const link = document.createElement("a");
  link.href = `data:${contentType || "application/octet-stream"};base64,${contentBase64}`;
  link.download = filename || "attachment";
  document.body.appendChild(link);
  link.click();
  link.remove();
}

export function base64ToBlob(contentBase64, contentType) {
  const binary = atob(contentBase64 || "");
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i);
  return new Blob([bytes], { type: contentType || "application/octet-stream" });
}

export function base64ToFile(filename, contentType, contentBase64) {
  return new File([base64ToBlob(contentBase64, contentType)], filename || "attachment", {
    type: contentType || "application/octet-stream",
  });
}

/** Returns "image", "pdf" or "" for an attachment. */
export function previewKind(att) {
  const type = String(att?.contentType || "").toLowerCase();
  const name = String(att?.filename || "").toLowerCase();
  if (type.startsWith("image/")) return "image";
  if (type.includes("pdf") || name.endsWith(".pdf")) return "pdf";
  return "";
}

// Kept in memory because a PDF can exceed the sessionStorage quota.
let pendingCompose = null;

export function stashMailCompose(prefill = {}) {
  pendingCompose = prefill;
}

export function takeMailComposePrefill() {
  const prefill = pendingCompose;
  pendingCompose = null;
  return prefill;
}

export function mailComposeHref({ to = "", subject = "", text = "", orderId = "", clientName = "" } = {}) {
  const params = new URLSearchParams({ compose: "1" });
  if (to) params.set("to", to);
  if (subject) params.set("subject", subject);
  if (text) params.set("text", text);
  if (orderId) params.set("orderId", String(orderId));
  if (clientName) params.set("clientName", clientName);
  return `/admin/mail?${params.toString()}`;
}

export function formatBytes(size) {
  const n = Number(size) || 0;
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`;
  return `${(n / (1024 * 1024)).toFixed(1)} MB`;
}

export function textToHtml(text) {
  return String(text || "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/\r?\n/g, "<br>");
}

function parseHtml(html) {
  return new DOMParser().parseFromString(String(html || ""), "text/html");
}

export function htmlToText(html) {
  const doc = parseHtml(html);
  doc.querySelectorAll("style, script, .ql-ui").forEach((node) => node.remove());
  doc.querySelectorAll("br").forEach((node) => node.replaceWith("\n"));
  doc
    .querySelectorAll("p, div, li, tr, blockquote, h1, h2, h3, h4, h5, h6")
    .forEach((node) => node.append("\n"));
  return doc.body.textContent
    .replace(/\u00a0/g, " ")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

/** Converts Quill's editor markup into HTML that other mail clients display correctly. */
export function toMailHtml(html) {
  const doc = parseHtml(html);
  doc.querySelectorAll(".ql-ui").forEach((node) => node.remove());
  doc.querySelectorAll("p").forEach((node) => {
    node.style.margin = "0";
  });
  // Quill stores bullets as <ol><li data-list="bullet">, which clients would number.
  doc.querySelectorAll("ol").forEach((list) => {
    if (!list.querySelector(":scope > li[data-list]")) return;
    const output = doc.createDocumentFragment();
    let group = null;
    for (const item of [...list.children]) {
      const tag = item.dataset.list === "bullet" ? "ul" : "ol";
      if (group?.localName !== tag) {
        group = doc.createElement(tag);
        output.append(group);
      }
      item.removeAttribute("data-list");
      group.append(item);
    }
    list.replaceWith(output);
  });
  return doc.body.innerHTML;
}

/** Message body for quoting in a reply or forward, without embedded image data. */
export function quotedBody(message) {
  if (!message?.html) return textToHtml(message?.text);
  const doc = parseHtml(message.html);
  doc.querySelectorAll("style, script").forEach((node) => node.remove());
  doc.querySelectorAll("img, picture, source, video, audio").forEach((node) => {
    const remote = /^(https?:)?\/\//i.test(node.getAttribute("src") || "");
    if (node.localName !== "img" || !remote) node.remove();
    else node.removeAttribute("srcset");
  });
  return doc.body.innerHTML;
}

export function extractEmails(value) {
  return String(value || "").match(/[^\s<>,;:"'()]+@[^\s<>,;:"'()]+/g) || [];
}

export function mailErrorText(error, fallback = "Something went wrong.") {
  const message = error?.data?.message || error?.message || fallback;
  return Array.isArray(message) ? message.join(", ") : String(message);
}

export function formatFullDate(value) {
  if (!value) return "";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "";
  return date.toLocaleString([], {
    day: "2-digit",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

export function withSubjectPrefix(prefix, subject) {
  const value = subject || "";
  return value.toLowerCase().startsWith(prefix.toLowerCase()) ? value : `${prefix} ${value}`.trim();
}

/** Compose fields for answering a message. `ownEmail` is left out of the recipients. */
export function replyPrefill(message, { ownEmail = "", outgoing = false, all = false } = {}) {
  const own = ownEmail.toLowerCase();
  const to = extractEmails(outgoing ? message.to : message.replyTo || message.from);
  const used = new Set([own, ...to.map((email) => email.toLowerCase())]);
  const cc = [];
  if (all) {
    for (const email of extractEmails(`${message.to}, ${message.cc}`)) {
      if (used.has(email.toLowerCase())) continue;
      used.add(email.toLowerCase());
      cc.push(email);
    }
  }
  return {
    to: to.join(", "),
    cc: cc.join(", "),
    subject: withSubjectPrefix("Re:", message.subject),
    html: `<br><br>On ${textToHtml(formatFullDate(message.date))}, ${textToHtml(message.from)} wrote:<br>${quotedBody(message)}`,
    inReplyTo: message.messageId || "",
    orderId: message.orderId || null,
  };
}

/** Loads a file already stored in the app so it can be attached. */
export async function storedFile(url, name) {
  const response = await fetch(/^https?:/i.test(url) ? url : `${ATTACHMENT_BASE_URL}${url}`);
  if (!response.ok) throw new Error(`"${name}" could not be loaded.`);
  const blob = await response.blob();
  return new File([blob], shortFileName(name || "file"), { type: blob.type || "application/octet-stream" });
}

function shortFileName(name) {
  if (name.length <= 150) return name;
  const dot = name.lastIndexOf(".");
  const extension = dot > 0 && name.length - dot <= 10 ? name.slice(dot) : "";
  return name.slice(0, 150 - extension.length) + extension;
}
