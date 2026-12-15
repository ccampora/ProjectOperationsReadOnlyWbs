export type ReadApi = Pick<ComponentFramework.WebApi, "retrieveRecord" | "retrieveMultipleRecords">;
export interface Task {
    id: string;
    name: string;
    description: string;
    parent?: string;
    sequence: number;
    summary: boolean;
    start?: string;
    end?: string;
    startFormatted?: string;
    endFormatted?: string;
    duration?: number;
    effort?: number;
    progress?: number;
    bucket?: string;
    priority?: number;
    effortCompleted?: number;
    effortRemaining?: number;
    effortEstimate?: number;
    scheduleVariance?: number;
    blockDelete?: boolean;
    critical?: boolean;
    labels?: string[];
    goals?: string[];
    goalIds?: string[];
}
export interface Goal {
    id: string;
    name?: string;
    description?: string;
    start?: string;
    end?: string;
    startFormatted?: string;
    endFormatted?: string;
    status?: number;
    priority?: number;
}
export interface WorkSlice { start: string; end: string; hours: number }
export interface Assignment {
    id?: string; task?: string; resource?: string; team?: string; name?: string; effort?: number;
    start?: string; end?: string; work?: WorkSlice[]; unassigned?: boolean;
}
export interface Dependency { predecessor?: string; successor?: string; type?: number; lag?: number }
export interface Team { resource?: string; name?: string }
export interface WbsData {
    project: string;
    tasks: Task[];
    assignments: Assignment[];
    dependencies: Dependency[];
    teams: Map<string, Team>;
    resources: Map<string, string>;
    buckets: Map<string, string>;
    goals: Goal[];
    unavailable: Set<string>;
    warnings: string[];
}
type Row = Record<string, unknown>;
export const normalizeId = (value: string): string | undefined => {
    const id = value.trim().replace(/^\{(.+)\}$/, "$1").toLowerCase();
    return /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(id) ? id : undefined;
};
const text = (row: Row, key: string): string | undefined => {
    const value = row[key];
    return typeof value === "string" && value.trim().length > 0 ? value : undefined;
};
const idOf = (row: Row, key: string): string | undefined => normalizeId(text(row, key) ?? "");
const number = (row: Row, key: string): number | undefined =>
    typeof row[key] === "number" && Number.isFinite(row[key]) ? row[key] : undefined;
