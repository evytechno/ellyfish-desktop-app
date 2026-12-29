import { authApiFetch } from "$lib/api/client";
import { API_ROUTES } from "$lib/constants/apiRoutes";

const MAIL_TIMEOUT = 45000;

export function mailFetch(path, options = {}) {
  return authApiFetch(`${API_ROUTES.MAIL}${path}`, {
    timeout: MAIL_TIMEOUT,
    ...options,
  });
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
