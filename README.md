# claude_mods

A collection of mods for [Claude Code](https://claude.com/claude-code). Each mod lives in its own folder under `plugins/`.

| Mod | What it does |
| --- | --- |
| [`pokemon-agents`](plugins/pokemon-agents) | A `/pokemon` side pane where the main agent and every subagent is an animated pixel-art Pokémon, with the tool it is using under it. |
| [`campaign-panel`](plugins/campaign-panel) | A pane with the current phase, line budget, test count, criteria and the last `check.sh` result of a `Plan.md` campaign. |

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
