import { Assignment, Task, WbsData } from "./data";
import { Node } from "./hierarchy";
import { calendarDay, Formatters } from "./format";

export type Status = "NotStarted" | "InProgress" | "Completed" | "Late" | "StatusUnknown";
export const statusKeys: Status[] = ["NotStarted", "InProgress", "Late", "Completed", "StatusUnknown"];
const day = 24 * 60 * 60 * 1000;

export function statusOf(task: Task, now = Date.now()): Status {
    if (task.progress === undefined || !Number.isFinite(task.progress)) return "StatusUnknown";
    const progress = Math.max(0, Math.min(100, task.progress));
    if (progress === 100) return "Completed";
    const end = task.end ? Date.parse(task.end) : NaN;
    // A finish within the preceding 24 hours is never considered late, including date-only work due today.
    if (Number.isFinite(end) && end < now - day) return "Late";
    return progress === 0 ? "NotStarted" : "InProgress";
}

export interface BucketGroup { key: string; labelKey?: string; name?: string; tasks: Task[] }
export function bucketGroups(data: WbsData, tasks: Task[]): BucketGroup[] {
    const groups = new Map<string, BucketGroup>();
    const buckets = data.buckets;
    if (!data.unavailable.has("Buckets")) {
        buckets?.forEach((name, id) => groups.set(`bucket:${id}`, { key: `bucket:${id}`, name, tasks: [] }));
    }
    tasks.forEach(task => {
        const bucket = task.bucket;
        const key = data.unavailable.has("Buckets") ? "unavailable" :
            bucket ? `bucket:${bucket}` : "none";
        let group = groups.get(key);
        if (!group) {
            group = { key, labelKey: key === "none" ? "NoBucket" : "BucketUnavailable", tasks: [] };
            groups.set(key, group);
        }
        group.tasks.push(task);
    });
    return Array.from(groups.values());
}

export interface Person {
    key: string;
    name?: string;
    labelKey?: string;
    tasks: Task[];
    effort: number;
    effortCount: number;
    effortMissing: boolean;
    effortByStatus: Map<Status, number>;
}
export interface PeopleModel { people: Person[]; assignmentsUnavailable: boolean; identityIncomplete: boolean }

export function peopleModel(data: WbsData, tasks: Task[]): PeopleModel {
    const byTask = new Map(tasks.map(task => [task.id, task]));
    const people = new Map<string, Person>();
    const assignmentsUnavailable = data.unavailable.has("Assignments");
    const missingTaskLink = data.assignments.some(item => !item.task);
    let identityIncomplete = data.unavailable.has("Teams") || data.unavailable.has("Resources");
    const addPerson = (key: string, name?: string, labelKey?: string): Person => {
        let person = people.get(key);
        if (!person) {
            person = { key, name, labelKey, tasks: [], effort: 0, effortCount: 0, effortMissing: assignmentsUnavailable || missingTaskLink,
                effortByStatus: new Map(statusKeys.map(status => [status, 0])) };
            people.set(key, person);
        }
        return person;
    };
    const resourcePerson = (id: string, fallback?: string) =>
        addPerson(`resource:${id}`, data.resources.get(id) ?? fallback, data.resources.get(id) ?? fallback ? undefined : "ResourceUnavailable");
    data.teams.forEach(team => {
        if (team.resource) resourcePerson(team.resource, team.name);
        else identityIncomplete = true;
    });
    if (!assignmentsUnavailable) {
        const assigned = new Set<string>();
        const seen = new Set<string>();
        if (missingTaskLink) identityIncomplete = true;
        data.assignments.forEach(item => {
            const task = item.task && byTask.get(item.task);
            if (!task) return;
            if (item.id && seen.has(item.id)) return;
            if (item.id) seen.add(item.id);
            assigned.add(task.id);
            const team = item.team ? data.teams.get(item.team) : undefined;
            const resource = item.resource ?? team?.resource;
            const person = item.unassigned ? addPerson("unassigned", undefined, "Unassigned") :
                resource ? resourcePerson(resource, resource === team?.resource ? team.name : undefined) :
                    addPerson("unresolved", undefined, "UnresolvedAssignment");
            if (!resource && !item.unassigned) identityIncomplete = true;
            if (!person.tasks.some(existing => existing.id === task.id)) person.tasks.push(task);
            if (item.effort !== undefined && Number.isFinite(item.effort)) {
                person.effort += item.effort;
                const status = statusOf(task);
                person.effortByStatus.set(status, (person.effortByStatus.get(status) ?? 0) + item.effort);
                person.effortCount++;
            } else person.effortMissing = true;
        });
        tasks.forEach(task => {
            if (assigned.has(task.id)) return;
            const person = missingTaskLink ? addPerson("assignment-unknown", undefined, "AssignmentStatusUnknown") :
                addPerson("unassigned", undefined, "Unassigned");
            person.tasks.push(task);
            if (!missingTaskLink && task.effort !== undefined && Number.isFinite(task.effort)) {
                person.effort += task.effort;
                const status = statusOf(task);
                person.effortByStatus.set(status, (person.effortByStatus.get(status) ?? 0) + task.effort);
                person.effortCount++;
            } else person.effortMissing = true;
        });
    }
    return { people: Array.from(people.values()), assignmentsUnavailable, identityIncomplete };
}

