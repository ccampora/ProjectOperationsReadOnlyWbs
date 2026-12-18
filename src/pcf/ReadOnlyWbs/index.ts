import { IInputs, IOutputs } from "./generated/ManifestTypes";
import { WbsView } from "./WbsView";
import { normalizeId, ProjectLoader, ReadApi } from "./data";
import { translator } from "./format";
import * as React from "react";

// Documented PCF API omitted by the published DefinitelyTyped Formatting interface.
interface UserDateFormatting extends ComponentFramework.Formatting {
    formatUTCDateTimeToUserDate(value: Date, behavior: 1): Date;
}

export class ReadOnlyWbs implements ComponentFramework.ReactControl<IInputs, IOutputs> {
    private loader?: ProjectLoader;
    private projectId?: string;
    private destroyed = false;
    public init(context: ComponentFramework.Context<IInputs>): void {
        context.mode.trackContainerResize(true);
    }
    public updateView(context: ComponentFramework.Context<IInputs>): React.ReactElement {
        if (this.destroyed) return React.createElement(React.Fragment);
        const id = normalizeId(context.parameters.projectId.raw ?? "") ?? "";
        const api: ReadApi = {
            retrieveRecord: context.webAPI.retrieveRecord.bind(context.webAPI),
            retrieveMultipleRecords: context.webAPI.retrieveMultipleRecords.bind(context.webAPI)
        };
        if (!this.loader || this.projectId !== id) {
            this.loader?.destroy();
            this.loader = new ProjectLoader();
            this.projectId = id;
            void this.loader.load(api, id);
        }
        const t = translator(key => context.resources.getString(key));
        const userId = normalizeId(context.userSettings.userId ?? "");
        const columnStorageKey = userId ? `Reusable.ProjectOperations.ReadOnlyWbs:columnOrder:v1:${userId}` : undefined;
        const formatting = context.formatting as UserDateFormatting;
        const format = {
            date: (value: Date) => formatting.formatDateShort(formatting.formatUTCDateTimeToUserDate(value, 1), false),
            number: (value: number) => context.formatting.formatDecimal(value, Number.isInteger(value) ? 0 : 2),
            calendarDay: (value: Date) => {
                const local = formatting.formatUTCDateTimeToUserDate(value, 1);
                return Date.UTC(local.getFullYear(), local.getMonth(), local.getDate());
            },
            axisDate: (value: number, year: boolean, monthOnly: boolean) => {
                const date = new Date(value);
                const month = context.userSettings.dateFormattingInfo.abbreviatedMonthNames[date.getUTCMonth()];
                return `${month}${monthOnly ? "" : ` ${context.formatting.formatDecimal(date.getUTCDate(), 0)}`}${year ? ` ${date.getUTCFullYear()}` : ""}`;
            },
            firstDayOfWeek: context.userSettings.dateFormattingInfo?.firstDayOfWeek,
            months: context.userSettings.dateFormattingInfo?.monthNames,
            weekdays: context.userSettings.dateFormattingInfo?.abbreviatedDayNames
        };
        return React.createElement(WbsView, {
            key: `${id}:${userId ?? ""}`, projectId: id, loader: this.loader, api, t, format, rtl: context.userSettings.isRTL, columnStorageKey,
            theme: context.fluentDesignLanguage?.tokenTheme
        });
    }
    public getOutputs(): IOutputs { return {}; }
    public destroy(): void { this.destroyed = true; this.loader?.destroy(); }
}
