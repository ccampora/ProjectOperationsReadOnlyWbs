import * as React from "react";
import { Button, FluentProvider, Input, Menu, MenuDivider, MenuItemCheckbox, MenuList, MenuPopover, MenuTrigger, Spinner, Theme, useId, webLightTheme } from "@fluentui/react-components";
import { ProjectLoader, WbsData, ReadApi } from "./data";
import { buildForest, ROW_HEIGHT, rowWindow, visibleNodes } from "./hierarchy";
import { displayDate, displayMaps, Formatters, Translate } from "./format";
import { AlternateViews } from "./AlternateViews";
import { emptyFilters, filterCount, priorityKey, TaskFilterPanel, TaskFilters, taskMatcher } from "./TaskFilters";
import { TimelineDatePicker } from "./TimelineDatePicker";

const projectLightTheme: Theme = {
    ...webLightTheme, colorNeutralForeground1: "#323130", colorNeutralForeground2: "#605e5c",
    colorNeutralStroke2: "#edebe9", colorPaletteGreenForeground1: "#107c41", colorPaletteBlueForeground2: "#0078d4"
};
type View = "grid" | "board" | "timeline" | "charts" | "assignments" | "people" | "goals";
const views: { id: View; key: string }[] = [
    { id: "grid", key: "Grid" }, { id: "board", key: "Board" }, { id: "timeline", key: "Timeline" },
    { id: "charts", key: "Charts" }, { id: "assignments", key: "Assignments" }, { id: "people", key: "People" },
    { id: "goals", key: "GoalsView" }
];
const extraColumns = [
    { key: "Priority", width: 144 }, { key: "Bucket", width: 180 }, { key: "Labels", width: 200 },
    { key: "PercentComplete", width: 144 }, { key: "Dependents", width: 260 }, { key: "Goal", width: 200 },
    { key: "OutlineNumber", width: 144 }, { key: "EffortCompleted", width: 180 },
    { key: "EffortRemaining", width: 180 }, { key: "EffortEstimate", width: 240 },
    { key: "ScheduleVariance", width: 180 }, { key: "BlockDelete", width: 144 }
] as const;
type ExtraColumn = typeof extraColumns[number]["key"];
function ColumnIcon({ column }: { column: ExtraColumn }): React.ReactElement {
    const path = column === "Priority" ? "M10 3h4l-1 12h-2z M11 19h2v2h-2z" :
        column === "Bucket" ? "M3 3h18v18H3z M11 3v18 M3 10h8 M11 15h10" :
        column === "Labels" ? "M3 11 12 2h9v9l-9 10z M17 6h1v1h-1z" :
        column === "Goal" ? "M7 3h10v7a5 5 0 0 1-10 0z M7 5H3v4a4 4 0 0 0 4 4 M17 5h4v4a4 4 0 0 1-4 4 M12 15v6 M7 21h10" :
        column === "Dependents" ? "M3 3h5v18H3z M16 3h5v18h-5z M8 12h8 M12 8l4 4-4 4" : "M2 5h20v14H2z";
    return <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true">
        <path d={path} fill="none" stroke="currentColor" strokeWidth="1.25" />
        {!["Priority", "Bucket", "Labels", "Goal", "Dependents"].includes(column) &&
            <text x="12" y="15" textAnchor="middle" fill="currentColor" fontSize="8">{column === "BlockDelete" ? "Abc" : "123"}</text>}
    </svg>;
}
function ViewIcon({ view }: { view: View }): React.ReactElement {
    const paths: Record<View, string> = {
        grid: "M3 3h18v18H3z M3 9h18 M3 15h18 M9 3v18 M15 3v18",
        board: "M3 3h18v18H3z M11 3v18 M3 10h8 M11 15h10",
        timeline: "M3 4h18v16H3z M7 2v4 M17 2v4 M3 8h18 M6 12h7 M11 16h7",
        charts: "M11 3a9 9 0 1 0 10 10H11z M15 2v7h7a9 9 0 0 0-7-7",
        assignments: "M14 20H3V3h16v8 M3 8h16 M18 14a2 2 0 1 0 0 4a2 2 0 1 0 0-4 M14 23v-1a4 3 0 0 1 8 0v1",
        people: "M8 3a3 3 0 1 0 0 6a3 3 0 1 0 0-6 M17 4a2 2 0 1 0 0 4a2 2 0 1 0 0-4 M2 20v-3a6 5 0 0 1 12 0v3z M17 12a5 4 0 0 1 5 4v3h-5",
        goals: "M7 3h10v7a5 5 0 0 1-10 0z M7 5H3v4a4 4 0 0 0 4 4 M17 5h4v4a4 4 0 0 1-4 4 M12 15v6 M7 21h10"
    };
    return <svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true" focusable="false">
        <path d={paths[view]} fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinejoin="round" />
    </svg>;
}

