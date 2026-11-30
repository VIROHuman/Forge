export function currentDate(args: { timezone?: string } = {}) {
  const tz = args.timezone ?? 'UTC'
  try {
    const date = new Intl.DateTimeFormat('en-CA', {
      timeZone: tz,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).format(new Date())
    return { date, timezone: tz }
  } catch {
    return { date: new Date().toISOString().slice(0, 10), timezone: 'UTC' }
  }
}
