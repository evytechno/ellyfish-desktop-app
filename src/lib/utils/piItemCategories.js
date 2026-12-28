import { writable } from "svelte/store";
import { authApiFetch } from "$lib/api/client";
import { API_ROUTES } from "$lib/constants/apiRoutes";

export const piItemCategories = writable([]);
let loadedAt = 0;
let pending = null;

export function loadPiItemCategories() {
  if (pending) return pending;
  if (loadedAt && Date.now() - loadedAt < 60000) return Promise.resolve();
  pending = authApiFetch(`${API_ROUTES.ORDER_PAYMENT}/item-categories`)
    .then((data) => {
      piItemCategories.set(Array.isArray(data) ? data : []);
      loadedAt = Date.now();
    })
    .catch(() => {})
    .finally(() => {
      pending = null;
    });
  return pending;
}
