/** Matched / missing skills on the deep panel. Gaps are only ever shown here, never added to the CV. */
export function SkillChips({ matched, missing }: { matched: string[]; missing: string[] }) {
  return (
    <div className="flex min-w-0 flex-[1_1_240px] flex-col gap-[22px]">
      <div>
        <h3 className="mb-2.5 text-xs font-semibold uppercase tracking-[0.4px] text-[#C9C4E0]">You have · {matched.length}</h3>
        {matched.length ? (
          <ul className="flex flex-wrap gap-2 text-[13px] font-medium">
            {matched.map((s) => (
              <li key={s} className="rounded-full bg-[#2C2950] px-3 py-2 text-white">
                <span aria-hidden="true">✓ </span>
                {s}
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-sm text-[#C9C4E0]">None of the key requirements showed up in your profile.</p>
        )}
      </div>
      <div>
        <h3 className="mb-2.5 text-xs font-semibold uppercase tracking-[0.4px] text-amber">Gaps · {missing.length} — never faked</h3>
        {missing.length ? (
          <ul className="flex flex-wrap gap-2 text-[13px] font-medium">
            {missing.map((s) => (
              <li key={s} className="rounded-full border-[1.5px] border-amber px-3 py-[7px] text-[#FFD596]">
                {s}
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-sm text-[#C9C4E0]">No gaps found.</p>
        )}
      </div>
    </div>
  );
}
