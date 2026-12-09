export declare const controlCenterPath = "/management/control-center/";
export declare const controlCenterEndpoint = "/api/account?controlCenter=1";
export type ControlCell = string | number | boolean | null;
export type ControlRow = {
    id: string;
    cells: ControlCell[];
    actions?: string[];
};
export type ControlPage = {
    rows: ControlRow[];
    more: boolean;
    total?: number;
    observedAt?: string;
};
export type ControlRange = 'today' | '7d' | '30d' | '90d';
export type ControlServiceTime = {
    users: number;
    webSeconds: number;
    botSeconds: number;
    estimatedSeconds: number;
    attendances: number;
};
export type ControlUsageTime = {
    services: ({
        service: string;
        label: string;
    } & ControlServiceTime)[];
};
export type ControlUsage = {
    eligible: number;
    services: {
        service: string;
        label: string;
        users: number;
    }[];
};
export type ControlMetric = {
    key: string;
    label: string;
    value: number | null;
    window: 'current' | 'range';
};
export type ControlActivity = {
    id: string;
    section: string;
    label: string;
    message: string;
    actor?: string | null;
    at: string;
};
