import { useState } from 'react';
import type { Attachment, Message } from '../api';
import { useApp } from '../context';
import { renderMarkdown } from '../markdown';
import { IconCopy, IconDownload, IconFile, IconSparkle, IconVolume } from './icons';

function AttachmentView({ attachment }: { attachment: Attachment }) {
  const app = useApp();
  if (attachment.kind === 'image') {
    return (
      <div className="media-card">
        <a href={attachment.url} target="_blank" rel="noreferrer">
          <img src={attachment.url} alt={attachment.name} loading="lazy" />
        </a>
        <div className="media-caption">
          <span>{attachment.name}</span>
          <a className="btn btn-sm btn-ghost" href={attachment.url} download>
            <IconDownload size={14} /> {app.t('chat.download')}
          </a>
        </div>
      </div>
    );
  }
  if (attachment.kind === 'music' || attachment.kind === 'audio') {
    return (
      <div className="media-card">
        <audio controls preload="none" src={attachment.url} />
        <div className="media-caption">
          <span>{attachment.name}</span>
          <a className="btn btn-sm btn-ghost" href={attachment.url} download>
            <IconDownload size={14} /> {app.t('chat.download')}
          </a>
        </div>
      </div>
    );
  }
  return (
    <a className="attach-chip" href={attachment.url} target="_blank" rel="noreferrer">
      <IconFile size={14} /> {attachment.name}
    </a>
  );
}

export default function MessageBubble({
  message,
  onSpeak,
  onRegenerate,
}: {
  message: Message;
  onSpeak?: (text: string) => void;
  onRegenerate?: () => void;
}) {
  const app = useApp();
  const { t } = app;
  const [copied, setCopied] = useState(false);
  const isUser = message.role === 'user';

  async function copy() {
    try {
      await navigator.clipboard.writeText(message.content);
      setCopied(true);
      setTimeout(() => setCopied(false), 1600);
    } catch {
      /* clipboard unavailable */
    }
  }

  return (
    <div className={`msg ${isUser ? 'user' : 'assistant'}`}>
      <div className="msg-avatar">{isUser ? (app.user.name[0] || 'U').toUpperCase() : 'S7'}</div>
      <div className="msg-body">
        <div className="msg-role">{isUser ? app.user.name : 'S7KGBT'}</div>
        {message.attachments?.length > 0 && (
          <div className="msg-attachments">
            {message.attachments.map((attachment, index) => (
              <AttachmentView key={`${attachment.id}-${index}`} attachment={attachment} />
            ))}
          </div>
        )}
        {isUser ? (
          <div className="prose" style={{ whiteSpace: 'pre-wrap' }}>
            {message.content}
          </div>
        ) : (
          <div className="prose" dangerouslySetInnerHTML={{ __html: renderMarkdown(message.content) }} />
        )}
        {!isUser && message.content && (
          <div className="msg-actions">
            <button className="btn btn-sm btn-ghost" onClick={copy}>
              <IconCopy size={14} /> {copied ? t('chat.copied') : t('chat.copy')}
            </button>
            {onSpeak && (
              <button className="btn btn-sm btn-ghost" onClick={() => onSpeak(message.content)}>
                <IconVolume size={14} /> {t('chat.speak')}
              </button>
            )}
            {onRegenerate && (
              <button className="btn btn-sm btn-ghost" onClick={onRegenerate}>
                <IconSparkle size={14} /> {t('chat.regenerate')}
              </button>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
