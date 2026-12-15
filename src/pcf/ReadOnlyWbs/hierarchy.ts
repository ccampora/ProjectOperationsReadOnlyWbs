import { Task } from "./data";
export const ROW_HEIGHT = 40;
export interface Node { task: Task; parent?: string; children: string[]; depth: number; wbs: string; position: number }
export interface Forest { nodes: Map<string, Node>; ordered: Node[]; warnings: string[] }
export function buildForest(tasks: Task[]): Forest {
    const nodes = new Map<string, Node>();
    const warnings = new Set<string>();
    const compare = (a: string, b: string) => {
        const left = nodes.get(a)!.task;
        const right = nodes.get(b)!.task;
        return left.sequence - right.sequence || (a < b ? -1 : a > b ? 1 : 0);
    };
    tasks.forEach(task => {
        if (nodes.has(task.id)) warnings.add("DuplicateTask");
        else nodes.set(task.id, { task, parent: task.parent, children: [], depth: 0, wbs: "", position: 0 });
    });
    nodes.forEach(node => {
        if (node.parent && !nodes.has(node.parent)) { node.parent = undefined; warnings.add("MissingParent"); }
    });
    const done = new Set<string>();
    nodes.forEach((_, id) => {
        if (done.has(id)) return;
        const path: string[] = [];
        const positions = new Map<string, number>();
        let cursor: string | undefined = id;
        while (cursor && !done.has(cursor) && !positions.has(cursor)) {
            positions.set(cursor, path.length);
            path.push(cursor);
            cursor = nodes.get(cursor)!.parent;
        }
        if (cursor && positions.has(cursor)) {
            const cycle = path.slice(positions.get(cursor));
            const root = cycle.sort(compare)[0];
            nodes.get(root)!.parent = undefined;
            warnings.add("Cycle");
        }
        path.forEach(item => done.add(item));
    });
    const roots: string[] = [];
    nodes.forEach((node, id) => {
        if (node.parent) nodes.get(node.parent)!.children.push(id);
        else roots.push(id);
    });
    roots.sort(compare);
    nodes.forEach(node => {
        node.children.sort(compare);
        if (node.task.summary && !node.children.length) warnings.add("SummaryWithoutChildren");
    });
    const stack = roots.map((id, i) => ({ id, wbs: `${i + 1}`, depth: 0 })).reverse();
    const ordered: Node[] = [];
    while (stack.length) {
        const item = stack.pop()!;
        const node = nodes.get(item.id)!;
        node.wbs = item.wbs;
        node.depth = item.depth;
        node.position = ordered.length;
        ordered.push(node);
        for (let i = node.children.length - 1; i >= 0; --i) {
            stack.push({ id: node.children[i], wbs: `${node.wbs}.${i + 1}`, depth: node.depth + 1 });
        }
    }
    return { nodes, ordered, warnings: Array.from(warnings) };
}
export function visibleNodes(forest: Forest, search: string, collapsed: Set<string>, matches?: (node: Node) => boolean): Node[] {
    const query = search.trim().toLocaleLowerCase();
    if (query || matches) {
        const included = new Set<string>();
        for (let i = forest.ordered.length - 1; i >= 0; --i) {
            const node = forest.ordered[i];
            if ((!matches || matches(node)) &&
                `${node.task.name}\n${node.task.description}\n${node.wbs}`.toLocaleLowerCase().includes(query)) included.add(node.task.id);
            if (included.has(node.task.id) && node.parent) included.add(node.parent);
        }
        return forest.ordered.filter(node => included.has(node.task.id));
    }
    let hiddenBelow = Number.MAX_VALUE;
    return forest.ordered.filter(node => {
        if (node.depth > hiddenBelow) return false;
        hiddenBelow = collapsed.has(node.task.id) ? node.depth : Number.MAX_VALUE;
        return true;
    });
}
export function rowWindow(count: number, scrollTop: number, height: number): { start: number; end: number } {
    const start = Math.max(0, Math.min(Math.floor(scrollTop / ROW_HEIGHT) - 5, Math.max(0, count - 1)));
    return { start, end: Math.min(count, start + Math.ceil(height / ROW_HEIGHT) + 10) };
}