export class ReadFailure extends Error {
    constructor(public readonly key: string) { super(key); }
}
export class Cancelled extends Error {}
export function parsePlannedWork(value: unknown): WorkSlice[] | undefined {
    if (typeof value !== "string" || !value.trim()) return undefined;
    let rows: unknown;
    try { rows = JSON.parse(value); }
    catch (error) {
        if (error instanceof SyntaxError) return undefined;
        throw error;
    }
    if (!Array.isArray(rows)) return undefined;
    const instant = (raw: unknown): string | undefined => {
        if (typeof raw !== "string") return undefined;
        const legacy = /^\/Date\((-?\d+)(?:[+-]\d{4})?\)\/$/.exec(raw);
        const date = legacy ? new Date(Number(legacy[1])) :
            /^\d{4}-\d{2}-\d{2}T.*(?:Z|[+-]\d{2}:\d{2})$/.test(raw) ? new Date(raw) : undefined;
        return date && Number.isFinite(date.getTime()) ? date.toISOString() : undefined;
    };
    const work: WorkSlice[] = [];
    for (const raw of rows) {
        if (!raw || typeof raw !== "object") return undefined;
        const row = raw as Row;
        const start = instant(row.Start), end = instant(row.End), hours = number(row, "Hours");
        if (!start || !end || end < start || hours === undefined || hours < 0) return undefined;
        work.push({ start, end, hours });
    }
    return work;
}
export async function readProject(api: ReadApi, projectId: string, active: () => boolean): Promise<WbsData> {
    const normalized = normalizeId(projectId);
    if (!normalized) throw new ReadFailure("ConfigureProject");
    projectId = normalized;
    const check = () => { if (!active()) throw new Cancelled(); };
    const pages = async (table: string, select: string, filter: string, order: string): Promise<Row[]> => {
        const baseQuery = `?$select=${select}&$filter=${filter}&$orderby=${order}`;
        let query: string | undefined = baseQuery;
        const rows: Row[] = [];
        const visited = new Set<string>();
        while (query) {
            check();
            if (visited.has(query)) throw new ReadFailure("PaginationFailed");
            visited.add(query);
            const result = await api.retrieveMultipleRecords(table, query, 500);
            check();
            rows.push(...result.entities as Row[]);
            const next = result.nextLink;
            // The PCF API accepts the query portion of its own nextLink, not an absolute URL.
            if (next && !next.includes("?")) throw new ReadFailure("PaginationFailed");
            if (next) {
                const continuation = next.slice(next.indexOf("?") + 1).split("&").filter(option =>
                    !["$select", "$filter", "$orderby"].includes(decodeURIComponent(option.split("=")[0])));
                // Preserve the server's opaque paging token verbatim and reassert read scope on every page.
                query = baseQuery + (continuation.length ? `&${continuation.join("&")}` : "");
            } else query = undefined;
        }
        return rows;
    };
    check();
    let project: Row;
    try {
        project = await api.retrieveRecord("msdyn_project", projectId, "?$select=msdyn_projectid,msdyn_subject") as Row;
        check();
    } catch (error) {
        check();
        throw new ReadFailure("ProjectFailed");
    }
    let taskRows: Row[];
    try {
        taskRows = await pages("msdyn_projecttask",
            "msdyn_projecttaskid,msdyn_subject,msdyn_descriptionplaintext,_msdyn_parenttask_value,msdyn_displaysequence,msdyn_summary,msdyn_scheduledstart,msdyn_scheduledend,msdyn_start,msdyn_finish,msdyn_duration,msdyn_effort,msdyn_progress,_msdyn_projectbucket_value,msdyn_priority,msdyn_effortcompleted,msdyn_effortremaining,msdyn_effortestimateatcomplete,msdyn_schedulevariance,msdyn_userblockdelete,msdyn_iscritical",
            `_msdyn_project_value eq ${projectId}`, "msdyn_displaysequence asc,msdyn_projecttaskid asc");
    } catch (error) {
        check();
        throw new ReadFailure("TasksFailed");
    }
    const data: WbsData = {
        project: text(project, "msdyn_subject") ?? "",
        tasks: taskRows.map(row => {
            const id = idOf(row, "msdyn_projecttaskid");
            if (!id) throw new ReadFailure("TasksFailed");
            return {
                id, name: text(row, "msdyn_subject") ?? "", description: text(row, "msdyn_descriptionplaintext") ?? "",
                parent: idOf(row, "_msdyn_parenttask_value"), sequence: number(row, "msdyn_displaysequence") ?? Number.MAX_VALUE,
                summary: row.msdyn_summary === true,
                start: text(row, "msdyn_scheduledstart") ?? text(row, "msdyn_start"),
                end: text(row, "msdyn_scheduledend") ?? text(row, "msdyn_finish"),
                startFormatted: text(row, `${text(row, "msdyn_scheduledstart") ? "msdyn_scheduledstart" : "msdyn_start"}@OData.Community.Display.V1.FormattedValue`),
                endFormatted: text(row, `${text(row, "msdyn_scheduledend") ? "msdyn_scheduledend" : "msdyn_finish"}@OData.Community.Display.V1.FormattedValue`),
                duration: number(row, "msdyn_duration"), effort: number(row, "msdyn_effort"), progress: number(row, "msdyn_progress"),
                bucket: idOf(row, "_msdyn_projectbucket_value"),
                priority: number(row, "msdyn_priority"), effortCompleted: number(row, "msdyn_effortcompleted"),
                effortRemaining: number(row, "msdyn_effortremaining"), effortEstimate: number(row, "msdyn_effortestimateatcomplete"),
                scheduleVariance: number(row, "msdyn_schedulevariance"),
                blockDelete: typeof row.msdyn_userblockdelete === "boolean" ? row.msdyn_userblockdelete : undefined,
                critical: typeof row.msdyn_iscritical === "boolean" ? row.msdyn_iscritical : undefined
            };
        }),
        assignments: [], dependencies: [], teams: new Map(), resources: new Map(), buckets: new Map(), goals: [], unavailable: new Set(), warnings: []
    };
    const optional = async (label: string, table: string, select: string, lookup: string, pk: string, order = `${pk} asc`): Promise<Row[]> => {
        try { return await pages(table, select, `${lookup} eq ${projectId}`, order); }
        catch (error) {
            check();
            data.unavailable.add(label);
            data.warnings.push(`${label}Unavailable`);
            return [];
        }
    };
    // Sequential table reads bound request concurrency, including projects with thousands of assignments.
    const assignments = await optional("Assignments", "msdyn_resourceassignment",
        "msdyn_resourceassignmentid,_msdyn_taskid_value,_msdyn_projectteamid_value,_msdyn_bookableresourceid_value,msdyn_name,msdyn_effort,msdyn_start,msdyn_finish,msdyn_plannedwork",
        "_msdyn_projectid_value", "msdyn_resourceassignmentid");
    data.assignments = assignments.map(row => ({
        id: idOf(row, "msdyn_resourceassignmentid"),
        task: idOf(row, "_msdyn_taskid_value"), team: idOf(row, "_msdyn_projectteamid_value"),
        resource: idOf(row, "_msdyn_bookableresourceid_value"), name: text(row, "msdyn_name"), effort: number(row, "msdyn_effort"),
        start: text(row, "msdyn_start"), end: text(row, "msdyn_finish"), work: parsePlannedWork(row.msdyn_plannedwork),
        unassigned: row._msdyn_projectteamid_value === null && row._msdyn_bookableresourceid_value === null
    }));
    if (data.assignments.some(item => item.work === undefined)) data.warnings.push("WorkUnavailable");
    const teams = await optional("Teams", "msdyn_projectteam",
        "msdyn_projectteamid,_msdyn_bookableresourceid_value,msdyn_name", "_msdyn_project_value", "msdyn_projectteamid");
    teams.forEach(row => {
        const id = idOf(row, "msdyn_projectteamid");
        if (id) data.teams.set(id, { resource: idOf(row, "_msdyn_bookableresourceid_value"), name: text(row, "msdyn_name") });
    });
    const dependencies = await optional("Dependencies", "msdyn_projecttaskdependency",
        "msdyn_projecttaskdependencyid,_msdyn_predecessortask_value,_msdyn_successortask_value,msdyn_linktype,msdyn_projecttaskdependencylinklaginseconds",
        "_msdyn_project_value", "msdyn_projecttaskdependencyid");
    data.dependencies = dependencies.map(row => ({
        predecessor: idOf(row, "_msdyn_predecessortask_value"), successor: idOf(row, "_msdyn_successortask_value"),
        type: number(row, "msdyn_linktype"), lag: number(row, "msdyn_projecttaskdependencylinklaginseconds")
    }));
    const buckets = await optional("Buckets", "msdyn_projectbucket",
        "msdyn_projectbucketid,msdyn_name,msdyn_displayorder", "_msdyn_project_value", "msdyn_projectbucketid",
        "msdyn_displayorder asc,msdyn_projectbucketid asc");
    buckets.forEach(row => {
        const id = idOf(row, "msdyn_projectbucketid");
        if (id) data.buckets.set(id, text(row, "msdyn_name") ?? "");
    });
    const readTags = async (kind: "labels" | "goals", entity: string, nameColumn: string, link: string): Promise<void> => {
        const label = kind === "labels" ? "Labels" : "Goals";
        const pk = `${entity}id`, linkPk = `${link}id`;
        try {
            const extra = kind === "goals" ? ",msdyn_descriptionplaintext,msdyn_start,msdyn_end,msdyn_status,msdyn_priority,msdyn_displayorder" : "";
            const order = kind === "goals" ? `msdyn_displayorder asc,${pk} asc` : `${pk} asc`;
            const rows = await pages(entity, `${pk},${nameColumn}${extra}`, `_msdyn_projectid_value eq ${projectId}`, order);
            const names = new Map(rows.map(row => [idOf(row, pk), text(row, nameColumn)]));
            if (kind === "goals") {
                data.goals = rows.map(row => {
                    const id = idOf(row, pk);
                    if (!id) throw new ReadFailure("GoalsUnavailable");
                    return {
                        id, name: text(row, nameColumn), description: text(row, "msdyn_descriptionplaintext"),
                        start: text(row, "msdyn_start"), end: text(row, "msdyn_end"),
                        startFormatted: text(row, "msdyn_start@OData.Community.Display.V1.FormattedValue"),
                        endFormatted: text(row, "msdyn_end@OData.Community.Display.V1.FormattedValue"),
                        status: number(row, "msdyn_status"), priority: number(row, "msdyn_priority")
                    };
                });
            }
            const values = new Map<string, Set<string> | undefined>(data.tasks.map(task => [task.id, new Set<string>()]));
            const goalIds = new Map<string, Set<string> | undefined>(data.tasks.map(task => [task.id, new Set<string>()]));
            for (let i = 0; i < data.tasks.length; i += 40) {
                const ids = data.tasks.slice(i, i + 40).map(task => `_msdyn_projecttaskid_value eq ${task.id}`);
                const links = await pages(link, `${linkPk},_msdyn_projecttaskid_value,_${pk}_value`, `(${ids.join(" or ")})`, `${linkPk} asc`);
                links.forEach(row => {
                    const task = idOf(row, "_msdyn_projecttaskid_value");
                    if (!task || !values.has(task)) throw new ReadFailure(`${label}Unavailable`);
                    const related = idOf(row, `_${pk}_value`);
                    const name = related ? names.get(related) : undefined;
                    if (!name || !related) {
                        values.set(task, undefined);
                        goalIds.set(task, undefined);
                        data.warnings.push(`${label}Unavailable`);
                    } else {
                        values.get(task)?.add(name);
                        if (kind === "goals") goalIds.get(task)?.add(related);
                    }
                });
            }
            data.tasks.forEach(task => {
                const names = values.get(task.id);
                task[kind] = names ? Array.from(names) : undefined;
                if (kind === "goals") {
                    const ids = goalIds.get(task.id);
                    task.goalIds = ids ? Array.from(ids) : undefined;
                }
            });
        } catch (error) {
            check();
            data.unavailable.add(label);
            data.warnings.push(`${label}Unavailable`);
        }
    };
    await readTags("labels", "msdyn_projectlabel", "msdyn_projectlabeltext", "msdyn_projecttasktolabel");
    await readTags("goals", "msdyn_projectgoal", "msdyn_name", "msdyn_projecttasktogoal");
    const resourceIds = Array.from(new Set([
        ...data.assignments.map(item => item.resource),
        ...Array.from(data.teams.values()).map(item => item.resource)
    ].filter((id): id is string => !!id))).sort();
    try {
        for (let i = 0; i < resourceIds.length; i += 40) {
            const rows = await pages("bookableresource", "bookableresourceid,name",
                `(${resourceIds.slice(i, i + 40).map(id => `bookableresourceid eq ${id}`).join(" or ")})`, "bookableresourceid asc");
            rows.forEach(row => {
                const id = idOf(row, "bookableresourceid");
                const name = text(row, "name");
                if (id && name) data.resources.set(id, name);
            });
        }
    } catch (error) {
        check();
        data.unavailable.add("Resources");
        data.warnings.push("ResourcesUnavailable");
    }
    check();
    return data;
}

export type LoadState = { status: "loading" } | { status: "error"; key: string } | { status: "ready"; data: WbsData };
export class ProjectLoader {
    public state: LoadState = { status: "loading" };
    private generation = 0;
    private disposed = false;
    private listeners = new Set<() => void>();
    public subscribe = (listener: () => void): (() => void) => {
        this.listeners.add(listener);
        return () => { this.listeners.delete(listener); };
    };
    public async load(api: ReadApi, id: string): Promise<void> {
        const generation = ++this.generation;
        const active = () => !this.disposed && generation === this.generation;
        if (!active()) return;
        this.set({ status: "loading" });
        if (!normalizeId(id)) { this.set({ status: "error", key: "ConfigureProject" }); return; }
        try {
            const data = await readProject(api, id, active);
            if (active()) this.set({ status: "ready", data });
        } catch (error) {
            if (active()) this.set({ status: "error", key: error instanceof ReadFailure ? error.key : "TasksFailed" });
        }
    }
    public destroy(): void { this.disposed = true; ++this.generation; this.listeners.clear(); }
    private set(state: LoadState): void { this.state = state; this.listeners.forEach(listener => listener()); }
}
