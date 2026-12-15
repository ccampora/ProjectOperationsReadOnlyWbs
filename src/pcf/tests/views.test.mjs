import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import React from "react";
import Renderer from "react-test-renderer";
import { AlternateViews } from "../ReadOnlyWbs/AlternateViews.tsx";
import { bucketGroups, calendarTimeline, peopleModel, statusOf, taskRange, timelineExtent } from "../ReadOnlyWbs/viewModels.ts";
import { buildForest, visibleNodes } from "../ReadOnlyWbs/hierarchy.ts";
import { emptyFilters, taskMatcher } from "../ReadOnlyWbs/TaskFilters.tsx";
import { TimelineCalendar } from "../ReadOnlyWbs/TimelineDatePicker.tsx";

const task = (id, fields = {}) => ({ id, name: id, description: "", sequence: 1, summary: false, ...fields });
const fixture = fields => ({
    project: "Project", tasks: [], assignments: [], dependencies: [], teams: new Map(), resources: new Map(),
    buckets: new Map(), goals: [], unavailable: new Set(), warnings: [], ...fields
});
const t = (key, ...args) => `${key}${args.length ? `(${args.join(",")})` : ""}`;
const format = { date: date => date.toISOString().slice(0, 10), number: String };
const render = (view, data, tasks, extra = {}) => {
    const forest = buildForest(tasks);
    return Renderer.create(React.createElement(AlternateViews, { view, data, tasks, forest, nodes: forest.ordered, t, format, ...extra }));
};

test("the single declared stylesheet includes alternate-view layout", () => {
    const manifest = readFileSync(new URL("../ReadOnlyWbs/ControlManifest.Input.xml", import.meta.url), "utf8");
    const styles = [...manifest.matchAll(/<css\s+path="([^"]+)"/g)].map(match => match[1]);
    assert.deepEqual(styles, ["css/ReadOnlyWbs.css"]);
    const css = readFileSync(new URL(`../ReadOnlyWbs/${styles[0]}`, import.meta.url), "utf8");
    for (const selector of [".wbs-alt-timeline-head", ".wbs-alt-card", ".wbs-alt-matrix"]) assert.ok(css.includes(selector));
});

test("goals retain separate same-named records, empty goals and filtered linked tasks", () => {
    const tasks = [task("a", { goalIds: ["g1"] }), task("b", { goalIds: ["g2"] })];
    const data = fixture({ tasks, goals: [
        { id: "g1", name: "Launch", status: 1, priority: 2, start: "2026-01-01", end: "2026-01-03" },
        { id: "g2", name: "Launch", status: 3 },
        { id: "g3", name: "Empty" }
    ] });
    const tree = render("goals", data, [tasks[0]]);
    const cards = tree.toJSON().children.find(node => node.type === "div").children;
    assert.equal(cards.length, 3);
    assert.match(JSON.stringify(cards[0]), /GoalOnTrack/);
    assert.match(JSON.stringify(cards[0]), /PriorityHigh/);
    assert.match(JSON.stringify(cards[0]), /GoalLinkedTasks\(1\)/);
    assert.match(JSON.stringify(cards[0]), /2026-01-03/);
    assert.match(JSON.stringify(cards[1]), /GoalLinkedTasks\(0\)/);
    assert.doesNotMatch(JSON.stringify(cards[1]), /"a"/);
    assert.match(JSON.stringify(cards[2]), /Empty/);
});

test("goals distinguish an empty list from unavailable or incomplete goal links", () => {
    const empty = render("goals", fixture(), []);
    assert.match(JSON.stringify(empty.toJSON()), /NoGoals/);
    const denied = render("goals", fixture({ unavailable: new Set(["Goals"]) }), []);
    assert.match(JSON.stringify(denied.toJSON()), /GoalsUnavailable/);
    assert.doesNotMatch(JSON.stringify(denied.toJSON()), /NoGoals/);
    const incomplete = render("goals", fixture({ goals: [{ id: "g", name: "Goal" }] }), [task("a")]);
    assert.match(JSON.stringify(incomplete.toJSON()), /GoalsUnavailable/);
    assert.match(JSON.stringify(incomplete.toJSON()), /GoalLinkedTasksPartial\(0\)/);
});

