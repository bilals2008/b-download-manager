# Smart download rules

Smart rules decide what happens to a **new** download before it starts: the
folder it lands in, the category it is filed under, whether it waits in the
download queue, its own speed limit and its connection count. A rule reads the
file's name, the link's host and — when the probe found it — the file's size.

Open the manager from **Downloads → Smart rules…**.

## A rule

- **Name** — the label the list and the preview show. Two rules may not share
  one.
- **Priority** — higher wins. The list is drawn in execution order, so the top
  row is the first rule read.
- **Conditions** — at least one: file type, web address or file size. A rule
  can ask for all of them (`match all`) or any one of them (`match any`).
- **Actions** — any of: a destination folder, a category, the download queue, a
  per-download speed limit and a connection count. Empty actions change
  nothing.

### Conditions

| Condition | What it reads | Notes |
|---|---|---|
| File type | The extension after the last dot | Custom extensions are allowed; case does not matter; `.MP4`, `*.mp4` and `mp4` are the same |
| Web address | The link's host | A domain covers itself and its subdomains: `example.com` matches `cdn.example.com`, never `notexample.com` |
| File size | The size the probe reported | Smaller than, larger than, or between two bounds, in megabytes |

## Precedence and conflicts

1. Disabled rules are skipped entirely.
2. Enabled rules are read highest priority first.
3. Two rules with the same priority keep the order they are stored in.
4. **The first rule whose conditions match acts. Later matches do not stack** —
   a second matching rule does not merge its folder with the first one's speed
   limit.

The test panel names the winning rule and lists every other rule that matched,
so a priority conflict is visible instead of guessed at. Reordering the list
swaps priorities; the priority field can also be typed.

When no rule matches, the start keeps exactly what it had: the destination the
dialog or hand-over chose, its category folder, the normal connection count and
no per-download cap. That is the default behaviour, and rules never take it
away.

## Missing metadata

A fact the start does not have is **unknown**, never a match:

- A size condition with no known size reports *unknown* and does not pass.
  A rule that requires all conditions therefore does not match; an `any` rule
  can still match on its other conditions.
- A host condition on an address the engine cannot read reports *unknown*.

The Add URL dialog sends the size its probe found. A browser hand-over, a batch
and the site grabber have no probe, so their size is unknown and only rules
without a size condition can match them.

## Safety

- Extensions are cleaned to lower-case tokens of letters, digits, `+`, `_` and
  `-`; hosts are parsed to a bare domain; a category is a name, never a path.
- A destination folder must be **absolute** and must not contain `..`. A
  relative path or one that climbs out is dropped when the rule is saved, which
  leaves the start on its own destination.
- Rules are cleaned at the boundary (`set_smart_rules`) and again when the
  settings file is read, so a hand-edited file cannot smuggle a bad folder or a
  rule with no condition into a start.
- A rule only changes the start that is being created. It never moves a file,
  edits an existing row or rewrites the global settings.

## Where it lives

- `src-tauri/src/rules/` — the model, the evaluator and their tests. The
  evaluator is pure and deterministic: same rules, same facts, same answer.
- `src-tauri/src/settings_store.rs` — `smartRules` in the engine's versioned
  `settings.json`. An older file has no field, which reads as an empty list:
  the old behaviour. The file is loaded during setup, before the bridge binds,
  so a hand-over at start-up meets the reader's rules.
- `src-tauri/src/actions/mod.rs` — every ordinary start (Add URL, the browser
  bridge, a batch, the grabber, a gallery) evaluates the rules after the final
  address is known and before the destination is checked. The rule's folder is
  applied after the category folder, so it is the last word; the rule's
  category, queue, speed and connections are applied before the engine job is
  created.
- `src-tauri/src/commands/rules.rs` — `smart_rules`, `set_smart_rules` and
  `preview_smart_rules`. The preview accepts the window's unsaved draft, which
  is how a rule is tested before it is saved.
- `src/lib/smart-rules.ts` — the same shapes for the window, plus validation and
  the display sentences.
- `src/components/rules/` — the manager: list, editor, condition and action
  builders, and the sample tester.
- `src/components/workspace/use-add-download-form.tsx` — asks the saved rules
  what they would do with the link and shows it before the start.

Video jobs (the media pipeline) are not ordinary starts and keep their own
routing; rules do not rewrite their tracks or their folder.

## Testing a rule

The panel at the bottom of the manager takes a sample URL, file name and size
(leave the size empty for an unknown one). It runs the same evaluator a real
start uses and reports:

- the winning rule and its priority;
- every other rule that matched but lost;
- each condition with *Pass*, *No* or *Unknown* and what the sample made of it;
- the actions that would be applied.

Nothing is downloaded, and the sample is never saved.

## Files over the limit

The manager is split by responsibility: `rules-dialog.tsx` is the shell,
`rules-list.tsx` the order, `rule-editor.tsx` the form, `rule-conditions.tsx`
and `rule-actions.tsx` the two builders, `rule-tester.tsx` the preview and
`use-rules.ts` the state. No file is near the 800-line limit.
