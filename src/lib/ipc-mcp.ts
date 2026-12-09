/**
 * The door the MCP server of the download manager talks through.
 *
 * Off by default. When it is off the bridge refuses every assistant route with
 * a sentence, and the extension's own routes are unaffected. Under the door
 * are the separate permissions: what an assistant may do to a download.
 */

import { invoke } from "@/lib/ipc";

/** What an assistant may do, in the order the Advanced page shows it. */
export interface McpOptions {
  /** The door itself. */
  enabled: boolean;
  /** Start a new download. */
  add: boolean;
  /** Pause or resume a download. */
  control: boolean;
  /** Take a download out of the list. */
  remove: boolean;
  /** Delete a finished file from disk. */
  delete: boolean;
}

/** Whether an AI assistant may drive the app. */
export function mcpEnabled(): Promise<boolean> {
  return invoke<boolean>("mcp_enabled");
}

/** Turn the MCP door on or off. */
export function setMcpEnabled(enabled: boolean): Promise<boolean> {
  return invoke<boolean>("set_mcp_enabled", { enabled });
}

/** Every permission under the door, as the engine keeps them. */
export function mcpOptions(): Promise<McpOptions> {
  return invoke<McpOptions>("mcp_options");
}

/** Turn one permission under the door on or off. */
export function setMcpOption(
  option: keyof McpOptions,
  enabled: boolean,
): Promise<McpOptions> {
  return invoke<McpOptions>("set_mcp_option", { option, enabled });
}