test("aggregates each real assignment once, deduplicates person task counts and separates unresolved and unassigned", () => {
    const tasks = [task("a", { effort: 100, bucket: "b" }), task("b", { effort: 7 }), task("c")];
    const data = fixture({
        buckets: new Map([["empty", "Empty"], ["b", "Bucket"]]),
        teams: new Map([["team", { resource: "r", name: "Team name" }], ["empty-team", { resource: "empty-r", name: "No tasks" }]]),
        resources: new Map([["r", "Jane Doe"], ["empty-r", "No tasks"]]),
        assignments: [
            { id: "1", task: "a", resource: "r", effort: 4 },
            { id: "1", task: "a", resource: "r", effort: 4 },
            { id: "2", task: "a", team: "team", effort: 3 },
            { id: "3", task: "a", effort: 2 },
            { id: "4", task: "c", team: "team" }
        ]
    });
    const model = peopleModel(data, tasks);
    const jane = model.people.find(item => item.name === "Jane Doe");
    assert.deepEqual(jane.tasks.map(item => item.id), ["a", "c"]);
    assert.equal(jane.effort, 7);
    assert.equal(jane.effortByStatus.get("StatusUnknown"), 7);
    assert.equal(jane.effortMissing, true);
    assert.equal(model.people.find(item => item.key === "unresolved").effort, 2);
    assert.equal(model.people.find(item => item.key === "unassigned").effort, 7);
    assert.equal(model.people.find(item => item.name === "No tasks").tasks.length, 0);
    assert.equal(bucketGroups(data, tasks)[0].tasks.length, 0);
});

test("known empty team workloads show zero, but unlinked assignment records keep totals uncertain", () => {
    const tasks = [task("a", { effort: 4, progress: 0 })];
    const data = fixture({
        teams: new Map([["empty", { resource: "empty", name: "No tasks" }]]),
        assignments: [{ id: "1", task: "a", unassigned: true, effort: 4 }]
    });
    const chart = render("charts", data, tasks);
    const empty = chart.root.findAll(node => node.props.className === "wbs-alt-bar-column")
        .find(node => node.props.title === "No tasks: Hours(0)");
    assert.ok(empty);
    assert.equal(chart.root.findAllByType("li").filter(node =>
        node.children.some(child => typeof child === "string" && child.startsWith("StatusUnknown"))).length, 0);
    data.assignments.push({ id: "2", resource: "empty", effort: 2 });
    const uncertain = render("charts", data, tasks);
    assert.ok(uncertain.root.findAll(node => node.props.title === "No tasks: NotAvailable").length);
    assert.match(JSON.stringify(uncertain.toJSON()), /PeopleIncomplete/);
});

test("denied assignments never become unassigned or a successful zero-effort chart", () => {
    const tasks = [task("a", { effort: 20 })];
    const data = fixture({ unavailable: new Set(["Assignments"]), teams: new Map([["t", { resource: "r", name: "Jane" }]]) });
    const model = peopleModel(data, tasks);
    assert.equal(model.assignmentsUnavailable, true);
    assert.equal(model.people.some(item => item.key === "unassigned"), false);
    for (const view of ["board", "people", "charts", "assignments"]) {
        const output = JSON.stringify(render(view, data, tasks).toJSON());
        assert.match(output, /AssignmentsUnavailableShort/);
        assert.doesNotMatch(output, /Unassigned/);
    }
});

