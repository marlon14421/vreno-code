/**
 * Reads the changelog that is built into the app, so news are available without a network.
 */

export interface Release {
  version: string
  topics: { title: string; items: string[] }[]
}

export function parseChangelog(text: string): Release[] {
  const releases: Release[] = []
  for (const line of text.split(/\r?\n/)) {
    const [, marker, content] = /^(##|###|-) (.+)$/.exec(line) ?? []
    if (marker === "##") releases.push({ version: content, topics: [] })
    const topics = releases.at(-1)?.topics
    if (marker === "###") topics?.push({ title: content, items: [] })
    if (marker === "-") topics?.at(-1)?.items.push(content)
  }
  return releases
}

export function shouldShowNews(
  version: string,
  seen: string | undefined,
  isNewUser: boolean
) {
  return !isNewUser && seen !== version
}
