# Project Operations schema notes

These mappings were observed during development. Verify table availability and
metadata in the intended environment; they do not establish minimum supported
solution versions or licensing entitlement.

## Columns and lookup targets

OData lookup properties use the supported `_logicalname_value` representation.

| Table / entity set | Primary key | Required mappings |
|---|---|---|
| `msdyn_project` / `msdyn_projects` | `msdyn_projectid` | `msdyn_subject`: name |
| `msdyn_projecttask` / `msdyn_projecttasks` | `msdyn_projecttaskid` | `msdyn_subject`, `msdyn_descriptionplaintext`, `msdyn_project` lookup to Project, `msdyn_parenttask` lookup to Project Task |
| Task ordering / hierarchy | As above | `msdyn_displaysequence`: decimal; `msdyn_outlinelevel`: integer; `msdyn_summary`: boolean |
| Task scheduling | As above | `msdyn_scheduledstart`, `msdyn_scheduledend`, `msdyn_start`, `msdyn_finish`; `msdyn_duration`: float days; `msdyn_effort`: float hours |
| Task progress | As above | `msdyn_progress`: decimal, live minimum 0 / maximum 100 / precision 2 |
| Other observed task values | As above | `msdyn_effortcompleted`: decimal; `msdyn_effortestimateatcomplete`: float; `msdyn_scheduleddurationminutes`: duration integer, null in retrieved test rows |
| `msdyn_resourceassignment` / `msdyn_resourceassignments` | `msdyn_resourceassignmentid` | `msdyn_projectid` to Project; `msdyn_taskid` to Task; `msdyn_projectteamid` to Project Team; `msdyn_bookableresourceid` to Bookable Resource; `msdyn_name` |
| Assignment schedule / contour | As above | `msdyn_start`, `msdyn_finish`, `msdyn_effort` hours, `msdyn_plannedwork` JSON with `Start`, `End`, `Hours` |
| `msdyn_projectbucket` / `msdyn_projectbuckets` | `msdyn_projectbucketid` | `msdyn_project` to Project; `msdyn_name`; `msdyn_displayorder` |
| Task bucket | Task primary key | `msdyn_projectbucket` lookup; read as `_msdyn_projectbucket_value` |
| `msdyn_projectteam` / `msdyn_projectteams` | `msdyn_projectteamid` | `msdyn_project` to Project; `msdyn_bookableresourceid` to Bookable Resource; `msdyn_name` |
| `bookableresource` / `bookableresources` | `bookableresourceid` | `name`; only referenced IDs are needed |
| `msdyn_projecttaskdependency` / `msdyn_projecttaskdependencies` | `msdyn_projecttaskdependencyid` | `msdyn_project` to Project; `msdyn_predecessortask` / `msdyn_successortask` to Task; `msdyn_linktype`; `msdyn_projecttaskdependencylinklaginseconds` |

Dependency link types: Finish-to-Start `192350000`, Start-to-Start `192350001`,
Finish-to-Finish `192350002`, Start-to-Finish `192350004`. Metadata also exposes
`msdyn_projecttaskdependencylinktype` with a different value set; do not mix the two.

`msdyn_scheduledstart` and `msdyn_scheduledend` have **Format=DateOnly but
DateTimeBehavior=UserLocal**. Treating every returned ISO date as a literal UTC
calendar date can produce wrong user-facing dates. The component uses supported
platform/user-local formatting and must be tested with the intended user's time zone.
Duration and effort units agree with the official
[Project Task CDM schema](https://learn.microsoft.com/common-data-model/schema/core/applicationcommon/foundationcommon/crmcommon/projectcommon/projectserviceautomation/projecttask).
No native persisted WBS-number field was exposed in the retrieved task schema.

## Assignment semantics

An assignment with both resource and team lookups explicitly null is unassigned;
missing properties or inaccessible references remain unresolved. See the
[assignment semantics](https://learn.microsoft.com/dynamics365/project-operations/psa/developer-guides/resource-management-changes-v3.x).
The contour parser rejects malformed or partial work slices rather than treating
them as known zero work.
