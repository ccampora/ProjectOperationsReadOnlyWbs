import * as React from "react";
import { Task, WbsData } from "./data";
import { Forest, Node } from "./hierarchy";
import { dependencyTypes, displayDate, displayMaps, Formatters, Translate } from "./format";
import { AssignmentMatrix } from "./AssignmentMatrix";
import { bucketGroups, BucketGroup, calendarTimeline, peopleModel, Person, statusKeys, statusOf } from "./viewModels";
import { useId } from "@fluentui/react-components";

export interface AlternateViewsProps {
    view: "board" | "timeline" | "charts" | "assignments" | "people" | "goals";
    data: WbsData;
    forest: Forest;
    nodes: Node[];
    tasks: Task[];
    t: Translate;
    format: Formatters;
    onToggle?: (id: string) => void;
    collapsed?: Set<string>;
    searching?: boolean;
    timelineZoom?: number;
    timelineDate?: { day: number; sequence: number };
    showCritical?: boolean;
}

const label = (item: { name?: string; labelKey?: string }, t: Translate): string =>
    item.name?.trim() ? item.name : t(item.labelKey ?? "NotAvailable");
const taskName = (task: Task, t: Translate): string => task.name || t("UnnamedTask");
const date = (task: Task, t: Translate, format: Formatters): string =>
    displayDate(task.end, task.endFormatted, format.date, t("NotAvailable"), t("DateFormatFailed"));
const initials = (name: string): string => name.trim().split(/\s+/).slice(0, 2).map(part => part.charAt(0).toLocaleUpperCase()).join("");
const count = (n: number, format: Formatters): string => format.number(n);
const effort = (person: Person, t: Translate, format: Formatters): string => {
    if (!person.effortCount && (person.effortMissing || person.tasks.length > 0)) return t("NotAvailable");
    const value = t("Hours", format.number(person.effort));
    return person.effortMissing ? t("PartialEffort", value) : value;
};

function Card({ task, people, unavailable, t, format }: {
    task: Task; people: Person[]; unavailable: boolean; t: Translate; format: Formatters;
}): React.ReactElement {
    const assigned = people.filter(person => person.key !== "unassigned" && person.tasks.some(item => item.id === task.id));
    return <article className="wbs-alt-card" aria-label={taskName(task, t)}>
        <div className="wbs-alt-card-title">{taskName(task, t)}</div>
        <div className="wbs-alt-card-meta">
            <span>{task.duration === undefined ? t("NotAvailable") : t(task.duration === 1 ? "OneDay" : "Days", format.number(task.duration))}</span>
        </div>
        <div className="wbs-alt-card-footer">
            <span className="wbs-alt-card-date" title={`${t("Finish")}: ${date(task, t, format)}`}>
                <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true">
                    <path d="M3 5h18v16H3z M7 2v6 M17 2v6 M3 10h18" fill="none" stroke="currentColor" strokeWidth="1.5" />
                </svg>{date(task, t, format)}
            </span>
            <span className="wbs-sr-only">{t(statusOf(task))}</span>
            <span className="wbs-alt-avatars" aria-label={t("Assignments")}>
                {unavailable ? t("AssignmentsUnavailableShort") : assigned.length ? assigned.map(person =>
                    <span key={person.key} className="wbs-alt-avatar" title={label(person, t)}
                        aria-label={label(person, t)}>{person.name ? initials(person.name) : "?"}</span>) :
                    <span className="wbs-alt-avatar" title={t("Unassigned")} aria-label={t("Unassigned")}>–</span>}
            </span>
        </div>
    </article>;
}

function Board({ data, tasks, t, format }: AlternateViewsProps): React.ReactElement {
    const model = peopleModel(data, tasks);
    const groups = bucketGroups(data, tasks);
    return <section className="wbs-alt wbs-alt-card-view" aria-label={t("BoardView")}>
        {data.unavailable.has("Buckets") && <p role="status">{t("BucketsUnavailable")}</p>}
        {model.assignmentsUnavailable && <p role="status">{t("AssignmentsUnavailableShort")}</p>}
        {!groups.length && <p>{t("NoTasks")}</p>}
        <div className="wbs-alt-columns">{groups.map(group =>
            <section className="wbs-alt-column" key={group.key} aria-label={label(group, t)}>
                <h3>{label(group, t)} <span>{count(group.tasks.length, format)}</span></h3>
                {group.tasks.map(task => <Card key={task.id} task={task} people={model.people}
                    unavailable={model.assignmentsUnavailable} t={t} format={format} />)}
            </section>)}</div>
    </section>;
}

