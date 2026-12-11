export declare const botCancelButton: {
    text: string;
    callback_data: string;
};
export declare const isBotWorkflow: (data: unknown) => data is string;
export declare const isNativeCancel: (data: string) => boolean;
export declare const isBotCancel: (data: string) => boolean;
export declare function validBotMessageId(value: unknown): value is number;
export declare function cancelledBotPrompt(chat: string, message: unknown): Promise<boolean>;
export declare function cancelBotPrompt(chat: string, message: unknown): Promise<void>;
export declare function clearBotAccountList(chat: string): Promise<unknown>;
