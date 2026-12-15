import assert from "node:assert/strict";
import { normalizeId, readProject } from "../src/pcf/ReadOnlyWbs/data.ts";
import { buildForest, visibleNodes } from "../src/pcf/ReadOnlyWbs/hierarchy.ts";

const [environmentUrl, projectInput] = process.argv.slice(2);
assert.ok(environmentUrl, "Provide the approved environment URL and project ID as arguments.");
const target = new URL(environmentUrl);
assert.ok(target.protocol === "https:" && !target.username && !target.password &&
  target.pathname === "/" && !target.search && !target.hash, "Environment URL must be an HTTPS origin.");
const origin = target.origin;
const projectId = normalizeId(projectInput ?? "");
assert.ok(projectId, "Provide a valid project ID.");
const token = process.env.WBS_LIVE_TOKEN;
if (!token) throw new Error("Provide an existing authenticated token in WBS_LIVE_TOKEN; it is never persisted.");

const entitySets = {
  msdyn_project: "msdyn_projects",
  msdyn_projecttask: "msdyn_projecttasks",
  msdyn_resourceassignment: "msdyn_resourceassignments",
  msdyn_projectteam: "msdyn_projectteams",
  msdyn_projecttaskdependency: "msdyn_projecttaskdependencies",
  msdyn_projectbucket: "msdyn_projectbuckets",
  msdyn_projectlabel: "msdyn_projectlabels",
  msdyn_projecttasktolabel: "msdyn_projecttasktolabels",
  msdyn_projectgoal: "msdyn_projectgoals",
  msdyn_projecttasktogoal: "msdyn_projecttasktogoals",
  bookableresource: "bookableresources",
};
const requests = [];

async function get(table, id, options = "", maxPageSize) {
  const entitySet = entitySets[table];
  assert.ok(entitySet, "Only verified table entity sets are allowed.");
  const url = options.startsWith("https:")
    ? new URL(options)
    : new URL(`/api/data/v9.2/${entitySet}${id ? `(${id})` : ""}${options}`, origin);
  assert.equal(url.origin, origin);
  assert.ok(url.pathname.startsWith(`/api/data/v9.2/${entitySet}`));
  assert.ok(url.searchParams.has("$select"), "Production DAL must select required columns explicitly.");
  const headers = {
    Authorization: `Bearer ${token}`,
    Prefer: `odata.include-annotations="OData.Community.Display.V1.FormattedValue",odata.maxpagesize=${maxPageSize ?? 500}`,
  };
  const response = await fetch(url, { method: "GET", headers, redirect: "error" });
  requests.push({ table, method: "GET", status: response.status });
  if (!response.ok) {
    const error = new Error(`Target GET failed for ${table}: HTTP ${response.status}`);
    error.errorCode = response.status;
    throw error;
  }
  return response.json();
}

const api = {
  retrieveRecord: (table, id, options) => get(table, id, options),
  retrieveMultipleRecords: async (table, options, maxPageSize) => {
    const result = await get(table, undefined, options, maxPageSize);
    return { entities: result.value, nextLink: result["@odata.nextLink"] };
  },
};

const result = await readProject(api, projectId, () => true);
assert.equal(result.unavailable.size, 0, "Related reads must actually succeed for this integration check.");
assert.deepEqual(result.warnings, []);
const forest = buildForest(result.tasks);
assert.deepEqual(forest.warnings, []);
assert.equal(forest.ordered.length, result.tasks.length);
assert.equal(new Set(forest.ordered.map(node => node.wbs)).size, result.tasks.length);
assert.equal(visibleNodes(forest, "", new Set()).length, result.tasks.length);
const baseline = [];
let options = `?$select=msdyn_projecttaskid,msdyn_subject,msdyn_descriptionplaintext,_msdyn_parenttask_value,msdyn_scheduledstart,msdyn_scheduledend,msdyn_start,msdyn_finish,msdyn_effort,msdyn_duration,msdyn_progress&$filter=_msdyn_project_value eq ${projectId}`;
const visited = new Set();
while (options) {
  assert.ok(!visited.has(options), "Baseline pagination must not repeat.");
  visited.add(options);
  const page = await get("msdyn_projecttask", undefined, options);
  baseline.push(...page.value);
  options = page["@odata.nextLink"];
}
assert.equal(result.tasks.length, baseline.length);
for (const task of result.tasks) {
  const raw = baseline.find(row => row.msdyn_projecttaskid === task.id);
  assert.ok(raw);
  assert.equal(task.name, raw.msdyn_subject);
  assert.equal(task.description, raw.msdyn_descriptionplaintext ?? "");
  assert.equal(task.parent, raw._msdyn_parenttask_value ?? undefined);
  assert.equal(task.start, raw.msdyn_scheduledstart ?? raw.msdyn_start ?? undefined);
  assert.equal(task.end, raw.msdyn_scheduledend ?? raw.msdyn_finish ?? undefined);
  assert.equal(task.effort, raw.msdyn_effort ?? undefined);
  assert.equal(task.duration, raw.msdyn_duration ?? undefined);
  assert.equal(task.progress, raw.msdyn_progress ?? undefined);
}
for (const task of result.tasks) {
  assert.ok(Array.isArray(task.labels), "Labels must be read successfully, even when empty.");
  assert.ok(Array.isArray(task.goals), "Goals must be read successfully, even when empty.");
}
console.log(JSON.stringify({
  observedAtUtc: new Date().toISOString(),
  assertions: "passed",
  tasks: result.tasks.length,
  summaries: result.tasks.filter(task => task.summary).length,
  assignments: result.assignments.length,
  unresolvedAssignments: result.assignments.filter(item => !item.resource && !item.team && !item.unassigned).length,
  explicitUnassignedAssignments: result.assignments.filter(item => item.unassigned).length,
  teams: result.teams.size,
  dependencies: result.dependencies.length,
  resources: result.resources.size,
  buckets: result.buckets.size,
  warnings: result.warnings.length + forest.warnings.length,
  verified: ["task count", "parent relationships", "unique generated numbering", "expanded task count",
    "names and descriptions", "scheduled dates", "duration", "effort", "progress", "task labels and goals"],
  requests,
  scope: "Actual production DAL with a current-user read-only Web API adapter; not a deployed PCF/UI/license test.",
}, null, 2));
