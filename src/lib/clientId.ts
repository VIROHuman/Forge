const KEY = 'forgeai.clientId'

export function getClientId(): string {
  let id = localStorage.getItem(KEY)
  if (!id) {
    id = crypto.randomUUID()
    localStorage.setItem(KEY, id)
  }
  return id
}

export function resetClientId(): string {
  const id = crypto.randomUUID()
  localStorage.setItem(KEY, id)
  return id
}
