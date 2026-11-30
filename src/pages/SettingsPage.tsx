import { apiBase } from '@/api'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { getClientId, resetClientId } from '@/lib/clientId'
import { env } from '@/lib/env'
import { notify } from '@/lib/notify'
import { useTheme } from '@/hooks/useTheme'
import { useState } from 'react'

export function SettingsPage() {
  const { theme, toggle } = useTheme()
  const resolved = env()
  const [apiUrl, setApiUrl] = useState(apiBase())
  const [clientId, setClientId] = useState(getClientId())

  function save() {
    localStorage.setItem('forgeai.settings', JSON.stringify({ apiUrl }))
    notify.success('Saved. Reloading so the API layer picks this up.')
    setTimeout(() => window.location.reload(), 400)
  }

  return (
    <div className="space-y-4">
      <div>
        <h1 className="font-display text-3xl">Settings</h1>
        <p className="text-sm text-muted-foreground">Workspace identity, theme, and API target. This is not a login.</p>
      </div>
      <Card>
        <CardHeader>
          <CardTitle>Resolved environment</CardTitle>
          <CardDescription>VITE_* values are public in the bundle. Gemini keys stay on the server.</CardDescription>
        </CardHeader>
        <CardContent className="space-y-2 text-sm">
          <p>
            App name: <span className="font-mono">{resolved.appName}</span>
          </p>
          <p>
            API URL: <span className="font-mono">{import.meta.env.VITE_API_URL || '(unset)'}</span>
          </p>
        </CardContent>
      </Card>
      <Card>
        <CardHeader>
          <CardTitle>API</CardTitle>
          <CardDescription>Live ForgeAI API. There is no mock mode.</CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="space-y-1">
            <Label htmlFor="apiUrl">API URL</Label>
            <Input id="apiUrl" value={apiUrl} onChange={(e) => setApiUrl(e.target.value)} data-testid="settings-api-url" />
          </div>
        </CardContent>
      </Card>
      <Card>
        <CardHeader>
          <CardTitle>Workspace identity</CardTitle>
          <CardDescription>
            A random client id stored in this browser. The API uses it to hide other visitors' runs. This is not authentication.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-3">
          <p className="font-mono text-xs break-all">{clientId}</p>
          <Button
            variant="outline"
            data-testid="reset-client-id"
            onClick={() => {
              setClientId(resetClientId())
              notify.success('New workspace identity. Your previous runs will look missing in this browser.')
            }}
          >
            Reset workspace identity
          </Button>
        </CardContent>
      </Card>
      <Card>
        <CardHeader>
          <CardTitle>Theme</CardTitle>
        </CardHeader>
        <CardContent className="flex items-center justify-between">
          <p className="text-sm text-muted-foreground">Currently {theme}.</p>
          <Button variant="outline" onClick={toggle} data-testid="settings-theme">
            Toggle theme
          </Button>
        </CardContent>
      </Card>
      <Button onClick={save} data-testid="settings-save">
        Save
      </Button>
    </div>
  )
}
