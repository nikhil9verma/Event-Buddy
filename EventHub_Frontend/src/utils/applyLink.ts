/** Only http(s) links are opened, so a bad link can never run script in the page. */
export function safeApplyUrl(link?: string | null): string | null {
  if (!link) return null
  try {
    const url = new URL(link)
    return url.protocol === 'http:' || url.protocol === 'https:' ? url.href : null
  } catch {
    return null
  }
}
