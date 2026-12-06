const jetonStep = 5;
const maxJetonGrant = 1e6;
const jetonGrantLabel = "\u0627\u0641\u0632\u0648\u062F\u0646 \u0698\u062A\u0648\u0646 \u062F\u0633\u062A\u06CC";
const jetonAmountError = "\u0645\u0642\u062F\u0627\u0631 \u0698\u062A\u0648\u0646 \u0628\u0627\u06CC\u062F \u0639\u062F\u062F\u06CC \u0645\u062B\u0628\u062A \u0648 \u0645\u0636\u0631\u0628 \u06F5\u060C \u062D\u062F\u0627\u06A9\u062B\u0631 \u06CC\u06A9 \u0645\u06CC\u0644\u06CC\u0648\u0646 \u0628\u0627\u0634\u062F.";
function validJetonAmount(value) {
  return typeof value === "number" && Number.isInteger(value) && value >= jetonStep && value <= maxJetonGrant && value % jetonStep === 0;
}
export {
  jetonAmountError,
  jetonGrantLabel,
  jetonStep,
  maxJetonGrant,
  validJetonAmount
};
