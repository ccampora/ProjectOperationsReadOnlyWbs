import * as React from "react";
import { Button, Input } from "@fluentui/react-components";
import { Task, WbsData } from "./data";
import { Forest, Node } from "./hierarchy";
import { calendarDay, Formatters, Translate } from "./format";
import { peopleModel } from "./viewModels";

export interface TaskFilters {
    finish: string[]; progress: string[]; labels: string[]; buckets: string[];
    priority: string[]; critical: string[]; people: string[];
}
export const emptyFilters = (): TaskFilters => ({ finish: [], progress: [], labels: [], buckets: [], priority: [], critical: [], people: [] });
export const filterCount = (filters: TaskFilters): number =>
    filters.finish.length + filters.progress.length + filters.labels.length + filters.buckets.length +
    filters.priority.length + filters.critical.length + filters.people.length;
export function priorityKey(value: number | undefined): string | undefined {
    return value !== undefined && Number.isInteger(value) && value >= 1 && value <= 10 ?
        value === 1 ? "PriorityUrgent" : value <= 4 ? "PriorityImportant" : value <= 7 ? "PriorityMedium" : "PriorityLow" : undefined;
}
export function taskMatcher(data: WbsData, forest: Forest, filters: TaskFilters, format: Formatters, now = Date.now()) {
    const warnings = new Set<string>();
    const people = peopleModel(data, forest.ordered.filter(node => !node.task.summary && !node.children.length).map(node => node.task)).people;
    const personTasks = new Set(people.filter(person => filters.people.includes(person.key)).flatMap(person => person.tasks.map(task => task.id)));
    const dateOf = (value: string | number | undefined): number | undefined => {
        if (value === undefined) return undefined;
        const date = new Date(value);
        if (!Number.isFinite(date.getTime())) { warnings.add("DatesInvalid"); return undefined; }
        try {
            const day = calendarDay(date, format);
            if (Number.isFinite(day)) return day;
            warnings.add("DateFormatFailed");
        } catch { warnings.add("DateFormatFailed"); }
        return undefined;
    };
    const today = filters.finish.length ? dateOf(now) : undefined;
    const week = today === undefined ? undefined : today - ((new Date(today).getUTCDay() - (format.firstDayOfWeek ?? 0) + 7) % 7) * 86400000;
    const dates = filters.finish.length ? new Map(data.tasks.map(task => [task.id, dateOf(task.end)])) : new Map<string, number>();
    const finishMatches = (task: Task): boolean => {
        const finish = dates.get(task.id);
        return filters.finish.some(value => {
            if (value === "NoDate") return !task.end;
            if (finish === undefined || today === undefined || week === undefined) return false;
            switch (value) {
                case "Late": return task.progress !== undefined && task.progress < 100 && finish < today;
                case "Today": return finish === today;
                case "Tomorrow": return finish === today + 86400000;
                case "ThisWeek": return finish >= week && finish < week + 7 * 86400000;
                case "NextWeek": return finish >= week + 7 * 86400000 && finish < week + 14 * 86400000;
                case "Future": return finish >= week + 14 * 86400000;
                default: return false;
            }
        });
    };
    const matches = (node: Node): boolean => {
        const task = node.task;
        const progress = task.progress === undefined ? "StatusUnknown" : task.progress >= 100 ? "Completed" : task.progress > 0 ? "InProgress" : "NotStarted";
        return (!filters.finish.length || finishMatches(task)) &&
            (!filters.progress.length || filters.progress.includes(progress)) &&
            (!filters.labels.length || !!task.labels?.some(label => filters.labels.includes(label))) &&
            (!filters.buckets.length || filters.buckets.includes(task.bucket ?? "none")) &&
            (!filters.priority.length || filters.priority.includes(priorityKey(task.priority) ?? "StatusUnknown")) &&
            (!filters.critical.length || task.critical === true) &&
            (!filters.people.length || personTasks.has(task.id));
    };
    return { matches, warnings: Array.from(warnings) };
}
interface FilterPanelProps {
    data: WbsData; forest: Forest; filters: TaskFilters; setFilters: (filters: TaskFilters) => void;
    search: string; setSearch: (value: string) => void; close: () => void; t: Translate;
    timeline: boolean; showCritical: boolean; setShowCritical: (value: boolean) => void;
}
export function TaskFilterPanel({ data, forest, filters, setFilters, search, setSearch, close, t, timeline, showCritical, setShowCritical }: FilterPanelProps): React.ReactElement {
    const people = peopleModel(data, forest.ordered.filter(node => !node.task.summary && !node.children.length).map(node => node.task)).people;
    const labels = Array.from(new Set(data.tasks.flatMap(task => task.labels ?? []))).sort();
    const groups: { key: keyof TaskFilters; title: string; values: { value: string; name: string }[] }[] = [
        { key: "finish", title: "FinishDate", values: ["Late", "Today", "Tomorrow", "ThisWeek", "NextWeek", "Future", "NoDate"].map(value => ({ value, name: t(value) })) },
        { key: "progress", title: "Progress", values: ["NotStarted", "InProgress", "Completed"].map(value => ({ value, name: t(value) })) },
        { key: "labels", title: "Labels", values: labels.map(value => ({ value, name: value })) },
        { key: "buckets", title: "FilterBuckets", values: [
            ...Array.from(data.buckets, ([value, name]) => ({ value, name: name || t("BucketUnavailable") })),
            ...(data.tasks.some(task => !task.bucket) ? [{ value: "none", name: t("NoBucket") }] : [])
        ] },
        { key: "priority", title: "Priority", values: ["PriorityLow", "PriorityMedium", "PriorityImportant", "PriorityUrgent"].map(value => ({ value, name: t(value) })) },
        { key: "critical", title: "CriticalPath", values: [{ value: "critical", name: t("Critical") }] },
        { key: "people", title: "AssignedTo", values: people.map(person => ({ value: person.key, name: person.name?.trim() ? person.name : t(person.labelKey ?? "ResourceUnavailable") })) }
    ];
    return <aside className="wbs-filter-panel" aria-label={t("FilterTasks")}>
        <div className="wbs-filter-heading"><h2>{t("FilterTasks")}</h2><Button appearance="subtle" aria-label={t("CloseFilters")} onClick={close}>×</Button></div>
        <Button appearance="transparent" onClick={() => { setFilters(emptyFilters()); setSearch(""); setShowCritical(false); }}>{t("ClearFilters")}</Button>
        <Input type="search" value={search} aria-label={t("FilterKeyword")} placeholder={t("FilterKeyword")}
            onChange={(_, detail) => setSearch(detail.value)} />
        {timeline && <label className="wbs-filter-option"><input type="checkbox" role="switch" checked={showCritical}
            onChange={event => setShowCritical(event.currentTarget.checked)} />{t("ShowCriticalPath")}</label>}
        {groups.map(group => <details key={group.key} open={group.key === "finish" || group.key === "people"}>
            <summary>{t("FilterGroup", t(group.title), filters[group.key].length)}</summary>
            {!group.values.length && <p>{t("NoFilterValues")}</p>}
            {group.values.map(option => <label key={option.value} className="wbs-filter-option">
                <input type="checkbox" checked={filters[group.key].includes(option.value)} onChange={event => {
                    setFilters({ ...filters, [group.key]: event.currentTarget.checked ? [...filters[group.key], option.value] :
                        filters[group.key].filter(value => value !== option.value) });
                }} />{option.name}
            </label>)}
        </details>)}
        <p className="wbs-filter-notice">{t("FilterConvention")}</p>
    </aside>;
}
