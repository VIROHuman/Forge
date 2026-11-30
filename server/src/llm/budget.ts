export class BudgetExceeded extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'BudgetExceeded'
  }
}

export class RunBudget {
  tokens = 0
  calls = 0
  started = Date.now()
  stoppedEarly = false
  reason?: string
  pausedMs = 0
  private pauseAt?: number

  constructor(
    public maxTokens: number,
    public maxSeconds: number,
  ) {}

  pauseClock() {
    if (this.pauseAt == null) this.pauseAt = Date.now()
  }

  resumeClock() {
    if (this.pauseAt != null) {
      this.pausedMs += Date.now() - this.pauseAt
      this.pauseAt = undefined
    }
  }

  freeze() {
    this.pauseClock()
    return this.seconds()
  }

  seconds() {
    const extra = this.pauseAt != null ? Date.now() - this.pauseAt : 0
    return (Date.now() - this.started - this.pausedMs - extra) / 1000
  }

  add(tokens: number) {
    this.tokens += tokens
    this.calls += 1
    this.assert()
  }

  assert() {
    if (this.tokens > this.maxTokens) {
      this.stoppedEarly = true
      this.reason = `Token budget exceeded (${this.tokens} > ${this.maxTokens})`
      throw new BudgetExceeded(this.reason)
    }
    if (this.seconds() > this.maxSeconds) {
      this.stoppedEarly = true
      this.reason = `Time budget exceeded (${this.seconds().toFixed(0)}s > ${this.maxSeconds}s)`
      throw new BudgetExceeded(this.reason)
    }
  }

  snapshot() {
    return {
      tokens: this.tokens,
      seconds: Math.round(this.seconds()),
      stoppedEarly: this.stoppedEarly,
      reason: this.reason,
    }
  }
}
