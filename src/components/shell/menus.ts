import type { FontOption } from "@/lib/fonts";
import { commandShortcutLabel } from "@/lib/shortcuts";

import type { MenuRow } from "./menu-popup";
import type { ShellCommand } from "./commands";

/**
 * The key a menu row prints, taken from the shortcut registry so a rebind in
 * Settings shows up on the menu the next time it opens. The `?? undefined`
 * keeps a cleared row from printing "Not set" where a key should be.
 */
function key(command: ShellCommand): string | undefined {
  return commandShortcutLabel(command) ?? undefined;
}

export interface MenuDefinition {
  id: string;
  label: string;
  accessKey: string;
  rows: MenuRow<ShellCommand>[];
}

/** A toolbar pack the View > Toolbar group can switch to. */
export interface ToolbarMenuEntry {
  id: string;
  label: string;
}

/**
 * The menus of the reference download manager, read out of the string table
 * of the reference binary: the top level is Tasks, File, Downloads, View and
 * Help, and the groups below them ("Export", "Arrange files", "Toolbar",
 * "Speed Limiter") are nested menus in the original as well. Registration is
 * left out: this application is not licensed or ordered from anywhere.
 *
 * Built rather than written down, because the Font group lists the faces the
 * user can actually pick, imported ones included, and the Toolbar group lists
 * the packs installed beside the application.
 */