export interface ViewProps { loader: ProjectLoader; api: ReadApi; projectId: string; t: Translate; format: Formatters; rtl: boolean; theme?: Partial<Theme> }
export function WbsView({ loader, api, projectId, t, format, rtl, theme }: ViewProps): React.ReactElement {
    const [state, setState] = React.useState(loader.state);
    React.useEffect(() => {
        const unsubscribe = loader.subscribe(() => setState(loader.state));
        setState(loader.state);
        return unsubscribe;
    }, [loader]);
    return <FluentProvider theme={theme ?? projectLightTheme} className="readonly-wbs" dir={rtl ? "rtl" : "ltr"}>
        {state.status === "loading" && <div role="status" aria-live="polite"><Spinner label={t("Loading")} /></div>}
        {state.status === "error" && <div role="alert">
            <p>{t(state.key)}</p>
            {state.key !== "ConfigureProject" && <Button onClick={() => { void loader.load(api, projectId); }}>{t("Retry")}</Button>}
        </div>}
        {state.status === "ready" && <TaskTable data={state.data} t={t} format={format}
            refresh={() => { void loader.load(api, projectId); }} />}
    </FluentProvider>;
}
interface TableProps { data: WbsData; t: Translate; format: Formatters; refresh: () => void }
export function TaskTable({ data, t, format, refresh }: TableProps): React.ReactElement {
    const forest = React.useMemo(() => buildForest(data.tasks), [data]);
    const maps = React.useMemo(() => displayMaps(data, forest, t, format.number), [data, forest, t, format]);
    const [search, setSearch] = React.useState("");
    const [view, setView] = React.useState<View>("grid");
    const [columns, setColumns] = React.useState<ExtraColumn[]>([]);
    const [timelineZoom, setTimelineZoom] = React.useState(7);
    const [timelineDate, setTimelineDate] = React.useState<{ day: number; sequence: number }>();
    const [filters, setFilters] = React.useState<TaskFilters>(emptyFilters);
    const [filtersOpen, setFiltersOpen] = React.useState(false);
    const [showCritical, setShowCritical] = React.useState(false);
    const [collapsed, setCollapsed] = React.useState<Set<string>>(() => new Set());
    const [scrollTop, setScrollTop] = React.useState(0);
    const [viewportHeight, setViewportHeight] = React.useState(440);
    const viewport = React.useRef<HTMLDivElement>(null);
    const filtersButton = React.useRef<HTMLButtonElement>(null);
    React.useEffect(() => {
        const element = viewport.current;
        if (view !== "grid" || !element) return;
        const measure = () => {
            if (element.clientHeight > 0) setViewportHeight(element.clientHeight);
        };
        measure();
        const observer = new ResizeObserver(measure);
        observer.observe(element);
        return () => observer.disconnect();
    }, [view]);
    const headingId = useId("wbs-heading");
    const tabsId = useId("wbs-views");
    const activeFilters = filterCount(filters);
    const revealing = !!search.trim() || activeFilters > 0;
    const matcher = React.useMemo(() => taskMatcher(data, forest, filters, format), [data, forest, filters, format]);
    const visible = React.useMemo(() => visibleNodes(forest, search, collapsed, activeFilters ? matcher.matches : undefined), [forest, search, collapsed, matcher, activeFilters]);
    const matched = React.useMemo(() => visibleNodes(forest, search, new Set(), activeFilters ? matcher.matches : undefined), [forest, search, matcher, activeFilters]);
    const leafTasks = React.useMemo(() => matched.filter(node => !node.task.summary && !node.children.length)
        .map(node => node.task), [matched]);
    const range = rowWindow(visible.length, scrollTop, viewportHeight);
    const resetScroll = () => { setScrollTop(0); if (viewport.current) viewport.current.scrollTop = 0; };
    const toggle = (id: string) => {
        const next = new Set(collapsed);
        if (next.has(id)) next.delete(id); else next.add(id);
        setCollapsed(next);
    };
    const headers = ["RowNumber", "TaskName", "QuickLook", "AssignedTo", "Start", "Finish", "Duration", "Effort", "DependsOn"];
    const selectedColumns = extraColumns.filter(column => columns.includes(column.key));
    const columnWidths = [55, 350, 138, 240, 144, 144, 144, 144, 260, ...selectedColumns.map(column => column.width), 170];
    const columnCount = columnWidths.length;
    const missing = t("NotAvailable");
    const columnValue = (column: ExtraColumn, node: typeof forest.ordered[number]): string => {
        const task = node.task;
        const hours = (value: number | undefined) => value === undefined ? missing : t("Hours", format.number(value));
        switch (column) {
            case "Priority": {
                const value = task.priority;
                return value === undefined ? missing : priorityKey(value) ?
                    t(priorityKey(value) ?? "NotAvailable") :
                    t("PriorityUnknown", format.number(value));
            }
            case "Bucket": {
                if (data.unavailable.has("Buckets")) return t("BucketUnavailable");
                if (!task.bucket) return t("NoBucket");
                const name = data.buckets.get(task.bucket);
                return name?.trim() ? name : t("BucketUnavailable");
            }
            case "Labels": return task.labels === undefined ? t("LabelsUnavailableShort") : task.labels.join("; ") || t("None");
            case "Goal": return task.goals === undefined ? t("GoalsUnavailableShort") : task.goals.join("; ") || t("None");
            case "PercentComplete": return task.progress === undefined ? missing : t("Percent", format.number(task.progress));
            case "Dependents": return data.unavailable.has("Dependencies") ? t("DependentsUnavailableShort") :
                maps.successors.get(task.id) ?? t("None");
            case "OutlineNumber": return node.wbs;
            case "EffortCompleted": return hours(task.effortCompleted);
            case "EffortRemaining": return hours(task.effortRemaining);
            case "EffortEstimate": return hours(task.effortEstimate);
            case "ScheduleVariance": return hours(task.scheduleVariance);
            case "BlockDelete": return task.blockDelete === undefined ? missing : t(task.blockDelete ? "Yes" : "No");
        }
    };
    const warnings = Array.from(new Set([...data.warnings, ...forest.warnings, ...matcher.warnings]));
    const hierarchical = view === "grid" || view === "timeline";
    const changeView = (next: View) => { setView(next); resetScroll(); };
    const tabKeys = (event: React.KeyboardEvent, index: number) => {
        const step = event.key === "ArrowRight" ? 1 : event.key === "ArrowLeft" ? -1 : 0;
        const next = event.key === "Home" ? 0 : event.key === "End" ? views.length - 1 :
            step ? (index + step + views.length) % views.length : -1;
        if (next < 0) return;
        event.preventDefault();
        changeView(views[next].id);
        const buttons = event.currentTarget.parentElement?.querySelectorAll<HTMLButtonElement>('[role="tab"]');
        buttons?.[next].focus();
    };
    return <section className="wbs-view-shell" aria-labelledby={headingId}>
        <h2 id={headingId} className="wbs-sr-only">{data.project || t("UnnamedProject")} — {t("Title")}</h2>
        <div className="wbs-commandbar">
            <span className="wbs-readonly" title={t("ReadOnlyNotice")} aria-label={t("ReadOnlyNotice")}>
                <svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true"><circle cx="12" cy="12" r="9" fill="none"
                    stroke="currentColor" /><path d="m8 12 3 3 5-6" fill="none" stroke="currentColor" strokeWidth="1.5" /></svg>
                <span className="wbs-sr-only">{t("ReadOnly")}</span>
            </span>
            <div className="wbs-view-tabs" role="tablist" aria-label={t("ProjectViews")}>
                {views.map((item, index) => <button key={item.id} id={`${tabsId}-${item.id}`} type="button" role="tab"
                    aria-label={t(item.key)} aria-selected={view === item.id} aria-controls={`${tabsId}-panel`} tabIndex={view === item.id ? 0 : -1}
                    className={view === item.id ? "wbs-view-tab wbs-active" : "wbs-view-tab"}
                    onKeyDown={event => tabKeys(event, index)} onClick={() => changeView(item.id)}>
                    <ViewIcon view={item.id} /><span className="wbs-view-tab-label">{t(item.key)}</span>
                </button>)}
            </div>
            <Button appearance="subtle" className="wbs-filter-trigger" aria-expanded={filtersOpen} ref={filtersButton}
                onClick={() => setFiltersOpen(!filtersOpen)}>
                <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true"><path d="M3 4h18l-7 8v7l-4 2v-9z" fill="none" stroke="currentColor" /></svg>
                {t("Filters")}{activeFilters + (search.trim() ? 1 : 0) > 0 ? ` (${activeFilters + (search.trim() ? 1 : 0)})` : ""}
            </Button>
            {view === "timeline" && <div className="wbs-timeline-controls">
                <label>{t("TimelineZoom")} <input type="range" min={1} max={7} step={1} value={timelineZoom}
                    aria-label={t("TimelineZoomSlider")} onChange={event => setTimelineZoom(Number(event.currentTarget.value))} /></label>
                <TimelineDatePicker value={timelineDate?.day} format={format} t={t}
                    select={day => setTimelineDate(previous => ({ day, sequence: (previous?.sequence ?? 0) + 1 }))} />
            </div>}
            <span className="wbs-readonly-label" title={t("ReadOnlyNotice")}>{t("ReadOnly")}</span>
        </div>
        {warnings.length > 0 && <div role="status" className="wbs-warning"><strong>{t("Warning")}</strong>
            <ul>{warnings.map(key => <li key={key}>{t(key)}</li>)}</ul>
        </div>}
        {view !== "timeline" && <div className="wbs-toolbar">
            <label><span className="wbs-sr-only">{t("Search")}</span><Input value={search} onChange={(_, detail) => { setSearch(detail.value); resetScroll(); }}
                aria-label={t("Search")} placeholder={t("SearchPlaceholder")} /></label>
            {hierarchical && <Button appearance="subtle" disabled={revealing} onClick={() => { setCollapsed(new Set()); resetScroll(); }}>{t("ExpandAll")}</Button>}
            {hierarchical && <Button appearance="subtle" disabled={revealing} onClick={() => {
                setCollapsed(new Set(forest.ordered.filter(node => node.children.length > 0).map(node => node.task.id)));
                resetScroll();
            }}>{t("CollapseAll")}</Button>}
            <Button appearance="subtle" onClick={refresh}>{t("Refresh")}</Button>
            <span role="status" aria-live="polite" className="wbs-task-count">{t("TaskCount", hierarchical ? visible.length : leafTasks.length,
                hierarchical ? forest.ordered.length : forest.ordered.filter(node => !node.task.summary && !node.children.length).length)}
                <span className="wbs-sr-only"> {search.trim() ? t("SearchReveals") : ""}</span></span>
        </div>}
        <div className="wbs-content-layout">
        <div className="wbs-main-content">
        <div id={`${tabsId}-panel`} role="tabpanel" aria-labelledby={`${tabsId}-${view}`}>
        {view !== "grid" ? <AlternateViews view={view} data={data} forest={forest} nodes={visible} tasks={leafTasks} t={t} format={format}
            onToggle={toggle} collapsed={collapsed} searching={revealing} timelineZoom={timelineZoom} timelineDate={timelineDate}
            showCritical={showCritical} /> :
        <>
        {!visible.length && <p>{data.tasks.length ? t("NoMatches") : t("NoTasks")}</p>}
            <div className="wbs-viewport" ref={viewport} tabIndex={0} role="region" aria-label={t("TableRegion")}
                onScroll={event => setScrollTop(event.currentTarget.scrollTop)}>
                <table aria-label={t("Title")} aria-rowcount={visible.length + 1}
                    style={{ minWidth: columnWidths.reduce((sum, width) => sum + width, 0) }}>
                    <colgroup>{columnWidths.map((width, index) => <col key={index} style={{ width }} />)}</colgroup>
                    <thead><tr aria-rowindex={1}>{headers.map(key => <th key={key} scope="col">{t(key)}</th>)}
                        {selectedColumns.map(column => <th key={column.key} scope="col"
                            title={column.key === "ScheduleVariance" ? t("ScheduleVarianceNotice") : undefined}>{t(column.key)}</th>)}
                        <th className="wbs-column-add" scope="col">
                            <Menu checkedValues={{ columns }} positioning={{ position: "below", align: "end" }}
                                onCheckedValueChange={(_, detail) => {
                                    if (detail.name === "columns") setColumns(detail.checkedItems.filter((key): key is ExtraColumn =>
                                        extraColumns.some(column => column.key === key)));
                                }}>
                                <MenuTrigger disableButtonEnhancement><Button appearance="subtle">
                                    <span aria-hidden="true">+</span> {t("AddColumn")}
                                </Button></MenuTrigger>
                                <MenuPopover className="wbs-column-menu"><MenuList aria-label={t("ChooseColumns")}>
                                    {extraColumns.map(column => <React.Fragment key={column.key}>
                                        {["Dependents", "Goal", "OutlineNumber", "ScheduleVariance", "BlockDelete"].includes(column.key) && <MenuDivider />}
                                        <MenuItemCheckbox name="columns" value={column.key} icon={<ColumnIcon column={column.key} />}
                                            title={column.key === "ScheduleVariance" ? t("ScheduleVarianceNotice") : undefined}>
                                            {t(column.key)}
                                        </MenuItemCheckbox>
                                    </React.Fragment>)}
                                </MenuList></MenuPopover>
                            </Menu>
                        </th>
                    </tr></thead>
                    <tbody>
                        {range.start > 0 && <tr aria-hidden="true" className="wbs-spacer"><td colSpan={columnCount} style={{ height: range.start * ROW_HEIGHT }} /></tr>}
                        {visible.slice(range.start, range.end).map((node, i) => {
                            const task = node.task;
                            const expanded = revealing || !collapsed.has(task.id);
                            const assignment = data.unavailable.has("Assignments") ? t("AssignmentsUnavailableShort") :
                                maps.assignments.get(task.id) ?? t("Unassigned");
                            const dependency = data.unavailable.has("Dependencies") ? t("DependenciesUnavailableShort") :
                                maps.predecessors.get(task.id) ?? t("None");
                            const summary = task.summary || node.children.length > 0;
                            return <tr key={task.id} aria-rowindex={range.start + i + 2} className={summary ? "wbs-summary" : ""}>
                                <td className="wbs-row-number" title={`${t("Wbs")} ${node.wbs}`}>{node.position + 1}</td>
                                <th scope="row" title={`${t("Wbs")} ${node.wbs} · ${task.description || task.name}`}>
                                    <div className="wbs-task" style={{ paddingInlineStart: Math.min(node.depth, 12) * 18 }}>
                                        <span className={task.progress !== undefined && task.progress >= 100 ? "wbs-completion wbs-complete" : "wbs-completion"}
                                            role="img" aria-label={task.progress === undefined ? missing : t("Percent", format.number(task.progress))}>
                                            {task.progress !== undefined && task.progress >= 100 ? "✓" : ""}
                                        </span>
                                        {node.children.length > 0 ? <Button size="small" appearance="subtle" disabled={revealing}
                                            aria-expanded={expanded} aria-label={t(expanded ? "CollapseTask" : "ExpandTask", task.name || t("UnnamedTask"))}
                                            onClick={() => toggle(task.id)}><span aria-hidden="true" className={expanded ? "wbs-chevron wbs-chevron-open" : "wbs-chevron"} /></Button> : <span className="wbs-leaf" />}
                                        <span className="wbs-sr-only">{t("Wbs")} {node.wbs}. {t("Level", node.depth + 1)} </span>
                                        <span className="wbs-task-name">{task.name || t("UnnamedTask")}</span>
                                    </div>
                                </th>
                                <td title={task.progress === undefined ? missing : t("Percent", format.number(task.progress))}>
                                    {task.progress === undefined ? missing : <span className="wbs-progress">
                                        <span className="wbs-progress-track"><span style={{ width: `${Math.max(0, Math.min(100, task.progress))}%` }} /></span>
                                        <span>{t("Percent", format.number(Math.max(0, Math.min(100, task.progress))))}</span>
                                    </span>}
                                </td>
                                <td title={summary ? undefined : assignment}>{summary ? "" :
                                    <span className="wbs-assignee"><span className="wbs-avatar" aria-hidden="true">
                                        {assignment === t("Unassigned") ? "–" : assignment.trim().charAt(0).toLocaleUpperCase()}</span>
                                        <span>{assignment}</span></span>}</td>
                                <td>{displayDate(task.start, task.startFormatted, format.date, missing, t("DateFormatFailed"))}</td>
                                <td>{displayDate(task.end, task.endFormatted, format.date, missing, t("DateFormatFailed"))}</td>
                                <td>{task.duration === undefined ? missing : t(task.duration === 1 ? "OneDay" : "Days", format.number(task.duration))}</td>
                                <td>{task.effort === undefined ? missing : t("Hours", format.number(task.effort))}</td>
                                <td title={dependency}>{dependency}</td>
                                {selectedColumns.map(column => {
                                    const value = columnValue(column.key, node);
                                    return <td key={column.key} title={value}>{value}</td>;
                                })}
                                <td aria-hidden="true" />
                            </tr>;
                        })}
                        {range.end < visible.length && <tr aria-hidden="true" className="wbs-spacer">
                            <td colSpan={columnCount} style={{ height: (visible.length - range.end) * ROW_HEIGHT }} /></tr>}
                    </tbody>
                </table>
            </div>
        </>}
        </div>
        </div>
        {filtersOpen && <TaskFilterPanel data={data} forest={forest} filters={filters}
            setFilters={value => { setFilters(value); resetScroll(); }} search={search}
            setSearch={value => { setSearch(value); resetScroll(); }} close={() => { setFiltersOpen(false); filtersButton.current?.focus(); }} t={t}
            timeline={view === "timeline"} showCritical={showCritical} setShowCritical={setShowCritical} />}
        </div>
    </section>;
}
