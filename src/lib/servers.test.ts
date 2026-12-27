/**
 * Tests for reading typed commands and pasted MCP configurations.
 */

import { describe, expect, it } from "vitest"

import {
  joinCommand,
  parseServers,
  safeName,
  splitCommand,
} from "@/lib/servers"

describe("commands", () => {
  it("keeps quoted words together in both directions", () => {
    const words = splitCommand(`npx -y "C:/My Files/x" --name='a b'`)
    expect(words).toEqual(["npx", "-y", "C:/My Files/x", "--name=a b"])
    expect(splitCommand(joinCommand(words))).toEqual(words)
    expect(splitCommand("C:\\tools\\run.exe a")[0]).toBe("C:\\tools\\run.exe")
    expect(splitCommand("  ")).toEqual([])
  })

  it("makes names every agent accepts", () => {
    expect(safeName(" My Server! ")).toBe("My-Server")
  })
})

describe("pasted configurations", () => {
  it("reads the common formats", () => {
    const [local, web] = parseServers(`{"mcpServers": {
      "files": {"command": "npx", "args": ["-y", "x"], "env": {"KEY": "1"}},
      "docs": {"type": "sse", "url": "https://a.b", "headers": {"X": "y"}}}}`)
    expect(local).toMatchObject({
      name: "files",
      command: "npx",
      args: ["-y", "x"],
      values: { KEY: "1" },
    })
    expect(web).toMatchObject({
      url: "https://a.b",
      command: "",
      sse: true,
      values: { X: "y" },
    })
    expect(
      parseServers(`"a": {"command": ["node", "b.js"]},`)[0]
    ).toMatchObject({ name: "a", command: "node", args: ["b.js"] })
  })

  it("explains what is wrong", () => {
    expect(() => parseServers("nope")).toThrow("not valid JSON")
    expect(() => parseServers("{}")).toThrow("No MCP server")
  })
})