function Timeline({ nodes, data, forest, t, format, onToggle, collapsed, searching, timelineZoom = 7, timelineDate, showCritical }: AlternateViewsProps): React.ReactElement {
    const [sideWidth, setSideWidth] = React.useState(359);
    const [viewportSize, setViewportSize] = React.useState(1309);
    const scroll = React.useRef<HTMLDivElement>(null);
    const center = React.useRef<number>();
    const previousNavigation = React.useRef(timelineDate);
    const focus = timelineDate !== previousNavigation.current ? timelineDate?.day : center.current;
    const viewportWidth = Math.max(300, viewportSize - sideWidth);
    const model = React.useMemo(() => calendarTimeline(nodes, format, timelineZoom, focus, viewportWidth), [nodes, format, timelineZoom, focus, viewportWidth]);
    const drag = React.useRef<{ x: number; width: number }>();
    const markerId = useId("wbs-dependency-arrow");
    const assignments = React.useMemo(() => displayMaps(data, forest, t, format.number).assignments, [data, forest, t, format]);
    const resize = (width: number) => setSideWidth(Math.max(280, Math.min(640, width)));
    React.useLayoutEffect(() => {
        const element = scroll.current;
        if (!element) return;
        const measure = () => setViewportSize(element.clientWidth);
        measure();
        const observer = new ResizeObserver(measure);
        observer.observe(element);
        return () => observer.disconnect();
    }, [nodes.length]);
    React.useLayoutEffect(() => {
        if (!scroll.current || !model.valid) return;
        const half = Math.max(0, scroll.current.clientWidth - sideWidth) / 2;
        if (focus !== undefined) scroll.current.scrollLeft = Math.max(0, model.left(focus) - half);
        center.current = model.start + (scroll.current.scrollLeft + half) / model.pixelsPerDay * 86400000;
        previousNavigation.current = timelineDate;
    }, [timelineDate, model, sideWidth, focus]);
    const positions = new Map(nodes.map((node, index) => [node.task.id, index]));
    let today: number | undefined;
    let todayFailed = false;
    try { today = model.calendarDay(Date.now()); todayFailed = !Number.isFinite(today); } catch { todayFailed = true; }
    const axisLabel = (tick: number, index: number): string => {
        try {
            return format.axisDate ? format.axisDate(tick, index === 0 || new Date(tick).getUTCMonth() === 0, model.level <= 3 || model.level === 5) :
                format.date(new Date(tick));
        } catch { return t("DateFormatFailed"); }
    };
    const dependencies = data.dependencies.flatMap((link, index) => {
        const source = link.predecessor ? model.ranges.get(link.predecessor) : undefined;
        const target = link.successor ? model.ranges.get(link.successor) : undefined;
        const from = link.predecessor ? positions.get(link.predecessor) : undefined;
        const to = link.successor ? positions.get(link.successor) : undefined;
        const type = link.type === undefined ? undefined : dependencyTypes[link.type];
        if (!source || "error" in source || !target || "error" in target || from === undefined || to === undefined || !type) return [];
        const x1 = model.left(type.startsWith("F") ? source.end : source.start);
        const x2 = model.left(type.endsWith("F") ? target.end : target.start);
        const y1 = from * 40 + 20, y2 = to * 40 + 20;
        const startBend = x1 + (type.startsWith("F") ? 12 : -12);
        const endBend = x2 + (type.endsWith("F") ? 12 : -12);
        const middle = y2 + (to > from ? -20 : 20);
        const sourceName = forest.nodes.get(link.predecessor ?? "")?.task.name;
        const targetName = forest.nodes.get(link.successor ?? "")?.task.name;
        return [<path key={index} d={`M${x1} ${y1} H${startBend} V${middle} H${endBend} V${y2} H${x2}`}
            markerEnd={`url(#${markerId})`}><title>{t("DependencyFromTo", sourceName?.trim() ? sourceName : t("UnnamedTask"),
                targetName?.trim() ? targetName : t("UnnamedTask"), t(type))}</title></path>];
    });
    return <section className="wbs-alt wbs-alt-timeline" aria-label={t("TimelineView")}>
        {!nodes.length && <p>{t("NoTasks")}</p>}
        {nodes.length > 0 && !model.valid && <p role="status">{t("TimelineNoDates")}</p>}
        {nodes.length > 0 && todayFailed && <p role="status">{t("DateFormatFailed")}</p>}
        {data.unavailable.has("Dependencies") && <p role="status">{t("DependenciesUnavailable")}</p>}
        {nodes.length > 0 && <div className="wbs-alt-timeline-scroll" role="region" aria-label={t("TimelineView")} tabIndex={0} ref={scroll}
            onScroll={event => { center.current = model.start + (event.currentTarget.scrollLeft +
                Math.max(0, event.currentTarget.clientWidth - sideWidth) / 2) / model.pixelsPerDay * 86400000; }}>
            <div className="wbs-alt-timeline-inner" style={{ width: model.width + sideWidth }}>
                <div className="wbs-alt-timeline-head">
                    <div className="wbs-alt-grid-label" style={{ width: sideWidth, flexBasis: sideWidth }}>
                        <span className="wbs-sr-only">{t("Task")} / {t("AssignedTo")}</span>
                    </div>
                    <div className="wbs-alt-axis" style={{ width: model.width }}>
                        {model.ticks.map((tick, index) => <span key={tick} style={{ left: model.left(tick) }}>
                            {axisLabel(tick, index)}
                        </span>)}
                    </div>
                </div>
                <div className="wbs-alt-timeline-body">
                <svg className="wbs-alt-links" style={{ insetInlineStart: sideWidth, width: model.width, height: nodes.length * 40 }}
                    aria-label={t("TimelineDependencies")}>
                    <defs><marker id={markerId} viewBox="0 0 8 8" refX="8" refY="4" markerWidth="6" markerHeight="6" orient="auto-start-reverse">
                        <path d="M0 0 8 4 0 8z" />
                    </marker></defs>
                    {dependencies}
                </svg>
                {nodes.map(node => {
                    const range = model.ranges.get(node.task.id);
                    const name = taskName(node.task, t);
                    const valid = range && !("error" in range);
                    const summary = node.task.summary || node.children.length > 0;
                    const assigned = data.unavailable.has("Assignments") ? t("AssignmentsUnavailableShort") : assignments.get(node.task.id) ?? t("Unassigned");
                    return <div key={node.task.id} className={`wbs-alt-timeline-row${summary ? " wbs-timeline-summary" : ""}`}>
                        <div className="wbs-alt-grid-label" style={{ width: sideWidth, flexBasis: sideWidth }}
                            title={`${node.wbs} ${name}`}>
                            <span className="wbs-alt-timeline-number">{node.position + 1}</span>
                            <span className={`wbs-completion${(node.task.progress ?? 0) >= 100 ? " wbs-complete" : ""}`}
                                role="img" aria-label={node.task.progress === undefined ? t("NotAvailable") : t("Percent", format.number(node.task.progress))}>
                                {(node.task.progress ?? 0) >= 100 ? "✓" : ""}
                            </span>
                            <span className="wbs-alt-timeline-name" style={{ paddingInlineStart: Math.min(node.depth, 12) * 16 }}>
                            {node.children.length > 0 && onToggle && <button type="button" className="wbs-alt-chevron"
                                disabled={searching} aria-expanded={searching === true || !collapsed?.has(node.task.id)}
                                aria-label={t(searching || !collapsed?.has(node.task.id) ? "CollapseTask" : "ExpandTask", name)}
                                onClick={() => onToggle(node.task.id)}>{searching || !collapsed?.has(node.task.id) ? "▾" : "▸"}</button>}
                            <span className="wbs-sr-only">{t("OutlineNumber")} {node.wbs}. </span>
                            <span>{name}</span></span>
                            <span className="wbs-alt-timeline-assignee" title={summary ? undefined : assigned}>
                                {!summary && <span className="wbs-avatar" aria-label={assigned}>{assigned === t("Unassigned") ? "–" : initials(assigned)}</span>}
                            </span>
                        </div>
                        <div className="wbs-alt-track" style={{ width: model.width }}>
                            {model.ticks.map(tick => <span key={tick} className="wbs-alt-tick-line"
                                style={{ left: model.left(tick) }} aria-hidden="true" />)}
                            {today !== undefined && model.valid && today >= model.start && today <= model.end &&
                                <span className="wbs-alt-today" style={{ left: model.left(today) }} aria-hidden="true" />}
                            {valid ? <div className={`wbs-alt-bar${summary ? " summary" : ""}${showCritical && node.task.critical ? " critical" : ""}`}
                                style={{ left: model.left(range.start), width: Math.max(1, model.left(range.end) - model.left(range.start)) }}
                                role="img" aria-label={t("TimelineBar", name,
                                    displayDate(node.task.start, node.task.startFormatted, format.date, t("NotAvailable"), t("DateFormatFailed")),
                                    date(node.task, t, format))}>
                                {!summary && node.task.progress !== undefined && <span className="wbs-alt-bar-progress"
                                    style={{ width: `${Math.max(0, Math.min(100, node.task.progress))}%` }} />}
                            </div> : <span className="wbs-alt-date-error">{t(range && "error" in range ? range.error : "DatesMissing")}</span>}
                        </div>
                    </div>;
                })}
                </div>
            </div>
        </div>}
        {nodes.length > 0 && <div className="wbs-alt-splitter" role="separator" aria-orientation="vertical" tabIndex={0}
            aria-label={t("TimelineSplitter")} aria-valuemin={280} aria-valuemax={640} aria-valuenow={sideWidth}
            style={{ insetInlineStart: sideWidth - 3 }}
            onKeyDown={event => {
                if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") return;
                event.preventDefault(); resize(sideWidth + (event.key === "ArrowRight" ? 20 : -20) *
                    (event.currentTarget.closest("[dir]")?.getAttribute("dir") === "rtl" ? -1 : 1));
            }}
            onPointerDown={event => { drag.current = { x: event.clientX, width: sideWidth }; event.currentTarget.setPointerCapture(event.pointerId); }}
            onPointerMove={event => {
                if (drag.current) resize(drag.current.width + (event.clientX - drag.current.x) *
                    (event.currentTarget.closest("[dir]")?.getAttribute("dir") === "rtl" ? -1 : 1));
            }}
            onPointerUp={event => { drag.current = undefined; event.currentTarget.releasePointerCapture(event.pointerId); }}
            onLostPointerCapture={() => { drag.current = undefined; }} />}
    </section>;
}

