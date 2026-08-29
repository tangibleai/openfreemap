Phased plan

Phase 1 — config hygiene (~5 min, zero risk). Run biome migrate --write; I dry-ran it and the diff is exactly two lines ($schema → 2.5.11, recommended: true → preset: "recommended"). Then pin @biomejs/biome to an exact version rather than ^2.2.4 — the schema/CLI drift is precisely the failure that made lint.sh unrunnable in the first place, and a caret range lets it recur on any fresh install. Clears the 2 infos.

Phase 2 — scope the linter to authored source (~10 min). Exclude website/public/**/*.svg and website/public/debug/ in biome.jsonc. Those are vendored logos and a scratch debug page; a11y for an <img> comes from its alt, not a <title> inside the asset file. Keep website/public/scripts/ in scope — that is authored code. Clears 6 of the 7 errors.

Phase 3 — decide the remaining 12 (~15 min).
- 6 noDocumentCookie: suppress. CookieStore is async and unsupported in Safari and Firefox, so the rule's suggestion isn't viable. I'd put an inline // biome-ignore lint/suspicious/noDocumentCookie: <reason> at the 2 production sites, where it documents the decision at the point of use, and an overrides block turning the rule off for **/__tests__/** rather than four more comments.
- 1 useIterableCallbackReturn: genuine fix — buttons.forEach((b) => b.classList.remove('selected')) returns a value from a forEach callback. Add braces.
- 1 noDescendingSpecificity: I checked the cascade — &.selected and &:hover have equal specificity and set the same colour (#4892d9), so reordering is behaviourally identical. Safe to fix rather than suppress. (Worth stating because reordering this rule's findings usually does change rendering.)
- 4 noUnusedVariables: needs a human call. Donate.astro destructures title and never uses it — dead, delete it. Layout.astro's _canonicalURL is underscore-prefixed, i.e. deliberately unused; either delete it or set biome's unused-variable ignore pattern. I'd want you to confirm the canonical-URL one isn't a half-finished SEO feature before I remove it.

Phase 4 — keep it at zero. Once the count is zero, lint.sh becomes a meaningful gate: wire it into CI or a pre-commit hook. Until then it always exits non-zero, so nobody can use its exit code for anything — which is how it drifted into being unrunnable.

What I'd recommend

Do Phases 1, 2, and the first three bullets of Phase 3 in one commit — that's 17 of 20 findings gone, all mechanical or well-justified, no behaviour change. Leave the four Astro noUnusedVariables for a separate pass once you've told me whether _canonicalURL is wanted. That lands lint.sh at 4 warnings and a clean exit path, with the set -e fix making the whole chain actually run.

Want me to execute that? The Phase 3 suppressions touch camera_map source, so it'd be a fourth commit on fluckers rather than an amend.
