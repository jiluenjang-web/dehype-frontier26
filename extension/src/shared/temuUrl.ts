const localePrefix = /^\/([a-z]{2}(?:-[a-z]{2}(?:-[a-z]{4})?)?)(?=\/)/i;

export function temuLocalePrefix(pathname: string): string {
  return localePrefix.exec(pathname)?.[0] ?? "";
}

export function isSupportedTemuProductUrl(value: string): boolean {
  try {
    const url = new URL(value);
    return url.protocol === "https:" && (url.hostname === "temu.com" || url.hostname === "www.temu.com") &&
      /^\/[^/]+-g-\d+\.html$/i.test(url.pathname.slice(temuLocalePrefix(url.pathname).length));
  } catch {
    return false;
  }
}
