export declare const jetonStep = 5;
export declare const maxJetonGrant = 1000000;
export declare const jetonGrantLabel = "\u0645\u062F\u06CC\u0631\u06CC\u062A \u0698\u062A\u0648\u0646\u200C\u0647\u0627";
export declare const jetonOperations: {
    readonly add: 'افزایش ژتون';
    readonly remove: 'کاهش ژتون';
};
export type JetonOperation = keyof typeof jetonOperations;
export declare const jetonAmountError = "\u0645\u0642\u062F\u0627\u0631 \u0698\u062A\u0648\u0646 \u0628\u0627\u06CC\u062F \u0639\u062F\u062F\u06CC \u0645\u062B\u0628\u062A \u0648 \u0645\u0636\u0631\u0628 \u06F5\u060C \u062D\u062F\u0627\u06A9\u062B\u0631 \u06CC\u06A9 \u0645\u06CC\u0644\u06CC\u0648\u0646 \u0628\u0627\u0634\u062F.";
export declare function validJetonAmount(value: unknown): value is number;
