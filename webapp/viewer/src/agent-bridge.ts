/** Lets a view put a question in the agent panel's input without sending it. The panel may not be mounted yet, so the text waits. */
let pending: string | null = null;
let sink: ((text: string) => void) | null = null;

export function prefillAgent(text: string): void {
  if (sink) sink(text);
  else pending = text;
}

export function setPrefillSink(cb: (text: string) => void): void {
  sink = cb;
  if (pending !== null) {
    cb(pending);
    pending = null;
  }
}