function Charts({ data, tasks, t, format }: AlternateViewsProps): React.ReactElement {
    const model = peopleModel(data, tasks);
    const groups = bucketGroups(data, tasks);
    const counts = statusKeys.map(key => tasks.filter(task => statusOf(task) === key).length);
    const legendKeys = statusKeys.filter(key => key !== "StatusUnknown" || tasks.some(task => statusOf(task) === key));
    const total = tasks.length;
    let offset = 0;
    const maxEffort = Math.max(1, ...model.people.map(person => Math.max(0, person.effort)));
    const maxBucket = Math.max(1, ...groups.map(group => group.tasks.length));
    const legend = <ul className="wbs-alt-legend wbs-alt-inline">{legendKeys.map(key => <li key={key}>
        <span className={`wbs-alt-swatch fill-${key}`} />{t(key)}</li>)}</ul>;
    return <section className="wbs-alt wbs-alt-charts" aria-label={t("ChartsView")}>
        <p>{t("LateConvention")}</p>
        <div className="wbs-alt-chart-grid">
            <section className="wbs-alt-chart"><h3>{t("StatusChart")}</h3>
                {!total ? <p>{t("NoTasks")}</p> : <div className="wbs-alt-donut-layout">
                    <svg className="wbs-alt-donut" viewBox="0 0 42 42" role="img" aria-label={t("StatusChart")}>
                        {counts.map((n, i) => {
                            const start = offset;
                            offset += n / total * 100;
                            return <circle key={statusKeys[i]} cx="21" cy="21" r="15.9155" fill="none" strokeWidth="5"
                                className={`stroke-${statusKeys[i]}`} strokeDasharray={`${n / total * 100} ${100 - n / total * 100}`}
                                strokeDashoffset={-start} transform="rotate(-90 21 21)" />;
                        })}
                        <text x="21" y="22" textAnchor="middle" className="wbs-alt-donut-label">
                            {t("TasksLeft", count(tasks.filter(task => statusOf(task) !== "Completed").length, format))}
                        </text>
                    </svg>
                    <ul className="wbs-alt-legend">{legendKeys.map((key, i) => <li key={key}>
                        <span className={`wbs-alt-swatch fill-${key}`} />{t(key)}: {count(counts[i], format)}</li>)}</ul>
                </div>}
            </section>
            <section className="wbs-alt-chart"><h3>{t("BucketChart")}</h3>
                {data.unavailable.has("Buckets") && <p role="status">{t("BucketsUnavailable")}</p>}
                {!groups.length && <p>{t("NoTasks")}</p>}
                <div className="wbs-alt-plot">
                    <div className="wbs-alt-y-axis"><span>{count(maxBucket, format)}</span><span>{count(maxBucket / 2, format)}</span><span>0</span></div>
                    <div className="wbs-alt-bars">{groups.map(group =>
                        <BucketBar key={group.key} group={group} max={maxBucket} t={t} format={format} />)}</div>
                </div>
                {legend}
            </section>
            <section className="wbs-alt-chart"><h3>{t("EffortChart")}</h3>
                <p>{t("EffortBasis")}</p>
                {model.identityIncomplete && <p role="status">{t("PeopleIncomplete")}</p>}
                {model.assignmentsUnavailable ? <p role="status">{t("AssignmentsUnavailableShort")}</p> :
                    !model.people.length ? <p>{t("NoAssignments")}</p> : <div className="wbs-alt-plot">
                        <div className="wbs-alt-y-axis"><span>{count(maxEffort, format)}</span><span>{count(maxEffort / 2, format)}</span><span>0</span></div>
                        <div className="wbs-alt-bars">{model.people.map(person =>
                            <div className="wbs-alt-bar-column" key={person.key} title={`${label(person, t)}: ${effort(person, t, format)}`}>
                                <span className="wbs-alt-bar-value">{effort(person, t, format)}</span>
                                <div className="wbs-alt-stack" role="img" aria-label={`${label(person, t)}: ${effort(person, t, format)}`}
                                    style={{ height: `${Math.max(0, person.effort) / maxEffort * 100}%` }}>
                                    {statusKeys.map(key => <span key={key} className={`fill-${key}`}
                                        style={{ height: `${person.effort ? (person.effortByStatus.get(key) ?? 0) / person.effort * 100 : 0}%` }} />)}
                                </div>
                                <span className="wbs-alt-bar-caption">{label(person, t)}</span>
                            </div>)}</div>
                    </div>}
                {legend}
            </section>
        </div>
    </section>;
}

