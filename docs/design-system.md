# OpsFlow design system

This document is a requirement for every phase. The token source is [globals.css](../apps/web/app/globals.css).

## Identity

OpsFlow is a workspace for enterprise operations. Use graphite, warm off-white, and a restrained teal accent. The three-layer mark represents the workspace structure. Use it at 20 pixels inside a square tile. Reserve artwork for entry screens.

## Tokens

| Token | Light | Dark | Application |
| --- | --- | --- | --- |
| Canvas | #f6f7f5 | #161a19 | Workspace background |
| Surface | #ffffff | #1d2321 | Tables, forms, cards, and dialogs |
| Subtle | #eef2ef | #272f2b | Hover and subdued backgrounds |
| Text | #18221e | #edf4ef | Primary content |
| Muted | #53635b | #a7b8ae | Supporting copy |
| Border | #dce4de | #35423b | Dividers and panel boundaries |
| Input border | #9aa9a0 | #687d71 | Contrast for interactive fields |
| Sidebar | #f1f4f1 | #1a201d | Navigation rail and table headings |
| Accent | #176353 | #80d6bd | Primary actions and focus |
| Accent hover | #115143 | #a1e9d2 | Hover state for primary actions |
| On accent | #ffffff | #122720 | Text and icons on primary actions |
| Accent surface | #e5f2ec | #243d34 | Selection, confirmation, and avatar backgrounds |
| Danger | #a52c37 | #ffadb5 | Errors and destructive actions |
| Danger surface | #fbecee | #49272b | Error feedback backgrounds |
| Pending | #745414 | #f6d28a | Pending status text |
| Pending surface | #fff1ce | #473820 | Pending status background |

Use Geist Sans. Default body text is 14 pixels with a 1.5 line height. Use 12–13 pixels for metadata and controls, 17–19 pixels for section titles and 26–36 pixels for page titles. Keep numerals tabular when values align. Spacing uses a 4-pixel base with 8, 12, 16, 24 and 32 pixel steps. Use 7-pixel control corners and 10-pixel panel corners. Reserve elevated shadows for overlays.

## Navigation and interactions

The workspace selector identifies the tenant before the primary navigation. Keep top-level navigation and breadcrumbs consistent and use a filled surface plus a teal marker for the current destination. Ctrl/⌘+K opens navigation search. Escape closes dialogs and returns focus to the trigger. Use buttons for actions and links for navigation. Block duplicate submissions while requests are pending and expose errors next to the action.

## Forms and tables

Use explicit visible labels, a compact vertical form pattern and a single primary action. Confirm destructive actions with the affected record name. Tables use semantic column headers, a keyboard-operable sort control with sort state, live result counts, explicit pagination, and row actions labelled for screen readers. Put search and filters near their table. On compact screens, move secondary columns into a stacked summary inside the first cell and keep row actions visible. Show an actionable empty state and preserve context when a request fails.

## Accessibility and responsive behavior

Use the focus token for a visible 2-pixel outline. Pair status colors with text. Give icon-only controls accessible names and maintain at least a 24-pixel target with larger common controls. Respect the system color preference by default and honor reduced motion. The sidebar overlays the workspace at widths up to 960 pixels. Stack overview panels at 920 pixels and stack metrics below 500 pixels. Verify the tab order and page overflow at desktop, tablet and mobile widths.

## Public website and accounts

Use the same Geist typography and workspace brand on the public site and account screens. Public hero headings can scale from 44 to 76 pixels. Present product previews as real interface captures and label seeded data. Keep available workspace capabilities separate from the planned procurement lifecycle. Public section links and account actions should remain accessible in the compact navigation.

Use a centered account card, a clear home link, and a persistent theme control. Give inputs visible labels and keep errors next to the forms that produced them. Section entrance motion uses a short opacity and position transition, with content visible before any JavaScript runs. Honor reduced-motion preferences for both transitions and anchor scrolling.

## References

- Compact navigation, real labels and keyboard-first interaction. [Linear](https://linear.app/)
- Short paths from workspace context to operational tasks. [Ramp procurement](https://ramp.com/procurement)
- Semantic tables, row actions and accessible sorting. [IBM Carbon data table](https://www.carbondesignsystem.com/building-blocks/core/components/data-table/guidelines)
- Consistent density, clear focus, responsive checks and semantic colors. [UI/UX Pro Max](https://github.com/nextlevelbuilder/ui-ux-pro-max-skill)
- Product-specific typography, grounded copy and a distinct composition. [Frontend Design](https://github.com/anthropics/skills/tree/main/skills/frontend-design)
- Real interface previews paired with concise, role-specific product explanations. [Attio](https://attio.com/)
