import { useState } from 'react';
import { type Escalation, type Role, useStore } from '../state/store';
import { relTime } from '../ui/format';
import { Icon } from '../ui/Icon';

const ROLE_LABEL: Record<Role, string> = { analyst: 'Analyst', director: 'Director', attorney: 'Attorney', system: 'System' };

export function Thread({ escalation, as }: { escalation: Escalation; as: Role }) {
  const store = useStore();
  const [text, setText] = useState('');
  const closed = escalation.status === 'resolved';
  return (
    <div className="thread">
      <ol className="thread-list">
        {escalation.thread.map((t, i) => (
          <li key={i} className={`entry entry-${t.role}`}>
            <div className="entry-meta">
              <span className={`role role-${t.role}`}>{ROLE_LABEL[t.role]}</span>
              <time dateTime={t.at} title={new Date(t.at).toLocaleString()}>
                {relTime(t.at)}
              </time>
            </div>
            <p>{t.text}</p>
          </li>
        ))}
        {escalation.status === 'legal' && (
          <li className="entry entry-system">
            <div className="entry-meta">
              <span className="role role-system">System</span>
            </div>
            <p>
              Escalated to legal. Brief drafted and routed to the litigation team{escalation.acknowledged ? ', acknowledged.' : '.'}{' '}
              <a href={`#/briefs/${escalation.id}`}>Open brief</a>
            </p>
          </li>
        )}
      </ol>
      {!closed && (
        <form
          className="reply"
          onSubmit={(e) => {
            e.preventDefault();
            if (!text.trim()) return;
            store.addNote(escalation.id, as, text.trim());
            setText('');
          }}
        >
          <label className="sr-only" htmlFor={`reply-${escalation.id}`}>
            Add a note
          </label>
          <textarea id={`reply-${escalation.id}`} rows={2} placeholder={`Add a note as ${ROLE_LABEL[as].toLowerCase()}…`} value={text} onChange={(e) => setText(e.target.value)} />
          <button className="btn" type="submit" disabled={!text.trim()}>
            <Icon name="send" size={14} /> Add note
          </button>
        </form>
      )}
    </div>
  );
}
