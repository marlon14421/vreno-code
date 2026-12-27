/**
 * Finds the word after an @ sign and ranks files, folders and chats for it.
 */

import type { Chat, ProjectFile } from "@/lib/types"

const LIMIT = 40
const RECENT_CHATS = 3

export interface MentionQuery {
  start: number
  end: number
  text: string
}

export type Mention =
  { type: "chat"; chat: Chat } | { type: "file"; file: ProjectFile }

export function findMention(text: string, caret: number): MentionQuery | null {
  const match = /(?:^|\s)@([^\s"@]*)$/.exec(text.slice(0, caret))
  if (!match) return null
  return { start: caret - match[1].length - 1, end: caret, text: match[1] }
}

export function rankMentions(
  query: string,
  files: ProjectFile[],
  chats: Chat[]
): Mention[] {
  const search = query.toLowerCase()
  const foundChats = chats
    .filter(({ title }) => title.toLowerCase().includes(search))
    .slice(0, search ? LIMIT : RECENT_CHATS)
    .map((chat): Mention => ({ type: "chat", chat }))
  const foundFiles = files
    .map((file) => ({ file, rank: rank(file, search) }))
    .filter((entry) => entry.rank < 4)
    .sort((a, b) => a.rank - b.rank)
    .slice(0, LIMIT)
    .map(({ file }): Mention => ({ type: "file", file }))
  return search
    ? [...foundFiles, ...foundChats].slice(0, LIMIT)
    : [...foundChats, ...foundFiles]
}

function rank({ path }: ProjectFile, search: string) {
  const plain = path.toLowerCase()
  if (!search) return plain.includes("/") ? 4 : 0
  if (search.endsWith("/")) {
    const isChild =
      plain.startsWith(search) && !plain.slice(search.length).includes("/")
    return isChild ? 0 : 4
  }
  const name = plain.slice(plain.lastIndexOf("/") + 1)
  if (plain === search || name === search) return 0
  if (name.startsWith(search)) return 1
  if (name.includes(search)) return 2
  return plain.includes(search) ? 3 : 4
}

export function insertMention(
  text: string,
  query: MentionQuery,
  path: string | null
) {
  const word = path ? `@${/\s/.test(path) ? `"${path}"` : path} ` : ""
  return {
    text: text.slice(0, query.start) + word + text.slice(query.end),
    caret: query.start + word.length,
  }
}

export function openFolder(text: string, query: MentionQuery, path: string) {
  const word = `@${path}/`
  return {
    text: text.slice(0, query.start) + word + text.slice(query.end),
    caret: query.start + word.length,
  }
}
