/**
 * The note a reader copies into an AI assistant so it can drive the app.
 *
 * Short on purpose. An assistant needs three things: the switch to turn on, the
 * program to start, and the tool names it will find. Everything else — what a
 * tool returns, which fields a download has — it reads from the server itself.
 */
export const MCP_PROMPT = [
  "Use B Download Manager on this computer through its MCP server.",
  "",
  '1. In B Download Manager, open Settings > Advanced and turn on "Let AI assistants drive this app".',
  "2. Start the program idm-mcp, installed beside the B Download Manager app, as a stdio MCP server.",
  "3. It talks to the running app on 127.0.0.1:27500.",
  "4. Tools: list_downloads, add_download, pause_download, resume_download, remove_download, queue_status, check_queue.",
  "5. Call list_downloads first to see the download list, and ask me before you remove a download or delete a file.",
].join("\n");