function BucketBar({ group, max, t, format }: { group: BucketGroup; max: number; t: Translate; format: Formatters }): React.ReactElement {
    const counts = statusKeys.map(key => group.tasks.filter(task => statusOf(task) === key).length);
    return <div className="wbs-alt-bar-column" title={`${label(group, t)}: ${count(group.tasks.length, format)}`}>
        <span className="wbs-alt-bar-value">{count(group.tasks.length, format)}</span>
        <div className="wbs-alt-stack" role="img" style={{ height: `${group.tasks.length / max * 100}%` }}
            aria-label={statusKeys.map((key, i) => `${t(key)}: ${count(counts[i], format)}`).join(", ")}>
            {counts.map((n, i) => <span key={statusKeys[i]} className={`fill-${statusKeys[i]}`}
                style={{ height: `${group.tasks.length ? n / group.tasks.length * 100 : 0}%` }} />)}
        </div>
        <span className="wbs-alt-bar-caption">{label(group, t)}</span>
    </div>;
}

function People({ data, tasks, t, format }: AlternateViewsProps): React.ReactElement {
    const model = peopleModel(data, tasks);
    const maxTasks = Math.max(1, ...model.people.map(person => person.tasks.length));
    return <section className="wbs-alt wbs-alt-card-view" aria-label={t("PeopleView")}>
        <p>{t("LateConvention")}</p>
        {model.assignmentsUnavailable && <p role="status">{t("AssignmentsUnavailableShort")}</p>}
        {model.identityIncomplete && <p role="status">{t("PeopleIncomplete")}</p>}
        {!model.people.length && <p>{t(model.assignmentsUnavailable ? "PeopleUnavailable" : "NoPeople")}</p>}
        <div className="wbs-alt-columns">{model.people.map(person => {
            const incomplete = person.tasks.filter(task => !["Completed", "StatusUnknown"].includes(statusOf(task))).length;
            const late = person.tasks.filter(task => statusOf(task) === "Late").length;
            const unknown = person.tasks.filter(task => statusOf(task) === "StatusUnknown").length;
            return <section className="wbs-alt-column" key={person.key} aria-label={label(person, t)}>
                <div className="wbs-alt-person-header">
                    <h3>{person.name && <span className="wbs-alt-avatar" aria-hidden="true">{initials(person.name)}</span>}{label(person, t)}</h3>
                    <div className="wbs-alt-person-load"><span style={{ width: `${person.tasks.length / maxTasks * 100}%` }} /></div>
                    {model.assignmentsUnavailable ? <p>{t("AssignmentsUnavailableShort")}</p> :
                        <dl className="wbs-alt-person-count">
                            <div><dt>{t("Incomplete")}</dt><dd>{count(incomplete, format)}</dd></div>
                            <div><dt>{t("Late")}</dt><dd>{count(late, format)}</dd></div>
                        </dl>}
                    {unknown > 0 && <p role="status">{t("StatusUnknown")}: {count(unknown, format)}</p>}
                </div>
                {!model.assignmentsUnavailable && bucketGroups(data, person.tasks).filter(group => group.tasks.length).map(group =>
                    <div key={group.key}><h4>{label(group, t)}</h4>{group.tasks.map(task =>
                        <Card key={task.id} task={task} people={model.people} unavailable={false} t={t} format={format} />)}</div>)}
            </section>;
        })}</div>
    </section>;
}

