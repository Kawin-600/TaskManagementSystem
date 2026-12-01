export function pageItems<T>(items: T[], requestedPage: number, size = 5) {
  const pages = Math.max(1, Math.ceil(items.length / size));
  const page = Math.min(Math.max(0, requestedPage), pages - 1);
  return { items: items.slice(page * size, (page + 1) * size), page, pages };
}
