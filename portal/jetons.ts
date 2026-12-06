export const jetonStep = 5;
export const maxJetonGrant = 1_000_000;
export const jetonGrantLabel = 'مدیریت ژتون‌ها';
export const jetonOperations = {add:'افزایش ژتون',remove:'کاهش ژتون'} as const;
export type JetonOperation = keyof typeof jetonOperations;
export const jetonAmountError = 'مقدار ژتون باید عددی مثبت و مضرب ۵، حداکثر یک میلیون باشد.';

export function validJetonAmount(value: unknown): value is number {
  return typeof value === 'number' && Number.isInteger(value) &&
    value >= jetonStep && value <= maxJetonGrant && value % jetonStep === 0;
}
