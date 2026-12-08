/**
 * Settings — target chat, edit target, business connection, language, theme.
 * There is no bot token here: it lives in the Telegram Serverless runtime.
 *
 * @module components/Settings
 */

import { useEffect, useRef, useState } from 'react';
import { withinOpenGuard } from '../lib/dismiss.js';
import { CloseIcon } from './Icons.jsx';
import { useI18n } from '../i18n/index.js';

export default function Settings({ open, onClose, settings, onSaved, theme, onThemeChange, lang, onLangChange }) {
  const { t } = useI18n();
  const [chatId, setChatId] = useState('');
  const [editId, setEditId] = useState('');
  const [businessId, setBusinessId] = useState('');

  const settingsRef = useRef(settings);
  settingsRef.current = settings;

  const openedAtRef = useRef(0);
  useEffect(() => { if (open) openedAtRef.current = Date.now(); }, [open]);

  // Fill the form when the panel opens, and only then.
  useEffect(() => {
    if (!open) return;
    const current = settingsRef.current;
    setChatId(current.chatId || '');
    setEditId(current.editId || '');
    setBusinessId(current.businessConnectionId || '');
  }, [open]);

  if (!open) return null;

  function handleSave() {
    onSaved({
      ...settings,
      chatId: chatId.trim(),
      editId: editId.trim(),
      lang,
      businessConnectionId: businessId.trim(),
    });
    onClose();
  }

  return (
    <div className="overlay" onPointerDown={(event) => { if (event.target === event.currentTarget && !withinOpenGuard(openedAtRef.current, Date.now())) onClose(); }}>
      <div className="sheet">
        <div className="sheet-head">
          <h3>{t('settings.title')}</h3>
          <button type="button" className="sheet-close" onClick={onClose} aria-label={t('window.close')}>
            <CloseIcon />
          </button>
        </div>

        <div className="sheet-body">
          <label htmlFor="set-chat">{t('settings.chatId')}</label>
          <input id="set-chat" type="text" value={chatId} onChange={(e) => setChatId(e.target.value)} placeholder={t('settings.chatIdPlaceholder')} autoComplete="off" />
          <p className="sheet-note">{t('settings.chatIdHelp')}</p>

          <label htmlFor="set-edit">{t('settings.editId')}</label>
          <input id="set-edit" type="text" inputMode="numeric" value={editId} onChange={(e) => setEditId(e.target.value)} placeholder={t('settings.editIdPlaceholder')} autoComplete="off" />
          <p className="sheet-note">{t('settings.editIdHelp')}</p>

          <label htmlFor="set-business">{t('settings.businessId')}</label>
          <input id="set-business" type="text" value={businessId} onChange={(e) => setBusinessId(e.target.value)} placeholder={t('settings.businessIdPlaceholder')} autoComplete="off" />
          <p className="sheet-note">{t('settings.businessIdHelp')}</p>

          <div className="sheet-section">{t('settings.appearance')}</div>
          <div className="sheet-row">
            <div className="sheet-field">
              <label htmlFor="set-lang">{t('settings.language')}</label>
              <select id="set-lang" value={lang} onChange={(e) => onLangChange(e.target.value)}>
                <option value="en">English</option>
                <option value="fa">فارسی</option>
              </select>
            </div>
            <div className="sheet-field">
              <label htmlFor="set-theme">{t('settings.theme')}</label>
              <select id="set-theme" value={theme} onChange={(e) => onThemeChange(e.target.value)}>
                <option value="dark">{t('settings.themeDark')}</option>
                <option value="light">{t('settings.themeLight')}</option>
              </select>
            </div>
          </div>

          <p className="sheet-note">{t('settings.security')}</p>

          <div className="sheet-actions">
            <button type="button" className="dialog-btn primary" onClick={handleSave}>
              {t('settings.save')}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
