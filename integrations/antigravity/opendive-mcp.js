#!/usr/bin/env node
/**
 * OpenDive MCP Server for Google Antigravity
 * Exposes OpenDive desktop control (via opensky-cli) as MCP tools over stdio.
 *
 * Add to Antigravity MCP config:
 * {
 *   "mcpServers": {
 *     "opendive": {
 *       "command": "node",
 *       "args": ["<path-to-OpenDive>/integrations/antigravity/opendive-mcp.js"]
 *     }
 *   }
 * }
 */
const { execFile } = require("node:child_process");
const path = require("node:path");
const readline = require("node:readline");

const cliPath = path.resolve(__dirname, "../../bin/opensky-cli.js");

function runOpenDive(prompt) {
  return new Promise((resolve) => {
    execFile(
      process.execPath,
      [cliPath, "--json", prompt],
      { timeout: 90000, windowsHide: true },
      (err, stdout, stderr) => {
        resolve({
          ok: !err,
          stdout: (stdout || "").trim(),
          stderr: (stderr || "").trim(),
        });
      },
    );
  });
}

const tools = [
  {
    name: "opendive_run",
    description:
      "Send a natural language desktop command or screen question to OpenDive (e.g. 'open chrome', 'scroll down', 'what is on screen?').",
    inputSchema: {
      type: "object",
      properties: {
        command: {
          type: "string",
          description: "The desktop command or question to run in OpenDive.",
        },
      },
      required: ["command"],
    },
  },
];

function send(msg) {
  process.stdout.write(JSON.stringify(msg) + "\n");
}

const rl = readline.createInterface({ input: process.stdin });
rl.on("line", async (line) => {
  if (!line.trim()) return;
  let req;
  try {
    req = JSON.parse(line);
  } catch {
    return;
  }
  const { id, method, params } = req;
  if (method === "initialize") {
    return send({
      jsonrpc: "2.0",
      id,
      result: {
        protocolVersion: "2024-11-05",
        capabilities: { tools: {} },
        serverInfo: { name: "opendive-mcp", version: "0.9.17-opendive.1" },
      },
    });
  }
  if (method === "tools/list") {
    return send({ jsonrpc: "2.0", id, result: { tools } });
  }
  if (method === "tools/call" && params?.name === "opendive_run") {
    const command = String(params?.arguments?.command || "").trim();
    if (!command) {
      return send({
        jsonrpc: "2.0",
        id,
        result: {
          isError: true,
          content: [{ type: "text", text: "Missing command argument." }],
        },
      });
    }
    const res = await runOpenDive(command);
    return send({
      jsonrpc: "2.0",
      id,
      result: {
        isError: !res.ok,
        content: [
          {
            type: "text",
            text: res.stdout || res.stderr || "Done.",
          },
        ],
      },
    });
  }
  if (id !== undefined) {
    send({
      jsonrpc: "2.0",
      id,
      error: { code: -32601, message: `Method not found: ${method}` },
    });
  }
});
