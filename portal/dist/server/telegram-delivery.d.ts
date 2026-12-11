export declare class TelegramDeliveryError extends Error {
    readonly status: number;
    readonly retryAfter?: number | undefined;
    readonly rejected: boolean;
    constructor(status: number, retryAfter?: number | undefined, rejected?: boolean);
}
export declare function telegram<T = void>(method: string, body: object, timeoutMs?: number): Promise<T>;
export declare const panelButton: (text?: string) => {
    inline_keyboard: {
        text: string;
        url: string;
    }[][];
};
