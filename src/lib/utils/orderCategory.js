export function orderCategoryLabel(order) {
  return order?.categoryPath || order?.category || "";
}

export function orderAttributeRows(order) {
  return (order?.orderAttributes || []).filter((row) => row?.value);
}

export function orderAttributeText(order) {
  return orderAttributeRows(order)
    .map((row) => `${row.attributeName || row.name || "Attribute"}: ${row.value}`)
    .join(", ");
}
