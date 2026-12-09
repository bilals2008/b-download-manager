/**
 * The note a reader copies into an AI assistant so it can drive the app.
 *
 * Short on purpose. An assistant needs three things: the switch to turn on, the
 * program to start, and the tool names it will find. Everything else — what a
 * tool returns, which fields a download has — it reads from the server itself.
 *
 * Every line here was run against the real `idm-mcp` server and a running app:
 * the door must be on, the program sits beside the app, and the number that
 * `list_downloads` prints is the id the other tools take.
 */
export const MCP_PROMPT = [
  "Use B Download Manager on this computer through its MCP server.",
  "",
  "1. B Download Manager must be open. If it is closed, ask me to start it.",
  '2. In B Download Manager, open Settings > Advanced and turn on "Let AI assistants drive this app". Ask me to do this when it is off.',
  "3. Start the program idm-mcp (idm-mcp.exe on Windows) as a stdio MCP server. It is installed in the same folder as the B Download Manager app.",
  "4. The server talks to the running app on 127.0.0.1:27500.",
  "5. Tools: list_downloads, add_download, pause_download, resume_download, remove_download, queue_status, check_queue.",
  "6. Call list_downloads first. The number it prints is the id the other tools take. Ask me before you remove a download, and delete a file from disk only when I say so.",
].join("\n");