export type DateRange = { start: number; end: number } | { error: "DatesMissing" | "DatesInvalid" };
export function taskRange(task: Task): DateRange {
    if (!task.start || !task.end) return { error: "DatesMissing" };
    const start = Date.parse(task.start);
    const end = Date.parse(task.end);
    if (!Number.isFinite(start) || !Number.isFinite(end) || end < start) return { error: "DatesInvalid" };
    return { start, end };
}
export function timelineExtent(nodes: Node[]): { start: number; end: number } | undefined {
    let start = Infinity, end = -Infinity;
    nodes.forEach(node => {
        const range = taskRange(node.task);
        if ("error" in range) return;
        start = Math.min(start, range.start);
        end = Math.max(end, range.end);
    });
    if (!Number.isFinite(start)) return undefined;
    // A zero-duration task still needs a visible axis, without altering its own dates.
    return { start, end: end === start ? start + day : end };
}

export function calendarTimeline(nodes: Node[], format: Formatters, zoom: number, focus?: number, viewportWidth = 950) {
    const level = Math.max(1, Math.min(7, Math.round(zoom)));
    const userDay = (instant: number) => calendarDay(new Date(instant), format);
    const ranges = new Map<string, { start: number; end: number } | { error: string }>();
    let first = Infinity, last = -Infinity;
    nodes.forEach(node => {
        const range = taskRange(node.task);
        if ("error" in range) { ranges.set(node.task.id, range); return; }
        try {
            const start = userDay(range.start), finish = userDay(range.end);
            if (!Number.isFinite(start) || !Number.isFinite(finish) || finish < start) {
                ranges.set(node.task.id, { error: "DatesInvalid" }); return;
            }
            // Native bars cover each displayed calendar date, including the finish date.
            const end = finish + day;
            ranges.set(node.task.id, { start, end });
            first = Math.min(first, start); last = Math.max(last, end);
        } catch {
            ranges.set(node.task.id, { error: "DateFormatFailed" });
        }
    });
    const valid = Number.isFinite(first);
    const desired = [2 / 3, 5 / 3, 2.5, 10 / 3, 8.3, 10, 20][level - 1];
    const start = valid ? focus === undefined ? first - 7 * day : focus - (viewportWidth / 2 + 280) / desired * day : 0;
    const days = valid ? focus === undefined ? (last - start) / day + 90 : (viewportWidth + 560) / desired : 90;
    const pixelsPerDay = desired;
    const width = Math.max(950, viewportWidth, Math.min(30000, days * pixelsPerDay));
    const end = start + width / pixelsPerDay * day;
    const step = Math.max([210, 84, 56, 42, 30, 14, 7][level - 1], Math.ceil((end - start) / day / 120 / 7) * 7);
    let tick = Math.floor(start / day) * day - ((new Date(start).getUTCDay() - (format.firstDayOfWeek ?? 0) + 7) % 7) * day;
    if (level === 5) { const date = new Date(start); tick = Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), 1); }
    const ticks: number[] = [];
    while (valid && tick <= end && ticks.length < 122) {
        if (tick >= start) ticks.push(tick);
        if (level === 5 && step === 30) {
            const date = new Date(tick); tick = Date.UTC(date.getUTCFullYear(), date.getUTCMonth() + 1, 1);
        } else tick += step * day;
    }
    return { valid, ranges, start, end, width, level, ticks, step, pixelsPerDay,
        left: (instant: number) => (instant - start) / day * pixelsPerDay, calendarDay: userDay };
}
