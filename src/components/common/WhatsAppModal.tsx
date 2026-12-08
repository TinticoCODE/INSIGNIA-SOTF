import React, { useEffect, useState } from 'react';
import { MessageCircle, Copy, Check, X, ExternalLink } from 'lucide-react';
import { buildWhatsAppUrl, type WhatsAppLang, type WhatsAppTemplate } from '../../utils/whatsapp';

interface WhatsAppModalProps {
  recipientName: string;
  recipientPhone: string;
  templates: WhatsAppTemplate[];
  initialTemplateId?: string;
  onClose: () => void;
}

export const WhatsAppModal: React.FC<WhatsAppModalProps> = ({
  recipientName,
  recipientPhone,
  templates,
  initialTemplateId,
  onClose,
}) => {
  const [lang, setLang] = useState<WhatsAppLang>('es');
  const [selectedId, setSelectedId] = useState<string>(
    initialTemplateId || templates[0]?.id || ''
  );
  const [message, setMessage] = useState<string>('');
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    const tpl = templates.find((t) => t.id === selectedId) || templates[0];
    if (tpl) {
      setMessage(tpl.build(lang));
    }
  }, [lang, selectedId, templates]);

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(message);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      // Ignore clipboard failure
    }
  };

  return (
    <div className="no-print fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4">
      <div className="w-full max-w-lg rounded-xl border border-zinc-800 bg-[#16181D] p-5 text-xs text-zinc-100 shadow-2xl">
        <div className="flex items-start justify-between border-b border-zinc-800 pb-3">
          <div className="flex items-center gap-2">
            <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-emerald-500/15 text-[#22C55E]">
              <MessageCircle className="h-4 w-4" />
            </div>
            <div>
              <h3 className="text-sm font-semibold text-zinc-100">
                Mensaje WhatsApp · {recipientName}
              </h3>
              <p className="text-[11px] text-zinc-400">
                {recipientPhone || 'Sin teléfono registrado'}
              </p>
            </div>
          </div>
          <button
            onClick={onClose}
            className="rounded-md p-1 text-zinc-400 hover:bg-zinc-800 hover:text-zinc-200"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Language & Template Selector */}
        <div className="mt-4 flex flex-wrap items-start justify-between gap-2">
          <div className="flex max-h-24 flex-1 flex-wrap gap-1.5 overflow-y-auto pr-1">
            {templates.map((t) => (
              <button
                key={t.id}
                type="button"
                onClick={() => setSelectedId(t.id)}
                className={`rounded-lg px-2.5 py-1 text-[11px] font-medium transition-colors ${
                  selectedId === t.id
                    ? 'bg-[#3B1D22] text-[#F87171]'
                    : 'border border-zinc-800 text-zinc-400 hover:text-zinc-200'
                }`}
              >
                {t.label[lang]}
              </button>
            ))}
          </div>

          <div className="flex rounded-lg border border-zinc-800 bg-[#0D0E12] p-0.5">
            {(['es', 'en'] as const).map((l) => (
              <button
                key={l}
                type="button"
                onClick={() => setLang(l)}
                className={`rounded-md px-2.5 py-1 text-[11px] font-semibold uppercase ${
                  lang === l ? 'bg-zinc-800 text-white' : 'text-zinc-400 hover:text-zinc-200'
                }`}
              >
                {l}
              </button>
            ))}
          </div>
        </div>

        <div className="mt-3">
          <label className="mb-1 block text-[11px] text-zinc-400">
            Vista previa (puedes editar el texto antes de enviar)
          </label>
          <textarea
            rows={5}
            value={message}
            onChange={(e) => setMessage(e.target.value)}
            className="w-full rounded-lg border border-zinc-800 bg-[#0D0E12] p-3 text-xs leading-relaxed text-zinc-100 focus:border-emerald-500/60 focus:outline-none"
          />
        </div>

        <div className="mt-4 flex flex-wrap items-center justify-end gap-2">
          <button
            type="button"
            onClick={handleCopy}
            className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-700 px-3 py-2 text-xs font-medium text-zinc-200 hover:bg-zinc-800"
          >
            {copied ? <Check className="h-3.5 w-3.5 text-[#22C55E]" /> : <Copy className="h-3.5 w-3.5" />}
            {copied ? 'Copiado' : 'Copiar mensaje'}
          </button>
          <a
            href={buildWhatsAppUrl(recipientPhone, message)}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1.5 rounded-lg bg-[#22C55E] px-4 py-2 text-xs font-semibold text-zinc-950 hover:bg-emerald-400"
          >
            <ExternalLink className="h-3.5 w-3.5" />
            Abrir en WhatsApp
          </a>
        </div>
      </div>
    </div>
  );
};
