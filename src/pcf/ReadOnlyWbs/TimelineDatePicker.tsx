import * as React from "react";
import { Button, Popover, PopoverSurface, PopoverTrigger, useId } from "@fluentui/react-components";
import { calendarDay, Formatters, Translate } from "./format";

interface CalendarProps { value: number; today: number; format: Formatters; t: Translate; select: (day: number) => void }
export function TimelineCalendar({ value, today, format, t, select }: CalendarProps): React.ReactElement {
    const [month, setMonth] = React.useState(() => { const date = new Date(value); return Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), 1); });
    const [focused, setFocused] = React.useState(value);
    const focus = React.useRef<HTMLButtonElement>(null);
    const heading = useId("wbs-calendar");
    const date = new Date(month), year = date.getUTCFullYear(), index = date.getUTCMonth();
    const first = format.firstDayOfWeek ?? 0;
    const start = month - ((date.getUTCDay() - first + 7) % 7) * 86400000;
    const monthName = (n: number) => format.months?.[n] ?? t(`Month${n}`);
    const changeMonth = (delta: number) => {
        const next = Date.UTC(year, index + delta, 1);
        setMonth(next); setFocused(next);
    };
    React.useEffect(() => { focus.current?.focus(); }, [focused]);
    const keyDown = (event: React.KeyboardEvent<HTMLButtonElement>, day: number) => {
        let next: number;
        if (event.key === "PageUp" || event.key === "PageDown") {
            event.preventDefault(); changeMonth(event.key === "PageDown" ? 1 : -1); return;
        }
        if (event.key === "Home") next = day - ((new Date(day).getUTCDay() - first + 7) % 7) * 86400000;
        else if (event.key === "End") next = day + (6 - (new Date(day).getUTCDay() - first + 7) % 7) * 86400000;
        else {
            const direction = event.key === "ArrowRight" ? 1 : event.key === "ArrowLeft" ? -1 : event.key === "ArrowDown" ? 7 : event.key === "ArrowUp" ? -7 : 0;
            if (!direction) return;
            next = day + direction * 86400000;
        }
        event.preventDefault();
        const target = new Date(next);
        setMonth(Date.UTC(target.getUTCFullYear(), target.getUTCMonth(), 1)); setFocused(next);
    };
    return <div className="wbs-calendar">
        <div className="wbs-calendar-heading">
            <strong id={heading}>{monthName(index)} {year}</strong>
            <Button appearance="subtle" size="small" aria-label={t("PreviousMonth")} onClick={() => changeMonth(-1)}>‹</Button>
            <Button appearance="subtle" size="small" aria-label={t("NextMonth")} onClick={() => changeMonth(1)}>›</Button>
        </div>
        <table role="grid" aria-labelledby={heading} aria-readonly="true">
            <thead><tr>{Array.from({ length: 7 }, (_, i) => <th key={i} scope="col">
                {format.weekdays?.[(first + i) % 7] ?? t(`Weekday${(first + i) % 7}`)}
            </th>)}</tr></thead>
            <tbody>{Array.from({ length: 6 }, (_, week) => <tr key={week}>
                {Array.from({ length: 7 }, (_, i) => {
                    const day = start + (week * 7 + i) * 86400000, date = new Date(day);
                    return <td key={i} role="gridcell" aria-selected={day === value}>
                        <button type="button" ref={day === focused ? focus : undefined} tabIndex={day === focused ? 0 : -1}
                            className={`${date.getUTCMonth() !== index ? "wbs-calendar-outside " : ""}${day === today ? "wbs-calendar-today" : ""}`}
                            aria-label={t("CalendarDate", format.number(date.getUTCDate()), monthName(date.getUTCMonth()), date.getUTCFullYear())}
                            onKeyDown={event => keyDown(event, day)} onClick={() => select(day)}>{format.number(date.getUTCDate())}</button>
                    </td>;
                })}
            </tr>)}</tbody>
        </table>
        <Button appearance="transparent" onClick={() => select(today)}>{t("Today")}</Button>
    </div>;
}
export function TimelineDatePicker({ value, format, t, select }: { value?: number; format: Formatters; t: Translate; select: (day: number) => void }): React.ReactElement {
    const [open, setOpen] = React.useState(false);
    let today: number;
    try { today = calendarDay(new Date(), format); }
    catch { return <span role="alert">{t("DateFormatFailed")}</span>; }
    if (!Number.isFinite(today)) return <span role="alert">{t("DateFormatFailed")}</span>;
    return <Popover open={open} onOpenChange={(_, detail) => setOpen(detail.open)} positioning={{ position: "below", align: "end" }} trapFocus>
        <PopoverTrigger disableButtonEnhancement><Button appearance="subtle">
            <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true"><path d="M3 5h18v16H3z M7 2v6 M17 2v6 M3 10h18" fill="none" stroke="currentColor" /></svg>
            {t("GoToDate")}
        </Button></PopoverTrigger>
        <PopoverSurface className="wbs-calendar-popover" aria-label={t("GoToDate")}>
            <TimelineCalendar key={open ? "open" : "closed"} value={value ?? today} today={today} format={format} t={t}
                select={day => { select(day); setOpen(false); }} />
        </PopoverSurface>
    </Popover>;
}