test("an assignment without a task link makes otherwise unmatched task assignment status unknown", () => {
    const tasks = [task("a", { effort: 20 })];
    const data = fixture({ assignments: [{ id: "inaccessible", resource: "r", effort: 4 }] });
    const model = peopleModel(data, tasks);
    assert.equal(model.people.some(item => item.key === "unassigned"), false);
    assert.equal(model.people[0].labelKey, "AssignmentStatusUnknown");
    assert.equal(model.people[0].effortCount, 0);
    assert.match(JSON.stringify(render("board", data, tasks).toJSON()), /AssignmentStatusUnknown/);
});

test("assignment matrix shows recorded contours, assignment dates and true unassigned group", () => {
    const tasks = [task("a", { start: "2020-01-01", end: "2030-01-01", effort: 100 }), task("b", { effort: 100 })];
    const work = [{ start: "2026-12-10T09:00:00Z", end: "2026-12-10T17:00:00Z", hours: 4 }];
    const row = { start: "2026-12-10T09:00:00Z", end: "2026-12-10T17:00:00Z", effort: 4, work };
    const data = fixture({
        teams: new Map([["team", { resource: "r", name: "Jane" }]]),
        resources: new Map([["r", "Jane"]]),
        assignments: [
            { ...row, id: "1", task: "a", team: "team" },
            { ...row, id: "2", task: "b", unassigned: true }
        ]
    });
    const model = peopleModel(data, tasks);
    assert.equal(model.people.find(person => person.key === "unassigned").effort, 4);
    const tree = render("assignments", data, tasks);
    const header = tree.root.findByType("thead").findAllByType("th");
    assert.equal(header.length, 20);
    assert.equal(header[6].children.join(""), "2026-12-10");
    const trs = tree.root.findByType("tbody").findAllByType("tr");
    assert.equal(trs.length, 5);
    assert.equal(trs[1].findAllByType("td")[2].children.join(""), "2026-12-10");
    assert.equal(trs[1].findAllByType("td")[3].children.join(""), "2026-12-10");
    assert.equal(trs[4].findAllByType("td")[4].children.join(""), "Hours(8)");
    assert.equal(trs[4].findAllByType("td")[5].children.join(""), "8");
    assert.equal(trs[4].findAllByType("td")[5].props["aria-label"], "Hours(8)");
    assert.match(JSON.stringify(tree.toJSON()), /Unassigned/);
    assert.doesNotMatch(JSON.stringify(tree.toJSON()), /Hours\(200\)/);
    const toggle = tree.root.findAllByType("button").find(button => button.props["aria-label"] === "CollapseAssignmentGroup(Jane)");
    Renderer.act(() => toggle.props.onClick());
    assert.equal(tree.root.findByType("tbody").findAllByType("tr").length, 4);
    const next = tree.root.findAllByType("button").find(button => button.props["aria-label"] === "AssignmentNext");
    Renderer.act(() => next.props.onClick());
    assert.equal(tree.root.findByType("thead").findAllByType("th")[6].children.join(""), "2026-12-24");
    const select = tree.root.findByType("select");
    Renderer.act(() => select.props.onChange({ currentTarget: { value: "weekly" } }));
    assert.equal(tree.root.findByType("thead").findAllByType("th")[6].children.join(""),
        "AssignmentDateRange(2026-12-10,2026-12-16)");
    assert.equal(tree.root.findByType("tbody").findAllByType("tr").slice(-1)[0].findAllByType("td")[5].children.join(""), "8");
});

