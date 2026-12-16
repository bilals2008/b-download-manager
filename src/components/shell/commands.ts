/**
 * Every action the top bar can dispatch. The screens that implement these
 * commands are built separately; keeping the names in one union stops the menu
 * data, the toolbar data and the app shell from drifting apart.
 */
export type ShellCommand =
  // Tasks
  | "add-download"
  | "add-torrent"
  | "torrents"
  | "add-batch"
  | "add-batch-clipboard"
  | "run-grabber"
  | "open-downloads-folder"
  | "drop-target"
  | "export-list"
  | "export-text"
  | "import-list"
  | "import-text"
  | "exit"
  // File
  | "stop"
  | "delete"
  | "resume"
  | "redownload"
  // Downloads
  | "command-palette"
  | "insights"
  | "pause-all"
  | "resume-all"
  | "stop-all"
  | "delete-completed"
  | "find"
  | "find-next"
  | "queue"
  | "mini-panel"
  | "scheduler"
  | "smart-rules"
  | "start-queue"
  | "stop-queue"
  | "speed-limiter-on"
  | "speed-limiter-off"
  | "speed-limiter-settings"
  | "speed-limiter-options"
  // View
  | "categories"
  | "options"
  | "arrange-order"
  | "arrange-name"
  | "arrange-size"
  | "arrange-status"
  | "arrange-eta"
  | "arrange-speed"
  | "arrange-last-try"
  | "arrange-path"
  | "toolbar-customize"
  | "toolbar-large"
  | "toolbar-small"
  | "toolbar-new"
  /** `toolbar-pack:<id>` switches the button bar to an installed pack. */
  | `toolbar-pack:${string}`
  // View > B Download Manager tray icon. Two switches, and the dialog of the
  // protocols the clipboard watch offers.
  | "tray-menu"
  | "tray-hidden"
  | "tray-customize-list"
  | "tray-dark-mode"
  | "font-reset"
  /** `font:<value>` picks a face from the list in the View menu. */
  | `font:${string}`
  | "language-en"
  /** `language:<code>` picks the language the window reads in. */
  | `language:${string}`
  // Help
  | "help-contents"
  | "tutorials"
  | "help-scheduler-queues"
  | "grabber-help"
  | "tip-of-the-day"
  | "whats-new"
  | "website"
  | "support"
  | "check-updates"
  | "about"
  | "tell-friend";
