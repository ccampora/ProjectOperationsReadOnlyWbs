import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import test from "node:test";
import React from "react";
import Renderer from "react-test-renderer";
import { normalizeId, parsePlannedWork, readProject, ProjectLoader } from "../ReadOnlyWbs/data.ts";
import { buildForest, visibleNodes, rowWindow, ROW_HEIGHT } from "../ReadOnlyWbs/hierarchy.ts";
import { displayDate, displayMaps, translator } from "../ReadOnlyWbs/format.ts";
import { TaskTable, WbsView } from "../ReadOnlyWbs/WbsView.tsx";
import { ReadOnlyWbs } from "../ReadOnlyWbs/index.ts";
import Fluent from "@fluentui/react-components";
import { TaskFilterPanel } from "../ReadOnlyWbs/TaskFilters.tsx";
const { Menu } = Fluent;

const id = n => `00000000-0000-0000-0000-${String(n).padStart(12, "0")}`;
const projectId = id(9000);
const t = translator(key => strings.get(key));
const strings = new Map(Array.from(readFileSync(new URL("../ReadOnlyWbs/strings/ReadOnlyWbs.1033.resx", import.meta.url), "utf8")
    .matchAll(/<data name="([^"]+)"[^>]*><value>(.*?)<\/value><\/data>/g), match => [match[1], match[2]]));
const format = { date: value => value.toISOString(), number: value => String(value) };
const task = (n, parent, overrides = {}) => ({
    id: id(n), name: `Task ${n}`, description: "", parent: parent ? id(parent) : undefined,
    sequence: n, summary: false, ...overrides
});
const rawTask = (n, overrides = {}) => ({
    msdyn_projecttaskid: id(n), msdyn_subject: `Task ${n}`, msdyn_displaysequence: n,
    msdyn_effort: 8, msdyn_duration: 1, msdyn_progress: 0, ...overrides
});
function fixture(overrides = {}) {
    return {
        project: "Synthetic project", tasks: [], assignments: [], dependencies: [],
        teams: new Map(), resources: new Map(), buckets: new Map(), goals: [], unavailable: new Set(), warnings: [], ...overrides
    };
}
function apiFor(tables = {}, record = { msdyn_subject: "Synthetic project" }) {
    const calls = [];
    let active = 0, maxActive = 0;
    const api = new Proxy({
        async retrieveRecord(table, key, query) {
            calls.push({ table, id: key, query });
            if (record instanceof Error) throw record;
            return record;
        },
        async retrieveMultipleRecords(table, query, size) {
            ++active; maxActive = Math.max(maxActive, active);
            calls.push({ table, query, size });
            try {
                const source = tables[table] ?? [];
                if (source instanceof Error) throw source;
                await Promise.resolve();
                return typeof source === "function" ? await source(query) : { entities: source };
            } finally { --active; }
        }
    }, { get(target, property) {
        if (!(property in target)) throw new Error(`Non-read API access: ${String(property)}`);
        return target[property];
    } });
    return { api, calls, maxActive: () => maxActive };
}
const flush = () => new Promise(resolve => setImmediate(resolve));
function deferred() {
    let resolve;
    const promise = new Promise(done => { resolve = done; });
    return { promise, resolve };
}
function renderTable(data, props = {}) {
    let tree;
    Renderer.act(() => { tree = Renderer.create(React.createElement(TaskTable, { data, t, format, refresh() {}, ...props })); });
    return tree;
}
function browserStorage(context, storage) {
    const original = Object.getOwnPropertyDescriptor(globalThis, "localStorage");
    Object.defineProperty(globalThis, "localStorage", { configurable: true, value: storage });
    context.after(() => {
        if (original) Object.defineProperty(globalThis, "localStorage", original);
        else delete globalThis.localStorage;
    });
}
const serialize = tree => JSON.stringify(tree.toJSON());
const button = (tree, label) => tree.root.findAllByType("button").find(node => node.props["aria-label"] === label || node.children.includes(label));

test("distributable source contains no embedded environment endpoints or record identifiers", () => {
    const root = new URL("../../../", import.meta.url);
    const excluded = new Set([".git", "node_modules", "bin", "obj", "out", "generated", "dist", "coverage"]);
    const inspect = url => {
        for (const entry of readdirSync(url, { withFileTypes: true })) {
            const child = new URL(`${entry.name}${entry.isDirectory() ? "/" : ""}`, url);
            if (entry.isDirectory()) {
                if (!excluded.has(entry.name)) inspect(child);
            } else {
                const content = readFileSync(child, "utf8");
                assert.doesNotMatch(content, /https?:\/\/[\w.-]+\.(?:dynamics\.com|microsoftdynamics\.(?:us|de|cn))\b/i,
                    `Embedded Dataverse environment in ${child.pathname}`);
                assert.doesNotMatch(content, /[A-Z]:[\\/]+Users[\\/]+[^\\/\s"']+/i,
                    `User-specific path in ${child.pathname}`);
                assert.doesNotMatch(content, /https?:\/\/[^/\s"']+\.(?:visualstudio\.com|pkgs\.dev\.azure\.com)\//i,
                    `Organization-specific package feed in ${child.pathname}`);
                // MSBuild project GUIDs identify projects, not Dataverse records.
                if (!/\.(?:pcfproj|cdsproj)$/.test(entry.name)) {
                    for (const match of content.matchAll(/\b[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\b/gi)) {
                        assert.match(match[0], /^00000000-0000-0000-0000-/,
                            `Non-synthetic record identifier in ${child.pathname}`);
                    }
                }
            }
        }
    };
    inspect(root);
});

test("validates and normalizes project IDs before making any request", async () => {
    assert.equal(normalizeId(` {${projectId.toUpperCase()}} `), projectId);
    for (const invalid of ["", "not-a-guid", `${projectId} or true`]) {
        const { api, calls } = apiFor();
        await assert.rejects(readProject(api, invalid, () => true), /ConfigureProject/);
        assert.equal(calls.length, 0);
    }
});

test("loads scoped selected pages, follows SDK nextLink, and never needs mutation APIs", async () => {
    const next = `https://example.invalid/api/data/v9.2/msdyn_projecttasks?$select=msdyn_projecttaskid&$filter=_msdyn_project_value eq ${projectId}&$orderby=msdyn_displaysequence asc,msdyn_projecttaskid asc&$skiptoken=second`;
    const { api, calls, maxActive } = apiFor({
        msdyn_projecttask: query => query.includes("$skiptoken") ?
            { entities: [rawTask(2)] } : { entities: [rawTask(1)], nextLink: next }
    });
    const data = await readProject(api, projectId, () => true);
    assert.equal(data.tasks.length, 2);
    assert.deepEqual(data.tasks.map(item => item.effort), [8, 8]);
    assert.equal(maxActive(), 1);
    for (const call of calls) {
        assert.match(call.query, /\$select=/);
        if (call.id) continue;
        assert.match(call.query, /\$filter=/);
        if (["msdyn_projecttasktolabel", "msdyn_projecttasktogoal"].includes(call.table)) {
            assert.ok(call.query.includes(`_msdyn_projecttaskid_value eq ${id(1)}`));
        } else assert.ok(call.query.includes(projectId));
        assert.match(call.query, /\$orderby=.*id asc/);
        assert.equal(call.size, 500);
    }
    assert.ok(calls.some(call => call.query.includes("$skiptoken")));
    assert.ok(!calls.some(call => call.table === "bookableresource"));
});

test("reads every related-table page rather than only the first", async () => {
    const tables = {};
    for (const name of ["msdyn_resourceassignment", "msdyn_projectteam", "msdyn_projecttaskdependency", "msdyn_projectbucket"]) {
        tables[name] = query => query.includes("skiptoken") ? { entities: [] } :
            { entities: [], nextLink: `${query}&$skiptoken=more` };
    }
    const { api, calls } = apiFor(tables);
    await readProject(api, projectId, () => true);
    for (const name of Object.keys(tables)) assert.equal(calls.filter(call => call.table === name).length, 2);
});

test("reads ordered project buckets and real assignment effort without inventing allocation", async () => {
    const mock = apiFor({
        msdyn_projecttask: [rawTask(1, { _msdyn_projectbucket_value: id(80) })],
        msdyn_projectbucket: [{ msdyn_projectbucketid: id(80), msdyn_name: "Delivery", msdyn_displayorder: 0 }],
        msdyn_resourceassignment: [{
            msdyn_resourceassignmentid: id(90), _msdyn_taskid_value: id(1), msdyn_effort: 2.5
        }, { msdyn_resourceassignmentid: id(91), _msdyn_taskid_value: id(1) }]
    });
    const data = await readProject(mock.api, projectId, () => true);
    assert.equal(data.tasks[0].bucket, id(80));
    assert.equal(data.buckets.get(id(80)), "Delivery");
    assert.equal(data.assignments[0].id, id(90));
    assert.equal(data.assignments[0].effort, 2.5);
    assert.equal(data.assignments[1].effort, undefined);
    const query = mock.calls.find(call => call.table === "msdyn_projectbucket").query;
    assert.ok(query.includes(`$filter=_msdyn_project_value eq ${projectId}`));
    assert.ok(query.includes("$orderby=msdyn_displayorder asc,msdyn_projectbucketid asc"));
});

test("bucket permission failure preserves tasks and explicitly marks grouping unavailable", async () => {
    const mock = apiFor({ msdyn_projecttask: [rawTask(1)], msdyn_projectbucket: new Error("403") });
    const data = await readProject(mock.api, projectId, () => true);
    assert.equal(data.tasks.length, 1);
    assert.equal(data.buckets.size, 0);
    assert.ok(data.unavailable.has("Buckets"));
    assert.ok(data.warnings.includes("BucketsUnavailable"));
});

test("reads actual assignment dates and contours, distinguishing explicit unassigned from missing references", async () => {
    const work = JSON.stringify([{ Start: "/Date(1796893200000)/", End: "/Date(1796922000000)/", Hours: 4 }]);
    const mock = apiFor({ msdyn_resourceassignment: [{
        _msdyn_projectteamid_value: null, _msdyn_bookableresourceid_value: null,
        _msdyn_taskid_value: id(1), msdyn_start: "2026-12-10T09:00:00Z", msdyn_finish: "2026-12-10T17:00:00Z",
        msdyn_effort: 4, msdyn_plannedwork: work
    }, { _msdyn_taskid_value: id(2), msdyn_plannedwork: "bad" }] });
    const data = await readProject(mock.api, projectId, () => true);
    assert.equal(data.assignments[0].unassigned, true);
    assert.equal(data.assignments[1].unassigned, false);
    assert.equal(data.assignments[0].end, "2026-12-10T17:00:00Z");
    assert.deepEqual(data.assignments[0].work, [{
        start: "2026-12-10T09:00:00.000Z", end: "2026-12-10T17:00:00.000Z", hours: 4
    }]);
    assert.equal(data.assignments[1].work, undefined);
    assert.ok(data.warnings.includes("WorkUnavailable"));
    const labels = displayMaps(data, buildForest([]), t, String).assignments;
    assert.equal(labels.get(id(1)), "Unassigned");
    assert.equal(labels.get(id(2)), "Assignment without a resource");
});

test("contour parser accepts real slices but refuses partial malformed work and fabricated zeroes", () => {
    const valid = { Start: "/Date(1796893200000)/", End: "/Date(1796922000000)/", Hours: 4 };
    assert.equal(parsePlannedWork(JSON.stringify([valid]))[0].hours, 4);
    assert.deepEqual(parsePlannedWork("[]"), []);
    for (const invalid of ["", null, "null", "{}", "bad", JSON.stringify([valid, { ...valid, Hours: "4" }]),
        JSON.stringify([{ ...valid, Start: "/Date(9999999999999999999)/" }]),
        JSON.stringify([{ ...valid, Hours: -1 }]), JSON.stringify([{ ...valid, End: "/Date(0)/" }])]) {
        assert.equal(parsePlannedWork(invalid), undefined);
    }
});

test("repeated page tokens fail closed rather than looping forever", async () => {
    const mock = apiFor({ msdyn_projecttask: () => ({ entities: [rawTask(1)], nextLink: "?$skiptoken=repeated" }) });
    await assert.rejects(readProject(mock.api, projectId, () => true), /TasksFailed/);
    assert.equal(mock.calls.filter(call => call.table === "msdyn_projecttask").length, 2);
});

test("continuations preserve opaque tokens verbatim and reassert select, scope and ordering", async () => {
    const token = "opaque%2Btoken%2526value";
    const mock = apiFor({
        msdyn_projecttask: query => query.includes("$skiptoken") ? { entities: [rawTask(2)] } :
            { entities: [rawTask(1)], nextLink: `?$skiptoken=${token}` }
    });
    await readProject(mock.api, projectId, () => true);
    const second = mock.calls.filter(call => call.table === "msdyn_projecttask")[1].query;
    assert.ok(second.includes(`$skiptoken=${token}`));
    assert.match(second, /\$select=/);
    assert.ok(second.includes(`$filter=_msdyn_project_value eq ${projectId}`));
    assert.match(second, /\$orderby=msdyn_displaysequence asc,msdyn_projecttaskid asc/);
});

test("large projects retrieve every page and preserve all 3500 task identities", async () => {
    const mock = apiFor({
        msdyn_projecttask: query => {
            const offset = Number(/\$skiptoken=(\d+)/.exec(query)?.[1] ?? 0);
            return {
                entities: Array.from({ length: 500 }, (_, i) => rawTask(offset + i + 1)),
                nextLink: offset < 3000 ? `${query.replace(/&\$skiptoken=\d+/, "")}&$skiptoken=${offset + 500}` : undefined
            };
        }
    });
    const data = await readProject(mock.api, projectId, () => true);
    assert.equal(data.tasks.length, 3500);
    assert.equal(new Set(data.tasks.map(item => item.id)).size, 3500);
    assert.equal(mock.calls.filter(call => call.table === "msdyn_projecttask").length, 7);
});

test("chunks only referenced resource IDs and bounds concurrency", async () => {
    const assignments = Array.from({ length: 95 }, (_, i) => ({
        msdyn_resourceassignmentid: id(i + 100), _msdyn_taskid_value: id(1), _msdyn_bookableresourceid_value: id(i + 200)
    }));
    const { api, calls, maxActive } = apiFor({ msdyn_resourceassignment: assignments });
    await readProject(api, projectId, () => true);
    const resources = calls.filter(call => call.table === "bookableresource");
    assert.equal(resources.length, 3);
    assert.deepEqual(resources.map(call => (call.query.match(/bookableresourceid eq/g) ?? []).length), [40, 40, 15]);
    assert.equal(maxActive(), 1);
    assert.ok(resources.every(call => call.query.includes("$orderby=bookableresourceid asc")));
});

test("chooses scheduled dates, fallback dates, and matching formatted annotations", async () => {
    const { api } = apiFor({ msdyn_projecttask: [
        rawTask(1, {
            msdyn_scheduledstart: "2026-03-05T23:00:00Z", msdyn_start: "2020-01-01T00:00:00Z",
            "msdyn_scheduledstart@OData.Community.Display.V1.FormattedValue": "06/03/2026",
            msdyn_finish: "2026-03-07T23:00:00Z",
            "msdyn_finish@OData.Community.Display.V1.FormattedValue": "08/03/2026",
            msdyn_progress: 65.5
        })
    ] });
    const data = await readProject(api, projectId, () => true);
    assert.equal(data.tasks[0].start, "2026-03-05T23:00:00Z");
    assert.equal(data.tasks[0].startFormatted, "06/03/2026");
    assert.equal(data.tasks[0].endFormatted, "08/03/2026");
    assert.equal(data.tasks[0].progress, 65.5);
});

test("date display prefers server annotation, otherwise preserves instant for PCF formatter", () => {
    let observed;
    assert.equal(displayDate("invalid", "User date", () => assert.fail(), "missing"), "User date");
    assert.equal(displayDate("2026-03-05T23:00:00Z", undefined, value => {
        observed = value.toISOString(); return "06/03/2026";
    }, "missing"), "06/03/2026");
    assert.equal(observed, "2026-03-05T23:00:00.000Z");
    assert.equal(displayDate(undefined, undefined, () => assert.fail(), "missing"), "missing");
    assert.equal(displayDate("bad", undefined, () => assert.fail(), "missing", "formatting failed"), "formatting failed");
    assert.equal(displayDate("2026-03-05", undefined, () => { throw new Error(); }, "missing", "formatting failed"), "formatting failed");
    assert.equal(displayDate("2026-03-05", undefined, () => "", "missing", "formatting failed"), "formatting failed");
});

test("a project error blocks all task queries", async () => {
    const { api, calls } = apiFor({}, new Error("403"));
    await assert.rejects(readProject(api, projectId, () => true), /ProjectFailed/);
    assert.equal(calls.length, 1);
});

test("task page failure blocks partial hierarchy and dependent reads", async () => {
    const { api, calls } = apiFor({
        msdyn_projecttask: query => {
            if (query.includes("skiptoken")) throw new Error("403");
            return { entities: [rawTask(1)], nextLink: `${query}&$skiptoken=next` };
        }
    });
    await assert.rejects(readProject(api, projectId, () => true), /TasksFailed/);
    assert.ok(calls.every(call => ["msdyn_project", "msdyn_projecttask"].includes(call.table)));
});

test("related-table 403s remain visible, never become unassigned or no predecessors", async () => {
    const { api } = apiFor({
        msdyn_projecttask: [rawTask(1)],
        msdyn_resourceassignment: new Error("403"),
        msdyn_projectteam: new Error("403"),
        msdyn_projecttaskdependency: new Error("403")
    });
    const data = await readProject(api, projectId, () => true);
    assert.deepEqual([...data.unavailable], ["Assignments", "Teams", "Dependencies"]);
    const tree = renderTable(data);
    const output = serialize(tree);
    assert.ok(output.includes("Assignments unavailable"));
    assert.ok(output.includes("Predecessors unavailable"));
    assert.ok(!output.includes('"Unassigned"'));
    tree.unmount();
});

test("resource failure preserves tasks and marks referenced names unavailable", async () => {
    const { api } = apiFor({
        msdyn_projecttask: [rawTask(1)],
        msdyn_resourceassignment: [{ _msdyn_taskid_value: id(1), _msdyn_bookableresourceid_value: id(200) }],
        bookableresource: new Error("403")
    });
    const data = await readProject(api, projectId, () => true);
    assert.ok(data.warnings.includes("ResourcesUnavailable"));
    assert.equal(displayMaps(data, buildForest(data.tasks), t, String).assignments.get(id(1)), "Resource unavailable");
});

test("assignment resolution uses direct resource then team, exposing unresolved assignments", () => {
    const data = fixture({
        tasks: [task(1), task(2), task(3), task(4)],
        assignments: [
            { task: id(1), resource: id(200), team: id(100) },
            { task: id(2), team: id(100) },
            { task: id(3) },
            { task: id(4), team: id(999) }
        ],
        teams: new Map([[id(100), { resource: id(201) }]]),
        resources: new Map([[id(200), "Resource A"], [id(201), "Resource B"]])
    });
    const labels = displayMaps(data, buildForest(data.tasks), t, String).assignments;
    assert.equal(labels.get(id(1)), "Resource A");
    assert.equal(labels.get(id(2)), "Resource B");
    assert.equal(labels.get(id(3)), "Assignment without a resource");
    assert.equal(labels.get(id(4)), "Team unavailable");
});

test("dependency display resolves stable WBS, all link types, lag and missing predecessors", () => {
    const data = fixture({
        tasks: [task(1), task(2)],
        dependencies: [192350000, 192350001, 192350002, 192350004, 999].map(type => ({
            predecessor: type === 999 ? id(999) : id(1), successor: id(2), type, lag: type === 192350004 ? -3600 : 0
        }))
    });
    const value = displayMaps(data, buildForest(data.tasks), t, String).predecessors.get(id(2));
    for (const type of ["FS", "SS", "FF", "SF"]) assert.ok(value.includes(`(${type})`));
    assert.ok(value.includes("1 Task 1"));
    assert.ok(value.includes("lag -3600 seconds"));
    assert.ok(value.includes("Predecessor unavailable (Unknown dependency type)"));
});

test("uses true parent IDs and stable sequence/ID numbering before filtering", () => {
    const forest = buildForest([task(5, 2, { sequence: 4 }), task(2, 1, { sequence: 3 }), task(1, undefined, { sequence: 2 }),
        task(4, 2, { sequence: 4 }), task(6)]);
    assert.deepEqual(forest.ordered.map(node => [node.task.id, node.wbs]), [
        [id(1), "1"], [id(2), "1.1"], [id(4), "1.1.1"], [id(5), "1.1.2"], [id(6), "2"]
    ]);
    assert.deepEqual(visibleNodes(forest, "Task 5", new Set([id(1)])).map(node => node.wbs), ["1", "1.1", "1.1.2"]);
    assert.deepEqual(visibleNodes(forest, "", new Set([id(2)])).map(node => node.task.id), [id(1), id(2), id(6)]);
});

test("repairs orphan, self-cycle and multi-cycle deterministically, each task once", () => {
    const tasks = [task(1, 999), task(2, 2), task(3, 5), task(4, 3), task(5, 4), task(6, 4)];
    const forest = buildForest(tasks);
    const reverse = buildForest([...tasks].reverse());
    assert.equal(forest.ordered.length, tasks.length);
    assert.equal(new Set(forest.ordered.map(node => node.task.id)).size, tasks.length);
    assert.deepEqual(forest.ordered.map(node => node.task.id), reverse.ordered.map(node => node.task.id));
    assert.equal(forest.nodes.get(id(3)).parent, undefined);
    assert.ok(forest.warnings.includes("Cycle"));
    assert.ok(forest.warnings.includes("MissingParent"));
});

test("summaries without accessible children warn and duplicate pages do not duplicate tasks", () => {
    const forest = buildForest([task(1, undefined, { summary: true }), task(1)]);
    assert.equal(forest.ordered.length, 1);
    assert.ok(forest.warnings.includes("SummaryWithoutChildren"));
    assert.ok(forest.warnings.includes("DuplicateTask"));
});

test("iterative hierarchy and ancestor search handle a 5000-level project", () => {
    const forest = buildForest(Array.from({ length: 5000 }, (_, i) => task(i + 1, i || undefined)));
    assert.equal(forest.ordered.length, 5000);
    assert.equal(forest.ordered.at(-1).depth, 4999);
    assert.equal(visibleNodes(forest, "Task 5000", new Set([id(1)])).length, 5000);
});

test("3000 tasks render bounded rows with accessible indexes and scroll to later tasks", () => {
    const tree = renderTable(fixture({ tasks: Array.from({ length: 3000 }, (_, i) => task(i + 1)) }));
    const rows = tree.root.findAllByType("tr").filter(row => row.props["aria-rowindex"] > 1);
    assert.ok(rows.length <= 21);
    assert.equal(tree.root.findByType("table").props["aria-rowcount"], 3001);
    const region = tree.root.find(node => node.props.role === "region");
    Renderer.act(() => region.props.onScroll({ currentTarget: { scrollTop: ROW_HEIGHT * 2500 } }));
    const later = tree.root.findAllByType("tr").filter(row => row.props["aria-rowindex"] > 1);
    assert.ok(later[0].props["aria-rowindex"] > 2400);
    assert.ok(serialize(tree).includes("Task 2500"));
    assert.deepEqual(rowWindow(0, 100000, 440), { start: 0, end: 0 });
    tree.unmount();
});

test("grid virtualization follows viewport resizing and stays bounded while scrolling", () => {
    const previousObserver = globalThis.ResizeObserver;
    const viewport = { clientHeight: 1000, scrollTop: 0 };
    let observer, tree;
    globalThis.ResizeObserver = class {
        constructor(callback) { this.callback = callback; observer = this; }
        observe(element) { assert.equal(element, viewport); }
        disconnect() { this.disconnected = true; }
    };
    try {
        Renderer.act(() => {
            tree = Renderer.create(React.createElement(TaskTable, {
                data: fixture({ tasks: Array.from({ length: 3000 }, (_, i) => task(i + 1)) }), t, format, refresh() {}
            }), { createNodeMock: element => element.props.className === "wbs-viewport" ? viewport : null });
        });
        const rows = () => tree.root.findAllByType("tr").filter(row => row.props["aria-rowindex"] > 1);
        assert.equal(rows().length, 35);
        assert.ok(serialize(tree).includes('"Task 25"'));
        Renderer.act(() => {
            viewport.clientHeight = 200;
            observer.callback();
        });
        assert.equal(rows().length, 15);
        const region = tree.root.find(node => node.props.role === "region");
        Renderer.act(() => region.props.onScroll({ currentTarget: { scrollTop: ROW_HEIGHT * 2500 } }));
        assert.equal(rows().length, 15);
        assert.ok(serialize(tree).includes('"Task 2500"'));
        Renderer.act(() => tree.unmount());
        assert.equal(observer.disconnected, true);
    } finally {
        globalThis.ResizeObserver = previousObserver;
    }
});

test("expand/collapse and search reveal matching descendants with ancestors", () => {
    const tree = renderTable(fixture({ tasks: [task(1), task(2, 1), task(3, 2, { description: "Needle" })] }));
    Renderer.act(() => button(tree, "Collapse all").props.onClick());
    assert.ok(!serialize(tree).includes('"Task 3"'));
    const input = tree.root.findByType("input");
    Renderer.act(() => input.props.onChange({ target: { value: "Needle" } }));
    assert.ok(serialize(tree).includes('"Task 3"'));
    assert.ok(serialize(tree).includes('"Task 2"'));
    assert.equal(button(tree, "Collapse all").props.disabled, true);
    Renderer.act(() => input.props.onChange({ target: { value: "" } }));
    assert.ok(!serialize(tree).includes('"Task 3"'));
    Renderer.act(() => button(tree, "Expand Task 1").props.onClick());
    assert.ok(serialize(tree).includes('"Task 2"'));
    assert.equal(button(tree, "Collapse Task 1").props["aria-expanded"], true);
    tree.unmount();
});

test("view tabs switch with mouse and keyboard without write controls, sharing search", () => {
    const data = fixture({ tasks: [task(1, undefined, { name: "Alpha" }), task(2, undefined, { name: "Beta" })] });
    const tree = renderTable(data);
    const tabs = () => tree.root.findAll(node => node.props.role === "tab");
    assert.equal(tabs().length, 7);
    assert.equal(tabs().find(node => node.props["aria-selected"]).props["aria-label"], "Grid");
    Renderer.act(() => tabs()[1].props.onClick());
    assert.equal(tabs()[1].props["aria-selected"], true);
    assert.ok(!tree.root.findAllByType("table").length);
    const input = tree.root.findByType("input");
    Renderer.act(() => input.props.onChange({ target: { value: "Alpha" } }));
    assert.ok(serialize(tree).includes("Alpha"));
    assert.ok(!serialize(tree).includes('"Beta"'));
    let prevented = false;
    Renderer.act(() => tabs()[1].props.onKeyDown({
        key: "Home", preventDefault() { prevented = true; }, currentTarget: {}
    }));
    assert.equal(prevented, true);
    assert.equal(tabs()[0].props["aria-selected"], true);
    assert.ok(tree.root.findAllByType("table").length);
    Renderer.act(() => tabs()[6].props.onClick());
    assert.equal(tabs()[6].props["aria-selected"], true);
    assert.ok(serialize(tree).includes("No accessible goals"));
    for (const node of tree.root.findAllByType("button")) {
        assert.ok(!/\b(delete|save|assign task|new task|add task|add bucket)\b/i.test(node.props["aria-label"] ?? node.children.join(" ")));
    }
    tree.unmount();
});

test("all views retain the full-height shell when switching tabs", () => {
    const tree = renderTable(fixture());
    const tabs = tree.root.findAll(node => node.props.role === "tab");
    for (const tab of tabs) {
        Renderer.act(() => tab.props.onClick());
        assert.equal(tree.root.findAll(node => node.props.className === "wbs-view-shell").length, 1);
        assert.equal(tree.root.findAll(node => node.props.role === "tabpanel").length, 1);
    }
    tree.unmount();
});

test("progress uses metadata's 0..100 scale; effort and missing numeric values remain distinct", () => {
    const tree = renderTable(fixture({ tasks: [
        task(1, undefined, { progress: 50, duration: 0, effort: 8 }),
        task(2, undefined, { progress: 100 })
    ] }));
    const output = serialize(tree);
    assert.ok(output.includes("50%"));
    assert.ok(output.includes("100%"));
    assert.ok(output.includes("0 days"));
    assert.ok(output.includes("8 hours"));
    assert.ok(output.includes("Not available"));
    tree.unmount();
});

test("project loader hides ready data synchronously during switch and ignores late responses", async () => {
    const first = apiFor({ msdyn_projecttask: [rawTask(1)] });
    const loader = new ProjectLoader();
    await loader.load(first.api, projectId);
    assert.equal(loader.state.status, "ready");
    const slow = deferred();
    const request = loader.load({ ...first.api, retrieveRecord: () => slow.promise }, id(9001));
    assert.deepEqual(loader.state, { status: "loading" });
    await loader.load(apiFor({}, { msdyn_subject: "Newest" }).api, id(9002));
    slow.resolve({ msdyn_subject: "Stale" });
    await request;
    assert.equal(loader.state.data.project, "Newest");
});

test("destroy stops pending page chains, callbacks, and all later loads", async () => {
    const slow = deferred();
    const mock = apiFor({ msdyn_projecttask: () => slow.promise });
    const loader = new ProjectLoader();
    let changes = 0;
    loader.subscribe(() => ++changes);
    const pending = loader.load(mock.api, projectId);
    await flush();
    loader.destroy();
    const count = changes;
    slow.resolve({ entities: [rawTask(1)], nextLink: "?$skiptoken=next" });
    await pending;
    await loader.load(mock.api, id(9002));
    assert.equal(changes, count);
    assert.equal(mock.calls.filter(call => call.table === "msdyn_projecttask").length, 1);
});

test("loading, blocking errors, retry, and refresh are meaningful rendered states", async () => {
    const loader = new ProjectLoader();
    const mock = apiFor({}, new Error("denied"));
    let tree;
    Renderer.act(() => {
        tree = Renderer.create(React.createElement(WbsView, { loader, api: mock.api, projectId, t, format, rtl: false }));
    });
    assert.ok(serialize(tree).includes("Loading project tasks"));
    await Renderer.act(async () => { await loader.load(mock.api, projectId); });
    assert.ok(serialize(tree).includes("project could not be read"));
    assert.ok(!tree.root.findAllByType("table").length);
    assert.ok(button(tree, "Retry"));
    loader.destroy();
    tree.unmount();
});

test("control uses configured ID only, synchronously switches root, returns no outputs, and destroys", async () => {
    const mock = apiFor({ msdyn_projecttask: [rawTask(1)] });
    const control = new ReadOnlyWbs();
    let notifications = 0;
    const context = {
        parameters: { projectId: { raw: projectId }, HostField: { raw: "Never output" } },
        webAPI: mock.api,
        resources: { getString: key => strings.get(key) },
        mode: { trackContainerResize() {} },
        formatting: { formatDateShort: format.date, formatDecimal: format.number },
        userSettings: { isRTL: false, userId: `{${id(1000).toUpperCase()}}` }
    };
    control.init(context, () => ++notifications, {});
    const first = control.updateView(context);
    await flush();
    context.parameters.projectId.raw = id(9002);
    const second = control.updateView(context);
    assert.notEqual(first.key, second.key);
    assert.equal(first.props.columnStorageKey, second.props.columnStorageKey, "Layout is shared across projects");
    assert.ok(first.props.columnStorageKey.endsWith(`:v1:${id(1000)}`));
    const otherUser = control.updateView({ ...context, userSettings: { isRTL: false, userId: id(1001) } });
    assert.notEqual(otherUser.key, second.key);
    assert.notEqual(otherUser.props.columnStorageKey, second.props.columnStorageKey);
    assert.equal(otherUser.props.loader, second.props.loader, "User layout scoping does not add data requests");
    assert.equal(second.props.loader.state.status, "loading");
    assert.deepEqual(control.getOutputs(), {});
    assert.equal(notifications, 0);
    control.destroy();
    const calls = mock.calls.length;
    control.updateView(context);
    await flush();
    assert.equal(mock.calls.length, calls);
});

test("control date formatter requests UserLocal conversion before date-only presentation", () => {
    const control = new ReadOnlyWbs();
    const mock = apiFor();
    const raw = new Date("2026-03-05T23:00:00Z");
    const converted = new Date("2026-03-06T00:00:00Z");
    const element = control.updateView({
        parameters: { projectId: { raw: "" } }, webAPI: mock.api, resources: { getString: key => strings.get(key) },
        userSettings: { isRTL: true },
        formatting: {
            formatUTCDateTimeToUserDate(value, behavior) {
                assert.equal(value, raw);
                assert.equal(behavior, 1);
                return converted;
            },
            formatDateShort(value, includeTime) {
                assert.equal(value, converted);
                assert.equal(includeTime, false);
                return "06/03/2026";
            },
            formatDecimal: String
        }
    });
    assert.equal(element.props.format.date(raw), "06/03/2026");
    assert.equal(element.props.rtl, true);
    control.destroy();
});

test("all runtime localization keys resolve through the registered English RESX", () => {
    for (const file of ["data.ts", "hierarchy.ts", "format.ts", "WbsView.tsx", "AlternateViews.tsx", "viewModels.ts", "AssignmentMatrix.tsx", "TaskFilters.tsx", "TimelineDatePicker.tsx"]) {
        const source = readFileSync(new URL(`../ReadOnlyWbs/${file}`, import.meta.url), "utf8");
        for (const match of source.matchAll(/(?:t|warnings\.add)\("([A-Z][A-Za-z]+)"/g)) {
            assert.ok(strings.has(match[1]), `${file}: missing ${match[1]}`);
        }
    }
    assert.equal(t("Days", "1,5"), "1,5 days");
});

test("registered translations contain the same keys and placeholders as English", () => {
    const manifest = readFileSync(new URL("../ReadOnlyWbs/ControlManifest.Input.xml", import.meta.url), "utf8");
    const placeholders = value => (value.match(/\{\d+\}/g) ?? []).sort();
    for (const lcid of [1040, 1046, 2070, 3082]) {
        assert.ok(manifest.includes(`path="strings/ReadOnlyWbs.${lcid}.resx"`), `Unregistered locale ${lcid}`);
        const xml = readFileSync(new URL(`../ReadOnlyWbs/strings/ReadOnlyWbs.${lcid}.resx`, import.meta.url), "utf8");
        const entries = Array.from(xml.matchAll(/<data name="([^"]+)"[^>]*>\s*<value>(.*?)<\/value>\s*<\/data>/g), match => [match[1], match[2]]);
        const translated = new Map(entries);
        assert.equal(translated.size, entries.length, `Duplicate keys in ${lcid}`);
        assert.deepEqual([...translated.keys()].sort(), [...strings.keys()].sort(), `Key mismatch in ${lcid}`);
        for (const [key, value] of translated) {
            assert.ok(value.trim(), `${lcid}: empty ${key}`);
            assert.deepEqual(placeholders(value), placeholders(strings.get(key)), `${lcid}: placeholders in ${key}`);
        }
        assert.notEqual(translated.get("ReadOnly"), strings.get("ReadOnly"), `Untranslated read-only label in ${lcid}`);
        if (lcid === 1046) {
            assert.equal(translated.get("ReadOnly"), "Somente leitura");
            assert.equal(translated.get("Timeline"), "Linha do tempo");
        }
        const control = new ReadOnlyWbs();
        const element = control.updateView({
            parameters: { projectId: { raw: "" } }, webAPI: apiFor().api,
            resources: { getString: key => translated.get(key) },
            userSettings: { isRTL: false }, formatting: { formatDecimal: String }
        });
        assert.equal(element.props.t("ReadOnly"), translated.get("ReadOnly"));
        assert.ok(element.props.t("Days", "2").includes("2"));
        control.destroy();
    }
});

test("reads optional grid values and project-scoped label/goal links without inventing missing values", async () => {
    const mock = apiFor({
        msdyn_projecttask: [rawTask(1, {
            msdyn_priority: 5, msdyn_effortcompleted: 0, msdyn_effortremaining: 4, msdyn_effortestimateatcomplete: 4,
            msdyn_schedulevariance: -2, msdyn_userblockdelete: false, msdyn_iscritical: true
        }), rawTask(2)],
        msdyn_projectlabel: [{ msdyn_projectlabelid: id(80), msdyn_projectlabeltext: "Release" }],
        msdyn_projectgoal: [{ msdyn_projectgoalid: id(81), msdyn_name: "Launch", msdyn_status: 1,
            msdyn_priority: 2, msdyn_start: "2026-01-01", msdyn_end: "2026-02-01" },
            { msdyn_projectgoalid: id(82), msdyn_name: "Launch" }],
        msdyn_projecttasktolabel: [
            { msdyn_projecttasktolabelid: id(90), _msdyn_projecttaskid_value: id(1), _msdyn_projectlabelid_value: id(80) },
            { msdyn_projecttasktolabelid: id(91), _msdyn_projecttaskid_value: id(1), _msdyn_projectlabelid_value: id(80) }
        ],
        msdyn_projecttasktogoal: [{ msdyn_projecttasktogoalid: id(92), _msdyn_projecttaskid_value: id(1), _msdyn_projectgoalid_value: id(81) }]
    });
    const data = await readProject(mock.api, projectId, () => true);
    assert.deepEqual(data.tasks[0].labels, ["Release"]);
    assert.deepEqual(data.tasks[0].goals, ["Launch"]);
    assert.deepEqual(data.tasks[0].goalIds, [id(81)]);
    assert.deepEqual(data.tasks[1].goalIds, []);
    assert.equal(data.goals.length, 2);
    assert.equal(data.goals[0].status, 1);
    assert.equal(data.goals[0].priority, 2);
    assert.equal(data.goals[0].end, "2026-02-01");
    assert.deepEqual(data.tasks[1].labels, []);
    assert.equal(data.tasks[0].blockDelete, false);
    assert.equal(data.tasks[0].critical, true);
    assert.equal(data.tasks[0].effortCompleted, 0);
    assert.equal(data.tasks[0].scheduleVariance, -2);
    assert.equal(data.tasks[1].priority, undefined);
    assert.equal(data.tasks[1].blockDelete, undefined);
    for (const table of ["msdyn_projectlabel", "msdyn_projectgoal"]) {
        assert.ok(mock.calls.find(call => call.table === table).query.includes(`_msdyn_projectid_value eq ${projectId}`));
    }
    const denied = await readProject(apiFor({ msdyn_projecttask: [rawTask(1)], msdyn_projecttasktolabel: new Error("403") }).api, projectId, () => true);
    assert.equal(denied.tasks[0].labels, undefined);
    assert.ok(denied.unavailable.has("Labels"));
    assert.ok(denied.warnings.includes("LabelsUnavailable"));
    const deniedGoals = await readProject(apiFor({ msdyn_projecttask: [rawTask(1)], msdyn_projecttasktogoal: new Error("403") }).api, projectId, () => true);
    assert.equal(deniedGoals.tasks[0].goalIds, undefined);
    assert.ok(deniedGoals.unavailable.has("Goals"));
});

test("grid column drag and keyboard moves keep headers, widths, cells and optional columns aligned", () => {
    const tree = renderTable(fixture({ tasks: [task(1, undefined, { effort: 12, priority: 5 })] }));
    const header = key => tree.root.findByType("thead").findAllByType("th").find(node =>
        node.findAllByType("button").some(item => item.props["aria-label"] === t("MoveColumn", t(key))));
    const order = () => tree.root.findByType("thead").findAllByType("th")
        .map(node => node.findAllByType("button")[0]?.props["aria-label"]);
    const drag = (source, target) => {
        const dataTransfer = { setData() {}, effectAllowed: "", dropEffect: "" };
        Renderer.act(() => header(source).props.onDragStart({ dataTransfer }));
        const prevent = { count: 0 };
        Renderer.act(() => header(target).props.onDragOver({ dataTransfer, preventDefault() { prevent.count++; } }));
        assert.equal(prevent.count, 1);
        Renderer.act(() => header(target).props.onDrop({ preventDefault() {} }));
    };
    drag("Effort", "TaskName");
    assert.equal(order()[1], t("MoveColumn", t("Effort")));
    const row = tree.root.findByType("tbody").findAllByType("tr")[0];
    assert.deepEqual(row.children.slice(0, 3).map(node => node.type), ["td", "td", "th"]);
    assert.equal(row.children[1].children.join(""), "12 hours");
    assert.equal(tree.root.findAllByType("col")[1].props.style.width, 144);
    Renderer.act(() => header("Effort").findByType("button").props.onKeyDown({
        key: "ArrowLeft", altKey: true, preventDefault() {}, currentTarget: { closest: () => null }
    }));
    assert.equal(order()[0], t("MoveColumn", t("Effort")));
    Renderer.act(() => tree.root.findByType(Menu).props.onCheckedValueChange({}, { name: "columns", checkedItems: ["Priority"] }));
    drag("Priority", "TaskName");
    const before = order();
    Renderer.act(() => tree.root.findByType(Menu).props.onCheckedValueChange({}, { name: "columns", checkedItems: [] }));
    Renderer.act(() => tree.root.findByType(Menu).props.onCheckedValueChange({}, { name: "columns", checkedItems: ["Priority"] }));
    assert.deepEqual(order(), before);
    Renderer.act(() => button(tree, "Board").props.onClick());
    Renderer.act(() => button(tree, "Grid").props.onClick());
    assert.deepEqual(order(), before);
    Renderer.act(() => header("Effort").findByType("button").props.onKeyDown({
        key: "ArrowLeft", altKey: true, preventDefault() {},
        currentTarget: { closest: () => ({ getAttribute: () => "rtl" }) }
    }));
    assert.equal(order()[1], t("MoveColumn", t("Effort")));
    const reordered = order();
    Renderer.act(() => header("Effort").props.onDrop({ preventDefault() {} }));
    assert.deepEqual(order(), reordered, "External drops must not reorder columns");
    Renderer.act(() => tree.unmount());
    const fresh = renderTable(fixture());
    assert.equal(fresh.root.findByType("thead").findAllByType("th")[0].findByType("button").props["aria-label"],
        t("MoveColumn", t("RowNumber")));
    Renderer.act(() => fresh.unmount());
});

test("column order survives remounts and project changes without sharing another user's layout", context => {
    const stored = new Map();
    browserStorage(context, { getItem: key => stored.get(key) ?? null, setItem: (key, value) => stored.set(key, value) });
    const props = { columnStorageKey: "layout:user1" };
    const order = tree => tree.root.findByType("thead").findAllByType("th")
        .flatMap(node => node.findAllByType("button").map(item => item.props["aria-label"]));
    const first = renderTable(fixture({ tasks: [task(1)] }), props);
    const initial = order(first);
    const handle = first.root.findByType("thead").findAllByType("th")[7].findByType("button");
    Renderer.act(() => handle.props.onKeyDown({
        key: "ArrowLeft", altKey: true, preventDefault() {}, currentTarget: { closest: () => null }
    }));
    const moved = order(first);
    assert.equal(moved[6], t("MoveColumn", t("Effort")));
    assert.notDeepEqual(moved, initial);
    const saved = JSON.parse(stored.get(props.columnStorageKey));
    assert.ok(saved.every(key => typeof key === "string"));
    assert.equal(new Set(saved).size, saved.length);
    assert.equal(saved[6], "Effort");
    assert.doesNotMatch(stored.get(props.columnStorageKey), /Task 1|Synthetic project/);
    Renderer.act(() => first.unmount());
    const reopened = renderTable(fixture({ project: "Other project", tasks: [task(2)] }), props);
    assert.deepEqual(order(reopened), moved);
    assert.ok(!serialize(reopened).includes(t("ColumnOrderUnavailable")));
    Renderer.act(() => reopened.unmount());
    const otherUser = renderTable(fixture(), { columnStorageKey: "layout:user2" });
    assert.deepEqual(order(otherUser), initial);
    Renderer.act(() => otherUser.unmount());
    stored.clear();
    const cleared = renderTable(fixture(), props);
    assert.deepEqual(order(cleared), initial);
    Renderer.act(() => cleared.unmount());
});

test("saved column order migrates known identifiers and storage failures warn without disabling moves", context => {
    let raw = JSON.stringify(["Effort", "RemovedColumn", "Effort", "TaskName", "Priority"]);
    let failRead = false, failWrite = false;
    browserStorage(context, {
        getItem() { if (failRead) throw new Error("Storage blocked"); return raw; },
        setItem(key, value) { if (failWrite) throw new Error("Quota exceeded"); raw = value; }
    });
    const props = { columnStorageKey: "layout:user1" };
    const labels = tree => tree.root.findByType("thead").findAllByType("button").map(node => node.props["aria-label"]);
    const migrated = renderTable(fixture(), props);
    assert.deepEqual(labels(migrated).slice(0, 3), ["Effort", "TaskName", "RowNumber"].map(key => t("MoveColumn", t(key))));
    assert.equal(migrated.root.findAllByType("col").length, 10, "New/missing base columns are appended");
    Renderer.act(() => migrated.root.findByType(Menu).props.onCheckedValueChange({}, { name: "columns", checkedItems: ["Priority"] }));
    assert.equal(labels(migrated)[2], t("MoveColumn", t("Priority")));
    assert.equal(labels(migrated).filter(label => label === t("MoveColumn", t("Effort"))).length, 1);
    Renderer.act(() => migrated.unmount());
    for (const invalid of ["{", "null", "{}", '["Effort",5]']) {
        raw = invalid;
        const tree = renderTable(fixture(), props);
        assert.ok(serialize(tree).includes(t("ColumnOrderUnavailable")));
        assert.equal(labels(tree)[0], t("MoveColumn", t("RowNumber")));
        Renderer.act(() => tree.unmount());
    }
    failRead = true;
    failWrite = true;
    const blocked = renderTable(fixture(), props);
    assert.ok(serialize(blocked).includes(t("ColumnOrderUnavailable")));
    const move = () => Renderer.act(() => blocked.root.findByType("thead").findAllByType("button")[1].props.onKeyDown({
        key: "ArrowLeft", altKey: true, preventDefault() {}, currentTarget: { closest: () => null }
    }));
    move();
    assert.equal(labels(blocked)[0], t("MoveColumn", t("TaskName")), "Reordering still works when storage fails");
    assert.ok(serialize(blocked).includes(t("ColumnOrderUnavailable")));
    failWrite = false;
    move();
    assert.ok(!serialize(blocked).includes(t("ColumnOrderUnavailable")), "A successful save clears the warning");
    Renderer.act(() => blocked.unmount());
});

test("task details show recorded values, escape text, switch tasks and disclose unavailable data without editing", () => {
    const data = fixture({
        tasks: [task(1, undefined, {
            description: "<script>unsafe()</script>", start: "2026-01-01", duration: 1,
            progress: 0, effortCompleted: 0, effort: 8, effortRemaining: 8, labels: ["Release"]
        }), task(2)],
        unavailable: new Set(["Assignments", "Dependencies", "Buckets"])
    });
    const tree = renderTable(data);
    const open = n => Renderer.act(() => button(tree, t("OpenTaskDetails", `Task ${n}`)).props.onClick({ currentTarget: null }));
    open(1);
    const panel = () => tree.root.findByProps({ className: "wbs-details-panel" });
    const text = node => typeof node === "string" ? node : node.children.map(text).join("");
    const values = () => new Map(panel().findAllByType("dt").map((node, index) =>
        [node.props["aria-label"] ?? text(node), text(panel().findAllByType("dd")[index])]));
    assert.equal(values().get(t("Description")), "<script>unsafe()</script>");
    assert.equal(values().get(t("PercentComplete")), "0%");
    assert.equal(values().get(t("EffortCompleted")), "0 hours");
    assert.equal(values().get(t("AssignedTo")), t("AssignmentsUnavailableShort"));
    assert.equal(panel().findByProps({ className: "wbs-details-dependencies" }).children.join(""), t("DependenciesUnavailableShort"));
    assert.equal(values().get(t("Bucket")), t("BucketUnavailable"));
    assert.equal(panel().findAllByType("script").length, 0);
    assert.equal(panel().findAllByType("input").length, 0);
    assert.equal(panel().findAllByType("select").length, 0);
    assert.equal(panel().findAllByType("textarea").length, 0);
    assert.ok(serialize(tree).includes(t("TaskDetailsUnsupported")));
    open(2);
    assert.equal(panel().findByType("h2").children.join(""), "Task 2");
    assert.equal(values().get(t("PercentComplete")), t("NotAvailable"));
    Renderer.act(() => panel().props.onKeyDown({ key: "Escape", preventDefault() {} }));
    assert.equal(tree.root.findAllByProps({ className: "wbs-details-panel" }).length, 0);
    open(1);
    Renderer.act(() => button(tree, "Board").props.onClick());
    assert.equal(tree.root.findAllByProps({ className: "wbs-details-panel" }).length, 0);
    Renderer.act(() => tree.unmount());
});

test("task pane groups native-style schedule, effort and dependency fields without hiding recorded values", () => {
    const tree = renderTable(fixture({
        project: "Synthetic project",
        tasks: [
            task(1, undefined, { name: "Delivery", summary: true }),
            task(2, 1, {
                name: "Design", labels: ["Release", "Review"], effort: 12, effortCompleted: 3,
                effortRemaining: 9, effortEstimate: 14, scheduleVariance: -2, blockDelete: false, goals: ["Launch"]
            }),
            task(3)
        ],
        dependencies: [{ predecessor: id(3), successor: id(2), type: 192350000 }]
    }));
    Renderer.act(() => button(tree, t("OpenTaskDetails", "Design")).props.onClick({ currentTarget: null }));
    const panel = tree.root.findByProps({ className: "wbs-details-panel" });
    assert.equal(panel.findByType("h2").children.join(""), "Design");
    assert.equal(panel.findByProps({ className: "wbs-details-parent" }).children.join(""), "Delivery");
    assert.deepEqual(panel.findAllByProps({ className: "wbs-details-label" }).map(node => node.children.join("")), ["Release", "Review"]);
    const fields = panel.findAllByType("dl").find(node => node.props.className === "wbs-details-fields");
    assert.deepEqual(fields.findAllByType("dt").map(node => node.children.join("")),
        ["Start", "Finish", "Duration", "PercentComplete", "ScheduleVariance", "EstimatedEffort", "Bucket", "Priority"].map(key => t(key)));
    const sections = panel.findAllByType("details");
    assert.deepEqual(sections.map(node => node.findByType("summary").children.join("")), ["Effort", "DependsOn", "AdditionalDetails"].map(key => t(key)));
    assert.ok(sections[0].props.open);
    assert.ok(sections[1].props.open);
    assert.ok(!sections[2].props.open);
    assert.deepEqual(sections[0].findAllByType("dd").map(node => node.children.join("")), ["3 hours", "9 hours", "14 hours"],
        "EAC must show the recorded estimate rather than a computed completed + remaining total");
    assert.ok(panel.findByProps({ className: "wbs-details-dependencies" }).children.join("").includes("2 Task 3 (FS)"));
    assert.ok(sections[2].findAllByType("dd").some(node => node.children.join("") === "Launch"));
    Renderer.act(() => tree.unmount());
});

test("Add column selects and removes all twelve read-only columns with real values and dynamic spacer spans", () => {
    const data = fixture({ tasks: [task(1, undefined, {
        progress: 50, priority: 5, labels: ["Release"], goals: ["Launch"], blockDelete: false,
        effortCompleted: 0, effortRemaining: 4, effortEstimate: 4, scheduleVariance: -2, bucket: id(80)
    }), task(2)], buckets: new Map([[id(80), "Delivery"]]), dependencies: [{ predecessor: id(1), successor: id(2), type: 192350000 }] });
    const tree = renderTable(data);
    const columns = ["Priority", "Bucket", "Labels", "PercentComplete", "Dependents", "Goal", "OutlineNumber", "EffortCompleted",
        "EffortRemaining", "EffortEstimate", "ScheduleVariance", "BlockDelete"];
    Renderer.act(() => tree.root.findByType(Menu).props.onCheckedValueChange({}, { name: "columns", checkedItems: columns }));
    assert.equal(tree.root.findByType("thead").findAllByType("th").length, 22);
    const cells = tree.root.findByType("tbody").findAllByType("tr")[0].findAllByType("td");
    for (const value of ["Medium", "Delivery", "Release", "50%", "2 Task 2 (FS)", "Launch", "1", "0 hours", "4 hours", "-2 hours", "No"]) {
        assert.ok(cells.some(cell => cell.children.join("") === value), `missing column value ${value}`);
    }
    Renderer.act(() => tree.root.findByType(Menu).props.onCheckedValueChange({}, { name: "columns", checkedItems: [] }));
    assert.equal(tree.root.findByType("thead").findAllByType("th").length, 10);
    tree.unmount();
    const large = renderTable(fixture({ tasks: Array.from({ length: 100 }, (_, i) => task(i + 1)) }));
    Renderer.act(() => large.root.findByType(Menu).props.onCheckedValueChange({}, { name: "columns", checkedItems: ["OutlineNumber"] }));
    for (const spacer of large.root.findAll(node => node.props.className === "wbs-spacer")) assert.equal(spacer.findByType("td").props.colSpan, 11);
    large.unmount();
});

test("shared filters persist across all views and clearing restores the full task set", () => {
    const tree = renderTable(fixture({ tasks: [task(1, undefined, { progress: 0 }), task(2, undefined, { progress: 100 })] }));
    Renderer.act(() => button(tree, "Filters").props.onClick());
    Renderer.act(() => tree.root.findByType(TaskFilterPanel).props.setFilters({
        finish: [], progress: ["Completed"], labels: [], buckets: [], priority: [], critical: [], people: []
    }));
    for (let i = 0; i < 7; i++) {
        Renderer.act(() => tree.root.findAll(node => node.props.role === "tab")[i].props.onClick());
        assert.ok(!serialize(tree).includes('"Task 1"'));
        if (i < 3) assert.ok(serialize(tree).includes("Task 2"));
        if (i > 0) {
            const presentations = tree.root.findAll(node => Array.isArray(node.props.nodes));
            assert.ok(presentations.length > 0);
            for (const presentation of presentations) assert.deepEqual(presentation.props.nodes.map(node => node.task.id), [id(2)]);
        }
        assert.deepEqual(tree.root.findByType(TaskFilterPanel).props.filters.progress, ["Completed"]);
    }
    Renderer.act(() => button(tree, "Clear All").props.onClick());
    Renderer.act(() => tree.root.findAll(node => node.props.role === "tab")[0].props.onClick());
    assert.ok(serialize(tree).includes('"Task 1"'));
    assert.ok(serialize(tree).includes('"Task 2"'));
    tree.unmount();
});

test("host theme updates reach the view without refetching project data or emitting changes", () => {
    const control = new ReadOnlyWbs();
    const mock = apiFor();
    const theme = { colorNeutralBackground1: "#202020", colorNeutralForeground1: "#eeeeee" };
    const context = {
        parameters: { projectId: { raw: "" } }, webAPI: mock.api, resources: { getString: key => strings.get(key) },
        userSettings: { isRTL: false }, formatting: { formatDateShort: format.date, formatDecimal: String },
        fluentDesignLanguage: { tokenTheme: theme, isDarkTheme: true }
    };
    const first = control.updateView(context);
    assert.equal(first.props.theme, theme);
    context.fluentDesignLanguage.tokenTheme = { ...theme, colorNeutralBackground1: "#303030" };
    const next = control.updateView(context);
    assert.equal(next.props.loader, first.props.loader);
    assert.equal(next.props.theme, context.fluentDesignLanguage.tokenTheme);
    assert.equal(mock.calls.length, 0);
    assert.deepEqual(control.getOutputs(), {});
    control.destroy();
});
