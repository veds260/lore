import { notFound } from 'next/navigation';
import { boothAccess } from '@/lib/booth/access';
import { LEADS_FILE, readLeads } from '@/lib/booth/leads';

export const dynamic = 'force-dynamic';

export const metadata = { title: 'Booth leads', robots: { index: false, follow: false } };

export default async function BoothLeadsPage() {
  const access = await boothAccess();
  if (access === 'hosted' || access === 'remote') notFound();
  if (access === 'denied') {
    return (
      <main className="min-h-screen flex items-center justify-center bg-background px-6">
        <p className="text-lg text-muted-foreground">Sign in as the owner of this install to read the booth leads.</p>
      </main>
    );
  }

  const leads = await readLeads();

  return (
    <main className="min-h-screen bg-background text-foreground px-[5vw] py-[5vh]">
      <h1 className="text-3xl font-semibold">booth leads</h1>
      <p className="mt-2 text-[15px] text-muted-foreground">{leads.length} saved, newest first, from {LEADS_FILE}</p>

      {leads.length === 0 ? (
        <p className="mt-10 text-[17px] text-muted-foreground">Nothing saved yet.</p>
      ) : (
        <div className="mt-8 rounded-2xl bg-card border border-border overflow-hidden">
          <table className="w-full text-left">
            <thead className="text-[13px] text-muted-foreground lowercase">
              <tr className="border-b border-border">
                <th className="px-5 py-3 font-normal">when</th>
                <th className="px-5 py-3 font-normal">handle</th>
                <th className="px-5 py-3 font-normal">contact</th>
                <th className="px-5 py-3 font-normal">rule it learned</th>
              </tr>
            </thead>
            <tbody className="text-[16px]">
              {leads.map((lead, i) => (
                <tr key={i} className="border-b border-border last:border-0 align-top">
                  <td className="px-5 py-3 whitespace-nowrap text-muted-foreground tabular-nums">
                    {new Date(lead.at).toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}
                  </td>
                  <td className="px-5 py-3 whitespace-nowrap">{lead.handle ? `@${lead.handle}` : ''}</td>
                  <td className="px-5 py-3">{lead.contact}</td>
                  <td className="px-5 py-3 text-muted-foreground">{lead.note ?? ''}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </main>
  );
}
