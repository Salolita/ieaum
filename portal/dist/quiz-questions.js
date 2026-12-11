const quizQuestionLimit = 15;
const quizSourceBytes = 2 * 1024 * 1024;
const quizGenerationBodyBytes = Math.ceil(quizSourceBytes / 3) * 4 + 2e4;
const quizDraftBodyBytes = 14e4;
function quizBodyQuery(action) {
  if (action === "quiz:generate") return "quizBody=generate";
  return action === "quiz:create" || action === "quiz:update" || action === "quiz:submit" ? "quizBody=draft" : "";
}
function validQuizPoints(value) {
  return typeof value === "number" && value >= 0.01 && value <= 100 && Math.abs(value * 100 - Math.round(value * 100)) < 1e-6;
}
function quizMaxScore(questions) {
  return questions.reduce((sum, question) => sum + Math.round((question.points ?? 1) * 100), 0) / 100;
}
export {
  quizBodyQuery,
  quizDraftBodyBytes,
  quizGenerationBodyBytes,
  quizMaxScore,
  quizQuestionLimit,
  quizSourceBytes,
  validQuizPoints
};
