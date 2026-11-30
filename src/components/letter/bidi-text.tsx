import { bidiParts } from "@/lib/letter/bidi";

/** Text in an RTL letter: every Latin run (names, tools, "(Go)") is isolated in a <bdi>. */
export function BidiText({ text, rtl }: { text: string; rtl: boolean }) {
  if (!rtl) return <>{text}</>;
  return (
    <>
      {bidiParts(text).map((p, i) => (p.isolate ? <bdi key={i} dir="ltr">{p.text}</bdi> : <span key={i}>{p.text}</span>))}
    </>
  );
}
