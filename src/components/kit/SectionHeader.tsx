export function SectionHeader({
  kicker,
  title,
  body,
}: {
  kicker?: string
  title: string
  body?: string
}) {
  return (
    <div className="mx-auto max-w-2xl text-center">
      {kicker ? <p className="mb-2 text-xs font-medium uppercase tracking-[0.2em] text-muted-foreground">{kicker}</p> : null}
      <h2 className="font-display text-3xl tracking-tight md:text-4xl">{title}</h2>
      {body ? <p className="mt-3 text-sm text-muted-foreground md:text-base">{body}</p> : null}
    </div>
  )
}
