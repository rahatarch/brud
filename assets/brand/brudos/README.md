# BrudOS

Turn existing app features into AI-ready capabilities. The brand is monochrome first: black, white and one guarded accent, Signal Amber.

## The mark: "The Bridge"

A geometric B made of two separate modules (your app and the AI/plugin side) joined only by a single Signal Amber block on the left edge—**the bridge**. Every call crosses that bridge, keeping the two halves cleanly separated while forming one recognizable mark.

- **Full color** (`brudos-logo.svg`): halves in `ink`, bridge in `amber`. Use this by default.
- **Black** (`brudos-logo-black.svg`): print, one-color, and anywhere amber is not available. Here the bridge uses `ink`.
- **White** (`brudos-logo-white.svg`): on dark grounds such as GitHub dark, terminals and the dark theme.
- Built on a 64-unit grid in 4-unit steps, so it stays crisp at 16px (1px = 4 units).
- Clear space: at least `space-8` around the mark at 64px, scaling with it.
- Don't: recolor the modules, add gradients, shadows or outlines, rotate it, or color anything other than the gate.

## Color

- `ink` on `surface` carries everything. Use `muted` for secondary text.
- `amber` is a signal, not a theme color. Use it for the gate, focus rings and at most one highlight per screen. It is never text on a light surface (1.6:1). Use `amber-text` instead (5.5:1).
- `allowed` and `blocked` are only for the activity feed and permission states. Always pair them with a word or icon, never color alone.
- There are no gradients and no blue-purple.

## Type

- Inter for interface and display text, and JetBrains Mono for code, commands and identifiers. Both are loaded from Google Fonts.
- Headlines are short and bold. Body text is set in `body` (15/24).

## Voice

Write plain and direct, with no jargon. Say what it does: "Keep your code. Let AI agents use it safely." Avoid AI clichés: brains, sparkles, robots, circuit boards and chat bubbles.

## Shape

The default corner is `radius-none`, giving square, engineered edges. `radius-full` is only for pills, echoing the mark's round ends. Lay things out on a 4px grid.
