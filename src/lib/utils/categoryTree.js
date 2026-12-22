export function flattenCategoryTree(nodes, depth = 0, excludeIds = new Set()) {
  const rows = [];
  for (const node of nodes || []) {
    if (excludeIds.has(Number(node.id))) continue;
    const level = node.level || depth + 1;
    rows.push({
      id: node.id,
      name: node.name,
      path: node.path || node.name,
      level,
      label: `${"— ".repeat(depth)}${node.name}`,
    });
    if (node.children?.length) {
      rows.push(
        ...flattenCategoryTree(node.children, depth + 1, excludeIds),
      );
    }
  }
  return rows;
}

export function findCategoryInTree(nodes, id) {
  const targetId = Number(id);
  for (const node of nodes || []) {
    if (Number(node.id) === targetId) return node;
    const found = findCategoryInTree(node.children, targetId);
    if (found) return found;
  }
  return null;
}

export function collectDescendantIds(node) {
  const ids = [];
  for (const child of node?.children || []) {
    ids.push(Number(child.id), ...collectDescendantIds(child));
  }
  return ids;
}

export function categoryLevelLabel(level) {
  const value = Number(level) || 1;
  if (value === 1) return "Main category";
  if (value === 2) return "Sub category";
  if (value === 3) return "Size / Type";
  return `Level ${value}`;
}
