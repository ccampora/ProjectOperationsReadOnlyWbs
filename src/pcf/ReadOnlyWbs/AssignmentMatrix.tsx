import * as React from "react";
import { Assignment, Task, WbsData } from "./data";
import { Forest } from "./hierarchy";
import { displayDate, Formatters, Translate } from "./format";

interface Slice { start: string; end: string; hours: number }
type ContouredAssignment = Assignment & { start?: string; end?: string; work?: Slice[]; unassigned?: boolean };
interface Row { key: string; assignment: ContouredAssignment; task: Task; days?: Map<string, number> }
interface Group { key: string; name?: string; labelKey?: string; rows: Row[] }
interface Period { label: string; days: Set<string> }
const dayMs = 86400000;

const dateLabel = (time: number, format: Formatters): string | undefined => {
    try { return format.date(new Date(time)) || undefined; } catch { return undefined; }
};
const valueLabel = (value: number | undefined, t: Translate, format: Formatters, compact = false): string =>
    value === undefined || !Number.isFinite(value) ? t("NotAvailable") :
        compact ? value === 0 ? "" : format.number(value) : t("Hours", format.number(value));
const sumLabel = (values: (number | undefined)[], t: Translate, format: Formatters, compact = false): string => {
    const known = values.filter((value): value is number => value !== undefined && Number.isFinite(value));
    if (!known.length) return t("NotAvailable");
    const sum = valueLabel(known.reduce((total, value) => total + value, 0), t, format, compact);
    return known.length < values.length ? t("PartialEffort", sum || format.number(0)) : sum;
};
const safeDate = (value: string | undefined, format: Formatters, t: Translate): string =>
    displayDate(value, undefined, format.date, t("NotAvailable"), t("DateFormatFailed"));

function contour(assignment: ContouredAssignment, format: Formatters): Map<string, number> | undefined {
    if (!Array.isArray(assignment.work)) return undefined;
    const days = new Map<string, number>();
    for (const slice of assignment.work) {
        const start = Date.parse(slice.start), end = Date.parse(slice.end);
        const label = dateLabel(start, format);
        if (!Number.isFinite(start) || !Number.isFinite(end) || end < start || !Number.isFinite(slice.hours) || !label) return undefined;
        days.set(label, (days.get(label) ?? 0) + slice.hours);
    }
    return days;
}

function periodValue(row: Row, period: Period): number | undefined {
    if (!row.days || !period.days.size) return undefined;
    let sum = 0;
    period.days.forEach(day => { sum += row.days!.get(day) ?? 0; });
    return sum;
}

