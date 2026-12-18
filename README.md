# Read-only Project Operations WBS

**Community preview.** Independently maintained; not an official Microsoft product
and not endorsed or supported by Microsoft. Provided without warranty under the
[MIT license](LICENSE). The license does not grant Dynamics 365/Power Apps service
entitlements. See [third-party notices](THIRD-PARTY-NOTICES.md),
[contributing](CONTRIBUTING.md), and [security reporting](SECURITY.md).

Before publishing or installing a release, review the
[release checklist](docs/RELEASE-CHECKLIST.md). Clean-target import, Solution Checker,
and live restricted-user validation remain release gates, not claims of this preview.

Read-only PCF for Dynamics 365 Project Operations. It presents project tasks in
seven views and uses the signed-in user's Dataverse access.
Production use requires licensing validation and approval from the environment owner.

## Screenshots

The seven read-only views are shown below. Personal names and identifying avatar
initials have been permanently covered with opaque masks, and image metadata has
been removed. These UI examples are not evidence of production certification.

<details open>
<summary>Grid - task hierarchy and recorded values</summary>

![Read-only task grid with personal names and initials redacted](docs/images/grid.png)

</details>

<details>
<summary>Board - tasks grouped by bucket</summary>

![Read-only board with identifying avatar initials redacted](docs/images/board.png)

</details>

<details>
<summary>Timeline - task dates and hierarchy</summary>

![Read-only timeline with identifying avatar initials redacted](docs/images/timeline.png)

</details>

<details>
<summary>Charts - status, buckets, and recorded effort</summary>

![Read-only charts with personal names redacted from effort labels](docs/images/charts.png)

</details>

<details>
<summary>Assignments - recorded work by date</summary>

![Read-only assignment matrix showing unassigned demonstration tasks](docs/images/assignments.png)

</details>

<details>
<summary>People - resource workload and task cards</summary>

![Read-only people view with personal names and identifying avatar initials redacted](docs/images/people.png)

</details>

<details>
<summary>Goals - goals and their linked tasks</summary>

![Read-only goals view showing demonstration goals and linked tasks](docs/images/goals.png)

</details>

## Deliverables and ownership

- `src/pcf`: authored TypeScript/React PCF, manifest, styling, localized RESX, and automated tests.
- `src/solution`: solution project referencing the PCF.
- `scripts`: build, package verification, and explicitly targeted read-only integration checks.
- `docs`: schema notes and manual integration scenarios.
- `dist`: generated packages and checksums; not intended for source control.

## Reuse and privacy

The solution is `ReadOnlyProjectWbs`, published by `ReusableComponents` with prefix
`rwbs`. The component identity is `rwbs_Reusable.ProjectOperations.ReadOnlyWbs`.
No customer environment, tenant, app, form, user, or project identifiers are
configured in the source or distribution packages. Tests use synthetic data.
Runtime records are read from the current host environment as the signed-in user;
there is no telemetry, external endpoint, or browser-persistent record cache.

This is customer-agnostic **within Dynamics 365 Project Operations**. Its standard
`msdyn_*` table mappings are intentional prerequisites, not customer customizations.
It is not a schema-agnostic task viewer or a standalone canvas-app component.
Verify the [schema prerequisites](docs/VERIFIED-SCHEMA.md) in each target environment.

The neutral solution and control identity are a new installation, not an in-place
upgrade of previously customer-branded packages. Existing form bindings must be
reconfigured; no existing solution or form is migrated automatically.
Historical deployment scripts, environment evidence, and old packages are not
part of the reusable distribution. Keep any future customer evidence outside
this project and never include tokens, customer record names, or unredacted
screenshots in a release. Only reviewed, sanitized UI examples belong in the
documentation.

## Architecture

A **field-hosted React virtual PCF** retrieves the complete accessible project task set
using the supported `context.webAPI`. A dataset control would inherit view filters and
dataset paging, which can hide parents and complicate retrieval of assignments and
dependencies. The field-hosted design gives explicit project scoping and paging.

