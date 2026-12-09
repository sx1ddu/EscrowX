export function cursorQuery(baseFilter = {}, cursor) {
  if (!cursor) return { ...baseFilter };
  return { ...baseFilter, _id: { $lt: cursor } };
}

export function toPage(rows, limit) {
  const hasMore = rows.length > limit;
  const items = hasMore ? rows.slice(0, limit) : rows;
  const nextCursor = hasMore ? String(items[items.length - 1]._id) : null;
  return { items, nextCursor };
}
