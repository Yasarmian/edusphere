'use client';
import { Copy, KeyRound } from 'lucide-react';
import { toast } from 'sonner';
import { Button, Card, CardContent } from '@edusphere/ui';
import type { IssuedCredential } from '@/lib/one-time';

/** Shows freshly generated portal logins once. They are not stored anywhere in the browser. */
export function CredentialsNotice({ creds, onDismiss }: { creds: IssuedCredential[]; onDismiss: () => void }) {
  if (!creds.length) return null;
  const text = creds.map((c) => `${c.role} – ${c.name}\nUsername: ${c.username}\nTemporary password: ${c.temporaryPassword}`).join('\n\n');
  return (
    <Card className="mb-4 border-warning/50 bg-warning/5">
      <CardContent className="space-y-3 p-4">
        <p className="flex items-center gap-2 font-semibold"><KeyRound className="h-4 w-4" /> Portal logins created — shown only once</p>
        <p className="text-sm text-muted-foreground">Hand these to the student/parent securely. They must change the password at first sign-in.</p>
        <div className="grid gap-2 sm:grid-cols-2">{creds.map((c) => <div key={c.username} className="rounded-md border bg-background p-3 font-mono text-xs"><p className="font-sans text-xs text-muted-foreground">{c.role} – {c.name}</p><p>Username: {c.username}</p><p>Password: {c.temporaryPassword}</p></div>)}</div>
        <div className="flex gap-2"><Button size="sm" variant="outline" onClick={() => navigator.clipboard.writeText(text).then(() => toast.success('Copied'))}><Copy /> Copy</Button><Button size="sm" onClick={onDismiss}>I have recorded them</Button></div>
      </CardContent>
    </Card>
  );
}
