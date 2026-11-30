import { toast } from 'sonner'

function messageOf(err: unknown, fallback: string) {
  if (err instanceof Error && err.message) return err.message
  if (typeof err === 'string' && err) return err
  return fallback
}

export const notify = {
  success(message: string) {
    toast.success(message)
  },
  info(message: string) {
    toast.info(message)
  },
  warning(message: string) {
    toast.warning(message)
  },
  error(err: unknown, fallback = 'Something went wrong') {
    toast.error(messageOf(err, fallback), { duration: 8000 })
  },
}
