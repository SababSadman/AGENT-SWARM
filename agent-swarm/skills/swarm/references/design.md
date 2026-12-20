# Design and layout work

Use this for anything the user will look at: new pages, redesigns, layout fixes, type, motion, design reviews.

## Pick one lead, then add helpers only as needed

Each design skill brings its own taste. Two leads on one job give conflicting advice and cost twice the tokens. Choose the lead from the first table. Load a helper at the step that needs it, not up front.

| Job | Lead |
|---|---|
| Fix a broken or untidy layout | `21st-ui-review` |
| New website, landing page or portfolio | `taste-skill:design-taste-frontend` |
| New screen or component in an existing React app | `21st-ui-build` |
| Redesign a screen using how real apps do it | `mobbin:redesign-screen` |
| Direction undecided, user wants options | `21st-ui-explore`, or a design canvas if they want to compare visually |
| Mock-up or prototype, not code | Design canvas |
| Match a reference image or site | `design-dna` |
| Figma file involved | The Figma skill for that job |
| Native mobile app screen | `ui-ux-pro-max` |
| None of these fit, or the lead is not installed | `frontend-design` |

| Need | Helper |
|---|---|
| Choose and install fonts | `fontpool-typography` |
| Look up palettes, styles, UX rules, chart types | `ui-ux-pro-max` (search its data, do not read it all) |
| See how real products solve a screen or flow | `mobbin:search` |
| Find a ready-made component | `21st-cli-use` |
| Page wording | `taste-skill:taste-copywriting` |
| Motion | The matching `gsap-*` skill, or `genjutsu:cast` for a showpiece |
| 3D | The matching `threejs-*` skill |
| Charts | `dataviz` |

Any other installed skill, Claude's own included, is fair game when its description fits the job better. If one named here is missing or needs a sign-in, use the next best and mention it in the report. Do not stop for it.

**Design canvas** means Claude's Design artifact type. Call the claude-artifacts `guide` tool with intent `design` and follow its answer.

The user's brand, existing design system and explicit wishes outrank every skill.

## Who does it

- **Opus** sets the direction and does new designs and redesigns. **Sonnet** does small visual fixes.
- **One model owns the look.** Do not split one page's styling between workers. Separate pages can run in parallel once colours, type, spacing and shared components are fixed and written into every brief.
- **Sol** is good for what sits behind the design: form logic, data, tests.
- **Terra** gives a second look at screenshots on larger jobs.
- Tell a Claude worker which lead skill to load, by name. Codex workers may not have these skills, so put the rules they need in the brief.

## Fixing a layout

1. **See it first.** Take screenshots at 390, 768 and 1440 pixels wide. Never fix a layout from the code alone.
2. **Find the cause.** List what is wrong, biggest first: overflow, overlap, alignment, spacing, hierarchy, contrast, tap size. Several symptoms often share one cause, such as a fixed width or a missing wrap.
3. **Fix the cause in the smallest place.** Use the project's own spacing and components. Do not restyle what already works.
4. **Look again** at all three widths, with long text and empty states if the page can have them. Compare with the first screenshots and check that nothing else moved.

## Before calling it done

- Screenshots checked at all three widths. No sideways scrolling.
- Text contrast is readable, keyboard focus is visible, and reduced motion is respected.
- Real words, no placeholder text, no invented claims or testimonials.
- Fonts actually load, not just named in the CSS.

If you could not take screenshots, say the layout is unchecked.
