export function BrandLogo({
  theme = 'light',
}: {
  theme?: 'light' | 'dark';
}) {
  return (
    <span
      className={`font-display text-lg font-bold tracking-tight whitespace-nowrap shrink-0 select-none ${
        theme === 'dark' ? 'text-[#EBF0EE]' : 'text-[var(--rm-ink)]'
      }`}
    >
      Resto<span className="text-orange-500">’</span>MAX
    </span>
  );
}
