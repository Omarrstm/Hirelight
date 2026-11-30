// Right-to-left text with Latin names in it ("… Senior Backend Engineer (Go)." / "… بلغة Go.")
// renders wrongly when the browser guesses which side a bracket or full stop belongs to. In an
// RTL letter every Latin run (with its own brackets) is isolated in a <bdi>, so the run lays
// itself out left-to-right and the punctuation around it follows the Arabic sentence.

export type BidiPart = { text: string; isolate: boolean };

// Starts with a Latin letter or digit; may continue over Latin letters, digits, spaces and
// name punctuation; ends on a letter, digit, # + or a closing bracket.
const LATIN_RUN = /[\p{Script=Latin}\d](?:[\p{Script=Latin}\d#+/&'’.@()\- ]*[\p{Script=Latin}\d#+)])?/gu;

const count = (s: string, ch: string) => s.split(ch).length - 1;

export function bidiParts(text: string): BidiPart[] {
  const out: BidiPart[] = [];
  let last = 0;
  for (const m of text.matchAll(LATIN_RUN)) {
    let start = m.index;
    let run = m[0];
    // keep brackets balanced inside the run: "(Go)" whole, never "Go)"
    if (count(run, ")") > count(run, "(")) {
      if (text[start - 1] === "(") {
        start -= 1;
        run = `(${run}`;
      } else {
        run = run.replace(/\)+$/, "");
      }
    }
    while (count(run, "(") > count(run, ")") && run.startsWith("(")) {
      start += 1;
      run = run.slice(1);
    }
    run = run.replace(/[\s]+$/, "");
    if (!run || start < last) continue;
    if (start > last) out.push({ text: text.slice(last, start), isolate: false });
    out.push({ text: run, isolate: true });
    last = start + run.length;
  }
  if (last < text.length) out.push({ text: text.slice(last), isolate: false });
  return out;
}