test("unknown and empty work stay distinct; totals disclose partial contours", () => {
    const tasks = [task("a"), task("b"), task("c")];
    const work = [{ start: "2026-12-10T09:00:00Z", end: "2026-12-10T17:00:00Z", hours: 4 }];
    const data = fixture({ resources: new Map([["r", "Jane"]]), assignments: [
        { id: "1", task: "a", resource: "r", effort: 4, work },
        { id: "2", task: "b", resource: "r", effort: 4 },
        { id: "3", task: "c", resource: "r", effort: 0, work: [] }
    ] });
    const tree = render("assignments", data, tasks);
    const rows = tree.root.findByType("tbody").findAllByType("tr");
    assert.equal(rows[2].findAllByType("td")[5].children.join(""), "NotAvailable");
    assert.equal(rows[3].findAllByType("td")[5].children.join(""), "");
    assert.equal(rows[3].findAllByType("td")[5].props["aria-label"], "Hours(0)");
    assert.equal(rows[4].findAllByType("td")[5].children.join(""), "PartialEffort(4)");
    assert.equal(rows[4].findAllByType("td")[5].props["aria-label"], "PartialEffort(Hours(4))");
    assert.equal(rows[4].findAllByType("td")[4].children.join(""), "Hours(8)");
    data.assignments[0].work = [];
    const partialZero = render("assignments", data, tasks).root.findByType("tbody").findAllByType("tr").slice(-1)[0].findAllByType("td")[5];
    assert.equal(partialZero.children.join(""), "PartialEffort(0)");
    assert.equal(partialZero.props["aria-label"], "PartialEffort(Hours(0))");
});

test("work is placed on its formatted start day, including a cross-day slice, without splitting", () => {
    const tasks = [task("a")];
    const data = fixture({ assignments: [{
        id: "1", task: "a", unassigned: true, effort: 5,
        work: [{ start: "2026-12-10T23:00:00Z", end: "2026-12-11T03:00:00Z", hours: 5 }]
    }] });
    const localFormat = { ...format, date: date => new Date(date.getTime() + 2 * 3600000).toISOString().slice(0, 10) };
    const tree = render("assignments", data, tasks, { format: localFormat });
    assert.equal(tree.root.findByType("thead").findAllByType("th")[6].children.join(""), "2026-12-11");
    const taskRow = tree.root.findByType("tbody").findAllByType("tr")[1].findAllByType("td");
    assert.equal(taskRow[5].children.join(""), "5");
    assert.equal(taskRow[6].children.join(""), "");
    assert.equal(taskRow[6].props["aria-label"], "Hours(0)");
    assert.match(JSON.stringify(tree.toJSON()), /AssignmentContourConvention/);
});

test("timeline preserves recorded date labels, uses inclusive calendar bars and rejects invalid ranges", () => {
    const tasks = [
        task("first", { start: "2026-01-01T00:00:00Z", end: "2026-01-03T00:00:00Z", progress: 10 }),
        task("last", { start: "2026-01-02T00:00:00Z", end: "2026-01-05T00:00:00Z" }),
        task("missing", { start: "2026-01-01T00:00:00Z" }),
        task("invalid", { start: "2026-01-04T00:00:00Z", end: "2026-01-01T00:00:00Z" })
    ];
    const forest = buildForest(tasks);
    assert.deepEqual(timelineExtent(forest.ordered), { start: Date.parse(tasks[0].start), end: Date.parse(tasks[1].end) });
    assert.equal(taskRange(tasks[2]).error, "DatesMissing");
    assert.equal(taskRange(tasks[3]).error, "DatesInvalid");
    const now = Date.parse("2026-01-03T20:00:00Z");
    assert.equal(statusOf(tasks[0], now), "InProgress");
    assert.equal(statusOf(tasks[0], now + 86400000), "Late");
    const tree = render("timeline", fixture({ tasks }), tasks);
    const bars = tree.root.findAll(node => node.props.className?.startsWith("wbs-alt-bar") && node.props.role === "img");
    assert.equal(bars.length, 2);
    const dayWidth = bars[1].props.style.left - bars[0].props.style.left;
    assert.ok(Math.abs(bars[0].props.style.width - 3 * dayWidth) < 0.0001);
    assert.ok(Math.abs(bars[1].props.style.width - 4 * dayWidth) < 0.0001);
    assert.ok(bars[0].props.style.left > 0, "leaves context before the first task");
    assert.match(JSON.stringify(tree.toJSON()), /DatesMissing/);
    assert.match(JSON.stringify(tree.toJSON()), /DatesInvalid/);
});

