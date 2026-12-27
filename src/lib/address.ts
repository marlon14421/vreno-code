/**
 * Turns text typed into the address bar into a web address.
 */

const LOCAL = /^(localhost|127\.|10\.|192\.168\.|\[::1\])/i

export function toAddress(input: string): string | null {
  const text = input.trim()
  if (!text) return null
  if (/^https?:\/\//i.test(text)) return text
  if (LOCAL.test(text)) return `http://${text}`
  if (!/\s/.test(text) && /^[^/?#]+\.[a-z]{2,}(:\d+)?([/?#]|$)/i.test(text)) {
    return `https://${text}`
  }
  return `https://duckduckgo.com/?q=${encodeURIComponent(text)}`
}
