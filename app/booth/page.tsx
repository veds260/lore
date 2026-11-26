import { notFound } from 'next/navigation';
import { boothAccess } from '@/lib/booth/access';
import { qrMatrix, qrPath, qrSize } from '@/lib/booth/qr';
import { describeSetup } from '@/lib/providers';
import { detectClis } from '@/lib/providers/cli';
import { BoothScreen } from './booth-screen';

// A laptop tool. Never prerendered, never cached, never on the hosted app.
export const dynamic = 'force-dynamic';

export const metadata = { title: 'Lore booth', robots: { index: false, follow: false } };

function code(text: string) {
  const matrix = qrMatrix(text);
  return { path: qrPath(matrix), size: qrSize(matrix), text };
}

export default async function BoothPage() {
  const access = await boothAccess();
  if (access === 'hosted' || access === 'remote') notFound();
  if (access === 'denied') {
    return (
      <main className="min-h-screen flex items-center justify-center bg-background px-6">
        <p className="text-lg text-muted-foreground">Sign in as the owner of this install to open the booth.</p>
      </main>
    );
  }

  const clis = await detectClis();
  const setup = await describeSetup();
  const model = clis.includes('claude')
    ? { label: 'claude code on this mac', warn: false }
    : { label: setup.provider ? setup.provider.toLowerCase() : 'no model set up', warn: true };

  return (
    <BoothScreen
      model={model}
      qr={[code('https://trylore.xyz'), code('https://github.com/veds260/lore')]}
    />
  );
}
