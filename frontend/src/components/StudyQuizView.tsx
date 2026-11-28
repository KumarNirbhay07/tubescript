"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import {
  ArrowLeft,
  ArrowRight,
  Award,
  Check,
  Clock,
  Download,
  HelpCircle,
  Info,
  Layers,
  Loader2,
  RotateCcw,
  Sparkles,
  X,
} from "lucide-react";

import { downloadAnkiExport, formatTimestamp } from "@/lib/api";
import type { StudyDeckResponse } from "@/types/transcript";

interface StudyQuizViewProps {
  deck: StudyDeckResponse | null;
  isLoading: boolean;
  errorMsg: string | null;
  onRetryGenerate: () => void;
  onSeek: (seconds: number) => void;
  onNotify: (msg: string, tone?: "success" | "info" | "warning") => void;
}

type StudySubMode = "flashcards" | "quiz";
type CardRating = "got-it" | "review-again";

export function StudyQuizView({
  deck,
  isLoading,
  errorMsg,
  onRetryGenerate,
  onSeek,
  onNotify,
}: StudyQuizViewProps) {
  const [subMode, setSubMode] = useState<StudySubMode>("flashcards");
  const [cardIndex, setCardIndex] = useState(0);
  const [isFlipped, setIsFlipped] = useState(false);
  const [ratings, setRatings] = useState<Record<string, CardRating>>({});
  const [reviewOnly, setReviewOnly] = useState(false);
  const [isExportingAnki, setIsExportingAnki] = useState(false);
  const [showAnkiTip, setShowAnkiTip] = useState(false);

  // Quiz state
  const [quizIndex, setQuizIndex] = useState(0);
  const [selectedAnswers, setSelectedAnswers] = useState<
    Record<string, number>
  >({});

  const visibleCards = useMemo(() => {
    const all = deck?.flashcards ?? [];
    if (!reviewOnly) return all;
    const filtered = all.filter((c) => ratings[c.id] === "review-again");
    return filtered.length > 0 ? filtered : all;
  }, [deck, reviewOnly, ratings]);

  const safeCardIndex =
    visibleCards.length > 0 ? Math.min(cardIndex, visibleCards.length - 1) : 0;
  const activeCard = visibleCards[safeCardIndex] ?? null;

  const gotItCount = useMemo(
    () => Object.values(ratings).filter((r) => r === "got-it").length,
    [ratings]
  );
  const reviewCount = useMemo(
    () => Object.values(ratings).filter((r) => r === "review-again").length,
    [ratings]
  );

  const handleNavigateCard = useCallback(
    (delta: number) => {
      if (visibleCards.length === 0) return;
      setIsFlipped(false);
      setCardIndex(
        (prev) => (prev + delta + visibleCards.length) % visibleCards.length
      );
    },
    [visibleCards.length]
  );

  const handleRateCard = useCallback(
    (rating: CardRating) => {
      if (!activeCard) return;
      setRatings((prev) => ({ ...prev, [activeCard.id]: rating }));
      setIsFlipped(false);
      if (visibleCards.length > 1) {
        setCardIndex((prev) => (prev + 1) % visibleCards.length);
      }
    },
    [activeCard, visibleCards.length]
  );

  // Keyboard shortcuts for Flashcards: Space=flip, Left/Right=navigate, 1=Got It, 2=Review Again
  useEffect(() => {
    if (subMode !== "flashcards" || !activeCard) return;

    const handleKey = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const isTyping =
        target?.tagName === "INPUT" ||
        target?.tagName === "TEXTAREA" ||
        target?.tagName === "SELECT" ||
        target?.isContentEditable;
      if (isTyping) return;

      if (e.code === "Space") {
        e.preventDefault();
        setIsFlipped((prev) => !prev);
      } else if (e.key === "ArrowRight") {
        e.preventDefault();
        handleNavigateCard(1);
      } else if (e.key === "ArrowLeft") {
        e.preventDefault();
        handleNavigateCard(-1);
      } else if (e.key === "1") {
        e.preventDefault();
        handleRateCard("got-it");
      } else if (e.key === "2") {
        e.preventDefault();
        handleRateCard("review-again");
      }
    };

    window.addEventListener("keydown", handleKey);
    return () => window.removeEventListener("keydown", handleKey);
  }, [subMode, activeCard, handleNavigateCard, handleRateCard]);

  const handleExportAnki = async () => {
    if (!deck || deck.flashcards.length === 0) return;
    setIsExportingAnki(true);
    try {
      await downloadAnkiExport(deck.video_id, deck.title, deck.flashcards);
      onNotify("Exported Anki-ready .csv deck!");
    } catch {
      onNotify("Failed to export Anki CSV.", "warning");
    } finally {
      setIsExportingAnki(false);
    }
  };

  if (isLoading) {
    return (
      <div className="flex flex-col items-center justify-center gap-2.5 py-16 text-xs text-zinc-500 dark:text-zinc-400">
        <Loader2 className="h-5 w-5 animate-spin text-rose-500" />
        <span>Generating active-recall flashcards &amp; MCQ quiz...</span>
      </div>
    );
  }

  if (errorMsg) {
    return (
      <div className="flex flex-col items-center justify-center gap-3 py-12 text-center">
        <p className="text-xs text-red-600 dark:text-red-400">{errorMsg}</p>
        <button
          type="button"
          onClick={onRetryGenerate}
          className="inline-flex items-center gap-1.5 rounded-xl bg-rose-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-rose-500"
        >
          <RotateCcw className="h-3.5 w-3.5" />
          Retry Study Deck
        </button>
      </div>
    );
  }

  if (!deck || (deck.flashcards.length === 0 && deck.quiz.length === 0)) {
    return (
      <div className="py-12 text-center text-sm text-zinc-500 dark:text-zinc-400">
        Not enough transcript text to generate flashcards or quiz questions.
      </div>
    );
  }

  const totalCards = deck.flashcards.length;
  const deckProgressPct =
    totalCards > 0
      ? Math.round((Object.keys(ratings).length / totalCards) * 100)
      : 0;

  const quizList = deck.quiz;
  const quizComplete =
    quizList.length > 0 && Object.keys(selectedAnswers).length === quizList.length;
  const activeQuestion = quizList[quizIndex] ?? null;
  const chosenForActive = activeQuestion
    ? selectedAnswers[activeQuestion.id]
    : undefined;
  const quizCorrectCount = quizList.filter(
    (q) => selectedAnswers[q.id] === q.correct_index
  ).length;
  const quizAccuracyPct =
    quizList.length > 0
      ? Math.round((quizCorrectCount / quizList.length) * 100)
      : 0;

  return (
    <div className="space-y-4">
      {/* Top Bar: Sub-Mode Switcher + Export to Anki */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-zinc-200 bg-zinc-50/70 p-2.5 dark:border-zinc-800 dark:bg-zinc-950/50">
        <div className="inline-flex rounded-lg border border-zinc-200 bg-white p-0.5 dark:border-zinc-800 dark:bg-zinc-900">
          <button
            type="button"
            onClick={() => setSubMode("flashcards")}
            className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-semibold transition-all ${
              subMode === "flashcards"
                ? "bg-rose-600 text-white"
                : "text-zinc-600 hover:text-zinc-900 dark:text-zinc-400 dark:hover:text-zinc-200"
            }`}
          >
            <Layers className="h-3.5 w-3.5" />
            Flashcards ({deck.flashcards.length})
          </button>
          <button
            type="button"
            onClick={() => setSubMode("quiz")}
            className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-semibold transition-all ${
              subMode === "quiz"
                ? "bg-rose-600 text-white"
                : "text-zinc-600 hover:text-zinc-900 dark:text-zinc-400 dark:hover:text-zinc-200"
            }`}
          >
            <HelpCircle className="h-3.5 w-3.5" />
            Quick Quiz ({deck.quiz.length})
          </button>
        </div>

        {/* Prominent Export to Anki (.csv) + 2-click import tooltip */}
        <div className="relative flex items-center gap-1.5">
          <button
            type="button"
            disabled={isExportingAnki || deck.flashcards.length === 0}
            onClick={handleExportAnki}
            className="inline-flex items-center gap-1.5 rounded-xl border border-emerald-500/30 bg-emerald-500/10 px-3 py-1.5 text-xs font-semibold text-emerald-700 transition-all hover:bg-emerald-500/20 active:scale-95 disabled:opacity-50 dark:text-emerald-300"
          >
            {isExportingAnki ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <Download className="h-3.5 w-3.5" />
            )}
            <span>Export to Anki (.csv)</span>
          </button>
          <button
            type="button"
            onClick={() => setShowAnkiTip((prev) => !prev)}
            aria-label="How to import into Anki"
            className="rounded-lg p-1.5 text-zinc-500 hover:bg-zinc-200/70 dark:text-zinc-400 dark:hover:bg-zinc-800"
          >
            <Info className="h-3.5 w-3.5" />
          </button>

          {showAnkiTip && (
            <div className="absolute right-0 top-10 z-20 w-64 rounded-xl border border-zinc-200 bg-white p-3 text-[11px] leading-relaxed text-zinc-700 shadow-xl dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-300">
              <p className="font-semibold text-zinc-900 dark:text-zinc-100">
                Import into Anki in 2 clicks:
              </p>
              <ol className="mt-1 list-decimal pl-4 space-y-0.5">
                <li>
                  Open Anki → <strong>File → Import</strong> and select the
                  downloaded <code className="font-mono">.csv</code>.
                </li>
                <li>
                  Keep <strong>Comma</strong> separator (Front, Back, Tags) and
                  click <strong>Import</strong>!
                </li>
              </ol>
            </div>
          )}
        </div>
      </div>

      {/* Sub-mode 1: Flashcards Deck */}
      {subMode === "flashcards" && activeCard && (
        <div className="space-y-4">
          {/* Progress + Ratings Summary */}
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
            <div className="flex items-center gap-2">
              <span className="font-mono font-semibold text-zinc-800 dark:text-zinc-200">
                Card {safeCardIndex + 1} / {visibleCards.length}
              </span>
              <div className="h-1.5 w-28 overflow-hidden rounded-full bg-zinc-200 dark:bg-zinc-800">
                <div
                  className="h-full rounded-full bg-rose-500 transition-all duration-300"
                  style={{ width: `${deckProgressPct}%` }}
                />
              </div>
            </div>

            <div className="flex items-center gap-2">
              <span className="rounded-md bg-emerald-500/10 px-2 py-0.5 font-medium text-emerald-700 dark:text-emerald-300">
                Got It: {gotItCount}
              </span>
              <button
                type="button"
                disabled={reviewCount === 0}
                onClick={() => {
                  setReviewOnly((prev) => !prev);
                  setCardIndex(0);
                  setIsFlipped(false);
                }}
                className={`rounded-md px-2 py-0.5 font-medium transition-colors disabled:opacity-50 ${
                  reviewOnly
                    ? "bg-amber-500 text-white"
                    : "bg-amber-500/10 text-amber-700 hover:bg-amber-500/20 dark:text-amber-300"
                }`}
              >
                Review Again: {reviewCount}
              </button>
            </div>
          </div>

          {/* 3D Flip Card */}
          <div
            className="relative h-64 w-full cursor-pointer select-none sm:h-72"
            style={{ perspective: "1000px" }}
            onClick={() => setIsFlipped((prev) => !prev)}
          >
            <div
              className="relative h-full w-full transition-transform duration-500"
              style={{
                transformStyle: "preserve-3d",
                transform: isFlipped ? "rotateY(180deg)" : "rotateY(0deg)",
              }}
            >
              {/* Front Face */}
              <div
                className="absolute inset-0 flex flex-col justify-between rounded-2xl border border-zinc-200 bg-white p-5 shadow-sm dark:border-zinc-800 dark:bg-zinc-900"
                style={{ backfaceVisibility: "hidden" }}
              >
                <div className="flex items-center justify-between">
                  <span className="inline-flex items-center gap-1 rounded-full bg-rose-500/10 px-2.5 py-0.5 text-[11px] font-semibold uppercase tracking-wider text-rose-600 dark:text-rose-400">
                    <Sparkles className="h-3 w-3" />
                    {activeCard.card_type === "cloze"
                      ? "Cloze Deletion"
                      : "Concept Recall"}
                  </span>
                  <span className="text-[11px] text-zinc-400">
                    Press Space or click to flip
                  </span>
                </div>

                <div className="my-auto px-2 text-center">
                  <p className="text-base font-medium leading-relaxed text-zinc-900 sm:text-lg dark:text-zinc-100">
                    {activeCard.front}
                  </p>
                </div>

                <div className="flex items-center justify-between text-[11px] text-zinc-400">
                  <span>{activeCard.hint || ""}</span>
                  <span className="font-mono">
                    [{formatTimestamp(activeCard.timestamp)}]
                  </span>
                </div>
              </div>

              {/* Back Face */}
              <div
                className="absolute inset-0 flex flex-col justify-between rounded-2xl border border-indigo-500/40 bg-indigo-50/40 p-5 shadow-sm dark:bg-indigo-950/20"
                style={{
                  backfaceVisibility: "hidden",
                  transform: "rotateY(180deg)",
                }}
              >
                <div className="flex items-center justify-between">
                  <span className="rounded-full bg-indigo-500/15 px-2.5 py-0.5 text-[11px] font-semibold uppercase tracking-wider text-indigo-700 dark:text-indigo-300">
                    Answer
                  </span>
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      onSeek(activeCard.timestamp);
                    }}
                    className="inline-flex items-center gap-1 rounded-lg bg-zinc-900 px-2.5 py-1 font-mono text-[11px] font-medium text-white transition-colors hover:bg-rose-600 dark:bg-zinc-100 dark:text-zinc-900 dark:hover:bg-rose-500 dark:hover:text-white"
                  >
                    <Clock className="h-3 w-3" />
                    Jump to {formatTimestamp(activeCard.timestamp)}
                  </button>
                </div>

                <div className="my-auto px-2 text-center">
                  <p className="text-lg font-bold leading-relaxed text-indigo-950 sm:text-xl dark:text-indigo-100">
                    {activeCard.back}
                  </p>
                </div>

                <div className="text-center text-[11px] text-zinc-500 dark:text-zinc-400">
                  1 = Got It • 2 = Review Again
                </div>
              </div>
            </div>
          </div>

          {/* Navigation + Self-Rating Controls */}
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => handleNavigateCard(-1)}
                className="inline-flex items-center gap-1 rounded-xl border border-zinc-200 bg-white px-3 py-2 text-xs font-medium text-zinc-700 hover:bg-zinc-50 dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-200"
              >
                <ArrowLeft className="h-3.5 w-3.5" />
                Prev
              </button>
              <button
                type="button"
                onClick={() => handleNavigateCard(1)}
                className="inline-flex items-center gap-1 rounded-xl border border-zinc-200 bg-white px-3 py-2 text-xs font-medium text-zinc-700 hover:bg-zinc-50 dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-200"
              >
                Next
                <ArrowRight className="h-3.5 w-3.5" />
              </button>
            </div>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => handleRateCard("review-again")}
                className="inline-flex items-center gap-1.5 rounded-xl border border-amber-500/40 bg-amber-500/10 px-3.5 py-2 text-xs font-semibold text-amber-700 transition-all hover:bg-amber-500/20 active:scale-95 dark:text-amber-300"
              >
                <RotateCcw className="h-3.5 w-3.5" />
                Review Again (2)
              </button>
              <button
                type="button"
                onClick={() => handleRateCard("got-it")}
                className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-3.5 py-2 text-xs font-semibold text-white shadow-xs transition-all hover:bg-emerald-500 active:scale-95"
              >
                <Check className="h-3.5 w-3.5" />
                Got It (1)
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Sub-mode 2: Quick MCQ Quiz */}
      {subMode === "quiz" && (
        <div className="space-y-4">
          {quizComplete && (
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-emerald-500/30 bg-emerald-500/10 p-4">
              <div className="flex items-center gap-3">
                <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-emerald-600 text-white">
                  <Award className="h-5 w-5" />
                </div>
                <div>
                  <p className="text-sm font-bold text-emerald-900 dark:text-emerald-200">
                    Quiz Complete: {quizCorrectCount} / {quizList.length} (
                    {quizAccuracyPct}% Accuracy)
                  </p>
                  <p className="text-xs text-emerald-700 dark:text-emerald-300/80">
                    Review any question below or jump to its lecture timestamp.
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => {
                  setSelectedAnswers({});
                  setQuizIndex(0);
                }}
                className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-emerald-500"
              >
                <RotateCcw className="h-3.5 w-3.5" />
                Retake Quiz
              </button>
            </div>
          )}

          {activeQuestion && (
            <div className="rounded-2xl border border-zinc-200 bg-white p-4 sm:p-5 dark:border-zinc-800 dark:bg-zinc-900">
              <div className="mb-3 flex items-center justify-between text-xs text-zinc-500 dark:text-zinc-400">
                <span className="font-mono font-semibold">
                  Question {quizIndex + 1} of {quizList.length}
                </span>
                <button
                  type="button"
                  onClick={() => onSeek(activeQuestion.timestamp)}
                  className="inline-flex items-center gap-1 font-mono text-rose-600 hover:underline dark:text-rose-400"
                >
                  <Clock className="h-3 w-3" />
                  {formatTimestamp(activeQuestion.timestamp)}
                </button>
              </div>

              <p className="whitespace-pre-line text-sm font-medium leading-relaxed text-zinc-900 sm:text-base dark:text-zinc-100">
                {activeQuestion.question}
              </p>

              <div className="mt-4 grid grid-cols-1 gap-2 sm:grid-cols-2">
                {activeQuestion.options.map((opt, idx) => {
                  const hasAnswered = chosenForActive !== undefined;
                  const isCorrect = idx === activeQuestion.correct_index;
                  const isPicked = idx === chosenForActive;

                  let styleClass =
                    "border-zinc-200 bg-zinc-50 text-zinc-800 hover:border-rose-500/40 hover:bg-white dark:border-zinc-800 dark:bg-zinc-950/60 dark:text-zinc-200";
                  if (hasAnswered) {
                    if (isCorrect) {
                      styleClass =
                        "border-emerald-500 bg-emerald-500/15 text-emerald-900 dark:text-emerald-200";
                    } else if (isPicked) {
                      styleClass =
                        "border-red-500 bg-red-500/15 text-red-900 dark:text-red-200";
                    } else {
                      styleClass =
                        "border-zinc-200 bg-zinc-50/50 text-zinc-400 dark:border-zinc-800 dark:bg-zinc-950/30 dark:text-zinc-500";
                    }
                  }

                  return (
                    <button
                      key={`${activeQuestion.id}-${idx}`}
                      type="button"
                      disabled={hasAnswered}
                      onClick={() =>
                        setSelectedAnswers((prev) => ({
                          ...prev,
                          [activeQuestion.id]: idx,
                        }))
                      }
                      className={`flex items-center justify-between gap-2 rounded-xl border px-3.5 py-2.5 text-left text-xs font-medium transition-all ${styleClass}`}
                    >
                      <span>
                        <strong className="mr-2 font-mono opacity-60">
                          {String.fromCharCode(65 + idx)}.
                        </strong>
                        {opt}
                      </span>
                      {hasAnswered && isCorrect && (
                        <Check className="h-4 w-4 shrink-0 text-emerald-500" />
                      )}
                      {hasAnswered && isPicked && !isCorrect && (
                        <X className="h-4 w-4 shrink-0 text-red-500" />
                      )}
                    </button>
                  );
                })}
              </div>

              {chosenForActive !== undefined && (
                <div className="mt-4 rounded-xl border border-zinc-200 bg-zinc-50 p-3 text-xs leading-relaxed text-zinc-700 dark:border-zinc-800 dark:bg-zinc-950/60 dark:text-zinc-300">
                  <p className="font-semibold text-zinc-900 dark:text-zinc-100">
                    Explanation (at {formatTimestamp(activeQuestion.timestamp)}):
                  </p>
                  <p className="mt-1">{activeQuestion.explanation}</p>
                </div>
              )}

              <div className="mt-4 flex items-center justify-between">
                <button
                  type="button"
                  disabled={quizIndex === 0}
                  onClick={() => setQuizIndex((prev) => Math.max(0, prev - 1))}
                  className="inline-flex items-center gap-1 rounded-xl border border-zinc-200 bg-white px-3 py-1.5 text-xs font-medium text-zinc-700 disabled:opacity-40 dark:border-zinc-800 dark:bg-zinc-950 dark:text-zinc-300"
                >
                  <ArrowLeft className="h-3.5 w-3.5" />
                  Previous
                </button>
                <button
                  type="button"
                  disabled={quizIndex >= quizList.length - 1}
                  onClick={() =>
                    setQuizIndex((prev) =>
                      Math.min(quizList.length - 1, prev + 1)
                    )
                  }
                  className="inline-flex items-center gap-1 rounded-xl bg-zinc-900 px-3 py-1.5 text-xs font-semibold text-white disabled:opacity-40 dark:bg-zinc-100 dark:text-zinc-900"
                >
                  Next
                  <ArrowRight className="h-3.5 w-3.5" />
                </button>
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
