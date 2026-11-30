declare namespace Express {
  interface Request {
    clientId: string
    isAdmin: boolean
    requestId: string
  }
}
