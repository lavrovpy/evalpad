// The landing screen: what evalpad does, the input panel, saved sessions, and how it works.

import { useEffect } from "react";

import { HowItWorks } from "./HowItWorks";
import { InputPanel } from "./InputPanel";
import { SavedSessions } from "./SavedSessions";
import "./home.css";

export function HomeScreen() {
  useStrayDropGuard();
  return (
    <main className="scroll min-h-0 flex-1">
      <div className="mx-auto flex w-full max-w-[960px] flex-col gap-16 px-5 py-12 sm:px-8 md:py-16">
        <div className="flex flex-col gap-10">
          <div className="flex flex-col gap-5">
            <p className="eyebrow">Chat history review</p>
            <h1 className="title deco-underline home-title">Review the answers your model really gave</h1>
            <p className="home-lede">
              Paste real chat history, mark each answer good or bad, and leave with labels, comments on the exact
              passages, and instructions your agent can act on.
            </p>
          </div>
          <InputPanel />
          <SavedSessions />
        </div>
        <HowItWorks />
      </div>
    </main>
  );
}

/**
 * A file dropped outside the input panel would make the browser open it in place of the
 * app. Outside the panel a file drag shows "no drop" instead.
 */
function useStrayDropGuard() {
  useEffect(() => {
    const carriesFiles = (event: DragEvent) => event.dataTransfer?.types.includes("Files") === true;
    const onDragOver = (event: DragEvent) => {
      if (!carriesFiles(event) || event.defaultPrevented) return;
      event.preventDefault();
      if (event.dataTransfer) event.dataTransfer.dropEffect = "none";
    };
    const onDrop = (event: DragEvent) => {
      if (carriesFiles(event) && !event.defaultPrevented) event.preventDefault();
    };
    window.addEventListener("dragover", onDragOver);
    window.addEventListener("drop", onDrop);
    return () => {
      window.removeEventListener("dragover", onDragOver);
      window.removeEventListener("drop", onDrop);
    };
  }, []);
}
