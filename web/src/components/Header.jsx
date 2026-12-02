/**
 * Header — Mini App top strip (Telegram draws its own title bar above it).
 * Save draft, preview and RTL toggles, settings.
 *
 * @module components/Header
 */

import { PreviewIcon, RtlIcon, SaveIcon, SettingsIcon } from './Icons.jsx';
import { useI18n } from '../i18n/index.js';

export default function Header({
  previewOpen,
  isRtl,
  dirty,
  saving,
  onSaveDraft,
  onToggleRtl,
  onTogglePreview,
  onOpenSettings,
}) {
  const { t } = useI18n();
  return (
    <div className="titlebar">
      <div className="titlebar-lead">
        <button type="button" className="tl-btn" title={t('titlebar.settings')} aria-label={t('titlebar.settings')} onClick={onOpenSettings}>
          <SettingsIcon size={17} />
        </button>
        <button type="button" className={`tl-btn${previewOpen ? ' active' : ''}`} title={t('titlebar.preview')} aria-label={t('titlebar.preview')} onClick={onTogglePreview}>
          <PreviewIcon size={17} />
        </button>
        <button type="button" className={`tl-btn${isRtl ? ' active' : ''}`} title={t('block.rtl')} aria-label={t('block.rtl')} onClick={onToggleRtl}>
          <RtlIcon size={17} />
        </button>
      </div>
      <div className="titlebar-drag" />
      <div className="titlebar-controls">
        <button type="button" className="tl-btn save-draft" title={t('titlebar.saveDraft')} aria-label={t('titlebar.saveDraft')} onClick={onSaveDraft} disabled={saving}>
          <SaveIcon size={17} />
          {dirty && <span className="tl-dot on" />}
        </button>
      </div>
    </div>
  );
}
