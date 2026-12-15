import { WbsData } from "./data";
import { Forest } from "./hierarchy";
export type Translate = (key: string, ...args: (string | number)[]) => string;
export function translator(get: (key: string) => string): Translate {
    return (key, ...args) => {
        let value: string;
        try { value = get(key) || key; } catch { value = key; }
        return value.replace(/\{(\d+)\}/g, (match: string, index: string) => String(args[Number(index)] ?? match));
    };
}
export interface Formatters {
    date: (value: Date) => string;
    number: (value: number) => string;
    calendarDay?: (value: Date) => number;
    axisDate?: (value: number, year: boolean, monthOnly: boolean) => string;
    firstDayOfWeek?: number;
    months?: string[];
    weekdays?: string[];
}
export function calendarDay(value: Date, format: Formatters): number {
    return format.calendarDay ? format.calendarDay(value) : Date.UTC(value.getUTCFullYear(), value.getUTCMonth(), value.getUTCDate());
}
export const dependencyTypes: Record<number, string> = { 192350000: "FS", 192350001: "SS", 192350002: "FF", 192350004: "SF" };
export function displayDate(value: string | undefined, formatted: string | undefined, format: Formatters["date"], unavailable: string, failed: string): string {
    if (formatted) return formatted;
    if (!value) return unavailable;
    const date = new Date(value);
    if (Number.isNaN(date.getTime())) return failed;
    // These columns look DateOnly but use UserLocal behavior. Preserve the instant;
    // the host PCF formatter owns date/user settings, not the browser's UTC substring.
    try { return format(date) || failed; } catch { return failed; }
}
export function displayMaps(data: WbsData, forest: Forest, t: Translate, formatNumber: Formatters["number"]): {
    assignments: Map<string, string>; predecessors: Map<string, string>; successors: Map<string, string>;
} {
    const assignments = new Map<string, string[]>();
    const predecessors = new Map<string, string[]>();
    const successors = new Map<string, string[]>();
    data.assignments.forEach(item => {
        if (!item.task) return;
        const team = item.team ? data.teams.get(item.team) : undefined;
        const resource = item.resource ?? team?.resource;
        let label: string;
        if (item.unassigned && !resource && !item.team) label = t("Unassigned");
        else if (resource) {
            const name = data.resources.get(resource);
            label = name ?? t("ResourceUnavailable");
        }
        else if (item.team && !team) label = t("TeamUnavailable");
        else if (team) label = team.name ?? t("UnnamedAssignment");
        else label = item.name ? `${item.name} (${t("UnnamedAssignment")})` : t("UnnamedAssignment");
        const labels = assignments.get(item.task) ?? [];
        labels.push(label);
        assignments.set(item.task, labels);
    });
    data.dependencies.forEach(item => {
        const type = item.type !== undefined ? dependencyTypes[item.type] : undefined;
        const lag = item.lag !== undefined && item.lag !== 0 ? ` ${t("LagSeconds", formatNumber(item.lag))}` : "";
        const add = (map: Map<string, string[]>, id: string | undefined, other: string | undefined, missing: string) => {
            if (!id) return;
            const node = other ? forest.nodes.get(other) : undefined;
            const label = node ? `${node.wbs} ${node.task.name || t("UnnamedTask")}` : t(missing);
            const labels = map.get(id) ?? [];
            labels.push(`${label} (${t(type ?? "UnknownLink")})${lag}`);
            map.set(id, labels);
        };
        add(predecessors, item.successor, item.predecessor, "PredecessorUnavailable");
        add(successors, item.predecessor, item.successor, "SuccessorUnavailable");
    });
    return {
        assignments: new Map(Array.from(assignments, ([id, labels]) => [id, Array.from(new Set(labels)).join("; ")])),
        predecessors: new Map(Array.from(predecessors, ([id, labels]) => [id, labels.join("; ")])),
        successors: new Map(Array.from(successors, ([id, labels]) => [id, labels.join("; ")]))
    };
}
