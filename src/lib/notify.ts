import { toast } from 'sonner'

function messageOf(err: unknown, fallback: string) {
  if (err instanceof Error && err.message) return err.message
  if (typeof err === 'string' && err) return err
  return fallback
}

export const notify = {
  success(message: string, id?: string) {
    toast.success(message, { id: id ?? message })
  },
  info(message: string, id?: string) {
    toast.info(message, { id: id ?? message })
  },
  warning(message: string, id?: string) {
    toast.warning(message, { id: id ?? message })
  },
  error(err: unknown, fallback = 'Something went wrong', id?: string) {
    const message = messageOf(err, fallback)
    toast.error(message, { duration: 8000, id: id ?? message })
  },
}
