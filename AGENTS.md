# Project Rules

- Do not modify, overwrite, or delete original user data files under `docs/`, including Markdown tables, Quark-exported `.xlsx` files, and PDFs.
- Keep `docs/` private and out of public commits; use `examples/` for sanitized sample data.
- One `院校专业组` equals one volunteer choice and one draggable item. Never sort, move, archive, or export by whole school or by individual major.
- Normal Markdown or Quark Excel import replaces the entire active volunteer plan; it must not auto-merge with the current plan.
- `追加志愿` is the only UI path that may merge another file into the active plan.
- Every parser or exporter change must pass an import -> sort -> export -> re-import round-trip test.
- Sorting changes must only update `LayoutState`; large Markdown bodies must stay in `VolunteerPlan.groupsById`.
- Before handing off code changes, run `npm run lint`, `npm run test`, and `npm run build`.
- Quark Excel import must aggregate rows by professional group; a group's majors must stay inside one `majors` array.
- This project is local-first only: no backend, database, cloud sync, account system, school lookup, AI recommendation, Excel write-back, PDF export, or direct Quark automation.