test("view switching, timeline zoom and hierarchy navigation remain read-only", () => {
    const tasks = [
        task("summary", { summary: true, start: "2026-01-01", end: "2026-01-05" }),
        task("leaf", { parent: "summary", start: "2026-01-02", end: "2026-01-03" })
    ];
    const forest = buildForest(tasks);
    const data = fixture({ tasks, buckets: new Map([["empty", "Empty"]]) });
    let toggled = "";
    const base = { data, forest, nodes: forest.ordered, tasks: [tasks[1]], t, format, onToggle: id => { toggled = id; }, collapsed: new Set() };
    const tree = Renderer.create(React.createElement(AlternateViews, { ...base, view: "board" }));
    assert.match(JSON.stringify(tree.toJSON()), /Empty/);
    for (const view of ["timeline", "charts", "assignments", "people", "board"]) {
        Renderer.act(() => tree.update(React.createElement(AlternateViews, { ...base, view })));
        assert.match(JSON.stringify(tree.toJSON()), new RegExp(`${view[0].toUpperCase()}${view.slice(1)}View`));
        const buttons = tree.root.findAllByType("button");
        if (view === "timeline") {
            assert.equal(buttons.length, 1);
            Renderer.act(() => buttons[0].props.onClick());
            assert.equal(toggled, "summary");
            const before = tree.root.findByProps({ className: "wbs-alt-axis" }).props.style.width;
            Renderer.act(() => tree.update(React.createElement(AlternateViews, { ...base, view, timelineZoom: 1 })));
            assert.ok(tree.root.findByProps({ className: "wbs-alt-axis" }).props.style.width < before);
        } else assert.equal(buttons.length, 0);
    }
});

test("seven zoom levels keep native weekly spacing, calendar dates and arbitrary date navigation", () => {
    const tasks = [task("a", { start: "2026-12-10T09:00:00Z", end: "2026-12-11T00:00:00Z" })];
    const nodes = buildForest(tasks).ordered;
    const widths = [];
    for (let zoom = 1; zoom <= 7; zoom++) {
        const model = calendarTimeline(nodes, format, zoom);
        const range = model.ranges.get("a");
        widths.push(model.left(range.end) - model.left(range.start));
        assert.ok(model.ticks.length < 123);
        assert.ok(model.ticks.every(tick => tick % 86400000 === 0));
    }
    assert.equal(widths[6], 40);
    for (let i = 1; i < widths.length; i++) assert.ok(widths[i] > widths[i - 1]);
    const future = Date.UTC(2035, 6, 14), viewport = 730;
    const jumped = calendarTimeline(nodes, format, 7, future, viewport);
    assert.ok(jumped.start < future && jumped.end > future);
    assert.equal(jumped.pixelsPerDay, 20, "Go to date must not change zoom to fit the whole project");
    assert.ok(jumped.left(future) - viewport / 2 >= 0);
    const monthly = calendarTimeline(nodes, format, 5, Date.UTC(2027, 1, 15), 1800);
    assert.ok(monthly.width >= 1800);
    assert.ok(monthly.ticks.every(tick => new Date(tick).getUTCDate() === 1));
    assert.ok(new Set(monthly.ticks.slice(1).map((tick, i) => tick - monthly.ticks[i])).size > 1, "month boundaries must follow real month lengths");
    const local = { ...format, calendarDay: date => { const d = new Date(date.getTime() + 14 * 3600000); return Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()); } };
    const localModel = calendarTimeline(buildForest([task("late", { start: "2026-12-10T23:00:00Z", end: "2026-12-11T01:00:00Z" })]).ordered, local, 7);
    assert.deepEqual(localModel.ranges.get("late"), { start: Date.UTC(2026, 11, 11), end: Date.UTC(2026, 11, 12) });
});

