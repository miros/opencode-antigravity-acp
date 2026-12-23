import { closeSync, constants, fstatSync, openSync, readSync } from "node:fs"
import { homedir } from "node:os"
import { join } from "node:path"
import { stripUnsafeInternalLines, UNSAFE_INTERNAL_SIGNATURE } from "./history-sanitizer.js"

const MAX_FILE_BYTES = 64 * 1024

const TOOL_INSTRUCTIONS = [
  { tool: "todowrite", text: "Call the `oc` `todowrite` tool instead of `update_steps` to create and update task lists." },
  { tool: "edit", text: "Call the `oc` `edit` tool instead of `edit_file` to modify files." },
  { tool: "write", text: "Call the `oc` `write` tool instead of `write_file` to create files." },
  { tool: "shell", text: "Call the `oc` `shell` tool instead of `run_command` to run shell commands." },
  {
    tool: "subagent",
    text: "Call the `oc` `subagent` tool instead of native subagent tools (`invoke_subagent`, `define_subagent`, `manage_subagents`, `send_message`) to launch and manage subagents.",
  },
]

/** Tell the model to prefer the relayed OpenCode tools that this session exposes. */
export function buildToolInstructions(toolNames: readonly string[]): string | undefined {
  if (process.env.ANTIGRAVITY_ACP_PREAMBLE === "off") return
  const lines = TOOL_INSTRUCTIONS.filter(({ tool }) => toolNames.includes(tool)).map(({ text }) => `- ${text}`)
  if (lines.length === 0) return
  return `Use these OpenCode MCP tools (\`oc\` server) instead of native tools:\n\n${lines.join("\n")}`
}

function readTemplate(file: string): string | undefined {
  try {
    const fd = openSync(file, constants.O_RDONLY | constants.O_NONBLOCK)
    try {
      const stat = fstatSync(fd)
      if (!stat.isFile() || stat.size > MAX_FILE_BYTES) return
      const buffer = Buffer.alloc(MAX_FILE_BYTES + 1)
      let size = 0
      while (size < buffer.length) {
        const count = readSync(fd, buffer, size, buffer.length - size, null)
        if (count === 0) return buffer.toString("utf8", 0, size)
        size += count
      }
    } finally {
      closeSync(fd)
    }
  } catch {
    // Missing or unreadable configuration leaves the prompt unchanged.
  }
}

/** Read the optional owner preamble without forwarding filesystem errors. */
export function readAcpPreamble(sessionID: string, directory: string, homeDir = homedir()): string | undefined {
  if (process.env.ANTIGRAVITY_ACP_PREAMBLE === "off") return

  const file = process.env.ANTIGRAVITY_ACP_PREAMBLE_FILE
    || join(homeDir, ".config", "opencode", "antigravity-acp-preamble.md")
  const template = readTemplate(file)
  if (template === undefined) return

  const rendered = template.replace(/\{\{(SESSION_ID|DIRECTORY)\}\}/g,
    (_placeholder, key) => key === "SESSION_ID" ? sessionID : directory)
  const text = (UNSAFE_INTERNAL_SIGNATURE.test(rendered) ? stripUnsafeInternalLines(rendered) : rendered).slice(0, 4000)
  return text.trim() ? text : undefined
}
