/**
 * Toast notification system.
 */

import { useState, useCallback, createContext, useContext } from 'react';

const ToastContext = createContext(null);

/**
 * Hook to show toasts from any component.
 * @returns {(msg: string, type?: string) => void}
 */
export function useToast() {
  const ctx = useContext(ToastContext);
  if (!ctx) throw new Error('useToast must be used within ToastProvider');
  return ctx;
}

/**
 * Provider wrapping the app.
 */
export function ToastProvider({ children }) {
  const [toasts, setToasts] = useState([]);

  const toast = useCallback((msg, type = 'info', options = {}) => {
    const id = Date.now() + Math.random();
    const entry = { id, msg, type, actionLabel: options.actionLabel, onAction: options.onAction };
    setToasts((prev) => [...prev, entry]);
    setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, options.duration || 4000);
  }, []);

  return (
    <ToastContext.Provider value={toast}>
      {children}
      <div id="toast-container">
        {toasts.map((t) => (
          <div key={t.id} className={`toast ${t.type}`}>
            <span>{t.msg}</span>
            {t.onAction && (
              <button
                type="button"
                className="toast-action"
                onMouseDown={(event) => event.preventDefault()}
                onClick={() => {
                  t.onAction();
                  setToasts((prev) => prev.filter((x) => x.id !== t.id));
                }}
              >
                {t.actionLabel}
              </button>
            )}
          </div>
        ))}
      </div>
    </ToastContext.Provider>
  );
}
