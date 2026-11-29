# claude_mods

A collection of mods for [Claude Code](https://claude.com/claude-code). Each mod lives in its own folder under `plugins/`.

| Mod | What it does |
| --- | --- |
| [`pokemon-agents`](plugins/pokemon-agents) | A `/pokemon` side pane where the main agent and every subagent is an animated pixel-art Pokémon, with the tool it is using under it. |
| [`campaign-panel`](plugins/campaign-panel) | A pane with the current phase, line budget, test count, criteria and the last `check.sh` result of a `Plan.md` campaign. |

## campaign-panel

| Command | What it does |
| --- | --- |
| `/campaign` | Open the panel and refresh it |
| `/campaign theme [name]` | Pick `auto` (follows `/theme`), `tokyo-night`, `catppuccin`, `pokemon` or `stardew`; with no name, the next one |
| `/campaign layout [compact\|boxed]` | Pick a layout; with no name, the other one |

- With the pane focused, `1` to `5` hide or show a section and `r` refreshes. Theme, layout and hidden sections are remembered.
- The Tips section suggests up to four things to type at the prompt, such as `/compact` when context passes 80%, `/code-review` when files have changed, or the next open task. It only shows them; you run them.
- A pop-up appears when `check.sh` fails, and when added lines, context, 5-hour usage or weekly usage pass 80%.
- The status line keeps the phase, last check and task count in view while the pane is closed.
- Context and cost trend lines cover the current session, one reading per turn.
- Without a `Plan.md`, the panel shows the branch, last commit and changed files.
- `tokyo-night`, `catppuccin` and `pokemon` set text colours only and may be hard to read on a light terminal. `stardew` paints its own background. It is inspired by Stardew Valley's menus and uses no game art, logos or fonts.

## Install a mod

In a Claude Code terminal session:

```
/plugin install pokemon-agents --marketplace DarrenLMH1102/claude_mods
/plugin install campaign-panel --marketplace DarrenLMH1102/claude_mods
```

Answer `y` to add the marketplace, then pick a scope (user scope keeps the mod active in every session). The mod is active right away.

From a shell:

```
claude plugin install pokemon-agents --marketplace DarrenLMH1102/claude_mods
claude plugin install campaign-panel --marketplace DarrenLMH1102/claude_mods
```

In the desktop app, where `/plugin` does not run: click **+** next to the prompt box, then **Plugins**, **Add marketplace** with `DarrenLMH1102/claude_mods`, then **Add plugin**.

## Add a new mod (for the maintainer)

1. Put the mod in `plugins/<mod-name>/` (with its own `.claude-plugin/plugin.json`, `hooks/`, ...).
2. Add an entry to `plugins` in `.claude-plugin/marketplace.json` with `"source": "./plugins/<mod-name>"`.
3. Add a row to the table above.
