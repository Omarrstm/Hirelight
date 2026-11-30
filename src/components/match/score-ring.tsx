const R = 84;
const C = 2 * Math.PI * R;

export function fitLabel(score: number): string {
  if (score >= 85) return "Excellent fit";
  if (score >= 70) return "Strong fit";
  if (score >= 50) return "Partial fit";
  return "Weak fit";
}

/** The amber ring from the design. Sits on the deep panel, so its colours are the same in both themes. */
export function ScoreRing({ score }: { score: number }) {
  const dash = (Math.max(0, Math.min(100, score)) / 100) * C;
  return (
    <div className="relative h-[200px] w-[200px] flex-none">
      <svg width="200" height="200" viewBox="0 0 200 200" role="img" aria-label={`Match score ${score} percent, ${fitLabel(score)}`}>
        <circle cx="100" cy="100" r={R} fill="none" stroke="#2C2950" strokeWidth="16" />
        <circle
          cx="100"
          cy="100"
          r={R}
          fill="none"
          stroke="#FFB547"
          strokeWidth="16"
          strokeLinecap="round"
          strokeDasharray={`${dash} ${C}`}
          transform="rotate(-90 100 100)"
        />
        <circle cx="100" cy="100" r="62" fill="#1D1A3D" />
      </svg>
      <div aria-hidden="true" className="absolute inset-0 flex flex-col items-center justify-center">
        <span className="font-display text-[52px] font-extrabold leading-none tracking-[-2px] text-white">
          {score}
          <span className="text-[26px]">%</span>
        </span>
        <span className="mt-1 text-xs text-[#C9C4E0]">{fitLabel(score)}</span>
      </div>
    </div>
  );
}