export function buildMenus(
  fonts: FontOption[],
  toolbars: readonly ToolbarMenuEntry[] = [],
): MenuDefinition[] {
  return [
  {
    id: "tasks",
    label: "Tasks",
    accessKey: "t",
    rows: [
      { command: "add-download", label: "Add new download...", shortcut: key("add-download") },
      { command: "add-torrent", label: "Add torrent..." },
      { command: "torrents", label: "Torrents", shortcut: key("torrents") },
      { command: "add-batch", label: "Add batch download..." },
      {
        command: "add-batch-clipboard",
        label: "Add batch download from clipboard",
      },
      { command: "run-grabber", label: "Run site grabber" },
      { command: "drop-target", label: "Show drop target", disabled: true },
      "separator",
      {
        command: "export-list",
        label: "Export",
        submenu: [
          { command: "export-list", label: "To B Download Manager export file", disabled: true },
          { command: "export-text", label: "To text file", disabled: true },
        ],
      },
      {
        command: "import-list",
        label: "Import",
        submenu: [
          { command: "import-list", label: "From B Download Manager export file", disabled: true },
          { command: "import-text", label: "From text file", disabled: true },
        ],
      },
      "separator",
      { command: "exit", label: "Exit", shortcut: "Alt+F4" },
    ],
  },
  {
    id: "file",
    label: "File",
    accessKey: "f",
    rows: [
      { command: "stop", label: "Stop Download", shortcut: key("stop") },
      { command: "delete", label: "Remove", shortcut: key("delete") },
      { command: "resume", label: "Download Now", shortcut: key("resume") },
      { command: "redownload", label: "Redownload" },
    ],
  },
  {
    id: "downloads",
    label: "Downloads",
    accessKey: "d",
    rows: [
      { command: "pause-all", label: "Pause All", shortcut: key("pause-all") },
      { command: "stop-all", label: "Stop All", shortcut: key("stop-all") },
      { command: "delete-completed", label: "Delete All Completed" },
      "separator",
      { command: "find", label: "Find", shortcut: key("find") },
      { command: "find-next", label: "Find Next", shortcut: key("find-next") },
      { command: "insights", label: "Insights..." },
      { command: "scheduler", label: "Scheduler..." },
      { command: "smart-rules", label: "Smart rules..." },
      "separator",
      { command: "options", label: "Options...", shortcut: key("options") },
      "separator",
      {
        command: "start-queue",
        label: "Start queue",
        shortcut: key("start-queue"),
        submenu: [{ command: "start-queue", label: "Start" }],
      },
      {
        command: "stop-queue",
        label: "Stop queue",
        shortcut: key("stop-queue"),
        submenu: [{ command: "stop-queue", label: "Stop" }],
      },
      {
        command: "speed-limiter-on",
        label: "Speed Limiter",
        submenu: [
          { command: "speed-limiter-on", label: "Turn on", disabled: true },
          { command: "speed-limiter-off", label: "Turn off", disabled: true },
          { command: "speed-limiter-settings", label: "Settings...", disabled: true },
          { command: "speed-limiter-options", label: "Options", disabled: true },
        ],
      },
    ],
  },
  {
    id: "view",
    label: "View",
    accessKey: "v",
    rows: [
      {
        command: "command-palette",
        label: "Command palette...",
        shortcut: key("command-palette"),
      },
      "separator",
      { command: "categories", label: "Hide categories" },
      { command: "queue", label: "Download queue", checkbox: true },
      {
        command: "mini-panel",
        label: "Floating downloads panel",
        checkbox: true,
      },
      "separator",
      {
        command: "arrange-order",
        label: "Arrange files",
        submenu: [
          { command: "arrange-order", label: "By Order Of Addition" },
          { command: "arrange-name", label: "By File Name" },
          { command: "arrange-size", label: "By Size" },
          { command: "arrange-status", label: "By Status" },
          { command: "arrange-eta", label: "By Time Left" },
          { command: "arrange-speed", label: "By Transfer Rate" },
          { command: "arrange-last-try", label: "By Last Try Date" },
          { command: "arrange-path", label: "By Save Path" },
        ],
      },
      {
        command: "toolbar-large",
        label: "Toolbar",
        submenu: [
          { command: "toolbar-customize", label: "Customize..." },
          { command: "toolbar-large", label: "Large Buttons", radio: true },
          { command: "toolbar-small", label: "Small Buttons", radio: true },
          "separator",
          { command: "toolbar-new", label: "Look for new toolbars..." },
          "separator",
          ...toolbars.map((toolbar) => ({
            command: `toolbar-pack:${toolbar.id}` as ShellCommand,
            label: toolbar.label,
            radio: true,
          })),
        ],
      },
      {
        command: "tray-menu",
        label: "B Download Manager tray icon",
        submenu: [
          { command: "tray-hidden", label: "Don't show", checkbox: true },
          { command: "tray-dark-mode", label: "Dark Mode support", checkbox: true },
          "separator",
          { command: "tray-customize-list", label: "Customize URL List..." },
        ],
      },
      {
        command: "language-en",
        label: "Language",
        submenu: [
          { command: "language:en", label: "English", radio: true },
          { command: "language:fr", label: "Français", radio: true },
          { command: "language:de", label: "Deutsch", radio: true },
          { command: "language:ar", label: "العربية", radio: true },
        ],
      },
      {
        command: "font-reset",
        label: "Font",
        submenu: [
          ...fonts.map((font) => ({
            command: `font:${font.value}` as ShellCommand,
            label: font.label,
            radio: true,
          })),
          "separator",
          { command: "font-reset", label: "Reset to default Font" },
        ],
      },
    ],
  },
  {
    id: "help",
    label: "Help",
    accessKey: "h",
    rows: [
      { command: "help-contents", label: "Help contents", shortcut: "F1", disabled: true },
      { command: "tutorials", label: "Tutorials", disabled: true },
      { command: "help-scheduler-queues", label: "Scheduler and queues" },
      { command: "grabber-help", label: "Grabber Help", disabled: true },
      { command: "tip-of-the-day", label: "Tip of the Day..." },
      { command: "whats-new", label: "What's new..." },
      "separator",
      { command: "website", label: "B Download Manager Home Page" },
      { command: "support", label: "Contact B Download Manager Support", disabled: true },
      { command: "check-updates", label: "Check for updates..." },
      "separator",
      { command: "about", label: "About B Download Manager..." },
      { command: "tell-friend", label: "Tell a friend" },
    ],
  },
  ];
}