The `projectId` input is configured against the current Project primary-key column,
as documented in the [PCF FAQ](https://learn.microsoft.com/power-apps/developer/component-framework/faq#how-can-i-access-the-record-id-or-table-name).
There is no undocumented form context, global `Xrm`, Planner API, scheduling API,
service identity, embedded credential, or license-check service.

The layers separate PCF lifecycle, read-only data access, task normalization and
hierarchy transformation, and React presentation. React and Fluent are platform
libraries, rather than duplicate bundled copies.

The implementation entry points are `ReadOnlyWbs/index.ts` (lifecycle),
`data.ts` (read-only API contract, models, paging, loading states),
`hierarchy.ts` (iterative forest and visibility), `format.ts` (dates and related
labels), `WbsView.tsx` (native-style view navigation and windowed semantic grid),
`AlternateViews.tsx` (read-only alternate presentations), `TaskFilters.tsx`
(shared filtering), and `TimelineDatePicker.tsx` (calendar navigation), all beneath
`src/pcf`. All views use the available control height; the grid renders only the visible
rows plus a small buffer, with accessible row indexes, rather than creating
thousands of DOM rows.

Parent relationships, not outline levels, determine hierarchy. Siblings sort by
`msdyn_displaysequence`, then ID for deterministic ties; WBS numbers are generated
before filtering. Missing parents and cycles are surfaced rather than silently
discarding tasks. Search retains matching tasks and their ancestors. Numbering is
stable across collapse/search, but can change when scheduling data is reordered.
It is a generated display number, not a persisted native WBS identifier.

## Read-only views

The view strip follows the native Tasks experience: **Grid**, **Board**,
**Timeline**, **Charts**, **Assignments**, **People**, and **Goals**. Native DOM/CSS inspection
informed the geometry, typography, grid lines, cards, and avatars. Host Fluent theme
tokens supply colors, including active-view and timeline colors; a light fallback
is used only when no host theme is supplied. This is an independently implemented,
read-only presentation, not embedded native scheduling code or a pixel-identity claim.

- **Grid:** hierarchy, completion/progress indicators, assigned resources, dates,
  duration, effort, and predecessors. Search reveals ancestors; collapse and
  virtualization remain display-only. **Add column** selects twelve existing-data
  columns: Priority, Bucket, Labels, % complete, Dependents (after), Goal, Outline
  number, Effort completed, Effort remaining, Effort Estimate at Complete,
  Schedule variance, and Block delete. Selections persist across view switches,
  not across component reloads. No columns or schema are created in Dataverse.
  Drag a column header onto another header to move it to that position; all data
  columns, including Task Name and optional columns, can be moved. Add column
  remains at the end. Keyboard users can focus a header and use Alt+Left/Right
  (respecting RTL). Order persists across view switches and optional-column
  removal/re-addition. Column order is saved in browser local storage, scoped to
  the browser origin (normally the Dataverse environment), signed-in user ID, and
  control identity. It is shared across projects and instances of this control,
  survives reloads/browser restarts, and resets when browser data is cleared.
  Only column identifiers are stored; optional-column visibility remains session-only.
  Unknown/removed identifiers are ignored and new columns are appended automatically.
  Storage failures or invalid saved data show a warning without blocking the grid.
  This is best-effort, device/browser-specific persistence, not a secure or reliable
  preference service: [Microsoft advises against web storage in PCF](https://learn.microsoft.com/en-us/power-apps/developer/component-framework/code-components-best-practices#dont-use-windowlocalstorage-and-windowsessionstorage).
  No task data is stored locally and no Dataverse writes are made.
  Select a task name to open its read-only details pane: description, assignments,
  dates, duration, progress, bucket, priority, labels, goals, effort values, and
  dependencies use the same recorded data as the grid. The native-inspired layout
  uses a parent breadcrumb and task heading, label chips, paired read-only schedule
  fields, and expandable Effort, Depends on, and Additional details sections.
  Additional details retains outline number, dependents, goals, and block-delete
  values without crowding the main pane. EAC is the recorded estimate, not a
  calculated sum of completed and remaining work. Escape or Close dismisses
  the pane; switching views closes it. Notes, Sprint, and Checklist are explicitly
  unsupported; no editing, extra retrieval, or native scheduling action is invoked.
- **Board:** leaf-task cards in the project's actual bucket order, including empty
  buckets. Summary tasks are excluded to avoid displaying rollups as extra work.
- **Timeline:** native-measured 359px resizable side grid, 40px rows, summary/leaf
  bars, recorded dependency lines and progress, and seven-level Zoom Slider.
  **Go to date** opens a month calendar with previous/next month, keyboard navigation,
  arbitrary-date selection, and Today. Zoom, pane resizing, and side-grid resizing
  preserve the viewport date. Calendar-inclusive bars never alter stored duration
  or dates. Missing/invalid dates are disclosed, not synthesized.
- **Charts:** leaf-task status, tasks per bucket, and recorded effort per person.
  Summary effort is never added to its children. Missing related data is explicit.
- **Assignments:** resource-grouped task/outline rows, assignment dates and effort,
  and the recorded planned-work contour in a date-period matrix. No equal spreading
  of task effort or scheduling recalculation is performed.
- **People:** resources, including project-team members with no matching work,
  incomplete/late counts, and their bucket-grouped task cards.
- **Goals:** project goals with recorded status, priority, dates, description and
  linked leaf tasks. Empty goals remain visible; task filters apply to linked tasks,
  and inaccessible goal data is disclosed.

All seven views share **Filters**: keyword, Finish date, Progress, Labels, Buckets,
Priority, Critical path, and Assigned to. Options within a section use OR; sections
and keyword use AND. Ancestors remain as context. Future means after next week.
Clear All clears filters and keyword. Critical filtering/highlighting uses the
stored flag, not a newly calculated schedule. Empty real bucket/team groups may
remain visible with no matching work.

All views use the same selected-project data and search. View selection, date-range
navigation, zoom, and grouping affect presentation only. No add task/bucket, editing,
completion toggling, drag/drop, assignment, sharing, baseline, or scheduling commands
are implemented. Assignment records with explicitly null team and resource lookups
are platform-defined **Unassigned**; missing references remain **unresolved**.
The host's user-local date formatter and number settings are used throughout.

## Languages

The PCF includes resources for English (US, 1033), Italian (Italy, 1040),
Portuguese (Brazil, 1046), Portuguese (Portugal, 2070), and Spanish (Spain, 3082).
Power Apps selects the resource for the user's language via
`context.resources.getString`.
Enable the relevant language in the environment and select it in the user's
personal settings. Names and descriptions entered by users remain as stored.
Date and number formats follow the user's platform settings.

Keep the keys and numbered placeholders aligned across all RESX files when
adding or changing text. Translation quality and rendering should be reviewed
by native speakers in the target environment; local tests do not verify the
platform's language selection or fallback behavior.

## Build and package

Prerequisites: Windows, Node.js 24 LTS/npm, .NET SDK 8+
or supported Visual Studio MSBuild, and network access to npm and NuGet.
The scaffold was generated with Power Platform CLI 2.16.1. Manifest versions are
React 16.14.0 and Fluent 9.46.2.
Install PAC separately if you need to re-scaffold, unpack, or import; no global PAC
installation or authentication-profile changes are performed by this project.

From the project root:

```powershell
.\scripts\Build.ps1
```

Equivalent commands:

```powershell
Push-Location .\src\pcf
npm ci
npm run refreshTypes
npm run lint
npm run typecheck
npm test
npm run build:production
Pop-Location
dotnet build .\src\solution\ReadOnlyWbs\ReadOnlyWbs.cdsproj -c Release
.\scripts\Test-Packages.ps1
```

Manifest types are generated and intentionally excluded from source control.
Generate them before lint/type checking on a fresh checkout.
GitHub Actions runs the full build from a clean Windows checkout without Dataverse
credentials and retains verified preview artifacts for seven days. It does not
deploy, publish a release, or validate live-environment behavior.

Keep generated ZIPs out of commits. Publish only reviewed outputs through GitHub
Releases as a **prerelease**, including the license, third-party notices, checksums,
and verification report from the same build.

The packages are produced by the official Power Apps MSBuild tasks, **not** by
editing an unmanaged ZIP to masquerade as managed. The control-only solution has
no configuration records, flows, connection references, environment variables,
new tables, or security roles. Existing Project Operations tables are external
prerequisites. No first-party table is packaged as a full table root.

Local validation includes automated tests, lint, type checking, production build, and
managed/unmanaged package verification passed. Package checks cover control-only
inventory, neutral identity, declared resources, ZIP integrity, and embedded
environment endpoints/user-specific paths. These checks are safeguards, not proof
that arbitrary future text contains no customer information; review releases.
Clean-target import, Solution Checker, licensing, and the manual integration
scenarios still require validation in the intended environment.

## Deployment and form configuration

1. Review the local validation status above, prerequisites, package identity,
   dependencies, and licensing. A local build does not establish clean-target
   import compatibility.
2. Select an approved non-production environment in the Power Apps maker portal.
   Import a reviewed package using the solution and publisher appropriate to that
   environment. Validate managed packages in a separate environment, not over an
   unmanaged installation of the same solution.
3. Edit the intended Project main form. Add a single-column **Project WBS** tab,
   optionally after **Tasks**, without changing existing tabs.
4. Add a read-only instance of the existing Project Name (`msdyn_subject`) field
   as the host and hide its label. Add the `ReadOnlyWbs` code component to it.
   Bind the component's `projectId` input to the current Project primary key
   (`msdyn_projectid`), not to a fixed record ID. The component does not write
   the host field.
5. Configure the tab to expand its first component to the full tab. Select the
   intended form factors, save, and publish the form with the appropriate approval.
6. Open two saved projects to verify context switching, then run the
   [integration scenarios](docs/INTEGRATION-TESTS.md) with appropriate identities.
   The form configuration is not included in the control-only packages.

### Choosing the PCF or standard Tasks tab by audience

Yes. The PCF's **Project WBS** tab and the native **Tasks** tab can be presented
through different Project main forms, with access to each form assigned by security
role. This is the preferred approach when different audiences should get different
default experiences:

1. Keep a general **Project - Standard** form with the native **Tasks** tab and
   configure it as the fallback form.
2. Create a **Project - WBS** form with the **Project WBS** PCF tab configured
   above. In **Form settings > Security role**, assign this form only to roles
   intended to use the PCF; don't make it a fallback form.
3. Configure **Form order** with the role-specific PCF form before the standard
   fallback form. The order chooses the default among forms available to a user;
   a user who can access both may still switch forms, and their last selection
   can remain their default. Review overlapping role assignments if users should
   only be offered one experience.
4. Save and publish both forms, then verify the result with test users who have
   the intended role combinations.

See Microsoft's guidance on [form security roles, order, and fallback
forms](https://learn.microsoft.com/en-us/power-apps/maker/model-driven-apps/control-access-forms).
Form assignment is based on security-role membership, not a live evaluation of
the user's effective table or record privileges.

If only one form is wanted, form OnLoad JavaScript can check the current user's
security roles through `Xrm.Utility.getGlobalContext().userSettings.roles` and
show or hide tabs with `formContext.ui.tabs.get(...).setVisible(...)`. Use role
IDs from a deployment-managed allowlist, maintained per environment, rather than
localized role names; leave the standard tab visible by default if the role check
does not match. This is a presentation alternative, not a security control. See
the Client API references for [user settings](https://learn.microsoft.com/en-us/power-apps/developer/model-driven-apps/clientapi/reference/xrm-utility/getglobalcontext/usersettings)
and [tab visibility](https://learn.microsoft.com/en-us/power-apps/developer/model-driven-apps/clientapi/reference/formcontext-ui-tabs).

**Form and tab visibility do not grant or restrict access to Dataverse data.**
The PCF reads as the signed-in user: project and task reads are required, while
restricted access to optional related data can result in incomplete details or
warnings. Assign actual table and record privileges separately, and test with
ordinary user accounts. A user without the required project/task access cannot
gain it by being assigned the PCF form, and hiding the PCF tab does not secure
the data from other app surfaces or APIs.

### Optional live checks

The read-only `Test-LiveSchema.ps1` and `Test-LiveControl.ps1` helpers require
`-EnvironmentUrl`, `-ProjectId`, and `-ExpectedOrganizationId` explicitly. They use
the current Azure CLI identity, verify the organization before reading project data,
and never sign in or change accounts. The control check compares against the
selected project's current rows rather than a fixed customer baseline. Run against
stable, approved test data with all related read privileges.

Results go to standard output only, omitting environment and record identifiers.
Counts and failure output may still describe customer data; review before sharing
and do not redirect them into the source tree. No live checks run during the build.

Publishing all customizations can affect unrelated work in a shared environment.
Coordinate its scope and obtain approval before publishing.

## Security and licensing

All runtime retrieval executes as the signed-in user. Missing privileges cannot be
overcome by the control, and inaccessible parents or related rows are not fetched
through another identity. Refresh repeats reads, not writes. Rendering the grid
does not grant permissions on the underlying tables. Review form visibility and
least-privilege read access separately; no Project Manager role is assumed required.

**Successful Web API access is not proof of licensing entitlement.** Permission to
view assigned work does not establish unrestricted complete-WBS entitlement. Obtain
authoritative licensing confirmation before production use.

## Known limitations

- Native scheduling, editing, reordering, rescheduling, reassignment, and Planner
  functionality are deliberately absent.
- Critical-path calculation, scheduling calendars, baselines,
  and cross-device personal column settings are not implemented. Calendar navigation
  and stored critical-flag display are presentation only, not a scheduling engine.
- Descriptions are searchable and shown as task tooltips and plain text in the
  read-only task-details pane, not a rich-text editor. Deep hierarchy levels remain identified by WBS and
  accessible level text; visual indentation is capped to preserve readable names.
- The tab must be configured on each intended Project form. A shared form can
  appear in multiple apps.
- Only records accessible to the current user can be shown; hierarchy completeness
  is relative to that user's privileges. No hidden-record counts are inferred.
- User-local dates require validation in the target user's Dataverse time zone.
  Do not subtract a day from finish dates or recompute duration using calendar days.
- Summary values come from Dataverse, not client-side rollups that might double-count.
- New task order ties use ID order, not a claimed native scheduler tie-break.
- No production licensing certification, Solution Checker clearance, or clean-target
  import is implied by local builds.

## Official references

- [React and platform libraries](https://learn.microsoft.com/power-apps/developer/component-framework/react-controls-platform-libraries)
- [PCF retrieveMultipleRecords](https://learn.microsoft.com/power-apps/developer/component-framework/reference/webapi/retrievemultiplerecords)
- [Package a code component](https://learn.microsoft.com/power-apps/developer/component-framework/import-custom-controls)
- [PCF record-context configuration](https://learn.microsoft.com/power-apps/developer/component-framework/faq#how-can-i-access-the-record-id-or-table-name)
- [PCF localization](https://learn.microsoft.com/power-apps/developer/component-framework/sample-controls/localization-api-control)