export function AssignmentMatrix({ data, tasks, forest, t, format }: {
    data: WbsData; tasks: Task[]; forest: Forest; t: Translate; format: Formatters;
}): React.ReactElement {
    const [mode, setMode] = React.useState<"daily" | "weekly">("daily");
    const [offset, setOffset] = React.useState(0);
    const [collapsed, setCollapsed] = React.useState<Set<string>>(() => new Set());
    const byTask = new Map(tasks.map(task => [task.id, task]));
    const groups = new Map<string, Group>();
    const seen = new Set<string>();
    let missingTaskLink = false;
    let first = Infinity;
    if (!data.unavailable.has("Assignments")) data.assignments.forEach((source, index) => {
        const assignment = source as ContouredAssignment;
        if (!assignment.task) { missingTaskLink = true; return; }
        const task = byTask.get(assignment.task);
        if (!task || (assignment.id && seen.has(assignment.id))) return;
        if (assignment.id) seen.add(assignment.id);
        const team = assignment.team ? data.teams.get(assignment.team) : undefined;
        const resource = assignment.resource ?? team?.resource;
        const key = assignment.unassigned ? "unassigned" : resource ? `resource:${resource}` : "unresolved";
        const name = resource && !assignment.unassigned ? data.resources.get(resource) ?? (team?.resource === resource ? team.name : undefined) : undefined;
        let group = groups.get(key);
        if (!group) {
            group = { key, name, labelKey: assignment.unassigned ? "Unassigned" : resource ? "ResourceUnavailable" : "UnresolvedAssignment", rows: [] };
            groups.set(key, group);
        }
        const days = contour(assignment, format);
        if (days) assignment.work!.forEach(slice => { first = Math.min(first, Date.parse(slice.start)); });
        group.rows.push({ key: assignment.id ?? `row:${index}`, assignment, task, days });
    });
    const rows = Array.from(groups.values()).reduce<Row[]>((all, group) => all.concat(group.rows), []);
    // With no valid contour, the axis remains navigable but does not imply known work.
    if (!Number.isFinite(first)) {
        const starts = rows.map(row => Date.parse(row.assignment.start ?? "")).filter(Number.isFinite);
        first = starts.length ? Math.min(...starts) : Date.now();
    }
    const daysPerPeriod = mode === "daily" ? 1 : 7;
    const windowStart = first + offset * dayMs;
    const allocated = new Set<string>();
    const periods: Period[] = Array.from({ length: 14 }, (_, index) => {
        const start = windowStart + index * daysPerPeriod * dayMs;
        const labels = new Set<string>();
        for (let d = 0; d < daysPerPeriod; d++) {
            const label = dateLabel(start + d * dayMs, format);
            if (label && !allocated.has(label)) { labels.add(label); allocated.add(label); }
        }
        const startLabel = dateLabel(start, format) ?? t("DateFormatFailed");
        const endLabel = dateLabel(start + (daysPerPeriod - 1) * dayMs, format) ?? t("DateFormatFailed");
        return { label: mode === "daily" ? startLabel : t("AssignmentDateRange", startLabel, endLabel), days: labels };
    });
    const rangeEnd = windowStart + (14 * daysPerPeriod - 1) * dayMs;
    const toggle = (key: string) => {
        const next = new Set(collapsed);
        if (next.has(key)) next.delete(key); else next.add(key);
        setCollapsed(next);
    };
    const groupLabel = (group: Group) => group.name?.trim() ? group.name : t(group.labelKey ?? "ResourceUnavailable");
    const workCells = (items: Row[]) => periods.map((period, i) => {
        const values = items.map(row => periodValue(row, period));
        return <td key={i} aria-label={sumLabel(values, t, format)}>{sumLabel(values, t, format, true)}</td>;
    });
    return <section className="wbs-alt wbs-alt-assignments" aria-label={t("AssignmentsView")}>
        {data.unavailable.has("Assignments") ? <p role="status">{t("AssignmentsUnavailableShort")}</p> : <>
            <p>{t("AssignmentContourConvention")} {t("AssignmentHoursConvention")}</p>
            {missingTaskLink && <p role="status">{t("AssignmentMissingTask")}</p>}
            {!rows.length ? <p>{t("NoAssignments")}</p> : <>
                <div className="wbs-alt-matrix-toolbar">
                    <button type="button" aria-label={t("AssignmentPrevious")} onClick={() => setOffset(offset - 14 * daysPerPeriod)}>‹</button>
                    <span>{t("AssignmentDateRange", dateLabel(windowStart, format) ?? t("DateFormatFailed"),
                        dateLabel(rangeEnd, format) ?? t("DateFormatFailed"))}</span>
                    <button type="button" aria-label={t("AssignmentNext")} onClick={() => setOffset(offset + 14 * daysPerPeriod)}>›</button>
                    <label>{t("AssignmentScale")} <select aria-label={t("AssignmentScale")} value={mode}
                        onChange={event => { setMode(event.currentTarget.value as "daily" | "weekly"); setOffset(0); }}>
                        <option value="daily">{t("AssignmentDaily")}</option><option value="weekly">{t("AssignmentWeekly")}</option>
                    </select></label>
                </div>
                <div className="wbs-alt-matrix-scroll" role="region" aria-label={t("AssignmentsView")} tabIndex={0}>
                    <table className="wbs-alt-matrix">
                        <thead><tr>
                            <th scope="col">{t("AssignedTo")}</th><th scope="col">{t("OutlineNumber")}</th>
                            <th scope="col">{t("Task")}</th><th scope="col">{t("Start")}</th><th scope="col">{t("Finish")}</th>
                            <th scope="col">{t("Effort")}</th>
                            {periods.map((period, i) => <th scope="col" key={i}>{period.label}</th>)}
                        </tr></thead>
                        <tbody>{Array.from(groups.values()).map(group => <React.Fragment key={group.key}>
                            <tr className="wbs-alt-matrix-group">
                                <th scope="row"><button type="button" className="wbs-alt-chevron"
                                    aria-expanded={!collapsed.has(group.key)}
                                    aria-label={t(collapsed.has(group.key) ? "ExpandAssignmentGroup" : "CollapseAssignmentGroup", groupLabel(group))}
                                    onClick={() => toggle(group.key)}>{collapsed.has(group.key) ? "▸" : "▾"}</button>{groupLabel(group)}</th>
                                <td /><td /><td /><td />
                                <td>{sumLabel(group.rows.map(row => row.assignment.effort), t, format)}</td>
                                {workCells(group.rows)}
                            </tr>
                            {!collapsed.has(group.key) && group.rows.map(row => <tr key={row.key}>
                                <td>{groupLabel(group)}</td><td>{forest.nodes.get(row.task.id)?.wbs ?? t("NotAvailable")}</td>
                                <th scope="row">{row.task.name || t("UnnamedTask")}</th>
                                <td>{safeDate(row.assignment.start, format, t)}</td><td>{safeDate(row.assignment.end, format, t)}</td>
                                <td>{valueLabel(row.assignment.effort, t, format)}</td>
                                {workCells([row])}
                            </tr>)}
                        </React.Fragment>)}
                        <tr className="wbs-alt-matrix-total"><th scope="row">{t("AssignmentTotal")}</th>
                            <td /><td /><td /><td /><td>{sumLabel(rows.map(row => row.assignment.effort), t, format)}</td>
                            {workCells(rows)}
                        </tr></tbody>
                    </table>
                </div>
            </>}
        </>}
    </section>;
}