test("filters use OR within sections, AND across sections, preserve ancestors and distinguish unknown data", () => {
    const tasks = [
        task("root", { summary: true }),
        task("a", { parent: "root", priority: 1, progress: 0, bucket: "b", labels: ["Release"], critical: true }),
        task("b", { parent: "root", priority: 5, progress: 100, bucket: "b", labels: [] }),
        task("unknown", { parent: "root" })
    ];
    const data = fixture({ tasks, assignments: [{ task: "a", unassigned: true }] });
    const forest = buildForest(tasks);
    const filters = { ...emptyFilters(), priority: ["PriorityUrgent", "PriorityMedium"], progress: ["NotStarted"], labels: ["Release"], critical: ["critical"], people: ["unassigned"] };
    const predicate = taskMatcher(data, forest, filters, format);
    assert.deepEqual(visibleNodes(forest, "", new Set(["root"]), predicate.matches).map(node => node.task.id), ["root", "a"]);
    assert.deepEqual(visibleNodes(forest, "unknown", new Set(), predicate.matches), [], "keyword must match the same task as the filters");
    assert.deepEqual(visibleNodes(forest, "", new Set()).map(node => node.task.id), ["root", "a", "b", "unknown"]);
    const denied = taskMatcher(fixture({ ...data, assignments: [], unavailable: new Set(["Assignments"]) }), forest, filters, format);
    assert.equal(denied.matches(forest.nodes.get("a")), false);
});

test("finish filters use user-local calendar weeks and report date conversion failures", () => {
    const tasks = [
        task("tomorrow", { end: "2026-12-10T00:00:00Z", progress: 0 }),
        task("next", { end: "2026-12-15T00:00:00Z", progress: 0 }),
        task("future", { end: "2026-12-22T00:00:00Z", progress: 0 }),
        task("missing")
    ];
    const forest = buildForest(tasks), data = fixture({ tasks }), now = Date.parse("2026-12-09T12:00:00Z");
    for (const [option, expected] of [["Tomorrow", ["tomorrow"]], ["NextWeek", ["next"]], ["Future", ["future"]], ["NoDate", ["missing"]]]) {
        const matcher = taskMatcher(data, forest, { ...emptyFilters(), finish: [option] }, format, now);
        assert.deepEqual(forest.ordered.filter(matcher.matches).map(node => node.task.id), expected);
    }
    const failed = taskMatcher(data, forest, { ...emptyFilters(), finish: ["Today"] }, { ...format, calendarDay() { throw Error("formatter unavailable"); } }, now);
    assert.deepEqual(failed.warnings, ["DateFormatFailed"]);
    assert.equal(forest.ordered.filter(failed.matches).length, 0);
});

test("Go to date calendar navigates months, keyboard dates and Today without editing records", () => {
    const today = Date.UTC(2026, 11, 9);
    let selected;
    let tree;
    Renderer.act(() => { tree = Renderer.create(React.createElement(TimelineCalendar, { value: today, today, format, t, select: day => { selected = day; } })); });
    const buttons = () => tree.root.findAllByType("button");
    const choose = label => buttons().find(button => button.props["aria-label"] === label);
    Renderer.act(() => choose("NextMonth").props.onClick());
    assert.ok(choose("CalendarDate(15,Month0,2027)"));
    Renderer.act(() => choose("CalendarDate(15,Month0,2027)").props.onClick());
    assert.equal(selected, Date.UTC(2027, 0, 15));
    const active = buttons().find(button => button.props.tabIndex === 0);
    Renderer.act(() => active.props.onKeyDown({ key: "PageDown", preventDefault() {} }));
    assert.ok(choose("CalendarDate(1,Month1,2027)"));
    Renderer.act(() => buttons().find(button => button.children.includes("Today")).props.onClick());
    assert.equal(selected, today);
    tree.unmount();
});
