import { Button } from '@/components/ui/button'
import { downloadText, stringifyPretty } from '@/lib/utils'
import { Check, Copy, Download } from 'lucide-react'
import { useState } from 'react'

export function CodeViewer({ value, filename = 'data.json' }: { value: unknown; filename?: string }) {
  const text = typeof value === 'string' ? value : stringifyPretty(value)
  const [copied, setCopied] = useState(false)
  return (
    <div className="relative">
      <div className="absolute right-2 top-2 flex gap-1">
        <Button
          size="icon"
          variant="ghost"
          data-testid="copy-json"
          onClick={async () => {
            await navigator.clipboard.writeText(text)
            setCopied(true)
            setTimeout(() => setCopied(false), 1500)
          }}
        >
          {copied ? <Check className="h-4 w-4" /> : <Copy className="h-4 w-4" />}
        </Button>
        <Button size="icon" variant="ghost" data-testid="download-json" onClick={() => downloadText(filename, text, 'application/json')}>
          <Download className="h-4 w-4" />
        </Button>
      </div>
      <pre className="max-h-[480px] overflow-auto rounded-md border border-border bg-muted p-3 pr-16 text-xs leading-relaxed">
        {text}
      </pre>
    </div>
  )
}
