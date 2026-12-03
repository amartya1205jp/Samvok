import { useState } from 'react';
import { RefreshCw } from 'lucide-react';
import type { ProviderCallResult, ProviderHealth, ReasoningStatus, StoreSettings, VoiceStatus } from '../../../../shared/types';
import { Badge, Button, Card, Notice, Spinner } from '../../components/ui';
import { api, errorMessage } from '../../lib/api';

const HEALTH: Record<ProviderHealth, { label: string; tone: 'ok' | 'warn' | 'bad' | 'neutral' }> = {
  healthy: { label: 'Connected', tone: 'ok' },
  unverified: { label: 'Configured · not checked yet', tone: 'neutral' },
  degraded: { label: 'Partly unavailable', tone: 'warn' },
  unavailable: { label: 'Unavailable', tone: 'bad' },
  not_configured: { label: 'Not configured', tone: 'neutral' },
};

function LastCall({ r }: { r: ProviderCallResult | null | undefined }) {
  if (!r) return <span className="text-sm text-muted">No request made since the server started.</span>;
  return r.ok
    ? <span className="text-sm text-primary-ink">Last request succeeded at {new Date(r.at).toLocaleTimeString('en-IN')}</span>
    : <span className="text-sm text-danger-ink">Last request failed at {new Date(r.at).toLocaleTimeString('en-IN')}: {r.error}</span>;
}

export function AiVoice({ voice: initialVoice, reasoning: initialReasoning, store, onSaved }: { voice: VoiceStatus | null; reasoning: ReasoningStatus | null; store: StoreSettings; onSaved: () => void }) {
  const [voice, setVoice] = useState(initialVoice);
  const [reasoning, setReasoning] = useState(initialReasoning);
  const [checking, setChecking] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);

  const setMode = async (samReasoning: 'auto' | 'deterministic') => {
    try { await api('/store', { method: 'PATCH', body: { samReasoning }, as: 'staff' }); setMsg(null); onSaved(); } catch (e) { setMsg(errorMessage(e)); }
  };
  const verify = async () => {
    setChecking(true); setMsg(null);
    try {
      const r = await api<{ voice: VoiceStatus; reasoning: ReasoningStatus }>('/providers/verify', { method: 'POST', as: 'staff' });
      setVoice(r.voice); setReasoning(r.reasoning); onSaved();
    } catch (e) { setMsg(errorMessage(e)); } finally { setChecking(false); }
  };

  const voiceRows = voice ? [
    ['Speech to text', voice.speechToText, voice.sarvamLastCalls.speechToText],
    ['Translation', voice.translation, voice.sarvamLastCalls.translation],
    ['Text to speech', voice.textToSpeech, voice.sarvamLastCalls.textToSpeech],
  ] as const : [];

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center gap-3">
        <p className="flex-1 text-fg-soft">Status comes from real requests. “Test connections” sends a few small requests (no customer data) to every configured service.</p>
        <Button onClick={() => void verify()} disabled={checking}>{checking ? <Spinner /> : <RefreshCw className="h-5 w-5" aria-hidden />}Test connections</Button>
      </div>
      {msg && <Notice tone="bad">{msg}</Notice>}

      <Card className="p-5">
        <div className="flex flex-wrap items-center gap-2">
          <h2 className="flex-1 text-xl font-bold">Voice · Sarvam</h2>
          {voice && <Badge tone={HEALTH[voice.health].tone}>{HEALTH[voice.health].label}</Badge>}
        </div>
        <ul className="mt-3 divide-y divide-line">
          {voiceRows.map(([label, s, last]) => (
            <li key={label} className="py-3">
              <p className="font-semibold">{label}</p>
              <p className="text-fg-soft">{s.message}</p>
              {voice!.sarvamConfigured && <LastCall r={last} />}
            </li>
          ))}
        </ul>
        {voice && !voice.sarvamConfigured && <Notice tone="warn" className="mt-3">Voice service unavailable: add <code className="font-mono">SARVAM_API_KEY</code> to the server’s <code className="font-mono">.env</code> and restart. The key never reaches the browser.</Notice>}
      </Card>

      <Card className="p-5">
        <h2 className="text-xl font-bold">SAM reasoning</h2>
        <p className="mt-1 text-fg-soft">An AI model can help SAM understand requests in everyday words. It only interprets: every action is checked by Samvok’s own rules, and changes still need your confirmation.</p>
        {reasoning && (
          <ul className="mt-3 divide-y divide-line">
            {([['Gemini (primary)', reasoning.gemini, 'GEMINI_API_KEY and GEMINI_MODEL'], ['Groq (fallback)', reasoning.groq, 'GROQ_API_KEY and GROQ_MODEL']] as const).map(([label, p, env]) => (
              <li key={label} className="flex flex-wrap items-start gap-3 py-3">
                <div className="min-w-0 flex-1">
                  <p className="font-semibold">{label}</p>
                  <p className="text-fg-soft">{p.configured ? `Model ${p.model}` : `Not configured (set ${env})`}</p>
                  {p.configured && <LastCall r={p.lastCall} />}
                  {p.cooldownUntil && <p className="text-sm text-attention-ink">Skipped until {new Date(p.cooldownUntil).toLocaleTimeString('en-IN')} after a temporary failure; requests go to the next option meanwhile.</p>}
                </div>
                <Badge tone={HEALTH[p.health].tone}>{HEALTH[p.health].label}</Badge>
              </li>
            ))}
          </ul>
        )}
        <fieldset className="mt-4">
          <legend className="mb-2 font-semibold">How should SAM understand requests?</legend>
          <div className="flex flex-wrap gap-2">
            <Button variant={store.samReasoning === 'auto' ? 'primary' : 'secondary'} aria-pressed={store.samReasoning === 'auto'} onClick={() => void setMode('auto')}>Use AI when available</Button>
            <Button variant={store.samReasoning === 'deterministic' ? 'primary' : 'secondary'} aria-pressed={store.samReasoning === 'deterministic'} onClick={() => void setMode('deterministic')}>Samvok rules only (no AI calls)</Button>
          </div>
        </fieldset>
        <Notice tone="info" className="mt-4">Order: Gemini → Groq (only when Gemini is busy, down or times out) → Samvok rules. Sent to a model: the request, the screen, your role, product category and colour names and relevant help text, but never customer conversations, prices, stock or orders. Samvok never changes your provider plan.</Notice>
      </Card>
    </div>
  );
}
