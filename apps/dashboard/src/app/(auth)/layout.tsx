export default function AuthLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="grid min-h-screen lg:grid-cols-2">
      <div className="relative hidden flex-col justify-between overflow-hidden bg-[hsl(var(--primary))] p-10 text-white lg:flex">
        <div className="absolute -end-24 -top-24 h-96 w-96 rounded-full bg-[hsl(var(--accent))]/20 blur-3xl" />
        <div className="relative flex items-center gap-3"><div className="flex h-10 w-10 items-center justify-center rounded-lg bg-[hsl(var(--accent))] text-lg font-bold text-[hsl(var(--primary))]">E</div><span className="text-xl font-semibold">EduSphere</span></div>
        <div className="relative space-y-3"><h1 className="text-4xl font-bold leading-tight">One place for academics, finance and campus life.</h1><p className="text-white/70">Students, parents and staff each see exactly what they need — nothing more.</p></div>
        <p className="relative text-xs text-white/50">Protected system. Activity is logged.</p>
      </div>
      <div className="flex items-center justify-center p-6"><div className="w-full max-w-sm">{children}</div></div>
    </div>
  );
}
