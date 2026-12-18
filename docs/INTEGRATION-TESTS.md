# Approval-gated integration scenarios

These scenarios must be run against an approved test environment and representative
data. Prior checks do not certify the intended users' roles or licenses, native WBS
equivalence, restricted-user behavior, or all scenarios below. See
[local validation status](../README.md#build-and-package).
Use browser/network evidence and the signed-in user's ordinary session. Never borrow
an administrator token to make a Team Member scenario appear to pass.

## A — Project Manager / native comparison

1. Import into the approved development environment and configure an isolated form.
2. Open a saved test project as a Project Manager with legitimate native schedule access.
3. Compare the native WBS and custom grid against current Dataverse data: complete
   accessible task count, parents, sibling order, names, descriptions, start/finish,
   duration, effort, progress, resources, and predecessors.
4. Record the test project's current tasks, hierarchy, assignments, dependencies,
   and expected order before comparing results.
5. Exercise collapse/expand, expand all/collapse all, search a leaf, clear search,
   keyboard-only operation, refresh, horizontal/vertical scrolling, and narrow layout.
6. Navigate to another project while reads are pending: no previous project rows
   should appear under the new context.
7. Verify network requests are reads scoped to the current project and related IDs.

Pass only when native-grid differences are understood and no unsupported date,
progress, duration, or sequence conversion is present.

### A1 — View presentation regression

1. Select all twelve Add column options, remove/re-add Priority, and switch views.
   Expect 22 total headers when all are selected and no data-editing controls.
2. Select a keyword matching a test task plus Unassigned; switch Grid, Board, Timeline,
   Charts, Assignments, People, and Goals. The excluded leaf must not leak into any view;
   ancestor context remains in hierarchical views. Charts show aggregates, not names.
3. Clear All and verify the original task set returns. Test OR within a filter
   section and AND across sections against known test data.
4. On Timeline, exercise all seven zoom levels and verify stored durations and
   dates are not changed.
5. Pan, zoom, open/close Filters, and resize the side grid. The viewport center date
   must remain stable after layout settles. Check month tick/grid-line alignment.
6. Open Go to date, change months, select a date outside the project, pan and select
   the same date again, use Today, and use arrow keys/Enter. Zoom must not change.
7. Close Filters and the calendar; focus returns to their triggers. Switch projects
   and compare task names/counts with independent project-scoped reads.
8. In Grid, drag Start after Finish, move Task Name, and reorder an optional column.
   Verify header, width, row values, and virtualized rows stay aligned. Repeat with
   Alt+Left/Right on focused headers, including RTL. Remove/re-add an optional column
   and switch views: ordering remains. Reload the component, reopen the browser,
   and switch projects: the saved order returns for the same user and origin.
   Verify another signed-in user in the same browser and a different environment
   origin do not inherit that order. Clear browser storage: default order returns.
   Block storage reads/writes or corrupt the saved JSON: the grid remains usable
   with an explicit warning. Confirm stored values contain only column identifiers.
9. Open task details with a task-name click or Enter. Compare values with the grid,
   including zero, missing, and inaccessible related data. Verify plain-text
   descriptions, parent breadcrumbs, summary tasks, long content, keyboard navigation, narrow layouts,
   and native-style paired schedule fields. Expand/collapse Effort, Depends on,
   and Additional details with both mouse and keyboard; check that EAC remains
   the recorded estimate even when it differs from completed plus remaining work.
   Verify all field values wrap without horizontal pane scrolling and that
   Escape/Close returns focus. Scroll the grid while the pane is open; closing
   still provides a valid focus target if the initiating row was virtualized away.
10. Switch projects or refresh while details are open: old task details must not
    appear in the new context. Verify no writable inputs, additional API calls,
    or data changes are introduced by column moves or opening details.

Run normal-app regression without resource overrides. Record preview checks
separately from published-runtime checks.

## B — actual Team Member

1. Have the test user sign in directly; verify their current licenses and roles.
   Do not elevate privileges for this test.
2. Open a saved test project in Project Operations Team Member using the configured form.
3. Verify task loading, hierarchy, ordering, assigned resources, and display values
   against reads made in that same user session.
4. Confirm no scheduling/Planner component is invoked by this control. Distinguish
   unrelated requests from the rest of the model-driven application.
5. Confirm there is no create/edit/delete/drag/reorder/reschedule/reassign command,
   keyboard shortcut, editable cell, or data-modification network request.
6. Exercise refresh, search, expand/collapse, and project navigation.
7. Test a user-local date near midnight and a nonzero progress value using already
   authorized test data; do not fabricate success from all-zero progress samples.

Technical success does not establish licensing entitlement. Keep that decision separate.

## C — unauthorized and partially authorized users

1. Sign in as a real authorized test identity lacking access to the test project; directly
   navigate to the project/form if permitted by the application.
2. Expect access denial/no project data. No old rows may remain on project switching
   or failed refresh; raw tokens or sensitive payloads must not be shown in errors.
3. With a separately approved partial-read identity, deny assignment/resource/dependency
   reads while allowing project/tasks. Expect explicit unavailable/warning states,
   not false unassigned/no-dependency claims or privileged fallback.
4. With row-level restrictions hiding a parent, visible child rows must not loop,
   disappear, or reveal inaccessible parent names.

## Evidence to retain

Environment/solution/control versions, timestamp, identity role category (avoid personal
data), scenario steps, actual/expected results, sanitized network verb/table summary,
task totals, screenshots where permitted, discrepancies, and approval reference.
Local harness or mocked API tests do not count as these integration scenarios.
