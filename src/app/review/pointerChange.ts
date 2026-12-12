import { useRef, type ChangeEvent } from "react";

/**
 * Props for a <select> that gives focus back after a choice made with the mouse. A focused
 * select swallows the review shortcuts, so after picking an order by mouse the keys would
 * be dead until the visitor clicked elsewhere. A choice made with the keyboard keeps focus,
 * so arrow keys can go on through the options.
 */
export function useReleaseAfterPointerChange(onChange: (value: string) => void) {
  const byPointer = useRef(false);
  return {
    onPointerDown: () => {
      byPointer.current = true;
    },
    onKeyDown: () => {
      byPointer.current = false;
    },
    onChange: (event: ChangeEvent<HTMLSelectElement>) => {
      onChange(event.target.value);
      if (byPointer.current) event.target.blur();
      byPointer.current = false;
    },
  };
}