function Goals({ data, tasks, t, format }: AlternateViewsProps): React.ReactElement {
    const statuses = ["GoalNotStarted", "GoalOnTrack", "GoalBehind", "GoalAtRisk", "GoalClosed", "GoalPostponed", "GoalUnknown", "GoalReopened"];
    const priorities = ["PriorityLow", "PriorityMedium", "PriorityHigh"];
    const value = (keys: string[], selected: number | undefined): string =>
        selected === undefined ? t("NotAvailable") : keys[selected] ? t(keys[selected]) : t("GoalUnknownValue", format.number(selected));
    const incomplete = data.unavailable.has("Goals") || tasks.some(task => task.goalIds === undefined);
    return <section className="wbs-alt wbs-goals" aria-label={t("GoalsView")}>
        {incomplete && <p role="status">{t("GoalsUnavailable")}</p>}
        {!data.goals.length && !data.unavailable.has("Goals") && <p>{t("NoGoals")}</p>}
        <div className="wbs-goal-list">{data.goals.map(goal => {
            const linked = tasks.filter(task => task.goalIds?.includes(goal.id));
            return <article className="wbs-goal" key={goal.id}>
                <h3>{goal.name ?? t("UnnamedGoal")}</h3>
                {goal.description && <p>{goal.description}</p>}
                <dl>
                    <div><dt>{t("GoalStatus")}</dt><dd>{value(statuses, goal.status)}</dd></div>
                    <div><dt>{t("Priority")}</dt><dd>{value(priorities, goal.priority)}</dd></div>
                    <div><dt>{t("Start")}</dt><dd>{displayDate(goal.start, goal.startFormatted, format.date, t("NotAvailable"), t("DateFormatFailed"))}</dd></div>
                    <div><dt>{t("Finish")}</dt><dd>{displayDate(goal.end, goal.endFormatted, format.date, t("NotAvailable"), t("DateFormatFailed"))}</dd></div>
                </dl>
                <h4>{t(incomplete ? "GoalLinkedTasksPartial" : "GoalLinkedTasks", format.number(linked.length))}</h4>
                {linked.length > 0 && <ul>{linked.map(task => <li key={task.id}>{taskName(task, t)}</li>)}</ul>}
            </article>;
        })}</div>
    </section>;
}

export function AlternateViews(props: AlternateViewsProps): React.ReactElement {
    switch (props.view) {
        case "board": return <Board {...props} />;
        case "timeline": return <Timeline {...props} />;
        case "charts": return <Charts {...props} />;
        case "assignments": return <AssignmentMatrix {...props} />;
        case "people": return <People {...props} />;
        case "goals": return <Goals {...props} />;
    }
}
