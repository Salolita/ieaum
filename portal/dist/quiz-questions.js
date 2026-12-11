const quizQuestionLimit = 15;
const quizSourceMegabytes = 3;
const quizSourceBytes = quizSourceMegabytes * 1024 * 1024;
const quizSourceExtensions = ["pdf", "doc", "docx", "pptx", "txt"];
const quizGenerationBodyBytes = Math.ceil(quizSourceBytes / 3) * 4 + 2e4;
const quizDraftBodyBytes = 14e4;
function quizBodyQuery(action) {
  if (action === "quiz:generate") return "quizBody=generate";
  return action === "quiz:create" || action === "quiz:update" || action === "quiz:submit" ? "quizBody=draft" : "";
}
function quizGenerationTransportMessage(action, status) {
  if (action !== "quiz:generate") return;
  if (status === 413) return `\u0627\u0631\u0633\u0627\u0644 \u0641\u0627\u06CC\u0644 \u0627\u0646\u062C\u0627\u0645 \u0646\u0634\u062F. \u06CC\u06A9 \u0641\u0627\u06CC\u0644 \u062D\u062F\u0627\u06A9\u062B\u0631 ${quizSourceMegabytes.toLocaleString("fa-IR")} \u0645\u06AF\u0627\u0628\u0627\u06CC\u062A\u06CC \u0627\u0646\u062A\u062E\u0627\u0628 \u06A9\u0646\u06CC\u062F.`;
  if (status === 504) return "\u0645\u0647\u0644\u062A \u067E\u0627\u0633\u062E \u0633\u0627\u0645\u0627\u0646\u0647 \u062A\u0645\u0627\u0645 \u0634\u062F. \u0628\u0627 \u062A\u0639\u062F\u0627\u062F \u0633\u0624\u0627\u0644 \u06A9\u0645\u062A\u0631 \u06CC\u0627 \u0641\u0627\u06CC\u0644 \u06A9\u0648\u062A\u0627\u0647\u200C\u062A\u0631 \u062F\u0648\u0628\u0627\u0631\u0647 \u062A\u0644\u0627\u0634 \u06A9\u0646\u06CC\u062F.";
}
function validQuizPoints(value) {
  return typeof value === "number" && value >= 0.01 && value <= 100 && Math.abs(value * 100 - Math.round(value * 100)) < 1e-6;
}
function quizNumber(value) {
  const normalized = value.trim().replace(/[۰-۹٠-٩]/g, (digit) => String(digit.charCodeAt(0) - (digit >= "\u06F0" ? 1776 : 1632))).replace(/[٫,]/g, ".");
  return /^(?:\d+(?:\.\d{1,2})?|\.\d{1,2})$/.test(normalized) ? Number(normalized) : NaN;
}
function quizGenerationSettings(choiceCount, writtenCount, totalPoints) {
  const validCount = (value) => typeof value === "number" && Number.isInteger(value) && value >= 0 && value <= quizQuestionLimit;
  if (!validCount(choiceCount) || !validCount(writtenCount)) {
    return { field: "question-count", message: "\u062A\u0639\u062F\u0627\u062F \u062A\u0633\u062A\u06CC \u0648 \u062A\u0634\u0631\u06CC\u062D\u06CC \u0631\u0627 \u062C\u062F\u0627\u06AF\u0627\u0646\u0647 \u0628\u0627 \u0639\u062F\u062F \u0635\u062D\u06CC\u062D \u0628\u06CC\u0646 \u06F0 \u062A\u0627 \u06F1\u06F5 \u0648\u0627\u0631\u062F \u06A9\u0646\u06CC\u062F. \u0628\u0631\u0627\u06CC \u0646\u0648\u0639\u06CC \u06A9\u0647 \u0646\u0645\u06CC\u200C\u062E\u0648\u0627\u0647\u06CC\u062F\u060C \u06F0 \u0628\u06AF\u0630\u0627\u0631\u06CC\u062F." };
  }
  const count = choiceCount + writtenCount;
  if (!count || count > quizQuestionLimit) {
    return { field: "question-count", message: "\u0645\u062C\u0645\u0648\u0639 \u0633\u0624\u0627\u0644\u200C\u0647\u0627\u06CC \u062A\u0633\u062A\u06CC \u0648 \u062A\u0634\u0631\u06CC\u062D\u06CC \u0628\u0627\u06CC\u062F \u0627\u0632 \u06F1 \u062A\u0627 \u06F1\u06F5 \u0628\u0627\u0634\u062F." };
  }
  if (!validQuizPoints(totalPoints)) {
    return { field: "total-points", message: "\u0645\u062C\u0645\u0648\u0639 \u0628\u0627\u0631\u0645 \u0628\u0627\u06CC\u062F \u0628\u06CC\u0646 \u06F0\u066B\u06F0\u06F1 \u0648 \u06F1\u06F0\u06F0 \u0648 \u0628\u0627 \u062D\u062F\u0627\u06A9\u062B\u0631 \u062F\u0648 \u0631\u0642\u0645 \u0627\u0639\u0634\u0627\u0631 \u0628\u0627\u0634\u062F. \u0645\u062B\u0644\u0627\u064B \u06F1\u06F8\u066B\u06F5 \u06CC\u0627 \u06F2\u06F0." };
  }
  if (Math.round(totalPoints * 100) < count) {
    return { field: "total-points", message: `\u0628\u0631\u0627\u06CC ${count.toLocaleString("fa-IR")} \u0633\u0624\u0627\u0644\u060C \u0645\u062C\u0645\u0648\u0639 \u0628\u0627\u0631\u0645 \u0628\u0627\u06CC\u062F \u062F\u0633\u062A\u200C\u06A9\u0645 ${(count / 100).toLocaleString("fa-IR")} \u0628\u0627\u0634\u062F \u062A\u0627 \u0647\u0631 \u0633\u0624\u0627\u0644 \u062D\u062F\u0627\u0642\u0644 \u06F0\u066B\u06F0\u06F1 \u0646\u0645\u0631\u0647 \u0628\u06AF\u06CC\u0631\u062F.` };
  }
  return { choiceCount, writtenCount, totalPoints };
}
function quizMaxScore(questions) {
  return questions.reduce((sum, question) => sum + Math.round((question.points ?? 1) * 100), 0) / 100;
}
export {
  quizBodyQuery,
  quizDraftBodyBytes,
  quizGenerationBodyBytes,
  quizGenerationSettings,
  quizGenerationTransportMessage,
  quizMaxScore,
  quizNumber,
  quizQuestionLimit,
  quizSourceBytes,
  quizSourceExtensions,
  quizSourceMegabytes,
  validQuizPoints
};
