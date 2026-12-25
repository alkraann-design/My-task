import { useState, type ReactNode } from 'react';

/** A button that asks "are you sure?" in place, instead of window.confirm. */
export function ConfirmButton({ children, question, onConfirm, className = 'btn' }: { children: ReactNode; question: string; onConfirm: () => void; className?: string }) {
  const [asking, setAsking] = useState(false);
  if (!asking) {
    return (
      <button className={className} onClick={() => setAsking(true)}>
        {children}
      </button>
    );
  }
  return (
    <span className="row wrap" role="group" aria-label={question} style={{ padding: '4px 8px', border: '1px solid var(--line)', borderRadius: 10 }}>
      <span className="small">{question}</span>
      <button
        className="btn sm danger"
        autoFocus
        onClick={() => {
          setAsking(false);
          onConfirm();
        }}
      >
        כן
      </button>
      <button className="btn sm ghost" onClick={() => setAsking(false)}>
        לא
      </button>
    </span>
  );
}
